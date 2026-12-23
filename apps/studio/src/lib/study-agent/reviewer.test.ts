import assert from "node:assert/strict";
import test from "node:test";
import { syntheticResolvedPage } from "../study-spec/fixtures";
import { blocking, reviewBatches } from "./reviewer";

type Store = Parameters<typeof reviewBatches>[2];
const page = (count: number) => ({
  ...syntheticResolvedPage,
  slides: Array.from({ length: count }, (_, i) => ({
    ...syntheticResolvedPage.slides[0]!,
    id: "s" + String(i + 1).padStart(2, "0"),
  })),
});
const issue = (lamina: string) => ({
  lamina, severidad: "alto", regla: "base", detalle: "Falta la base", arreglo: "Añade la base",
});
const reply = (text: string) => ({ text, input: 10, output: 10 });
const paint: NonNullable<Parameters<typeof reviewBatches>[5]> = async (_, ids) => ({
  data: { ids, findings: [] }, images: ids.map(() => "cG5n"),
});
function ledger() {
  const receipts: { batch: number; actual: number | null; findings: unknown }[] = [];
  const store: Store = {
    async reserve(ticket) { return { ticket }; },
    async settle(ticket, actual, findings) { receipts.push({ batch: ticket.batch, actual, findings }); },
    async open() { return []; },
    async dismiss() {},
  };
  return { receipts, store };
}

test("the SDK sends a closed structured Sonnet schema and accounts for a truncated response", async (t) => {
  const { store, receipts } = ledger();
  const requests: string[] = [];
  const oldKey = process.env.ANTHROPIC_API_KEY;
  process.env.ANTHROPIC_API_KEY = "synthetic";
  t.after(() => {
    if (oldKey === undefined) delete process.env.ANTHROPIC_API_KEY;
    else process.env.ANTHROPIC_API_KEY = oldKey;
  });
  t.mock.method(globalThis, "fetch", async (_url: unknown, init: RequestInit) => {
    requests.push(String(init.body));
    return Response.json({
      content: [{ type: "text", text: '{"issues":[]}' }],
      stop_reason: requests.length === 1 ? "max_tokens" : "end_turn",
      usage: { input_tokens: 10, output_tokens: 10 },
    });
  });
  await reviewBatches(page(5), 1, store, 1_000_000, undefined, paint);
  const request = JSON.parse(requests[0]!);
  assert.equal(request.model, "claude-sonnet-4-6");
  assert.equal(request.output_config?.format.type, "json_schema");
  const schema = request.output_config.format.schema;
  assert.deepEqual(schema.required, ["issues"]);
  assert.equal(schema.additionalProperties, false);
  const list = schema.properties.issues;
  assert.equal(list.type, "array");
  assert.equal(list.items.additionalProperties, false);
  assert.deepEqual(list.items.required.sort(), ["arreglo", "detalle", "lamina", "regla", "severidad"]);
  assert.deepEqual(list.items.properties.severidad.enum, ["alto", "medio", "bajo"]);
  assert.equal(requests.length, 2);
  assert.deepEqual(receipts, [
    { batch: 0, actual: 180, findings: { failure: "review_stop" } },
    { batch: 1, actual: 180, findings: [] },
  ]);
});

test("28 slides: an unreadable first batch still allows the last batch to block publication", async () => {
  const { store, receipts } = ledger();
  const seen: string[] = [];
  const doc = page(28);
  const results = await reviewBatches(doc, 32, store, 1_000_000, async ({ body }) => {
    const ids = JSON.parse(body).slides.map((slide: { id: string }) => slide.id);
    seen.push(...ids);
    if (ids[0] === "s01") return reply("private malformed reply");
    return reply(JSON.stringify({ issues: ids.includes("s28") ? [issue("s28")] : [] }));
  }, paint);
  assert.deepEqual(seen, doc.slides.map(s => s.id));
  assert.deepEqual(receipts.map(r => r.batch), [0, 1, 2, 3, 4, 5, 6]);
  assert.equal(receipts.every(r => r.actual === 180), true);
  assert.deepEqual(receipts[0]?.findings, { failure: "review_parse" });
  assert.deepEqual(results.map(r => [r.lamina, r.regla]), [["s01", "revision_no_disponible"], ["s28", "base"]]);
  assert.ok(blocking(results));
  assert.doesNotMatch(JSON.stringify([receipts, results]), /private/);
});

test("JSON fences and extra fields preserve validated findings but never persist surplus text", async () => {
  const { store, receipts } = ledger();
  const results = await reviewBatches(page(8), 1, store, 1_000_000, async () => {
    if (!receipts.length) return reply("\x60\x60\x60json\n" + JSON.stringify([issue("s02")]) + "\n\x60\x60\x60");
    return reply(JSON.stringify({ issues: [{ ...issue("s08"), note: "private" }], raw: "private" }));
  }, paint);
  assert.deepEqual(results, [issue("s02"), issue("s08")]);
  assert.deepEqual(receipts.map(r => r.findings), [[issue("s02")], [issue("s08")]]);
});

