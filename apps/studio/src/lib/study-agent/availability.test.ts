import test from "node:test";
import assert from "node:assert/strict";
import { syntheticResolvedPage as page } from "../study-spec/fixtures";
import * as review from "./reviewer";
import * as graph from "./drill";
import * as runner from "./eval";
import { afterUnit, runStage } from "./units";
import type { Unit } from "@noisia/db/study-book/composition-units";
import type { Grant } from "@noisia/db/study-book/composition-drill";
import { verifyDrill } from "../study-data/resolve";
import { managedTransport, sessionSpec, managedSettings } from "../agent-tools/managed-transport";
import type Anthropic from "@anthropic-ai/sdk";

for (const code of ["timeout", "503", "malformed", "review_unknown"]) {
  test("1: reviewer outage is advisory and still accounts for delivery · " + code, async () => {
    const costs: (number | null)[] = [];
    const result = await review.reviewBatches(
      page,
      1,
      {
        async reserve(ticket) {
          if (code === "review_unknown") throw Error(code);
          return { ticket };
        },
        async settle(_, amount) {
          costs.push(amount);
        },
        async dismiss() {},
        async open() {
          return [];
        },
      },
      1000000,
      async () => {
        if (code === "malformed") return { input: 1, output: 1, text: "bad" };
        throw Error(code);
      },
      async (_, ids) => ({ data: { ids, findings: [] }, images: ids.map(() => "test") }),
    );
    assert.equal(result.at(-1)?.regla, "revision_no_disponible");
    assert.deepEqual(costs, code === "review_unknown" ? [] : Array(code === "malformed" ? 3 : 6).fill(code === "malformed" ? 18 : null));
  });
}
test("1: a reviewer timeout never stops the last unit", async () => {
  const result = await runStage({ name: "listo", key: "finish" } as Unit, [], {
    async read() {
      return { revision: 1, document: runner.fixture() };
    },
    async validate() {
      return [];
    },
    async turn() {
      return { paused: false };
    },
    async usage() {
      return { actual: 100, bytes: 123 };
    },
    async review() {
      throw Error("review_unknown");
    },
  });
  assert.equal(result?.status, "done");
  assert.ok(result?.pending.includes("revision_no_disponible"));
});
test("4: missing reviewer ceiling disables it before any transport runs", () => {
  delete process.env.NOISIA_STUDY_REVIEWER_CAP_MICRO_USD;
  assert.equal(review.reviewerOn(), false);
});
const grant: Grant = {
  actor: "actor",
  team: false,
  workspace: "scope",
  organization: "org",
  brand: "brand",
  study: "study",
  revision: "head",
};
test("3: reading the page works without a signing key", async () => {
  delete process.env.NOISIA_STUDY_DRILL_HMAC_KEY;
  const r = await graph.linkedPage(
    {
      async connect() {
        throw Error("unexpected drill");
      },
    },
    grant,
    page,
  );
  assert.deepEqual(r.page, page);
});
test("3: issue a fresh row token at click time and bind it to the publication, person and role", () => {
  process.env.NOISIA_STUDY_DRILL_HMAC_KEY = "synthetic".repeat(5);
  const locator = graph.rowLocator(grant, "q_000000000002", 1);
  const now = Date.now() + 3600000;
  const token = graph.atClick(grant, locator, "q_000000000002", 1, now);
  assert.ok(token && verifyDrill(token, { ref: "q_000000000002", fila: 1, rol: "client" }, now));
  for (const alt of [{ actor: "other" }, { revision: "new" }, { team: true }, { workspace: "other" }])
    assert.equal(graph.atClick({ ...grant, ...alt }, locator, "q_000000000002", 1, now), undefined);
  assert.equal(graph.atClick(grant, locator, "q_000000000002", 2, now), undefined);
});
test("5: isolate unsafe mention fields without discarding the whole result", () => {
  const normal = { text: "Synthetic", date: "2026-02-10", network: "online" };
  const rows = graph.clientHits([
    normal,
    { ...normal, text: "synthetic m_demo 11111111-1111-1111-1111-111111111111", author: "private" },
    { ...normal, network: "m_private" },
  ]);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0], normal);
  assert.doesNotMatch(JSON.stringify(rows), /private|m_demo|11111111/);
});
test("6: decimal budgets round once and the target must match the separately pinned UAT host", async () => {
  const path = new URL("../../../../../scripts/eval/study-agent/run.mjs", import.meta.url);
  const { microUsd } = await import(path.href);
  for (const n of ["0.3", "1.1", "1.000001", "0.1000008"]) assert.equal(microUsd(n), Math.round(Number(n) * 1e6));
  const env = {
    RAILWAY_ENVIRONMENT: "uat",
    DATABASE_URL: "postgresql://db.uat.invalid/data",
    NOISIA_STUDY_EVAL_UAT_HOST: "db.uat.invalid",
  };
  assert.ok(runner.isEvalTarget(env));
  for (const diff of [
    { RAILWAY_ENVIRONMENT: "prod" },
    { NOISIA_STUDY_EVAL_UAT_HOST: "" },
    { DATABASE_URL: "postgres://db.uat.invalid@other.invalid/x" },
    { DATABASE_URL: env.DATABASE_URL + "?host=other.invalid" },
    { DATABASE_URL: "invalid" },
  ])
    assert.ok(!runner.isEvalTarget({ ...env, ...diff }));
});
test("16: an unavailable finish in after() does not cause a second settlement", async () => {
  let n = 0;
  await afterUnit(async () => {
    n++;
    throw Error("disconnected");
  });
  assert.equal(n, 1);
});
test("16: mount cannot upload before validating sandbox isolation", async () => {
  let uploaded = false;
  const spec = sessionSpec(
    managedSettings("estudio", {
      NOISIA_AGENT_ESTUDIO_ID: "synthetic",
      NOISIA_AGENT_ESTUDIO_VERSION: "2",
      NOISIA_AGENT_ENVIRONMENT_ID: "synthetic",
      NOISIA_AGENT_BUDGET_CENTS: "10",
    }),
  );
  for (const diff of [
    { allow_mcp_servers: true },
    { allow_package_managers: true },
    { allowed_hosts: ["external.invalid"] },
  ]) {
    const client = {
      beta: {
        sessions: {},
        environments: {
          retrieve: async () => ({
            config: {
              type: "cloud",
              networking: {
                type: "limited",
                allowed_hosts: [],
                allow_mcp_servers: false,
                allow_package_managers: false,
                ...diff,
              },
            },
          }),
        },
      },
    } as unknown as Anthropic;
    const api = managedTransport(client, spec, async () => {
      uploaded = true;
      return [];
    });
    await assert.rejects(api.create(), /environment_not_isolated/);
  }
  assert.equal(uploaded, false);
});

