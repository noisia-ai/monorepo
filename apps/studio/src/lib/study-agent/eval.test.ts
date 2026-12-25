import test from "node:test";
import assert from "node:assert/strict";
import { fixture, example, simulated } from "./eval";
import { references } from "../study-data/refresh";
import { freeze, safePage, PublicationGates } from "./publish";
import { blocking, reviewBatches } from "./reviewer";
import { rowFilter } from "./drill";
import { syntheticResolvedPage as page, syntheticRefs } from "../study-spec/fixtures";
import { assertClientSafe } from "../study-spec/privacy";

test("nine units include chapter turns, validation failures and projected client stories", async () => {
  const result = await simulated();
  assert.equal(result.stages, 9);
  assert.equal(result.turns, 12);
  assert.equal(result.paidCalls, 0);
  assert.equal(result.blockers, 0);
  assert.equal(result.stories, 6);
});
test("the release has only a resolved page and client stories", () => {
  const result = freeze(fixture(), example, (_, stories) => stories);
  assert.deepEqual(Object.keys(result), ["page", "stories"]);
  assertClientSafe(result);
  assert.ok(safePage(result.page));
  assert.throws(() => safePage({ ...result.page, internal: true }));
  assert.throws(() => freeze({ ...fixture(), stale: [{ slide: "s01", scenes: ["a/1"] }] }, example));
});
for (const tool of ["engagement.resumen", "menciones.muestra"]) {
  test(tool + " private pointer blocks only the new release and keeps the frozen page readable", () => {
    const previous = freeze(fixture(), example, (_, stories) => stories);
    const doc = fixture();
    const ref = "q_00000000abcd";
    const sample = tool === "menciones.muestra";
    const snapshot = sample ? { ref, items: [{ text: "private snippet" }] } : {
      ...syntheticRefs.q_000000000001, ref, rows: [{ mentions: 927483 }],
    };
    const rows = [{ ref_id: ref, tool, kind: "dato" as const, tool_version: 1, digest: "", base: {},
      params: { input: sample ? { estrato: "red", n: 1 } : { agrupar_por: "consulta" } }, internal: {}, snapshot }];
    const refs = { ...example.refs, ...references(rows, "client") };
    assert.ok(!Object.hasOwn(refs, ref));
    Object.assign(doc.page.slides[1]!.blocks[0]!, { data: { total: ref + ".mentions" } });
    assert.throws(() => freeze(doc, { ...example, refs }, (_, stories) => stories), (error: unknown) => {
      assert.ok(error instanceof PublicationGates);
      assert.match(error.issues.join(" "), /evidencia|evidence/i);
      assert.doesNotMatch(JSON.stringify(error), /927483|private snippet|abcd/);
      return true;
    });
    assert.deepEqual(safePage(previous.page), previous.page);
    assert.doesNotMatch(JSON.stringify(previous), /927483|private snippet|abcd/);
  });
}

test("a review reserves before delivery, validates the batch, charges malformed replies and stops at its cap", async () => {
  let calls = 0,
    reserved = 0,
    receipts = 0;
  const store: Parameters<typeof reviewBatches>[2] = {
    async reserve(v) {
      if (reserved + v.reserved > v.cap) throw Error("review_cap");
      reserved += v.reserved;
      return { ticket: v };
    },
    async settle(_, amount) {
      receipts++;
      assert.equal(amount, 180);
    },
    async dismiss() {},
    async open() {
      return [];
    },
  };
  const paint: Parameters<typeof reviewBatches>[5] = async (_, ids, mode) => {
    assert.ok(ids.length <= 4);
    assert.equal(mode, "print");
    return { data: { ids, findings: [] }, images: ids.map(() => "fake") };
  };
  const send = async ({ images, body }: { images: string[]; body: string }) => {
    calls++;
    assert.equal(images.length, 4);
    const lamina = JSON.parse(body).slides[0].id;
    return {
      text: JSON.stringify([
        { lamina, severidad: "alto", regla: "base", detalle: "Sin base", arreglo: "Agregar base" },
      ]),
      input: 10,
      output: 10,
    };
  };
  assert.ok(blocking(await reviewBatches(page, 1, store, 1000000, send, paint)));
  await assert.rejects(reviewBatches(page, 2, store, 1, send, paint), /review_cap/);
  assert.equal(calls, 3);
  const failed = await reviewBatches(
    page,
    2,
    store,
    1000000,
    async () => ({ text: "{}", input: 10, output: 10 }),
    paint,
  );
  assert.equal(failed.at(-1)?.regla, "revision_no_disponible");
  assert.equal(receipts, 6);
});
test("a chart row can only narrow the original scope and cannot invent a motive", () => {
  const snapshot = syntheticRefs.q_000000000002;
  const row = {
    slide: "s03",
    block: "b1",
    params: { input: {} },
    snapshot,
    ref_id: snapshot.ref,
    tool: "estudio.motivos",
    internal: {},
  };
  assert.equal(rowFilter(row, 0), undefined);
  assert.equal(rowFilter({ ...row, internal: { m01: "synthetic" } }, 0)?.motive, "synthetic");
  assert.equal(rowFilter({ ...row, internal: { m01: "synthetic" } }, -1), undefined);
});

