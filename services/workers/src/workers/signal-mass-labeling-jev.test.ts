import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { createWorkspaceEngineStorageV1 } from "./signal-workspace-engine-storage";
import assert from "node:assert/strict";
import test from "node:test";
import {
  massLabelingJevIdentityV1,
  massLabelingJevIdentityV2,
  entityContextDigestV1,
  labelerDigestV1,
  type MassLabelingInputV1,
  type MassLabelingResultV1,
} from "@noisia/query-engine";
import type { LabelingRunV1, LabelingCallV1 } from "@noisia/db";
import { massLabelingPageGoesOnV1, processMassLabelingJevV1, signalMassLabelingJevJobV1 } from "./signal-mass-labeling-jev";
import { createTypesafeJevClientV1, type JevProviderV1, type JevRequestV1 } from "../providers/typesafe-jev";

type Store = Parameters<typeof processMassLabelingJevV1>[0]["store"];
function fixture(count: number, product = false) {
  const context = {
    entities: [
      {
        entity_id: "category",
        kind: "category" as const,
        name: "cerveja",
        aliases: [],
        disambiguation: null,
      },
    ],
  };
  const identity = product ? massLabelingJevIdentityV2({ category: "tea", candidate_language: "original",
    interests: [{ key: "travel", name: "Travel", definition: "Travel and tourism" }] }) : massLabelingJevIdentityV1();
  const run: LabelingRunV1 = {
    id: "run",
    workspace_id: "workspace",
    actor_user_id: "actor",
    kind: "mass_labeling",
    identity,
    labeler_digest: labelerDigestV1(identity),
    entity_context_digest: entityContextDigestV1(context),
    entity_context_version_no: 1,
    context,
    lease_token: "lease",
    cursor_root_id: null,
    cap_micro_usd: "1000000",
    processing_admission_id: "admission",
    status: "running",
    error_code: null,
  };
  const calls: LabelingCallV1<MassLabelingInputV1>[] = [],
    results: MassLabelingResultV1[] = [],
    events: string[] = [];
  let selected = false;
  const store: Store = {
    async claim() {
      return run.status === "completed" ? null : run;
    },
    async release() {},
    async renew() {},
    async fail() {
      run.status = "failed";
    },
    async refresh() {
      return { status: run.status, error_code: run.error_code ?? null };
    },
    async calls() {
      return calls.filter((call) => !call.results_applied);
    },
    async inputs() {
      if (selected) return [];
      selected = true;
      return Array.from({ length: count }, (_, index) => ({
        root_id: `root-${index}`,
        input_digest: `input-${index}`,
        text: `Conversa sobre cerveja ${index}`,
        title: null,
        platform: null,
        content_type: null,
        author: null,
        published_at: "2026-01-01T00:00:00Z",
        language: "pt",
        map_id: "map",
        map_digest: "digest",
        chunk_index: 1,
        candidates: [
          {
            topic_key: "consumo",
            name: "Consumo",
            definition: "Motivos de consumo",
            similarity: 0.9,
          },
        ],
      }));
    },
    async reserve(_run, proposals) {
      const page = proposals.map((proposal, index) => ({
        ...proposal,
        id: `call-${index}`,
        status: "reserved" as const,
        raw_body: null,
        results_applied: false,
        provider_batch_id: null,
        retry_depth: 0,
      }));
      calls.push(...page);
      return page;
    },
    async markSubmitting(_run, page) {
      page.forEach((call) => {
        call.status = "submitting";
      });
    },
    async markSubmitted() {},
    async recoverUnknownBatch() {},
    async releaseUnknown() {},
    async clearUnknownFailure() {},
    async markFailed(_run, page, unknown) {
      page.forEach((call) => {
        call.status = unknown ? "unknown" : "failed";
      });
    },
    async persistRaw(_run, call, raw) {
      events.push(`raw:${call.id}`);
      call.raw_body = raw;
    },
    async persistRawPage() {
      throw new Error("mass raw must persist per response");
    },
    async settle(_run, call) {
      call.status = "settled";
    },
    async settlePage(_run, page) {
      events.push("settle");
      page.forEach((row) => {
        assert.ok(row.call.raw_body);
        row.call.status = "settled";
      });
    },
    async apply(_run, page) {
      events.push("apply");
      page.forEach((row) => {
        results.push(...row.results);
        row.call.results_applied = true;
      });
    },
    async finish() {
      const status = calls.some((call) => call.status === "unknown")
        ? ("failed" as const)
        : ("completed" as const);
      run.status = status;
      return status;
    },
  };
  let transports = 0;
  const response = (request: JevRequestV1) => ({
    body: JSON.stringify({
      model: request.model,
      usage: { input_tokens: 100, output_tokens: 0 },
      answers: Object.fromEntries(
        Object.entries(request.questions).map(([key, question]) => [
          key,
          question.type === "noul"
            ? { type: "noul", noul: 0.8 }
            : {
                type: "choice",
                choice: Object.keys(question.criteria)[0]!,
                confidence: 0.8,
                probabilities: Object.fromEntries(
                  Object.keys(question.criteria).map((choice, index, all) => [
                    choice,
                    index === 0 ? 0.8 : 0.2 / (all.length - 1),
                  ]),
                ),
              },
        ]),
      ),
    }),
    http_status: 200,
    latency_ms: 1,
  });
  const provider: JevProviderV1 = {
    async evaluate(request) {
      transports++;
      return response(request);
    },
  };
  return {
    run,
    calls,
    results,
    events,
    store,
    provider,
    response,
    transports: () => transports,
  };
}

