import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import pg from "pg";
import { z } from "zod";
import { proposeRule } from "@noisia/db/study-book/style-assets";
import { sealedTheme } from "./preview";
import { chromium } from "playwright";
import { assertClientSafe } from "../study-spec/privacy";
import { resolvedPageSchema } from "../study-spec/resolved";
import { syntheticDocument, syntheticResolvedPage } from "../study-spec/fixtures";
import { act, loadScreen } from "./settings";
import { harvest } from "./harvest";
import { styleRuntime } from "./index";
import { changeLayer } from "./layers";

const port = Number(process.env.NOISIA_STYLE_THROWAWAY_PORT);
const sql = (name: string) =>
  readFileSync(new URL("../../../../../infrastructure/db/migrations/" + name + ".sql", import.meta.url), "utf8");

test(
  "real publication boundary, scoped corrections, decisions, hits and quarterly review",
  { skip: !port },
  async (t) => {
    const db = new pg.Pool({ host: "127.0.0.1", port, user: "postgres", database: "style_throwaway", ssl: false });
    const conn = await db.connect();
    let connections = 0;
    const pool = {
      connect: async () => {
        connections++;
        return {
          query: (q: string, args: unknown[]) =>
            conn.query(
              (
                {
                  BEGIN: "SAVEPOINT nested",
                  COMMIT: "RELEASE SAVEPOINT nested",
                  ROLLBACK: "ROLLBACK TO SAVEPOINT nested",
                } as Record<string, string>
              )[q] ?? q,
              args,
            ),
          release: () => {
            connections--;
          },
        };
      },
    } as unknown as pg.Pool;
    const actorId = randomUUID(),
      brandId = randomUUID(),
      organizationId = randomUUID(),
      studyId = randomUUID(),
      workspaceId = randomUUID();
    const brand = { actorId, organizationId, brandId },
      scope = { ...brand, studyId, workspaceId };
    const other = { ...brand, brandId: randomUUID() },
      analyst = { ...brand, actorId: randomUUID() };
    try {
      await conn.query(`BEGIN;
      CREATE SCHEMA style_review; SET LOCAL search_path=style_review,pg_catalog;
      CREATE TABLE users(id uuid PRIMARY KEY,primary_role text,user_type text DEFAULT 'noisia_internal',status text DEFAULT 'active',organization_id uuid);
      CREATE TABLE organizations(id uuid PRIMARY KEY,status text DEFAULT 'active',display_name text,legal_name text);
      CREATE TABLE brands(id uuid PRIMARY KEY,organization_id uuid,name text,status text DEFAULT 'active');
      CREATE TABLE user_brand_access(id uuid,brand_id uuid,user_id uuid,revoked_at timestamptz,access_level text);
      CREATE TABLE signal_workspaces(id uuid PRIMARY KEY,organization_id uuid,brand_id uuid,status text DEFAULT 'active');
      CREATE TABLE signal_studies(id uuid PRIMARY KEY,workspace_id uuid,name text,subject jsonb);
      CREATE TABLE study_theme_layers(organization_id uuid,brand_id uuid,revision int,settings jsonb);
      CREATE TABLE study_spec_revisions(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),workspace_id uuid,study_id uuid,
        revision int,document jsonb,UNIQUE(workspace_id,study_id,revision));
      CREATE TABLE study_example_publications(workspace_id uuid,brand_id uuid,organization_id uuid,published_by uuid,
        spec_revision_id uuid,published_at timestamptz DEFAULT clock_timestamp(),withdrawn_at timestamptz);`);
      const units = sql("0390_study_agent_units");
      await conn.query(
        units.slice(units.indexOf("CREATE TABLE study_corrections"), units.indexOf("CREATE TABLE study_agent_reviews")),
      );
      await conn.query(sql("0391_study_style_layers"));
      await conn.query(sql("0392_study_rule_proposals"));
      await conn.query("INSERT INTO users VALUES($1,'noisia_admin'),($2,'analyst')", [actorId, analyst.actorId]);
      await conn.query("INSERT INTO organizations(id,legal_name) VALUES($1,'Agencia Sintética')", [organizationId]);
      await conn.query("INSERT INTO brands VALUES($1,$2,'Marca Sintética'),($3,$2,'Marca Sintética')", [
        brandId,
        organizationId,
        other.brandId,
      ]);
      await conn.query("INSERT INTO signal_workspaces VALUES($1,$2,$3)", [workspaceId, organizationId, brandId]);
      await conn.query("INSERT INTO signal_studies VALUES($1,$2,'Estudio')", [studyId, workspaceId]);
      await conn.query(
        "INSERT INTO study_spec_revisions(workspace_id,study_id,revision,document) VALUES($1,$2,1,$3),($1,$2,2,$3)",
        [workspaceId, studyId, JSON.stringify(syntheticDocument)],
      );
      await conn.query(
        `INSERT INTO study_corrections(workspace_id,study_id,actor_id,turn_key,revision,slide,reason,scope)
       VALUES($1,$2,$3,'a',1,'s01','Máximo de 10 láminas','desde_ahora'),
        ($1,$2,$3,'b',1,'s02','MÁXIMO  DE 10 LÁMINAS.','desde_ahora'),
        ($1,$2,$3,'c',1,'s02','Aclarar el título','este_estudio'),
        ($1,$2,$3,'d',2,'s01','Edición posterior','desde_ahora')`,
        [workspaceId, studyId, actorId],
      );
      const later: (() => Promise<void>)[] = [];
      const api = styleRuntime(
        async () => pool,
        (work) => later.push(work),
      );
      await t.test("theme returns the real local asset and marks only frozen brief names",async()=>{
        const {assetForStudy,studyMarks}=await import("./tools");
        const result=await api.styleTools["estilo.tema"]!({},scope) as {logo:string};
        assert.match(result.logo,/^a_[a-f0-9]{12}$/);
        const src=await assetForStudy(pool,scope,result.logo);
        assert.equal(src,"data:image/svg+xml;base64,"+
          readFileSync(new URL("../../../study-kit/assets/logo_norm.svg",import.meta.url)).toString("base64"));
        await conn.query("UPDATE signal_studies SET subject=$2 WHERE id=$1",[studyId,{own_brand:"GitHub",competitors:["Git Hub"]}]);
        assert.deepEqual(Object.keys(await studyMarks(pool,scope)),["brand:github"]);
        await assert.rejects(studyMarks(pool,{...scope,workspaceId:randomUUID()}),/study_forbidden/);
      });
      const gate = async () => {
        const rules = await api.studyRules(scope);
        const input = {
          document: syntheticDocument,
          role: "team" as const,
          rules,
          resolved: structuredClone(syntheticResolvedPage),
        };
        return api.ruleGates[0]!(input);
      };
      const global = { actorId };
      const pending = async () => (await loadScreen(pool, global)).review;
      const run = async () => {
        for (const job of later.splice(0)) await job();
      };
      await changeLayer(pool, global, "noisia", 1, { rules: [] }, "Start with no checks");
      assert.deepEqual(await gate(), []);
      await run();
      assert.equal((await pending()).length, 0);
      assert.deepEqual(await gate(), []);
      await t.test("clean checks in a worker never schedule a harvest", async () => {
        assert.equal(later.length, 0);
        const worker = styleRuntime(
          async () => pool,
          () => {
            throw Error("outside_next_request");
          },
        );
        const rules = await worker.studyRules(scope);
        const input = { document: syntheticDocument, role: "team" as const, rules, resolved: syntheticResolvedPage };
        for (let i = 0; i < 10; i++) assert.deepEqual(worker.ruleGates[0]!(input), []);
      });
      later.length = 0;
      await conn.query(
        `INSERT INTO study_example_publications SELECT workspace_id,$1,$2,$3,id FROM study_spec_revisions WHERE revision=1`,
        [brandId, organizationId, actorId],
      );
      await conn.query(
        `INSERT INTO study_corrections(workspace_id,study_id,actor_id,turn_key,revision,slide,reason,scope)
       VALUES($1,$2,$3,'late',1,'s01','Anotación posterior','desde_ahora')`,
        [workspaceId, studyId, actorId],
      );
      await harvest(pool, scope, {
        ...syntheticDocument,
        edition: { ...syntheticDocument.edition, language: "en-US" },
      });
      await harvest(pool, { ...scope, actorId: analyst.actorId }, syntheticDocument);
      const revisions = (await conn.query("SELECT id FROM study_spec_revisions ORDER BY revision")).rows;
      await harvest(pool, scope, syntheticDocument, revisions[1].id);
      assert.equal((await pending()).length, 0);
      await t.test("7 · a field stripped by Zod cannot suppress the exact published revision", async (sub) => {
        await conn.query("SAVEPOINT stripped");
        sub.after(async () => {
          await conn.query("ROLLBACK TO SAVEPOINT stripped");
        });
        const parsed = z.object({ edition: z.object({ language: z.string() }) }).parse(syntheticDocument);
        assert.ok(!("plan" in parsed));
        await harvest(pool, scope, parsed, revisions[1].id);
        assert.equal((await pending()).length, 0);
        await harvest(pool, scope, parsed, revisions[0].id);
        assert.equal((await pending()).length, 2);
      });
      await t.test(
        "10 · a matching manual proposal acquires distinct evidence without changing its decision",
        async (sub) => {
          await conn.query("SAVEPOINT manual_evidence");
          sub.after(async () => {
            await conn.query("ROLLBACK TO SAVEPOINT manual_evidence");
          });
          const rule = { id: "suggestion", text: "Revisar el cierre" };
          const ids = (await conn.query("SELECT id FROM study_corrections ORDER BY id LIMIT 2")).rows.map(
            (row) => row.id,
          );
          await proposeRule(conn, scope, rule);
          await conn.query("UPDATE study_rule_proposals SET status='descartada',decided_by=$1", [actorId]);
          await proposeRule(conn, scope, rule, ids);
          await proposeRule(conn, scope, rule, ids);
          const saved = (await conn.query("SELECT status, corrections FROM study_rule_proposals")).rows;
          assert.deepEqual(saved, [{ status: "descartada", corrections: ids }]);
        },
      );
      await harvest(pool, scope, syntheticDocument, revisions[0].id);
      await harvest(pool, scope, syntheticDocument, revisions[0].id);
      const items = await pending();
      assert.equal(items.length, 2);
      const mark = items.find((r) => !r.studyOnly)!,
        local = items.find((r) => r.studyOnly)!;
      assert.equal(mark.count, 2);
      assert.equal((await loadScreen(pool, brand)).review.length, 2);
      assert.equal((await loadScreen(pool, analyst)).review.length, 0);
      assert.equal((await loadScreen(pool, other)).review.length, 0);
      const approve = {
        layer: "marca",
        text: "Máximo de 9 láminas",
        example: "Cierre en la novena lámina",
        check: { kind: "limit", gate: "max_laminas", params: { max: 9 } },
      };
      const command = { action: "review", id: mark.id, approve };
      assert.equal((await act(pool, analyst, "es-MX", command)).error, "study_forbidden");
      assert.equal((await act(pool, other, "es-MX", command)).error, "theme_changed");
      assert.equal((await act(pool, brand, "es-MX", { ...command, id: local.id })).error, "study_forbidden");
      assert.equal(
        (await act(pool, brand, "es-MX", { ...command, approve: { ...approve, layer: "noisia" } })).error,
        "study_forbidden",
      );
      await changeLayer(pool, global, "noisia", 2, { locks: ["rules"] }, "Locked");
      assert.equal((await act(pool, global, "es-MX", command)).error, "locked");
      assert.equal((await pending()).length, 2);
      await changeLayer(pool, global, "noisia", 3, { locks: [] }, "Unlocked");
      assert.ok((await act(pool, global, "es-MX", command)).screen);
      assert.equal((await act(pool, global, "es-MX", command)).error, "theme_changed");
      assert.ok((await act(pool, brand, "es-MX", { action: "review", id: local.id, approve: null })).screen);
      assert.deepEqual(
        (
          await conn.query("SELECT status FROM study_rule_proposals WHERE decided_by=$1 ORDER BY status", [actorId])
        ).rows.map((r) => r.status),
        ["descartada", "editada"],
      );
      await harvest(pool, scope, syntheticDocument);
      assert.equal((await pending()).length, 0);
      assert.equal((await gate())[0]?.id, "regla:" + mark.rule.id);
      await conn.query("UPDATE study_style_layers SET created_at=now()-interval '91 days' WHERE scope='brand'");
      await changeLayer(pool, brand, "marca", 1, { tokens: { firma: "Marca Sintética" } }, "Signature only");
      assert.equal((await loadScreen(pool, global)).quarter?.inactive.length, 1);
      await run();
      assert.equal((await loadScreen(pool, global)).quarter?.inactive.length, 0);
      assert.ok((await loadScreen(pool, brand)).active[1]?.hits[mark.rule.id]);
      await conn.query(
        "UPDATE study_example_publications SET withdrawn_at=clock_timestamp(),published_at=clock_timestamp()",
      );
      await harvest(pool, scope, syntheticDocument);
      assert.equal((await pending()).length, 0);
      await conn.query("UPDATE study_example_publications SET withdrawn_at=NULL");
      await harvest(pool, scope, syntheticDocument);
      const [last] = await pending();
      assert.ok(last);
      const { text, layer, check, example } = last.rule;
      assert.ok(
        (await act(pool, global, "es-MX", { action: "review", id: last.id, approve: { text, layer, check, example } }))
          .screen,
      );
      assert.equal(
        (await conn.query("SELECT status FROM study_rule_proposals WHERE id=$1", [last.id])).rows[0].status,
        "aprobada",
      );
      // The agent can also submit a suggestion directly. It cannot attach
      // fabricated provenance, choose an actor, or bypass approval.
      const tool = api.styleTools["reglas.proponer"]!;
      const proposal = {
        id: "advice",
        text: "Cierra con una frase.",
        status: "aprobada",
        layer: "estudio",
        check: { kind: "prompt" },
      };
      await assert.rejects(tool({ reglas: [proposal], corrections: [local.id] }, scope));
      await tool({ reglas: [proposal] }, scope);
      const [manual] = await pending();
      assert.equal(manual!.rule.status, "propuesta");
      assert.equal(manual!.count, 0);
      assert.ok(
        (
          await act(pool, brand, "es-MX", {
            action: "review",
            id: manual!.id,
            approve: {
              layer: "estudio",
              text: proposal.text,
              check: proposal.check,
              example: "",
            },
          })
        ).screen,
      );
      assert.ok((await api.studyRules(scope)).some((rule) => rule.id === "advice" && rule.status === "aprobada"));
      assert.ok(!(await api.studyRules(brand)).some((rule) => rule.id === "advice"));
      await t.test("empty examples are absent on the approved snapshot", async () => {
        const saved = (await api.studyRules(scope)).find((r) => r.id === "advice")!;
        assert.equal(Object.hasOwn(saved, "example"), false);
      });
      await t.test("a second study adds evidence to the same approved rule without another revision", async () => {
        const another = { ...scope, studyId: randomUUID() };
        await conn.query("INSERT INTO signal_studies VALUES($1,$2,'Estudio 2')", [another.studyId, workspaceId]);
        await conn.query(
          "INSERT INTO study_spec_revisions(workspace_id,study_id,revision,document) VALUES($1,$2,1,$3)",
          [workspaceId, another.studyId, JSON.stringify(syntheticDocument)],
        );
        await conn.query(
          `INSERT INTO study_corrections(workspace_id,study_id,actor_id,turn_key,revision,slide,reason,scope)
          VALUES($1,$2,$3,'other',1,'s03','ANOTACIÓN POSTERIOR.','desde_ahora')`,
          [workspaceId, another.studyId, actorId],
        );
        await conn.query(
          "UPDATE study_example_publications SET spec_revision_id=(SELECT id FROM study_spec_revisions WHERE study_id=$1),published_at=clock_timestamp()",
          [another.studyId],
        );
        await harvest(pool, another, syntheticDocument);
        const duplicate = (await pending())[0]!;
        const version = (await loadScreen(pool, brand)).active[1]!.local.revision;
        assert.equal((await loadScreen(pool, brand)).active[1]!.evidence[last.rule.id], 1);
        const collision = await act(pool, brand, "es-MX", {
          action: "review",
          id: duplicate.id,
          approve: {
            layer: duplicate.rule.layer,
            text: "Another instruction",
            example: "",
            check: duplicate.rule.check,
          },
        });
        assert.equal(collision.error, "duplicate_rule");
        const result = await act(pool, brand, "es-MX", {
          action: "review",
          id: duplicate.id,
          approve: {
            layer: duplicate.rule.layer,
            text: duplicate.rule.text,
            example: duplicate.rule.example,
            check: duplicate.rule.check,
          },
        });
        assert.equal(result.error, undefined);
        assert.ok(result.alreadyApproved);
        const view = result.screen!.active[1]!;
        assert.equal(view.local.revision, version);
        assert.equal(view.evidence[last.rule.id], 2);
        assert.equal((await loadScreen(pool, other)).active[1]!.evidence[last.rule.id], undefined);
        await harvest(pool, another, syntheticDocument);
        assert.equal((await pending()).length, 0);
        assert.equal((await api.studyRules(another)).filter((r) => r.id === last.rule.id).length, 1);
      });
      const asset = async (svg: string) => {
        const file = Buffer.from(svg);
        const logo = (
          await conn.query(
            `INSERT INTO brand_logo_assets(brand_id,name,sha256,file,step,source,approved_by)
            VALUES($1,'Marca Sintética',sha256($2::bytea),$2,1,'https://marca.invalid/logo.svg',$3)
            RETURNING 'a_'||left(encode(sha256,'hex'),12) id`,
            [brandId, file, actorId],
          )
        ).rows[0].id;
        const version = (await loadScreen(pool, brand)).active[1]!.local.revision;
        await changeLayer(pool, brand, "marca", version, { tokens: { logo } }, "Approved logo");
        return logo as string;
      };
      await t.test(
        "8 · a failed cache write preserves both marks and the browser runs outside the transaction",
        async (sub) => {
          await conn.query("SAVEPOINT broken_cache");
          sub.after(async () => {
            await conn.query("ROLLBACK TO SAVEPOINT broken_cache");
          });
          const logo = await asset('<svg xmlns="http://www.w3.org/2000/svg" width="21" height="10"/>');
          const co_brand = await asset('<svg xmlns="http://www.w3.org/2000/svg" width="22" height="10"/>');
          await conn.query(
            "ALTER TABLE study_style_assets ADD CONSTRAINT reject_cache CHECK (NOT metadata ? 'sealedLogo') NOT VALID",
          );
          const counts: number[] = [];
          const launch = chromium.launch.bind(chromium);
          sub.mock.method(chromium, "launch", async (opts: Parameters<typeof launch>[0]) => {
            counts.push(connections);
            return launch(opts);
          });
          const result = await sealedTheme(pool, scope, { ...syntheticResolvedPage.theme, logo, co_brand });
          assert.ok(result.theme.co_brand?.startsWith("data:image/png;base64,"));
          assert.ok(result.theme.logo.startsWith("data:image/png;base64,"));
          assert.deepEqual(counts, [0, 0]);
          assert.equal((await conn.query("SELECT FROM study_style_assets WHERE metadata ? 'sealedLogo'")).rowCount, 0);
        },
      );
      await t.test("unavailable rasterizer preserves the theme with a private, non-blocking finding", async (sub) => {
        await asset('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10"/></svg>');
        sub.mock.method(chromium, "launch", async () => {
          throw Error("renderer unavailable");
        });
        const [theme, rules] = await Promise.all([api.loadStudyTheme(scope), api.studyRules(scope)]);
        assert.equal(theme.logo, "ninguno");
        assert.equal(theme.firma, "Marca Sintética");
        const resolved = resolvedPageSchema.parse({ ...syntheticResolvedPage, theme });
        assertClientSafe(resolved);
        const input = { document: syntheticDocument, role: "team" as const, rules, resolved };
        const issue = api.ruleGates[0]!(input).find((r) => r.severidad === "aviso");
        assert.ok(issue?.detalle && issue.arreglo);
        assert.ok(!JSON.stringify(resolved).includes(issue.detalle));
      });
      // Chromium can decode a zero-sized SVG and still emit a non-empty PNG.
      // Check the source dimensions before the canvas clamps either axis to 1.
      for (const [width, height] of [
        [0, 10],
        [10, 0],
      ]) {
        await t.test(`an approved ${width}x${height} SVG leaves a private finding and no cached logo`, async (sub) => {
          await conn.query("SAVEPOINT zero_logo");
          sub.after(async () => {
            await conn.query("ROLLBACK TO SAVEPOINT zero_logo");
            await conn.query("RELEASE SAVEPOINT zero_logo");
          });
          await asset(
            `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><circle cx="5" cy="5" r="5"/></svg>`,
          );
          const [theme, rules] = await Promise.all([api.loadStudyTheme(scope), api.studyRules(scope)]);
          assert.equal(theme.logo === "ninguno", true, "zero-sized SVG was drawn as a PNG");
          assert.equal(theme.firma, "Marca Sintética");
          const resolved = resolvedPageSchema.parse({ ...syntheticResolvedPage, theme });
          assertClientSafe(resolved);
          const input = { document: syntheticDocument, role: "team" as const, rules, resolved };
          const issue = api.ruleGates[0]!(input).find((r) => r.id === "regla:logo_no_disponible");
          assert.equal(issue?.severidad, "aviso");
          assert.equal(
            (await conn.query("SELECT FROM study_style_assets WHERE study_id=$1 AND mime='image/png'", [studyId]))
              .rowCount,
            0,
          );
        });
      }
      await t.test("a sealed PNG is reused from study_style_assets by hash", async (sub) => {
        await asset(
          '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><circle cx="10" cy="10" r="9"/></svg>',
        );
        const first = await api.loadStudyTheme(scope);
        assert.match(first.logo, /^data:image\/png;base64,/);
        assert.equal(
          (await conn.query("SELECT FROM study_style_assets WHERE study_id=$1 AND mime='image/png'", [studyId]))
            .rowCount,
          1,
        );
        const launches = sub.mock.method(chromium, "launch", async () => {
          throw Error("cache miss");
        });
        const second = await styleRuntime(async () => pool).loadStudyTheme(scope);
        assert.equal(second.logo, first.logo);
        assert.equal(launches.mock.callCount(), 0);
        assertClientSafe(resolvedPageSchema.parse({ ...syntheticResolvedPage, theme: second }));
        await conn.query("DELETE FROM brand_logo_assets WHERE brand_id=$1", [brandId]);
        const revoked = await api.loadStudyTheme(scope);
        assert.equal(revoked.logo, "ninguno");
        assert.equal(launches.mock.callCount(), 0);
      });
    } finally {
      await conn.query("ROLLBACK");
      conn.release();
      await db.end();
    }
  },
);
