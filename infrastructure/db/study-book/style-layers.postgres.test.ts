import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import pg from "pg";
import {
  notePhoto,
  photoInventory,
  photoCandidate,
  recentScenes,
  proposeRule,
  approveLogo,
  brandCard,
  candidates,
  getAsset,
  saveAsset,
} from "./style-assets";
import { billing, pausedWork, readPause } from "./style-usage";
import {
  descendantLayers,
  layerRows,
  legacyLayers,
  legacyRevision,
  pinnedThemeAllowed,
  recordRuleHits,
  saveRevision,
  styleTransaction,
} from "./style-layers";

const port = Number(process.env.NOISIA_STYLE_THROWAWAY_PORT);
const sql = (file: string) => readFileSync(new URL("../migrations/" + file + ".sql", import.meta.url), "utf8");
test(
  "disposable PostgreSQL 17 imports both legacy scopes, guards revisions and restores by appending",
  { skip: !port },
  async () => {
    const pool = new pg.Pool({ host: "127.0.0.1", port, user: "postgres", database: "style_throwaway", ssl: false });
    const db = await pool.connect();
    const actorId = randomUUID(),
      organizationId = randomUUID(),
      brandId = randomUUID();
    const scope = { actorId, organizationId, brandId };
    try {
      await db.query("BEGIN");
      await db.query(`CREATE SCHEMA style_test;
      SET LOCAL search_path=style_test,pg_catalog;
      CREATE TABLE users(id uuid PRIMARY KEY,primary_role text,user_type text,status text);
      CREATE TABLE organizations(id uuid PRIMARY KEY,status text);
      CREATE TABLE brands(id uuid PRIMARY KEY,organization_id uuid,name text,brand_seed_handles text[]);
      CREATE TABLE signal_workspaces(id uuid PRIMARY KEY,organization_id uuid,brand_id uuid);
      CREATE TABLE signal_studies(id uuid PRIMARY KEY,workspace_id uuid,name text);
      CREATE ROLE anon; CREATE ROLE authenticated;
      ALTER DEFAULT PRIVILEGES GRANT ALL ON TABLES TO anon,authenticated,PUBLIC;`);
      const legacy = sql("0337_study_agent_sessions"),
        catalog = sql("0338_study_agent_receipts");
      await db.query(legacy.slice(legacy.indexOf("CREATE TABLE study_theme_layers")).split("ALTER TABLE")[0]!);
      await db.query(catalog.slice(catalog.indexOf("ALTER TABLE study_theme_layers")).split(";")[0]!);
      await db.query("INSERT INTO users VALUES($1,'analyst','noisia_internal','active')", [actorId]);
      await db.query("INSERT INTO organizations VALUES($1,'active')", [organizationId]);
      await db.query("INSERT INTO brands VALUES($1,$2)", [brandId, organizationId]);
      await db.query(
        `INSERT INTO study_theme_layers(organization_id,brand_id,revision,settings) VALUES
      ($1,NULL,2,'{"logo":"faro","accent":"ink"}'),($1,$2,4,'{"icons":"delivery"}')`,
        [organizationId, brandId],
      );
      await db.query(sql("0391_study_style_layers"));
      await db.query(sql("0392_study_rule_proposals"));
      const rows = await layerRows(db, scope);
      assert.deepEqual(
        rows.map((r) => r.scope),
        ["noisia", "organization", "brand"],
      );
      assert.deepEqual(legacyLayers(rows), [
        { revision: 2, values: { logo: "faro", accent: "ink" } },
        { revision: 4, values: { icons: "delivery" } },
      ]);
      const original = rows[2]!;
      assert.equal(
        await saveRevision(db, scope, "brand", 4, () => ({ ...original, tokens: { firma: "Marca Sintética" } })),
        5,
      );
      await assert.rejects(
        saveRevision(db, scope, "brand", 4, () => original),
        /theme_changed/,
      );
      assert.equal(await saveRevision(db, scope, "brand", 5, () => original), 6);
      assert.deepEqual(
        (await layerRows(db, scope, true)).filter((l) => l.scope === "brand").map((r) => r.revision),
        [6, 5, 4],
      );
      assert.deepEqual((await layerRows(db, scope))[2]!.tokens, original.tokens);
      for (const invalid of [{}, { logo: "invalid" }, { accent: 1 }, { icons: "other" }, { rules: [] }])
        assert.throws(() => legacyRevision(rows, "brand", invalid), /invalid_theme/);
      const locked = [{ ...rows[1]!, locks: ["logo", "palette.series"] }, original];
      assert.throws(() => legacyRevision(locked, "brand", { logo: "noisia" }), /locked/);
      assert.throws(() => legacyRevision(locked, "brand", { accent: "ink" }), /locked/);
      const update = (latest: typeof rows) => legacyRevision(latest, "brand", { accent: "teal", logo: "faro" });
      assert.equal(await saveRevision(db, scope, "brand", 6, update), 7);
      await assert.rejects(saveRevision(db, scope, "brand", 6, update), /theme_changed/);
      assert.deepEqual((await layerRows(db, scope))[2]!.tokens, {
        icons: "delivery",
        accent: "teal",
        logo: "ninguno",
        firma: "",
        legacyLogo: "faro",
      });
      assert.deepEqual(
        (await db.query("SELECT revision, settings FROM study_theme_layers WHERE brand_id=$1", [brandId])).rows,
        [{ revision: 4, settings: { icons: "delivery" } }],
      );
      const tables = (
        await db.query(`SELECT relname,relrowsecurity,
      has_table_privilege('anon',oid,'SELECT,INSERT,UPDATE,DELETE') OR
      has_table_privilege('authenticated',oid,'SELECT,INSERT,UPDATE,DELETE') access
      FROM pg_class WHERE relnamespace='style_test'::regnamespace AND relkind='r'
      AND (relname LIKE 'study_style_%' OR relname LIKE 'study_rule_%' OR relname='brand_logo_assets')`)
      ).rows;
      assert.equal(tables.length, 6);
      for (const row of tables) assert.deepEqual([row.relrowsecurity, row.access], [true, false], row.relname);
      await db.query(sql("0342_usage_events").split("CREATE FUNCTION")[0]!);
      // Run the same transaction API on this fixture's connection, inside the outer rollback.
      const tx = {
        connect: async () => ({
          query: (q: string, args: unknown[]) =>
            db.query(
              (
                {
                  BEGIN: "SAVEPOINT nested",
                  COMMIT: "RELEASE SAVEPOINT nested",
                  ROLLBACK: "ROLLBACK TO SAVEPOINT nested",
                } as Record<string, string>
              )[q] ?? q,
              args,
            ),
          release: () => {},
        }),
      } as unknown as pg.Pool;
      await assert.rejects(
        styleTransaction(tx, scope, async () => assert.fail("restricted"), false, true),
        /study_forbidden/,
      );
      await assert.rejects(
        saveRevision(db, scope, "organization", 2, () => rows[1]!),
        /study_forbidden/,
      );
      for (const change of [{ locks: ["logo"] }, { rules: [{ id: "closing" }] }]) {
        await assert.rejects(
          saveRevision(db, scope, "brand", 7, () => ({ ...original, ...change })),
          /study_forbidden/,
        );
      }
      await db.query("UPDATE users SET primary_role='noisia_admin'");
      assert.equal(await styleTransaction(tx, scope, async (_, admin) => admin, false, true), true);
      const base = rows[0]!;
      await recordRuleHits(tx, scope, [{ layer: base.id, rule: "closing" }]);
      await saveRevision(db, { actorId }, "noisia", 1, () => ({ ...base, tokens: { firma: "Agencia Sintética" } }));
      const latest = (await layerRows(db, scope, true))[0]!;
      assert.ok(latest.hits.closing, "a color or signature change must not erase the last rule hit");
      await saveRevision(db, { actorId }, "noisia", 2, () => ({
        ...latest,
        rules: [{ id: "closing", text: "updated" }],
      }));
      assert.equal((await layerRows(db, scope, true))[0]!.hits.closing, undefined);

      const study = { ...scope, workspaceId: randomUUID(), studyId: randomUUID() };
      const name = "Marca Sintética";
      await db.query("UPDATE brands SET name=$1,brand_seed_handles=ARRAY['https://marca.invalid/logo.svg']", [name]);
      await db.query("INSERT INTO signal_workspaces VALUES($1,$2,$3)", [study.workspaceId, organizationId, brandId]);
      await db.query("INSERT INTO signal_studies VALUES($1,$2,$3)", [study.studyId, study.workspaceId, name]);
      assert.equal((await brandCard(db, scope, name)).domain, "marca.invalid");
      const file = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><circle r="9"/></svg>');
      const key = await saveAsset(db, study, {
        kind: "candidate",
        file,
        mime: "image/svg+xml",
        metadata: { name, source: "https://marca.invalid/logo.svg", step: 1 },
      });
      const png = Buffer.from("original");
      const candidate = await saveAsset(db, study, {
        kind: "candidate",
        file: png,
        mime: "image/png",
        metadata: { scene: "cover", sceneHash: "version" },
      });
      await notePhoto(db, study, candidate, { reason: "review_rejected", defects: ["logo"] });
      assert.deepEqual((await photoCandidate(db, study, candidate)).file, png);
      assert.equal((await photoInventory(db, study))[0]?.reason, "review_rejected");
      await assert.rejects(photoCandidate(db, { ...study, studyId: randomUUID() }, candidate), /theme_changed/);
      await assert.rejects(getAsset(db, study, candidate), /asset_missing/);
      await assert.rejects(approveLogo(db, study, candidate), /invalid_candidate/);
      assert.equal((await candidates(db, scope)).length, 1);
      await notePhoto(db, study, candidate, { approved: "a_000000000001" });
      await assert.rejects(notePhoto(db, study, candidate, { reason: "stale" }), /theme_changed/);
      assert.deepEqual(await photoInventory(db, study), []);
      await assert.rejects(getAsset(db, study, key), /asset_missing/);
      const other = { ...scope, brandId: randomUUID() };
      await db.query("INSERT INTO brands(id,organization_id) VALUES($1,$2)", [other.brandId, organizationId]);
      await assert.rejects(approveLogo(db, other, key), /invalid_candidate/);
      const asset = await approveLogo(db, scope, key);
      assert.equal((await candidates(db, scope)).length, 0);
      assert.equal((await brandCard(db, scope, name)).key, asset);
      assert.match(await getAsset(db, study, asset), /^data:image\/svg/);
      await assert.rejects(getAsset(db, other, asset), /asset_missing/);
      await saveRevision(db, scope, "organization", 2, () => ({ ...rows[1]!, tokens: { logo: asset } }));
      assert.match(await getAsset(db, other, asset), /^data:image\/svg/);
      await assert.rejects(getAsset(db, { ...other, organizationId: randomUUID() }, asset), /asset_missing/);

      assert.deepEqual(
        (await descendantLayers(db, { actorId }, "noisia")).map((r) => r.scope),
        ["organization", "brand"],
      );
      assert.deepEqual(
        (await descendantLayers(db, scope, "organization")).map((r) => r.brand_name),
        [name],
      );
      assert.deepEqual(await descendantLayers(db, other, "brand"), []);
      const rule = { id: "long", text: Array.from({ length: 300 }, () => randomUUID()).join(" ") };
      await proposeRule(db, study, rule);
      await proposeRule(db, study, rule);
      assert.equal((await db.query("SELECT FROM study_rule_proposals")).rowCount, 1);
      await db.query(`CREATE TABLE study_revisions(id uuid,study_id uuid);
        CREATE TABLE study_spec_revisions(id uuid,workspace_id uuid,study_id uuid);
        CREATE TABLE study_example_publications(revision_id uuid,withdrawn_at timestamptz,workspace_id uuid,spec_revision_id uuid)`);
      const pastStudy = randomUUID(),
        otherWorkspace = randomUUID();
      await db.query("INSERT INTO signal_workspaces VALUES($1,$2,$3)", [otherWorkspace, randomUUID(), randomUUID()]);
      await db.query("INSERT INTO signal_studies VALUES($1,$2,'Marca Sintética')", [pastStudy, otherWorkspace]);
      await db.query("INSERT INTO study_revisions VALUES($1,$1)", [pastStudy]);
      await db.query("INSERT INTO study_example_publications VALUES($1,NULL,$2,NULL)", [pastStudy, otherWorkspace]);
      const photo = (market: string, index: number) =>
        saveAsset(
          db,
          { ...study, studyId: pastStudy },
          {
            kind: "photo",
            mime: "image/jpeg",
            file: Buffer.from("photo"),
            metadata: { market, industry: "sector", traits: { index } },
          },
        );
      await photo("elsewhere", 0);
      assert.equal((await recentScenes(db, study, "sector", "market")).length, 0);
      await photo("market", 1);
      assert.equal((await recentScenes(db, study, "sector", "market")).length, 1);
      await db.query("UPDATE study_example_publications SET workspace_id=NULL");
      assert.equal(
        (await recentScenes(db, study, "sector", "market")).length,
        1,
        "legacy publication without workspace still counts",
      );
      await db.query("UPDATE study_example_publications SET workspace_id=$1", [randomUUID()]);
      assert.equal((await recentScenes(db, study, "sector", "market")).length, 0, "another workspace never counts");
      await db.query("UPDATE study_example_publications SET workspace_id=$1", [otherWorkspace]);
      await db.query("INSERT INTO study_spec_revisions VALUES($1,$2,$1)", [pastStudy, otherWorkspace]);
      await db.query("UPDATE study_example_publications SET spec_revision_id=revision_id,revision_id=NULL");
      assert.equal((await recentScenes(db, study, "sector", "market")).length, 1);
      await db.query("UPDATE study_example_publications SET workspace_id=NULL");
      assert.equal(
        (await recentScenes(db, study, "sector", "market")).length,
        0,
        "spec publications always require workspace",
      );
      await db.query("UPDATE study_example_publications SET workspace_id=$1", [otherWorkspace]);
      await db.query("UPDATE study_style_assets SET created_at=now()-interval '91 days' WHERE kind='photo'");
      assert.equal((await recentScenes(db, study, "sector", "market")).length, 0);
      for (let i = 2; i <= 33; i++) await photo("market", i);
      const history = await recentScenes(db, study, "sector", "market");
      assert.equal(history.length, 30);
      assert.equal(history[0].related, false);

      const source = { actor: actorId, organization: organizationId, brand: brandId };
      const edition = (logo = "faro", accent = "ink", icons = "research") => ({
        document: { theme: { logo, icons }, accent },
        manifest: { theme: { logo, icons, accent } },
      });
      const permits = (version: ReturnType<typeof edition>) => pinnedThemeAllowed(db, source, study.studyId, version);
      assert.equal(await permits(edition("noisia")), true);
      // A parent can lock after the operator opened the edition.
      await saveRevision(db, scope, "organization", 3, () => ({
        ...rows[1]!,
        tokens: { logo: "ninguno", accent: "ink", icons: "research" },
        locks: ["logo", "palette.series", "icons"],
      }));
      assert.equal(await permits(edition()), true);
      assert.equal(await permits(edition("noisia")), false);
      assert.equal(await permits(edition("faro", "teal")), false);
      assert.equal(await permits(edition("faro", "ink", "delivery")), false);
      assert.equal(await permits({ ...edition(), manifest: edition("noisia").manifest }), false);
      assert.equal(await permits({ ...edition(), document: edition("noisia").document }), false);
      await saveRevision(db, scope, "organization", 4, () => ({
        ...rows[1]!,
        tokens: { logo: "ninguno" },
        locks: ["logo"],
      }));
      assert.equal(await permits(edition("faro", "teal", "delivery")), true);

      const ledger = billing(tx, scope);
      const call = {
        kind: "configuration" as const,
        model: "synthetic",
        reserve: 300,
        cap: 400,
        pending: { layer: "marca", request: "Marca Sintética" },
      };
      const first = await ledger.reserve(call);
      await ledger.settle(first, 150);
      await ledger.settle(first, 250);
      await assert.rejects(ledger.reserve(call), /cap/);
      const receipts = await db.query("SELECT actual_cents::float8,paused FROM noisia_usage_events ORDER BY paused");
      assert.deepEqual(receipts.rows, [
        { actual_cents: 0.015, paused: false },
        { actual_cents: 0, paused: true },
      ]);
      const [paused] = await pausedWork(db, scope);
      assert.ok(paused);
      assert.deepEqual(Object.keys(paused).sort(), ["id", "layer", "name"]);
      assert.deepEqual(await pausedWork(db, other), []);
      await assert.rejects(readPause(db, { ...scope, actorId: randomUUID() }, paused.id), /theme_changed/);
      assert.deepEqual((await readPause(db, scope, paused.id)).pending, call.pending);
      await assert.rejects(billing(tx, other, paused.id).reserve(call), /theme_changed/);
      const resumed = await billing(tx, scope, paused.id).reserve(call);
      assert.deepEqual(await pausedWork(db, scope), []);
      await assert.rejects(billing(tx, scope, paused.id).reserve(call), /theme_changed/);
      await ledger.settle(resumed, 150);
      await ledger.settle(await ledger.reserve(call), 100);
      assert.equal((await db.query("SELECT count(*)::int n FROM noisia_usage_events")).rows[0].n, 4);
      await db.query("UPDATE users SET status='suspended'");
      await assert.rejects(ledger.reserve(call), /study_forbidden/);
    } finally {
      await db.query("ROLLBACK");
      db.release();
      await pool.end();
    }
  },
);

test("client and cross-brand requests stop inside the transaction", async () => {
  for (const role of ["client", "analyst"]) {
    const sequence: string[] = [];
    const db = {
      query: async (text: string) => {
        sequence.push(text.split(" ")[0]!);
        return text.includes("FROM users") && role === "analyst"
          ? { rowCount: 1, rows: [{ primary_role: role }] }
          : { rowCount: 0, rows: [] };
      },
      release: () => {},
    };
    await assert.rejects(
      styleTransaction(
        { connect: async () => db } as unknown as pg.Pool,
        { actorId: "actor", organizationId: "agency", brandId: "other" },
        async () => assert.fail("access"),
      ),
      /study_forbidden/,
    );
    assert.equal(sequence.at(-1), "ROLLBACK");
  }
});