for (const [reason, code, invalid, actual] of [
  ["malformed JSON", "review_parse", () => reply("private"), 180],
  ["missing fields", "review_schema", () => reply('{"issues":[{"detalle":"private"}]}'), 180],
  ["unsafe detail", "review_schema", () => reply(JSON.stringify([{ ...issue("s05"), detalle: "q_0123456789ab" }])), 180],
  ["wrong slide", "review_ids", () => reply(JSON.stringify([issue("s01")])), 180],
  ["refusal", "review_stop", () => ({ ...reply("private"), stopReason: "refusal" }), 180],
  ["connection failure", "review_transport", () => { throw Error("private"); }, null],
  ["request refused before processing", "review_transport", () => { throw Object.assign(Error("private"), { status: 400 }); }, 0],
] as const) {
  test(code + " isolates the middle batch and preserves both neighbors · " + reason, async () => {
    const { store, receipts } = ledger();
    const result = await reviewBatches(page(9), 1, store, 1_000_000, async () => {
      if (receipts.length === 1) return invalid();
      return reply(JSON.stringify([issue(receipts.length ? "s09" : "s01")]));
    }, paint);
    assert.deepEqual(receipts[1], { batch: 1, actual, findings: { failure: code } });
    assert.deepEqual(result.map(r => r.lamina), ["s01", "s05", "s09"]);
    assert.equal(result[1]?.regla, "revision_no_disponible");
    assert.doesNotMatch(JSON.stringify([receipts, result]), /private|q_0123456789ab/);
  });
}

test("unknown charge, invalid cache and lost settlement stay local to their batches", async () => {
  const { store, receipts } = ledger();
  store.reserve = async ticket => {
    if (ticket.batch === 0) throw Error("review_unknown");
    if (ticket.batch === 1) return { findings: [issue("s01")], dismissed_by: null };
    if (ticket.batch === 2) return { findings: [issue("s09")], dismissed_by: "operator" };
    return { ticket };
  };
  const settle = store.settle;
  store.settle = async (...args) => {
    if (args[0].batch === 3) throw Error("review_changed");
    return settle(...args);
  };
  let sent = 0;
  const result = await reviewBatches(page(17), 1, store, 1_000_000, async () => {
    sent++;
    return reply(JSON.stringify([issue(sent === 1 ? "s13" : "s17")]));
  }, paint);
  assert.equal(sent, 2);
  assert.deepEqual(receipts.map(r => r.batch), [4]);
  assert.deepEqual(result.map(r => r.lamina), ["s01", "s05", "s13", "s17"]);
  assert.deepEqual(result.filter(r => r.severidad === "alto"), [issue("s17")]);
});

for (const code of ["review_cap", "acceso_denegado", "revision_cambio"]) {
  test(code + " still propagates after a malformed batch", async () => {
    const { store } = ledger();
    store.reserve = async ticket => {
      if (ticket.batch) throw Error(code);
      return { ticket };
    };
    await assert.rejects(reviewBatches(page(8), 1, store, 1_000_000, async () => reply("bad"), paint), { message: code });
  });
}

test("a correction sends only changed slides and carries forward unresolved findings in the receipt",async()=>{
  const {store,receipts}=ledger();
  const before=page(8),after=structuredClone(before);
  after.slides[1]!.title="Nueva lectura";
  const sent:string[][]=[];
  const previous={page:before,issues:[{...issue("s01"),severidad:"alto" as const},{...issue("s02"),severidad:"medio" as const}]};
  const result=await reviewBatches(after,2,store,1000000,async({body})=>{
    sent.push(JSON.parse(body).slides.map((s:{id:string})=>s.id));
    return reply("[]");
  },paint,{previous});
  assert.deepEqual(sent,[["s02"]]);
  assert.deepEqual(result,[issue("s01")]);
  assert.deepEqual(receipts[0]?.findings,result);
});
test("a raster timeout and a rate limit back off without exposing request data",async t=>{
  const {store,receipts}=ledger(), logs:unknown[]=[], waits:number[]=[];
  t.mock.method(console,"warn",(...args:unknown[])=>logs.push(args));
  let frames=0, calls=0;
  const result=await reviewBatches(page(1),1,store,1000000,async()=>{
    if(!calls++) throw Object.assign(Error("sensitive"),{status:429});
    return reply("[]");
  },async (...args)=>{
    if(!frames++)throw Error("study_render_timeout");
    return paint(...args);
  },{sleep:async ms=>{waits.push(ms)}});
  assert.deepEqual(result,[]);
  assert.deepEqual(receipts.map(r=>r.actual),[0,180]);
  assert.deepEqual(waits,[1000,5000]);
  assert.match(JSON.stringify(logs),/study_render_timeout/);
  assert.match(JSON.stringify(logs),/429/);
  assert.doesNotMatch(JSON.stringify(logs),/sensitive|s01/);
});

test("a successful correction cannot clear the pending review of unchanged slides", async () => {
  for (const edited of [0, 1]) {
    const { store, receipts } = ledger();
    const before = page(4);
    const issues = await reviewBatches(before, 1, store, 1_000_000, async () => reply("bad"), paint);
    const after = structuredClone(before);
    after.slides[edited]!.title = "Nueva lectura";
    const result = await reviewBatches(after, 2, store, 1_000_000, async ({ body }) => {
      assert.deepEqual(JSON.parse(body).slides.map((s: { id: string }) => s.id), [after.slides[edited]!.id]);
      return reply("[]");
    }, paint, { previous: { page: before, issues } });
    const pending = before.slides.filter((_, i) => i !== edited).map(s => s.id);
    assert.equal(result.length, 1);
    assert.equal(result[0]?.regla, "revision_no_disponible");
    assert.equal(result[0]?.lamina, pending[0]);
    assert.equal(result[0]?.detalle, "Revisión independiente pendiente para " + pending.join(", ") + ".");
    assert.deepEqual(receipts[1]?.findings, result);
  }
});