test("mass classifier preserves probabilities and replays stored responses without a new send", async () => {
  const f = fixture(2);
  assert.equal(
    (
      await processMassLabelingJevV1({
        run_id: f.run.id,
        store: f.store,
        provider: f.provider,
      })
    ).status,
    "completed",
  );
  assert.equal(f.transports(), 2);
  assert.equal(f.results.length, 2);
  assert.deepEqual(f.results[0]?.probabilities?.topic_0, {
    type: "noul",
    noul: 0.8,
  });
  assert.ok(f.events.indexOf("apply") > f.events.indexOf("settle"));
  f.calls.forEach((call) => {
    call.results_applied = false;
  });
  f.run.status = "running";
  await processMassLabelingJevV1({
    run_id: f.run.id,
    store: f.store,
    provider: f.provider,
  });
  assert.equal(f.transports(), 2);
  assert.equal(f.results.length, 4);
});

test(
  "a completed response is durable while another request is still outstanding",
  { timeout: 10000 },
  async () => {
    const f = fixture(2);
    let releaseSecond!: () => void, firstStored!: () => void;
    const second = new Promise<void>((resolve) => {
      releaseSecond = resolve;
    });
    const stored = new Promise<void>((resolve) => {
      firstStored = resolve;
    });
    const persist = f.store.persistRaw;
    f.store.persistRaw = async (run, call, raw) => {
      await persist(run, call, raw);
      if (call.id === "call-0") firstStored();
    };
    let index = 0;
    const provider: JevProviderV1 = {
      async evaluate(request) {
        if (index++ === 1) await second;
        return f.response(request);
      },
    };
    const running = processMassLabelingJevV1({
      run_id: f.run.id,
      store: f.store,
      provider,
    });
    await stored;
    assert.ok(f.calls[0]?.raw_body);
    assert.equal(f.calls[1]?.raw_body, null);
    assert.equal(f.results.length, 0);
    releaseSecond();
    await running;
    assert.equal(f.results.length, 2);
  },
);

