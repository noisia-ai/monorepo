import test from "node:test";
import { spawn } from "node:child_process";
import { once } from "node:events";
import assert from "node:assert/strict";
import { JevFatalErrorV1, type JevPacedClientV1, type JevPacedResultV1 } from "../providers/jev-paced-client";
import { pollListeningLanesV1, runListeningStreamV1, summarizeListeningPassesV1, type ListeningStreamPageV1 } from "./signal-listening-runner";

type Item = { root_id: string; request: { model: string; state: string; questions: Record<string, never> } };
const items = (count: number, from = 0): Item[] => Array.from({ length: count }, (_, index) => ({ root_id: `root-${from + index}`,
  request: { model: "jev-1.13.0", state: `text ${from + index}`, questions: {} } }));
const answer = (tokens = 100): JevPacedResultV1 => ({ ok: true, raw_body: "{}", latency_ms: 5, attempts: 1, throttled: 0,
  response: { model: "jev-1.13.0", answers: {}, usage: { input_tokens: tokens, output_tokens: 0 } } });
function source(total: number, slice: number) {
  let cursor = 0, calls = 0, concurrent = 0, maxConcurrent = 0;
  return { calls: () => calls, max_concurrent: () => maxConcurrent, async next() {
    calls++; concurrent++; maxConcurrent = Math.max(maxConcurrent, concurrent);
    await new Promise(resolve => setImmediate(resolve));
    const page = items(Math.min(slice, total - cursor), cursor); cursor += page.length; concurrent--; return page;
  } };
}

test("every root is asked once, pages are written in order and the load is never concurrent", async () => {
  const pages: Array<ListeningStreamPageV1<Item>> = [], roots = source(1050, 100);
  let inFlight = 0, peak = 0;
  const client: JevPacedClientV1 = { async evaluate() {
    inFlight++; peak = Math.max(peak, inFlight); await new Promise(resolve => setImmediate(resolve)); inFlight--; return answer(); } };
  const receipt = await runListeningStreamV1({ client, max_in_flight: 16, page_size: 200, next: () => roots.next(), flush: async page => { pages.push(page); } });
  assert.equal(receipt.roots_done, 1050); assert.equal(receipt.roots_failed, 0); assert.equal(receipt.input_tokens, 105_000);
  assert.equal(receipt.stop_reason, "exhausted");
  assert.deepEqual(pages.map(page => page.page_no), [1, 2, 3, 4, 5, 6]);
  assert.equal(new Set(pages.flatMap(page => page.done.map(entry => entry.item.root_id))).size, 1050);
  assert.ok(peak <= 16 && peak >= 8, `in flight peak ${peak}`);
  assert.equal(roots.max_concurrent(), 1);
});

test("a failed root is reported in its page and does not stop the others", async () => {
  const pages: Array<ListeningStreamPageV1<Item>> = [], roots = source(50, 50);
  const client: JevPacedClientV1 = { async evaluate(request) {
    return request.state === "text 7" ? { ok: false, code: "jev_http_500", attempts: 4, throttled: 0 } : answer(); } };
  const receipt = await runListeningStreamV1({ client, max_in_flight: 4, page_size: 20, next: () => roots.next(), flush: async page => { pages.push(page); } });
  assert.equal(receipt.roots_done, 49); assert.equal(receipt.roots_failed, 1); assert.equal(receipt.requests, 49 + 4);
  assert.deepEqual(pages.flatMap(page => page.failed.map(entry => [entry.item.root_id, entry.code])), [["root-7", "jev_http_500"]]);
});

test("a fatal provider error stops sending but still writes what was already answered", async () => {
  const pages: Array<ListeningStreamPageV1<Item>> = [], roots = source(1000, 100);
  let sent = 0;
  const client: JevPacedClientV1 = { async evaluate() { if (++sent > 30) throw new JevFatalErrorV1("jev_http_402", 402); return answer(); } };
  const receipt = await runListeningStreamV1({ client, max_in_flight: 2, page_size: 500, next: () => roots.next(), flush: async page => { pages.push(page); } });
  assert.equal(receipt.stop_reason, "fatal"); assert.equal(receipt.fatal_code, "jev_http_402");
  assert.equal(receipt.roots_done, 30);
  assert.equal(pages.reduce((sum, page) => sum + page.done.length, 0), 30);
  assert.ok(sent < 40);
});