test("15: malformed renderer output becomes a textual tool error without a transport retry", async () => {
  let sent: unknown;
  const client = {
    beta: {
      sessions: {
        events: {
          async send(_id: string, request: unknown) {
            sent = request;
          },
        },
      },
    },
  } as unknown as Anthropic;
  const api = managedTransport(client, {} as Parameters<typeof managedTransport>[1]);
  await api.answer("test", "ref", { data: {}, images: ["broken"] }, "pagina__renderizar");
  assert.match(JSON.stringify(sent), /imagen_invalida/);
  assert.doesNotMatch(JSON.stringify(sent), /broken/);
});

test("P3.2.5: checks collect findings without requesting screenshots or image encoding", async () => {
  const { visualChecks } = await import("./render");
  const { freeze } = await import("./publish");
  const { page, stories } = freeze(runner.fixture(), runner.example);
  const seen: string[] = [];
  await visualChecks(page, stories, ["s01"], {
    async slides(_page, ids) {
      seen.push(...ids);
      return [];
    },
    async scenes(_page, _stories, ids) {
      seen.push(...ids);
      return [];
    },
  });
  assert.deepEqual(seen, ["s01", ...stories.stories.map((s) => s.id)]);
});
test("P3.2.6: losing a review lease during settlement returns an advisory", async () => {
  const findings = await review.reviewBatches(
    page,
    1,
    {
      async reserve(ticket) {
        return { ticket };
      },
      async settle() {
        throw Error("review_changed");
      },
      async dismiss() {},
      async open() {
        return [];
      },
    },
    1000000,
    async () => {
      throw Error("timeout");
    },
    async (_, ids) => ({ data: { ids, findings: [] }, images: ids.map(() => "synthetic") }),
  );
  assert.equal(findings.at(-1)?.regla, "revision_no_disponible");
});