test("raw-only recovery never selects or reserves a new mention", async () => {
  const f = fixture(1);
  let inputs = 0,
    reservations = 0;
  f.store.inputs = async () => {
    inputs++;
    throw new Error("must_not_select");
  };
  f.store.reserve = async () => {
    reservations++;
    throw new Error("must_not_reserve");
  };
  const result = await processMassLabelingJevV1({
    run_id: f.run.id,
    store: f.store,
    provider: {
      evaluate: async () => {
        throw new Error("must_not_send");
      },
    },
    recovery_only: true,
  });
  assert.equal(result.status, "recovery_unavailable");
  assert.equal(inputs, 0);
  assert.equal(reservations, 0);
  assert.equal(f.transports(), 0);
});

test("product worker sends one durable request per root including interests and replays without spending", async () => {
  const f = fixture(2, true);
  await processMassLabelingJevV1({ run_id: f.run.id, store: f.store, provider: f.provider });
  assert.equal(f.calls.length, 2);
  assert.equal(f.transports(), 2);
  for (const call of f.calls) {
    assert.equal(call.inputs.length, 1);
    assert.deepEqual(Object.keys((call.request as JevRequestV1).questions), ["promotion", "voice", "trigger_barrier", "topic_0", "interest_travel"]);
    assert.match(JSON.stringify((call.request as JevRequestV1).questions.trigger_barrier), /consume or buy tea/u);
  }
  assert.deepEqual(f.results[0]?.probabilities?.interest_travel, { type: "noul", noul: .8 });
  f.calls.forEach(call => { call.results_applied = false; }); f.run.status = "running";
  await processMassLabelingJevV1({ run_id: f.run.id, store: f.store, provider: f.provider });
  assert.equal(f.transports(), 2);
});

for (const denial of ["none", "kill_switch", "provider", "workspace"] as const) test(`the actual mass-labeling job preserves all gates with injected runtime dependencies (${denial})`, async () => {
  const f = fixture(1, true);
  const priorMass = process.env.NOISIA_MASS_LABELING_ENABLED, priorJev = process.env.NOISIA_JEV_PROVIDER_ENABLED;
  process.env.NOISIA_MASS_LABELING_ENABLED = denial === "kill_switch" ? "false" : "true";
  process.env.NOISIA_JEV_PROVIDER_ENABLED = "true";
  let preflights = 0,blocked=0;
  const query = async (sql: string, params?: unknown[]) => {
    if (sql.startsWith("UPDATE signal_labeling_runs r SET status='failed'")){
      assert.deepEqual(params,[f.run.id,"jev_http_401"]);
      blocked++;
      return {rows:[]};
    }
    if (sql.startsWith("SELECT run.workspace_id,labeler.identity")) { assert.deepEqual(params, [f.run.id]); return { rows: [{ workspace_id: f.run.workspace_id, request_version: "mass-labeling-jev-v2" }] }; }
    if (sql.includes("FROM signal_workspace_features")) { assert.deepEqual(params, [f.run.workspace_id, "mass_labeling"]); return { rows: [{ enabled: denial !== "workspace" }] }; }
    if (sql.startsWith("SELECT run.workspace_id,run.actor_user_id")) return { rows: [] };
    throw new Error("unexpected_job_database_query");
  };
  const database = { query, async connect() { return { query, release() {} }; } } as unknown as NonNullable<Parameters<typeof signalMassLabelingJevJobV1>[1]>["database"];
  const fetchImpl: typeof fetch = async (input, init) => {
    preflights++;
    assert.equal(input, "https://api.typesafe.ai/v1/models"); assert.equal(init?.method, "GET");
    assert.deepEqual(init?.headers, { Authorization: "Bearer synthetic-not-a-secret" });
    return new Response("{}", { status: denial === "provider" ? 401 : 200 });
  };
  const invoke = () => signalMassLabelingJevJobV1({ data: { run_id: f.run.id } }, {
    database, store: f.store, provider: f.provider, provider_preflight: { api_key: "synthetic-not-a-secret", fetch_impl: fetchImpl },
  });
  try {
    if (denial === "none") { assert.equal((await invoke()).status, "completed"); assert.equal(f.transports(), 1); }
    else { await assert.rejects(invoke(), new RegExp(denial === "kill_switch" ? "provider_disabled" : denial === "provider" ? "provider_unavailable" : "not_enabled")); assert.equal(f.transports(), 0); }
    assert.equal(blocked,denial==="provider"?1:0);
    assert.equal(preflights, denial === "kill_switch" ? 0 : 1);
  } finally {
    if (priorMass === undefined) delete process.env.NOISIA_MASS_LABELING_ENABLED; else process.env.NOISIA_MASS_LABELING_ENABLED = priorMass;
    if (priorJev === undefined) delete process.env.NOISIA_JEV_PROVIDER_ENABLED; else process.env.NOISIA_JEV_PROVIDER_ENABLED = priorJev;
  }
});

