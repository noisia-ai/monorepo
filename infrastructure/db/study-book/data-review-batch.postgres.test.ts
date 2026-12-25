import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { revisionStore } from "./composition-revisions";
import { ledger } from "./composition-units";
import { digest } from "./data-refs";

test(
  "B6d review in the migrated schema",
  {
    skip: process.env.NOISIA_MFP_PG_CI !== "true" || process.env.GITHUB_ACTIONS !== "true",
    timeout: 180000,
  },
  async (t) => {
    const url = new URL(process.env.DATABASE_URL!);
    assert.ok(["127.0.0.1", "localhost"].includes(url.hostname));
    assert.equal(url.pathname, "/noisia_mfp_ci");
    const dev = new URL("../../../scripts/dev-corpus/", import.meta.url);
    const studio = new URL("../../../apps/studio/src/lib/", import.meta.url);
    const { openDatabase } = await import(new URL("guard.mjs", dev).href);
    const { populate } = await import(new URL("studio-classified-fixture.ts", dev).href);
    const { compose } = await import(new URL("study-agent/compose.ts", studio).href);
    const { sequence, nextStage, runStage } = await import(new URL("study-agent/units.ts", studio).href);
    const { syntheticDocument, syntheticRefs, syntheticResolvedPage } = await import(
      new URL("study-spec/fixtures.ts", studio).href
    );
    const pool: Pool = await openDatabase(),
      client = await pool.connect();
    try {
      const { brand, workspace, actor, organization } = await populate(client, 0.002);
      async function setup() {
        const s = { brand, workspace, actor, organization, team: true, study: randomUUID() };
        await client.query(
          `INSERT INTO signal_studies(id,workspace_id,base_map_id,configuration_id,lexicon_revision,
        name,methodology,subject,cut,status,step,cap_micro_usd,output,completed_at)
        SELECT $1,w,mp,cfg,1,'Synthetic review','{}','{"name":"Synthetic"}','{}','completed','published',1,'{}',now()
        FROM cuts WHERE slot=1`,
          [s.study],
        );
        const store = revisionStore(pool, s);
        const doc = structuredClone(syntheticDocument);
        delete doc.stories;
        delete doc.story_list;
        const slides = Array.from("abcdefghijklmnopqrstuvwxyz", (letter, i) => ({
          ...doc.page.slides[1],
          id: "s" + String(i + 1).padStart(2, "0"),
          title: "Lectura inicial " + letter,
          chapter: doc.plan.chapters[i % doc.plan.chapters.length].id,
        }));
        doc.page.slides = slides;
        await store.save({
          base: 0,
          document: doc,
          origin: "turno",
          reason: "synthetic",
          input: {},
          key: "unit:" + digest(s),
        });
        const env = {
          store,
          edition: doc.edition,
          reviewSlides: slides.map((s) => s.id),
          sources: async () => ({
            refs: syntheticRefs,
            theme: syntheticResolvedPage.theme,
            rules: [],
            approvals: { plan: true, tres_frases: true },
          }),
        };
        const changes = slides.map((slide, i) => ({
          lamina: slide.id,
          op: "reemplazar",
          valor: { ...slide, title: "Lectura corregida " + String.fromCharCode(97 + i) },
        }));
        return { env, changes, store, s, doc };
      }
      await t.test("26 replacements, three rejected, one revision then only three retries", async () => {
        const { env, changes, store } = await setup();
        const first = structuredClone(changes);
        for (const item of first.slice(-3))
          item.valor.blocks = [
            { component: "method", area: "main", id: "b1", data: {}, text: { body_4: "x".repeat(212) } },
          ];
        let calls = 0;
        const stage = await runStage(
          { name: "revision", revision: 1, language: "es-MX", key: "simulated" },
          [],
          {
            read: store.read,
            review: async () =>
              calls
                ? []
                : env.reviewSlides
                    .slice(1)
                    .map((lamina) => ({
                      lamina,
                      severidad: "medio",
                      regla: "título",
                      detalle: "Precisa el texto",
                      arreglo: "Corrige",
                    })),
            validate: async (
              _doc: unknown,
              _final: boolean,
              _selected: unknown,
              measured?: (f: unknown[]) => void,
            ) => {
              measured?.([{ lamina: "s01", grupo: "forma", id: "desborde", severidad: "bloquea" }]);
              return [];
            },
            usage: async () => ({ actual: 1, bytes: 10 }),
            turn: async (_review: unknown, _checks: unknown, allowed: string[]) => {
              calls++;
              assert.deepEqual(allowed, env.reviewSlides);
              const saved = await compose(
                { ...env, reviewSlides: allowed },
                "pagina.guardar",
                { base_revision: 1, cambios: first },
                "unit:" + digest("all"),
              );
              assert.equal((await store.read())?.revision, 2);
              const replay = await compose(
                { ...env, reviewSlides: allowed },
                "pagina.guardar",
                { base_revision: 1, cambios: first },
                "unit:" + digest("all"),
              );
              assert.deepEqual(replay, saved);
              assert.deepEqual(
                saved.data.faltan.map((r: { lamina: string }) => r.lamina),
                ["s24", "s25", "s26"],
              );
              assert.match(saved.data.faltan[0].detalle, /body_4: 212 de 120 caracteres/);
              const titles = (await store.read())!.document as { page: { slides: { title: string }[] } };
              assert.equal(titles.page.slides.filter((s) => s.title.includes("corregida")).length, 23);
              const second = await compose(
                { ...env, reviewSlides: allowed },
                "pagina.guardar",
                { base_revision: 2, cambios: changes.slice(-3) },
                "unit:" + digest("three"),
              );
              assert.equal(second.data.revision, 3);
              assert.deepEqual(second.data.faltan, []);
              return { paused: false };
            },
          },
        );
        assert.equal(calls, 1);
        assert.equal((await store.read())?.revision, 3);
        assert.equal(stage.status, "done");
      });
      await t.test("unflagged slide is rejected even after repeated model errors", async () => {
        const { env, changes, store } = await setup();
        const result = await compose(
          { ...env, rejections: 5, reviewSlides: ["s02"] },
          "pagina.guardar",
          { base_revision: 1, cambios: [changes[0]] },
          "unit:" + digest("unflagged"),
        );
        assert.match(JSON.stringify(result.data), /sin hallazgo/i);
        assert.equal((await store.read())?.revision, 1);
      });
      await t.test("review exhaustion keeps completed chapters and leads to stories", async () => {
        const { s, doc } = await setup(),
          book = ledger(pool, s);
        const options = {
          limits: { cap: 100000, turn: 10000 },
          thread: digest(s),
          version: 4,
          mode: "tools" as const,
          language: "es-MX" as const,
          next: () => ({ name: "revision", eta: 10, instruction: "review" }),
        };
        for (let i = 0; i < 3; i++) {
          const unit = await book.claim({
            ...options,
            request: i ? "next" : "start",
            expected: (await book.state()).at(-1)?.key,
          });
          assert.ok(unit);
          await book.finish(unit, "done", 1, undefined, [
            "proveedor_no_disponible",
            "Lámina con observaciones",
          ]);
        }
        const rows = await book.state();
        assert.equal(rows.at(-1)?.status, "done");
        assert.ok(rows.at(-1)?.pending?.includes("Lámina con observaciones"));
        const { currentPending } = await import(new URL("study-agent/notices.ts", studio).href);
        assert.ok(
          currentPending({ name: "listo", revision: 5 }, { document: doc, revision: 6 }, rows).includes(
            "Lámina con observaciones",
          ),
        );
        const done = sequence(doc)
          .slice(
            0,
            sequence(doc).findIndex((step: { name: string }) => step.name === "revision"),
          )
          .map((step: { name: string }) => ({ name: step.name, status: "done", pending: [] }));
        assert.equal(nextStage([...done, ...rows], doc)?.name, "lista");
      });
      await t.test("exhaustion cannot skip an absent chapter", async () => {
        const { s, doc, store } = await setup(),
          book = ledger(pool, s);
        doc.page.slides = [];
        await store.save({
          base: 1,
          key: "unit:" + digest("incomplete"),
          origin: "turno",
          input: {},
          reason: "synthetic",
          document: doc,
        });
        const options = {
          limits: { cap: 100000, turn: 10000 },
          thread: digest(s),
          version: 4,
          mode: "tools" as const,
          language: "es-MX" as const,
          next: () => ({ name: "revision", eta: 10, instruction: "review" }),
        };
        for (let i = 0; i < 3; i++) {
          const unit = await book.claim({
            ...options,
            request: i ? "next" : "start",
            expected: (await book.state()).at(-1)?.key,
          });
          assert.ok(unit);
          await book.finish(unit, "done", 1, undefined, ["unidad_incompleta"]);
        }
        assert.equal((await book.state()).at(-1)?.status, "failed");
      });
    } finally {
      client.release();
      await pool.end();
    }
  },
);