test("the stop check ends the run between slices and a write failure is surfaced", async () => {
  const roots = source(1000, 100); let written = 0;
  const client: JevPacedClientV1 = { async evaluate() { return answer(); } };
  const stopped = await runListeningStreamV1({ client, max_in_flight: 8, page_size: 100, next: () => roots.next(),
    flush: async page => { written += page.done.length; }, should_stop: () => written >= 200 });
  assert.equal(stopped.stop_reason, "stopped");
  assert.ok(stopped.roots_done >= 200 && stopped.roots_done <= 500, `stopped after ${stopped.roots_done}`);
  assert.equal(written, stopped.roots_done);
  await assert.rejects(runListeningStreamV1({ client, max_in_flight: 8, page_size: 50, next: () => source(500, 100).next(),
    flush: async () => { throw new Error("listening_run_lease_lost"); } }), /listening_run_lease_lost/);
});

test("a failed load ends the run but everything already answered is written first", async () => {
  const pages: Array<ListeningStreamPageV1<Item>> = []; let slice = 0, sent = 0;
  const client: JevPacedClientV1 = { async evaluate() { sent++; await new Promise(resolve => setImmediate(resolve)); return answer(); } };
  await assert.rejects(runListeningStreamV1({ client, max_in_flight: 4, page_size: 1000,
    next: async () => { if (slice++ === 2) throw new Error("database unavailable"); return items(100, (slice - 1) * 100); },
    flush: async page => { pages.push(page); } }), /database unavailable/);
  assert.equal(sent, 200);
  assert.equal(pages.reduce((sum, page) => sum + page.done.length, 0), 200, "paid answers are not discarded");
});

test("unwritten pages hold back new requests", async () => {
  const roots = source(2000, 500); let release!: () => void, sentWhileBlocked = 0, blocked = false;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const client: JevPacedClientV1 = { async evaluate() { if (blocked) sentWhileBlocked++; return answer(); } };
  const running = runListeningStreamV1({ client, max_in_flight: 4, page_size: 100, next: () => roots.next(),
    flush: async page => { if (page.page_no === 1) { blocked = true; await gate; blocked = false; } } });
  await new Promise(resolve => setTimeout(resolve, 50));
  assert.ok(sentWhileBlocked <= 210, `sent ${sentWhileBlocked} while the first page was blocked`);
  release();
  assert.equal((await running).roots_done, 2000);
});

test("invalid settings are rejected", async () => {
  const client: JevPacedClientV1 = { async evaluate() { return answer(); } };
  await assert.rejects(runListeningStreamV1({ client, max_in_flight: 0, page_size: 10, next: async () => [], flush: async () => undefined }), /listening_stream_configuration_invalid/);
});

test("over several passes, the roots that ended without an answer and the attempts that failed are two numbers", () => {
  const pass = (roots_done: number, roots_failed: number) => ({ roots_done, roots_failed, input_tokens: roots_done * 100, pages: 1, requests: roots_done + roots_failed, throttled: 0, wall_ms: 10, load_ms: 1, flush_ms: 1 });
  // Five roots fail in the first pass; asked again, three are answered; the last pass answers none of the two left.
  const totals = summarizeListeningPassesV1([pass(95, 5), pass(3, 2), pass(0, 2)]);
  assert.deepEqual([totals.roots_done, totals.roots_failed, totals.failed_attempts, totals.requests, totals.pages, totals.input_tokens], [98, 2, 9, 107, 3, 9800]);
  // A root that failed once and was answered in the next pass is one failed attempt and no failed root.
  assert.deepEqual((({ roots_failed, failed_attempts }) => [roots_failed, failed_attempts])(summarizeListeningPassesV1([pass(9, 1), pass(1, 0)])), [0, 1]);
  // One pass: the two numbers are the same.
  assert.deepEqual((({ roots_failed, failed_attempts }) => [roots_failed, failed_attempts])(summarizeListeningPassesV1([pass(9, 1)])), [1, 1]);
  assert.deepEqual(summarizeListeningPassesV1([]), { roots_done: 0, roots_failed: 0, failed_attempts: 0, input_tokens: 0, pages: 0, requests: 0, throttled: 0, wall_ms: 0, load_ms: 0, flush_ms: 0 });
});

