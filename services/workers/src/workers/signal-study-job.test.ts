import { StudyStreamInterrupted, SonnetJsonAgentErrorV1 } from "../providers/sonnet-json-agent";
import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
import type { SignalStudyV1 } from "@noisia/db";
import { agentStep, layerTokens, studyRemaining, residualEstimate, runSignalStudyPassV1, timedSignalStudyStepV1 } from "./signal-study-job";

type Call = { sql: string; params: unknown[] };
const market_run = "00000000-0000-4000-8000-0000000000b1";
const study = (): SignalStudyV1 => ({ id: "00000000-0000-4000-8000-000000000001", workspace_id: "00000000-0000-4000-8000-000000000002", base_map_id: "00000000-0000-4000-8000-000000000003",
  configuration_id: "00000000-0000-4000-8000-000000000004", lexicon_revision: 7, name: "x", methodology: {} as never, cut: {} as never, subject: {} as never,
  status: "running", step: "created", cap_micro_usd: 12_000_000, spent_micro_usd: 0, state: { runs: { "study_market_v1:1": market_run } }, output: null, error_code: null, receipt: {},
  lease_token: "00000000-0000-4000-8000-0000000000aa", created_at: "", started_at: null, completed_at: null });
/** A database where the pass of the market has finished at six dollars and is charged to the study when it is settled. */
function fake() {
  const calls: Call[] = [];
  let spent = 0;
  const query = async (sql: string, params: unknown[] = []) => {
    calls.push({ sql, params });
    if (sql.includes("FROM signal_listening_runs WHERE id=$1")) return { rows: [{ status: "completed", spent_micro_usd: 6_000_000, roots_done: 10, roots_failed: 0 }], rowCount: 1 };
    if (sql.startsWith("UPDATE signal_studies SET spent_micro_usd=spent_micro_usd+$3")) { spent += Number(params[2]); return { rows: [], rowCount: 1 }; }
    if (sql.includes("FOR UPDATE")) return { rows: [{ run_id: null }], rowCount: 1 };
    if (sql.includes("FROM signal_studies WHERE id=$1")) return { rows: [{ ...study(), spent_micro_usd: spent }], rowCount: 1 };
    return { rows: [], rowCount: 1 };
  };
  return { calls, database: { query, connect: async () => ({ query, release: () => undefined }) } as never };
}

test("a pass asked for right after another is given what is left once the first one was charged", async () => {
  const { calls, database } = fake(), kept = study(), reserve = 4_000_000;
  // The pass of the market is found finished: it is charged in the database, and the study in hand learns it.
  assert.equal(await runSignalStudyPassV1(database, kept, "study_market_v1", 1, reserve), "done");
  assert.equal(kept.spent_micro_usd, 6_000_000);
  // The three questions are asked in the same step. Their pass may spend the cap less what is spent and the reserve
  // of the agent: two dollars, not the eight a stale count would have given.
  assert.equal(await runSignalStudyPassV1(database, kept, "study_axes_v1", 1, reserve), "waiting");
  const queued = calls.find(call => call.sql.startsWith("INSERT INTO signal_listening_runs"))!;
  assert.equal(queued.params[3], 2_000_000);
  assert.equal(JSON.parse(queued.params[2] as string).planner, "study_axes_v1");
  // With nothing left over the reserve, no pass is asked for.
  const short = fake(), poor = { ...study(), cap_micro_usd: 10_000_000 };
  assert.equal(await runSignalStudyPassV1(short.database, poor, "study_market_v1", 1, reserve), "done");
  await assert.rejects(runSignalStudyPassV1(short.database, poor, "study_axes_v1", 1, reserve), /study_cap_reached/u);
  assert.equal(short.calls.some(call => call.sql.startsWith("INSERT INTO signal_listening_runs")), false);
});

test("each step of working out a study's cut leaves a line with how long it took, and nothing of a mention", async () => {
  const lines: string[] = [], log = { log: (line: string) => { lines.push(line); }, warn: (line: string) => { lines.push("warn " + line); } };
  let clock = 1_000; const now = () => clock;
  const value = await timedSignalStudyStepV1("study-1", "cut: lexicon", async () => { clock += 61_500; return 43_612; }, { counted: matched => matched, log, now });
  assert.equal(value, 43_612);
  // A step without a count says only its time; one that answers at once and is asked on every turn says nothing.
  await timedSignalStudyStepV1("study-1", "cut: market, by page", async () => { clock += 2_000; return { pages: 3 }; }, { log, now });
  await timedSignalStudyStepV1("study-1", "cut: base of the category", async () => { clock += 12; return null; }, { quiet_under_ms: 1000, log, now });
  await timedSignalStudyStepV1("study-1", "cut: base of the category", async () => { clock += 4_300; return null; }, { quiet_under_ms: 1000, log, now });
  // A step that stops says after how long, and its error goes on to whoever decides what the study does with it.
  await assert.rejects(timedSignalStudyStepV1("study-1", "quote of the first pass", async () => { clock += 120_000; throw new Error("canceling statement due to statement timeout"); }, { log, now }),
    /statement timeout/u);
  assert.deepEqual(lines, ["[study] study-1 cut: lexicon: 61500 ms, 43612", "[study] study-1 cut: market, by page: 2000 ms", "[study] study-1 cut: base of the category: 4300 ms",
    "warn [study] study-1 quote of the first pass: stopped after 120000 ms"]);
  // Every step of the cut goes through it.
  const job = readFileSync(new URL("./signal-study-job.ts", import.meta.url), "utf8");
  for (const name of ["cut: base of the category", "cut: lexicon", "cut: comments under publications that name the category", "cut: topics of the category", "cut: outside the brand's subject",
    "cut: market, as the provider places it", "cut: market, by page", "cut: market, by local sign", "quote of the first pass"]) assert.ok(job.includes(`timedSignalStudyStepV1(study.id, "${name}"`), name);
});