test("study controls resolve in the shipped catalogs for each audience in both languages", async () => {
  const { readFileSync } = await import("node:fs");
  const { gunzipSync } = await import("node:zlib");
  const { createTranslator } = await import("next-intl");
  const { layoutMessages } = await import("../../i18n/layout-messages");
  for (const locale of ["es-MX", "en-US"] as const) {
    const dictionary = async () =>
      JSON.parse(readFileSync(new URL("../../../messages/" + locale + ".json", import.meta.url), "utf8"));
    for (const actor of [
      { userType: "client", primaryRole: "client_viewer" },
      { userType: "noisia_internal", primaryRole: "analyst" },
    ]) {
      const pack = await layoutMessages("studies", actor, dictionary, dictionary, locale);
      const messages = JSON.parse(gunzipSync(Buffer.from(pack, "base64")).toString());
      const t = createTranslator({
        locale,
        messages,
        onError(e) {
          throw e;
        },
      });
      const controls = Object.keys(messages.StudyAgent).sort();
      if (actor.userType === "client") assert.deepEqual(controls, ["close", "empty", "mentions"]);
      else for (const key of ["compose", "publish", "edition_available", "updateStudy", "editionDates", "updatedSlide", "updatedStory"])
        assert.ok(controls.includes(key),key);
      for (const key of controls) {
        const path = "StudyAgent." + key;
        const text = t(path, { minutes: 3, slides: "1", n: 2, scene: "portada", number: 1, person: "Alex", revision: 7,
          through: "2026-10-31", until: "2026-11-30", id: "s02" });
        if (key === "editionDates") assert.match(text, /2026-10-31.*2026-11-30/);
        if (key === "updatedSlide" || key === "updatedStory") assert.match(text, /s02/);
        assert.notEqual(text, path);
        if (key === "chatChanges")
          assert.equal(text, locale === "es-MX" ? "Cambios pedidos por Alex · Revisión 7" : "Changes requested by Alex · Revision 7");
      }
    }
  }
});

test("P5: the pilot CLI loads the real modules and checks the workspace before starting", async () => {
  const { spawnSync } = await import("node:child_process");
  const { resolve } = await import("node:path");
  const preload = `import {Socket} from "node:net";
    Socket.prototype.connect=()=>{ throw Error("offline") };
    globalThis.noisiaStudioPgPool={
      query(_sql,values){
        if(values[1]==="actor" && values[2]==="sandbox") console.log("checked");
        return {rows:[]};
      },
      end(){}
    };`;
  const result = spawnSync(
    process.execPath,
    [
      "--import",
      "data:text/javascript," + encodeURIComponent(preload),
      resolve("../../scripts/eval/study-agent/run.mjs"),
      "--real",
      "--study",
      "00000000-0000-4000-8000-000000000001",
      "--cap-usd",
      "1",
    ],
    {
      encoding: "utf8",
      timeout: 30000,
      env: {
        PATH: process.env.PATH,
        NODE_ENV: "test",
        RAILWAY_ENVIRONMENT: "uat",
        DATABASE_URL: "postgres://offline.invalid/test",
        NOISIA_STUDY_EVAL_UAT_HOST: "offline.invalid",
        NOISIA_STUDY_EVAL_ACTOR_ID: "actor",
        NOISIA_STUDY_EVAL_WORKSPACE_ID: "sandbox",
        NOISIA_STUDY_AGENT_ENABLED: "true",
        NOISIA_AGENT_ENABLED: "true",
        NOISIA_AGENT_STUDIES_ENABLED: "true",
        NOISIA_STUDY_AGENT_CAP_MICRO_USD: "500000",
      },
    },
  );
  assert.equal(result.stdout.trim(), "checked");
  assert.equal(result.status, 1);
  assert.doesNotMatch(result.stderr, /offline.invalid|sandbox/);
});