test("SIGTERM drains dispatched calls and resumption sends only outstanding roots", async () => {
  const stop = new AbortController();
  const saved = new Set<string>(), sent: string[] = [];
  const run = async (signal?: AbortSignal) => {
    const pending = items(8).filter(item => !saved.has(item.root_id));
    const receipt = await runListeningStreamV1<Item>({
      signal, max_in_flight: 2, page_size: 8, next: async () => pending.splice(0),
      before_send: async roots => { sent.push(...roots); },
      client: { async evaluate(_request, options) {
        await options?.beforeSend?.();
        if (signal) stop.abort("SIGTERM");
        await new Promise(resolve => setImmediate(resolve));
        assert.ok(!options?.signal?.aborted);
        return answer();
      } },
      async flush(page) { for(const entry of page.done) saved.add(entry.item.root_id); },
    });
    return receipt.stop_reason;
  };
  assert.equal(await run(stop.signal),"stopped");
  assert.equal(saved.size,2);
  assert.equal(await run(),"exhausted");
  assert.equal(saved.size,8);
  assert.equal(new Set(sent).size,8);
  assert.equal(sent.length,8);
});

test("a process receiving SIGTERM flushes before exit and resumes at the next root", {timeout:30_000}, async () => {
  const script = `
    const {runListeningStreamV1}=require("./src/workers/signal-listening-runner.ts");
    const stop=new AbortController();
    process.once("SIGTERM",()=>stop.abort());
    const cursor=Number(process.argv[1]);
    const items=["a","b","c","d"].slice(cursor).map(root_id=>({root_id,request:{}}));
    let sent=0;
    runListeningStreamV1({max_in_flight:1,page_size:4,signal:stop.signal,next:async()=>items.splice(0),
      client:{async evaluate(_,options){
        if(!cursor && ++sent===2) {
          const wait=setInterval(()=>{},1000);
          process.kill(process.pid,"SIGTERM");
          await new Promise(resolve=>stop.signal.addEventListener("abort",resolve,{once:true}));
          clearInterval(wait);
          if(options.signal.aborted)throw Error("paid call interrupted");
        }
        return {ok:true,response:{usage:{input_tokens:1}},attempts:1,throttled:0,latency_ms:1};
      }},
      flush:async page=>process.stdout.write(page.done.map(e=>e.item.root_id).join(""))
    }).catch(()=>{process.exitCode=1});
  `;
  const execute = async (offset:number) => {
    const child=spawn(process.execPath,["--import","tsx","-e",script,String(offset)],{
      cwd:new URL("../../",import.meta.url),stdio:["ignore","pipe","inherit"]});
    let result="";
    child.stdout.on("data",chunk=>{result+=chunk;});
    const [code]=await once(child,"close",{signal:AbortSignal.timeout(12000)}).finally(()=>child.kill("SIGKILL"));
    assert.equal(code,0);
    return result;
  };
  const partial=await execute(0);
  assert.equal(partial,"ab");
  assert.equal(partial+await execute(partial.length),"abcd");
});

test("a study continuation fills both lanes before the normal poll and close fences new work",async()=>{
  let calls=0;
  let release!:()=>void, filled!:()=>void;
  const gate=new Promise<void>(resolve=>{release=resolve;});
  const started=new Promise<void>(resolve=>{filled=resolve;});
  const lanes=pollListeningLanesV1(2,60_000,async()=>{
    if(++calls===1)return "continue";
    if(calls===3)filled();
    await gate;
  },"fixture");
  const timeout=setTimeout(filled,3000);
  await started;
  clearTimeout(timeout);
  lanes.wake();
  const count=calls;
  release();
  await lanes.close();
  lanes.wake();
  assert.equal(count,3);
  assert.equal(calls,3);
});

test("an account slot granted after shutdown cannot dispatch listening",async()=>{
  const stop=new AbortController(),batch=items(1);
  let sent=0,marked=0;
  const outcome=await runListeningStreamV1<Item>({signal:stop.signal,max_in_flight:1,page_size:1,next:async()=>batch.splice(0),
    before_send:async()=>{marked++;},async flush(){},
    client:{async evaluate(_,options){stop.abort();await options?.beforeSend?.();sent++;return answer();}}});
  assert.deepEqual([sent,marked,outcome.stop_reason],[0,0,"stopped"]);
});