test("author refuses 529 without charge, then resumes once across a reset of attempts", async () => {
  const item = study(), receipts: Record<string, unknown> = {};
  item.state.answers = receipts;
  const database = { query: async (sql:string, params:unknown[]) => {
    if (sql.includes("RETURNING")) return { rows: [{attempts:1}] };
    const key = String(params[2]);
    assert.ok(!Object.hasOwn(receipts, key));
    receipts[key] = JSON.parse(String(params[3]));
    return { rowCount:1 };
  } } as never;
  const args={database,study:item,key:"net_read",payload:"{}",schema:{},system:"rules",
    author:{model:"claude-sonnet-4-6" as const,max_tokens:16000}};
  await assert.rejects(agentStep({...args,agent:async()=>{throw {status:529};}}), /study_review_http_529/u);
  assert.equal(item.spent_micro_usd,0);
  assert.equal((receipts["net_read:unused:1"] as {cost_micro_usd:number}).cost_micro_usd,0);
  let paid=0;
  const agent=async()=>{paid++;return {model:args.author.model,usage:{input_tokens:100,output_tokens:10},output:{ok:true}};};
  for(let i=0;i<2;i++)assert.deepEqual(await agentStep({...args,agent}),{ok:true});
  assert.equal(paid,1);
  assert.equal(item.spent_micro_usd,450);
  assert.ok(residualEstimate({author:{...args.author,sample_size:100,excerpt_length:480},
    rules:{min_group:10,max_groups:36,roots_per_group:100}} as never,300)>0);
});

test("retry pre-stream failures and paid invalid output without losing receipts", async () => {
  for (const failure of [{status:500},{status:502},new Error("timeout"),new SonnetJsonAgentErrorV1("agent_answer_invalid",{input_tokens:10,output_tokens:10}),new StudyStreamInterrupted("demo")]) {
    const item=study(), answers:Record<string,unknown>={};
    item.state.answers=answers;
    const database={query:async(sql:string,params:unknown[])=>{
      if(sql.includes("RETURNING"))return {rows:[{attempts:1}]};
      assert.ok(!Object.hasOwn(answers,String(params[2])));
      answers[String(params[2])]=JSON.parse(String(params[3]));
      return {rowCount:1};
    }} as never;
    const input={database,study:item,key:"book_consolidate",payload:"{}",schema:{},system:"rules",
      author:{model:"claude-sonnet-4-6" as const,max_tokens:300}};
    await assert.rejects(agentStep({...input,agent:async()=>{throw failure;}}));
    const retry=()=>agentStep({...input,agent:async()=>({model:input.author.model,usage:{input_tokens:1,output_tokens:1},output:{ok:true}})});
    if(failure instanceof StudyStreamInterrupted){
      await assert.rejects(retry(),/delivery_unknown/);
      assert.ok(answers["book_consolidate:unknown:1"]);
      answers["book_consolidate:settled:1"]={cost_micro_usd:0};
    } else {
      const paid=failure instanceof SonnetJsonAgentErrorV1;
      assert.ok(answers[paid?"book_consolidate:billed:1":"book_consolidate:unused:1"]);
      assert.equal(item.spent_micro_usd,paid?180:0);
    }
    assert.deepEqual(await retry(),{ok:true});
    assert.deepEqual(await retry(),{ok:true});
  }
});

test("a dropped layer holds its allowance, retries once and never spends through the cap",async()=>{
  const item=study(), answers:Record<string,unknown>={};
  item.state.answers=answers;
  let attempt=0, sent=0;
  const database={query:async(sql:string,params:unknown[])=>{
    if(sql.includes("RETURNING"))return {rows:[{attempts:++attempt}]};
    assert.ok(!Object.hasOwn(answers,String(params[2])));
    answers[String(params[2])]=JSON.parse(String(params[3]));
    return {rowCount:1};
  }} as never;
  const author={model:"claude-sonnet-4-6" as const,max_tokens:layerTokens([{text:"example"}])};
  assert.equal(author.max_tokens,16_000);
  item.cap_micro_usd=900_000;
  const run=()=>agentStep({database,study:item,key:"post_layers_a",payload:"{}",schema:{},system:"rules",author,
    agent:async()=>{sent++;throw new StudyStreamInterrupted("fixture");}});
  await assert.rejects(run(),(error:Error & {retryBeforeStart?:boolean})=>error.retryBeforeStart===true);
  assert.equal(item.spent_micro_usd,0);
  const held=(answers["post_layers_a:unknown:1"] as {reserve:number}).reserve;
  assert.equal(studyRemaining(item),item.cap_micro_usd-held);
  item.cap_micro_usd=2*held-1;
  await assert.rejects(run(),/study_cap_reached/);
  assert.equal(sent,1);
  item.cap_micro_usd=2*held;
  await assert.rejects(run(),(error:Error & {retryBeforeStart?:boolean})=>error.message==="study_author_delivery_unknown" && !error.retryBeforeStart);
  await assert.rejects(run(),/delivery_unknown/);
  assert.equal(sent,2);
  assert.ok(answers["post_layers_a:unknown:2"]);
});