for (const limit of [2, 24] as const) test(`product keeps at most ${Math.min(limit, 8)} responses in flight through slow receipt persistence`, async () => {
  const f = fixture(200, true);
  const persist = f.store.persistRaw;
  let active = 0, peak = 0;
  const client = createTypesafeJevClientV1({ enabled: true, api_key: "synthetic-not-a-secret", concurrency: limit,
    fetch: async (_input, init) => new Response((await f.provider.evaluate(JSON.parse(String(init?.body)))).body, { status: 200 }) });
  const provider: JevProviderV1 = { ...client, async evaluate(request, options) {
    active++; peak = Math.max(peak, active);
    return client.evaluate(request, options);
  } };
  f.store.persistRaw = async (run, call, raw) => {
    try { await delay(3); await persist(run, call, raw); }
    finally { active--; }
  };
  const result = await processMassLabelingJevV1({ run_id: f.run.id, store: f.store, provider });
  assert.equal(result.status, "completed");
  assert.equal(peak, Math.min(limit, 8));
  assert.equal(active, 0);
  assert.equal(f.transports(), 200);
  assert.equal(f.calls.length, 200);
  assert.equal(new Set(f.calls.map(call => call.inputs[0]!.root_id)).size, 200);
  assert.ok(f.calls.every(call => call.status === "settled" && call.results_applied));
  await processMassLabelingJevV1({ run_id: f.run.id, store: f.store, provider });
  assert.equal(f.transports(), 200);
});

test("legacy mass transport retains its existing page concurrency", async () => {
  const f = fixture(200), persist = f.store.persistRaw;
  let active = 0, peak = 0;
  const provider: JevProviderV1 = { async evaluate(request) {
    active++; peak = Math.max(peak, active); return f.provider.evaluate(request);
  } };
  f.store.persistRaw = async (run, call, raw) => {
    try { await delay(3); await persist(run, call, raw); } finally { active--; }
  };
  assert.equal((await processMassLabelingJevV1({ run_id: f.run.id, store: f.store, provider })).status, "completed");
  assert.equal(peak, 200); assert.equal(f.transports(), 200); assert.equal(active, 0);
});