test("P3.2.8: publishing reports the specific checks without raw identifiers or cost", async () => {
  const { requirePublishable } = await import("./publish");
  const d = runner.fixture();
  const f = {
    id: "dos_puntos_titulo" as const,
    grupo: "texto" as const,
    severidad: "bloquea" as const,
    lamina: "s01",
    detalle: "m_hidden USD 99",
    arreglo: "q_000000000001",
  };
  for (const locale of ["es-MX", "en-US"] as const) {
    assert.throws(
      () => requirePublishable([f, { ...f, id: "regla:private", grupo: "reglas" }], d.page.slides, locale),
      (e) => {
        const err = e as Error & { issues: string[] };
        assert.equal(err.message, "gates");
        assert.match(err.issues[0]!, locale === "es-MX" ? /Lámina 1.*dos puntos/i : /Slide 1.*colon/i);
        assert.equal(err.issues.length, 2);
        assert.doesNotMatch(JSON.stringify(err.issues), /s01|m_hidden|USD|99|q_|private|regla:/);
        return true;
      },
    );
  }
  requirePublishable([{ ...f, severidad: "aviso" }], d.page.slides, "es-MX");
});

test("P5: a remote idle only closes the exact previous message after end_turn",async()=>{
  const {digest}=await import("../agent-tools/contract");
  let status="running";
  let reason="end_turn";
  let start="previous";
  const api=managedTransport({beta:{sessions:{
    retrieve:async()=>({status}),
    events:{async *list(_id:string,{order}:{order:string}){
      assert.equal(order,"desc");
      yield {type:"session.status_idle",stop_reason:{type:reason}};
      yield {type:"user.message",id:start,content:[{type:"text",text:"original"}]};
    }},
  }}} as unknown as Anthropic,{} as Parameters<typeof managedTransport>[1]);
  const ended=()=>api.ended!("remote","previous",undefined);
  assert.equal(await ended(),false);
  status="idle";
  reason="requires_action";
  assert.equal(await ended(),false);
  reason="end_turn";
  assert.equal(await ended(),true);
  start="other";
  assert.equal(await ended(),false);
  assert.equal(await api.ended!("remote",undefined,digest("original")),true);
  assert.equal(await api.ended!("remote",undefined,digest("other")),false);
});

test("visual checks retry a stalled renderer once with a safe diagnostic",async t=>{
  const {visualChecks}=await import("./render");
  const logs:unknown[]=[],waits:number[]=[];
  t.mock.method(console,"warn",(...args:unknown[])=>logs.push(args));
  let tries=0;
  await visualChecks(page,undefined,["s01"],{
    async slides(){if(!tries++)throw Object.assign(Error("sensitive"),{name:"TimeoutError"});return []},
    async scenes(){return []},
  },async ms=>{waits.push(ms)});
  assert.equal(tries,2);
  assert.deepEqual(waits,[1000]);
  assert.match(JSON.stringify(logs),/study_render_timeout/);
  assert.doesNotMatch(JSON.stringify(logs),/sensitive/);
});

test("sealed page and story charts share a single translation context in Studio",async()=>{
  await import("../study-stories/render");
  const {pageMarkup}=await import("./render");
  for(const mode of ["print","read"] as const)
    assert.match(pageMarkup(page,["s03"],mode),/La facilidad abre la conversación/);
});