for (const exhausted of [false, true]) test(`200 native requests retain their slots through private Storage readback (${exhausted ? "exhausted throttle" : "transient throttle"})`, { timeout: 15000 }, async () => {
  const f = fixture(200, true), directory = await mkdtemp(join(tmpdir(), "noisia-receipt-pressure-"));
  f.run.workspace_id = "00000000-0000-4000-8000-000000000001";
  f.run.id = "00000000-0000-4000-8000-000000000002";
  const objects = new Map<string, Uint8Array>();
  const persist = f.store.persistRaw;
  let active = 0, peak = 0, throttles = 0, verified = 0;
  const storage = createWorkspaceEngineStorageV1({ url: "https://example.supabase.co", service_role_key: "synthetic-not-a-secret",
    fetch: async (input, init) => {
      const url = String(input);
      if (url.includes("/bucket/")) return Response.json({ id: "corpus-files", public: false });
      const key = url.split("/corpus-files/")[1]!;
      if (init?.method === "POST") {
        objects.set(key, Uint8Array.from(init.body as Uint8Array)); return Response.json({ Key: key });
      }
      await delay(2);
      if (key.includes("response-call-0.json.") && key.endsWith(".parts.json") && (exhausted || throttles === 0)) {
        throttles++; return new Response("", { status: 429, headers: { "retry-after": "0" } });
      }
      const body = objects.get(key);
      if (!body) return new Response("", { status: 404 });
      if (key.endsWith(".parts.json")) verified++;
      return new Response(new Uint8Array(body));
    } });
  const provider: JevProviderV1 = { ...f.provider, max_concurrency: 24, async evaluate(request) {
    active++; peak = Math.max(peak, active); return f.provider.evaluate(request);
  } };
  f.store.persistRaw = async (run, call, raw) => {
    try {
      const file = join(directory, `response-${call.id}.json`);
      await writeFile(file, raw, { mode: 0o600 });
      await storage.put({ workspace_id: run.workspace_id, execution_id: run.id, file,
        sha256: `sha256:${createHash("sha256").update(raw).digest("hex")}`, size_bytes: Buffer.byteLength(raw), media_type: "application/json" });
      await persist(run, call, raw);
    } finally { active--; }
  };
  try {
    const result = await processMassLabelingJevV1({ run_id: f.run.id, store: f.store, provider });
    assert.equal(peak, 8); assert.equal(active, 0);
    assert.equal(result.status, exhausted ? "failed" : "completed");
    assert.equal(f.transports(), 200); assert.equal(f.calls.length, 200);
    assert.equal(verified, exhausted ? 199 : 200); assert.equal(throttles, exhausted ? 4 : 1);
    assert.equal(f.calls.filter(call => call.status === "unknown").length, exhausted ? 1 : 0);
    assert.equal(f.calls.filter(call => call.status === "settled").length, exhausted ? 199 : 200);
    assert.equal(objects.size, 400, "every paid body and its immutable manifest survives the final readback throttle");
    await processMassLabelingJevV1({ run_id: f.run.id, store: f.store, provider });
    assert.equal(f.transports(), 200, "a stopped or finished page never resends a paid root");
    console.log(`# product receipt pressure ${JSON.stringify({ roots: 200, provider_limit: 24, peak_through_readback: peak, verified, throttles, unresolved: exhausted ? 1 : 0, external_provider_calls: 0 })}`);
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test("product lease loss keeps in-flight receipts and cancels unsent roots under the end-to-end limit", async () => {
  const f = fixture(200, true), persist = f.store.persistRaw;
  let httpSends = 0;
  const provider = createTypesafeJevClientV1({ enabled: true, api_key: "synthetic-not-a-secret", concurrency: 24,
    fetch: async (_input, init) => { httpSends++; return new Response(f.response(JSON.parse(String(init?.body))).body, { status: 200 }); } });
  f.store.renew = async () => { throw new Error("labeling_lease_lost"); };
  f.store.persistRaw = async (run, call, raw) => { await delay(20); await persist(run, call, raw); };
  await assert.rejects(processMassLabelingJevV1({ run_id: f.run.id, store: f.store, provider, lease_renewal_ms: 5 }), /labeling_lease_lost/);
  assert.equal(httpSends, 8);
  assert.equal(f.calls.filter(call => call.raw_body !== null).length, 8);
  assert.equal(f.calls.filter(call => call.status === "failed").length, 192);
  assert.equal(f.results.length, 0);
  assert.ok(!f.events.includes("settle"));
  await processMassLabelingJevV1({ run_id: f.run.id, store: f.store, provider, recovery_only: true });
  assert.equal(httpSends, 8);
  assert.equal(f.results.length, 8);
});

test("pages follow one another only while the run is running and the page did work", () => {
  assert.equal(massLabelingPageGoesOnV1({ status: "running", roots: 200 }), true);
  assert.equal(massLabelingPageGoesOnV1({ status: "running", roots: 0 }), false, "a page with nothing to send waits for the next turn");
  for (const status of ["completed", "failed", "not_claimed", "outcome_unknown", "recovery_unavailable"]) assert.equal(massLabelingPageGoesOnV1({ status, roots: 200 }), false);
  assert.equal(massLabelingPageGoesOnV1({ status: "running" }), false);
});

import { createMassPacedProviderV1 } from "../providers/typesafe-jev";
import { createLocalJevRateLimiterV1 } from "../providers/jev-paced-client";
import { createJevPageStorageV1 } from "./signal-labeling-receipt-storage";

test("JEV page recovers its journal without a second send or a second object",async()=>{
  const f=fixture(1000,true);
  const limiter=createLocalJevRateLimiterV1({requests_per_second:10000,input_tokens_per_second:10000000});
  let sends=0,active=0,peak=0,uploads=0;
  const provider=createMassPacedProviderV1("synthetic",limiter,65536,async(_,init)=>{
    sends++;peak=Math.max(peak,++active);
    await delay(4);active--;
    return new Response(f.response(JSON.parse(String(init?.body))).body);
  });
  f.store.markSubmitting=async()=>{};
  const journal=new Map<string,string>();
  f.store.dispatch=async(_,ids)=>{
    for(const id of ids){
      const call=f.calls.find(c=>c.id===id)!;
      assert.equal(call.status,"reserved");
      call.status="submitting";
    }
  };
  f.store.checkpoint=async(_,rows)=>{
    for(const row of rows){
      assert.equal(row.attempts,1);assert.equal(row.throttled,0);
      journal.set(row.id,row.raw!);
      Object.assign(f.calls.find(c=>c.id===row.id)!,{jev_checkpoint:row.raw});
    }
  };
  f.store.persistRawPage=async()=>{throw Error("storage_offline");};
  const processPage=()=>processMassLabelingJevV1({run_id:f.run.id,store:f.store,provider});
  await assert.rejects(processPage(),/storage_offline/u);
  assert.equal(journal.size,1000);assert.equal(peak,64);
  f.store.persistRawPage=async(_,rows)=>{
    uploads++;
    for(const {call,raw} of rows){assert.equal(raw,journal.get(call.id));call.raw_body=raw;}
  };
  assert.equal((await processPage()).status,"completed");
  assert.equal(sends,1000);assert.equal(uploads,1);assert.equal(f.results.length,1000);
});

test("a lost response remains unknown and is never sent twice",async()=>{
  const f=fixture(1,true);
  let sends=0;
  const provider=createMassPacedProviderV1("synthetic",createLocalJevRateLimiterV1({
    requests_per_second:72,input_tokens_per_second:90000}),65536,async()=>{sends++;throw Error("connection_lost");});
  f.store.dispatch=async()=>{};
  f.store.checkpoint=async(_,rows)=>{assert.equal(rows[0]?.raw,null);assert.equal(rows[0]?.attempts,1);};
  const page=()=>processMassLabelingJevV1({run_id:f.run.id,store:f.store,provider});
  assert.equal((await page()).unresolved_billing_requests,1);
  assert.equal(f.calls[0]?.status,"unknown");
  await page();
  assert.equal(sends,1);
});

test("compressed receipt readback validates the page digest, tenant, run and call",async()=>{
  let bytes:Uint8Array=new Uint8Array(),writes=0;
  const storage=createJevPageStorageV1({SUPABASE_URL:"https://synthetic.invalid",SUPABASE_SERVICE_ROLE_KEY:"synthetic"},async(_,init)=>{
    if(init?.method==="POST"){bytes=init.body as Uint8Array;writes++;return new Response();}
    return new Response(new Uint8Array(bytes));
  });
  const key=await storage.put("workspace","run",[{id:"a",raw:"one"},{id:"b",raw:"two"}]);
  assert.equal(writes,1);assert.equal(bytes[0],31);
  const sha="sha256:"+createHash("sha256").update("two").digest("hex");
  assert.equal(await storage.get(key,"workspace","run","b",sha,3),"two");
  await assert.rejects(storage.get(key,"workspace","run","b","sha256:"+"a".repeat(64),3),/receipt_invalid/);
  await assert.rejects(storage.get(key,"workspace","run","b",sha,4),/receipt_invalid/);
  await assert.rejects(storage.get(key,"other","run","b",sha,3),/receipt_invalid/);
  await assert.rejects(storage.get(key,"workspace","other","b",sha,3),/receipt_invalid/);
  await assert.rejects(storage.get(key,"workspace","run","c",sha,3),/receipt_invalid/);
  await assert.rejects(storage.get(key.replace(/[a-f0-9]{64}/u,"0".repeat(64)),"workspace","run","b",sha,3),/receipt_invalid/);
});

test("a throttled request takes a second slot and records both counters",async()=>{
  const f=fixture(1,true);
  let sent=0,paused=0,slots=0;
  const provider=createMassPacedProviderV1("synthetic",{
    async acquire(tokens){return {id:String(++slots),estimated_input_tokens:tokens};},
    async throttle(ms){paused=ms;},async observe(){},
  },65536,async(_,init)=>++sent===1?new Response(null,{status:429}):
    new Response(f.response(JSON.parse(String(init?.body))).body));
  const [input]=await f.store.inputs(f.run);
  const {buildMassLabelingJevRequestV2,massLabelingConfigurationV2}=await import("@noisia/query-engine");
  const request=buildMassLabelingJevRequestV2(input!,f.run.context,massLabelingConfigurationV2(f.run.identity.params));
  const raw=await provider.evaluate(request);
  assert.equal(slots,2);assert.ok(paused>=1000);
  assert.equal(raw.attempts,1);assert.equal(raw.throttled,1);
});

function fastFixture(count:number){
  const f=fixture(count,true);
  f.store.markSubmitting=async()=>{};
  f.store.dispatch=async(_,ids)=>{for(const call of f.calls)if(ids.includes(call.id))call.status="submitting";};
  f.store.checkpoint=async(_,entries)=>{
    for(const entry of entries){
      const call=f.calls.find(v=>v.id===entry.id)!;
      if(entry.rejected)call.status="reserved";
      else Object.assign(call,{jev_checkpoint:entry.raw});
    }
  };
  f.store.persistRawPage=async(_,rows)=>{for(const row of rows)row.call.raw_body=row.raw;};
  f.store.finish=async()=>f.calls.some(c=>!c.results_applied)?"running":"completed";
  return f;
}
for(const code of [429,529,503])test("explicit rejection defers the same reservation "+code,async()=>{
  const f=fastFixture(1);
  const waits:number[]=[];
  let rejected=true;
  const provider=createMassPacedProviderV1("synthetic",{
    async acquire(tokens){return {id:"test",estimated_input_tokens:tokens};},
    async throttle(ms){waits.push(ms);},async observe(){},
  },65536,async(_,init)=>rejected?Response.json({processed:false},{status:code}):
    new Response(f.response(JSON.parse(String(init?.body))).body));
  const page=()=>processMassLabelingJevV1({run_id:f.run.id,store:f.store,provider});
  assert.equal((await page()).roots,0);
  assert.equal(f.calls[0]!.status,"reserved");
  assert.equal(f.results.length,0);
  if(code!==503){
    await page();
    assert.deepEqual(waits.slice(0,6),[1000,2000,4000,8000,16000,30000]);
  }
  rejected=false;
  assert.equal((await page()).status,"completed");
  assert.equal(f.calls.length,1);
  assert.equal(f.results.length,1);
});
for(const code of [401,402,403])test("a provider refusal preserves the cause and the unsent balance "+code,async()=>{
  const f=fastFixture(1);
  let refused="",sent=0;
  f.store.fail=async(_,cause)=>{refused=cause;};
  const provider=createMassPacedProviderV1("synthetic",createLocalJevRateLimiterV1({
    requests_per_second:72,input_tokens_per_second:90000}),65536,async()=>{
      sent++;
      return Response.json({processed:false},{status:code});
    });
  await processMassLabelingJevV1({run_id:f.run.id,store:f.store,provider});
  assert.equal(refused,`jev_http_${code}`);
  assert.equal(sent,1);
  assert.equal(f.calls[0]!.status,"reserved");
  assert.equal(f.results.length,0);
});
test("an ambiguous 503 never reopens a reservation",async()=>{
  const f=fastFixture(1);
  const provider=createMassPacedProviderV1("synthetic",createLocalJevRateLimiterV1({
    requests_per_second:72,input_tokens_per_second:90000}),65536,async()=>new Response("",{status:503}));
  await processMassLabelingJevV1({run_id:f.run.id,store:f.store,provider});
  assert.equal(f.calls[0]!.status,"unknown");
});
test("a policy pause fences the next 64 sends and retains all in-flight receipts",async()=>{
  const f=fastFixture(140);let reads=0,sent=0,writes=0;
  f.store.markSubmitting=async()=>{if(++reads>1)throw Error("policy_paused");};
  const checkpoint=f.store.checkpoint!;
  f.store.checkpoint=async(run,rows)=>{if(!writes++)throw Error("db_retry");await checkpoint(run,rows);};
  await assert.rejects(processMassLabelingJevV1({run_id:f.run.id,store:f.store,provider:{
    async evaluate(request,options){await options!.beforeSend!();sent++;await delay(3);return f.response(request);}
  }}),/policy_paused/);
  assert.equal(sent,64);
  assert.equal(f.calls.filter(c=>c.raw_body).length,64);
  assert.equal(f.calls.filter(c=>c.status==="reserved").length,76);
});
test("a rejected limiter initialization is not cached",async()=>{
  const {cachedJevProviderV1}=await import("./signal-mass-labeling-jev");
  let tries=0;
  const cached=cachedJevProviderV1(async()=>{
    if(++tries===1)throw Error("unavailable");
    return {async evaluate(){throw Error("unused");}};
  });
  await assert.rejects(cached(),/unavailable/);
  assert.equal(await cached(),await cached());assert.equal(tries,2);
});

test("shutdown drains all 64 in-flight calls and leaves unsent reservations resumable",async()=>{
  const f=fastFixture(140),stop=new AbortController();
  let sent=0;
  const page=()=>processMassLabelingJevV1({run_id:f.run.id,store:f.store,drain:sent===0?stop.signal:undefined,provider:{
    async evaluate(request,options){
      await options!.beforeSend!();
      if(++sent===64)stop.abort("SIGTERM");
      await delay(5);
      assert.equal(options!.signal?.aborted,false);
      return f.response(request);
    }
  }});
  await page();
  assert.equal(sent,64);
  assert.equal(f.calls.filter(c=>c.status==="reserved").length,76);
  assert.equal(f.calls.filter(c=>c.results_applied).length,64);
  await page();
  assert.equal(sent,140);
  assert.equal(f.calls.filter(c=>c.results_applied).length,140);
});

for(const phase of ["limiter","policy","dispatch"])test("shutdown while waiting on "+phase+" keeps a resumable reservation",async()=>{
  const f=fastFixture(1),stop=new AbortController();
  if(phase==="policy")f.store.markSubmitting=async()=>stop.abort();
  const dispatch=f.store.dispatch!;
  if(phase==="dispatch")f.store.dispatch=async(run,ids)=>{await dispatch(run,ids);stop.abort();};
  let sent=0;
  await processMassLabelingJevV1({run_id:f.run.id,store:f.store,drain:stop.signal,provider:{
    async evaluate(request,options){
      if(phase==="limiter")stop.abort();
      await options!.beforeSend!();
      sent++;
      return f.response(request);
    }
  }});
  assert.equal(stop.signal.aborted,true);
  assert.equal(sent,0);
  assert.equal(f.calls[0]!.status,"reserved");
});
