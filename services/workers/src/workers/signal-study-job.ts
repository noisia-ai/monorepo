import { subjectMatrix, topicDirection } from "./signal-study-counts";
import { layerProofs, placement, quoteCandidate, selectQuotes, countryQuotes, quoteCountries, type Evidence, type Verbatim } from "./signal-study-evidence";
import { pollListeningLanesV1 } from "./signal-listening-runner";
import {agentStep as dispatchStep} from "@noisia/db/study-agent-step";
import { createHash } from "node:crypto";
import type { Pool } from "pg";
import {
  advanceSignalStudyV1, studyNeedsAnswers, quoteSignalStudyAxesV1, beginSignalStudyAgentStepV1, chargeSignalStudyV1, claimSignalStudyV1, countSignalStudyCutV1, fixSignalStudyBaseV1, signalStudyBaseReceiptV1, countSignalStudyMarketProviderV1, countSignalStudyMarketV1, countSignalStudyStumbleV1, placeSignalStudyMarketLocalV1, placeSignalStudyMarketPagesV1, finishSignalStudyV1, getSignalStudyV1,
  listSignalStudyMotivesV1, leaveSignalStudyOutsideTopicsV1, matchSignalStudyCategoryTopicsV1, matchSignalStudyParentV1, readSignalStudyBrandAnswersV1, matchSignalStudyScopeLexiconV1, readSignalStudyAxesV1, readSignalStudyMembershipsV1, readSignalStudyPassesV1, readSignalStudyRootsV1, readSignalStudyTopicMembershipsV1,
  recordSignalStudyAgentAnswerV1, releaseSignalStudyV1, renewSignalStudyV1, requestSignalStudyRunV1, rewordSignalStudyMotivesV1, saveSignalStudyMotivesV1, setAsideSignalStudyMotivesV1,
  setSignalStudyMotiveLayersV1, settleSignalStudyRunV1, type SignalStudyV1,
  signalStudyRulesOfV1, signalStudyEvidenceReaderV1, readSignalStudyMarketLabelsV1, studyCountryTotals,
} from "@noisia/db";
import {
  studySubjects, studyDominantDirection, studyHasBothDirections, signalStudyGroupUsesV1, studyPriorities, signalStudyMarketModeV1, proposeStudyBook, studyPackets, looseStudyRoots, supplementStudyBook, redactSignalStudyTextV1,
  type StudyBook, type BookPacket, type BookSource,
  applySignalStudyContrastV1, applySignalStudyMentionLayersV1, applySignalStudyMotivesV1,
  buildSignalStudyContrastPayloadV1, buildSignalStudyMentionLayersPayloadV1, buildSignalStudyMotivesPayloadV1, clusterSignalListeningOrphansV1, cutSignalStudyTextV1,
  decideSignalStudyMotiveLayersV1, resolveSignalStudyAxesV1, sampleSignalStudyGroupV1, signalStudyDominanceV1, signalStudyInMotivePoolV1,
  planSignalStudyGroupingV1, signalStudyBrandCrossV1, signalStudyCommonLineRulesV1, signalStudyPoolCanGroupV1, signalStudyCutIsScopedV1, signalStudyBeforeAxesV1, signalStudyCutMarketV1, signalStudyMarketMismatchV1, signalStudyMarketStopsV1, signalStudyMentionKappaV1, signalStudyMentionLayersSchemaV1,
  describeSignalStudyMotiveLiteralV1, describeSignalStudyMotiveSupportV1, signalStudyMotiveLiteralV1, signalStudyMotivesSchemaV1, signalStudyMotiveSupportV1, signalStudyPermissionForLayerV1, signalStudyPoolSideV1, SIGNAL_STUDY_CONTRAST_SCHEMA_V1,
  type SignalStudyAxesV1, type SignalStudyGroupV1, type SignalStudyLayerPostV1, type SignalStudySampleRowV1, type SignalStudyWordingV1,
} from "@noisia/query-engine";
import { SONNET_JSON_AGENT_MODEL_V1, StudyStreamInterrupted, authorPrice, createSonnetJsonAgentV1, SonnetJsonAgentErrorV1, sonnetJsonCostMicroUsdV1, type SonnetJsonAgentV1 } from "../providers/sonnet-json-agent";
import { signalListeningCycleErrorCodeV1 } from "./signal-listening-cycle-job";

type Database = Pick<Pool, "connect" | "query">;
/** Room kept for the agent steps that follow a JEV pass, and the least a step needs to start. */
const AGENT_RESERVE_MICRO_USD = 4_000_000, AGENT_STEP_MIN_MICRO_USD = 1_500_000, MAX_AGENT_ATTEMPTS = 2, MAX_STUMBLES = 5;
/** After the motives are confirmed the layer is read twice. The second reading must still find the least a step needs,
 * so a pass before them leaves that plus the most one reading has cost. */
const LAYER_READINGS_RESERVE_MICRO_USD = AGENT_STEP_MIN_MICRO_USD + 1_000_000;
type StoredGroup = SignalStudyGroupV1 & { centroid: number[]; sample_b: SignalStudySampleRowV1[] };
type StoredMotive = { motive_key: string; wording: SignalStudyWordingV1; group_keys: string[] };
type Answers = Record<string, { output: unknown;reserve?:number } | undefined>;
const layerKey=/^post_layers_[abc]$/u;

// A dropped stream can still be billed. Hold its entire allowance until the
// corresponding statement arrives, without reporting an estimate as spend.
export function studyRemaining(study:SignalStudyV1) {
  const answers=(study.state.answers??{}) as Answers;
  let room=study.cap_micro_usd-study.spent_micro_usd;
  for(const [key,value] of Object.entries(answers)){
    if(!/^post_layers_[abc]:unknown:\d+$/u.test(key) || answers[key.replace(":unknown:",":settled:")])continue;
    if(!Number.isSafeInteger(value?.reserve) || !value?.reserve || value.reserve<0)throw Error("study_author_delivery_unknown");
    room-=value.reserve;
  }
  return room;
}

// Each result contains identifiers, two short labels and literal evidence
// bounded by the supplied excerpt. Also send this limit to the provider.
export function layerTokens(posts:ReadonlyArray<{text:string}>) {
  const expected=512+posts.reduce((n,p)=>n+128+Math.ceil(Buffer.byteLength(p.text)/2),0);
  return Math.min(64_000,Math.max(16_000,expected));
}


type BookCall = Parameters<typeof proposeStudyBook>[3];
type BookRequest = Parameters<BookCall>[1];

/** Only independent first drafts run together. Keep the engine's validation,
 * repair and ordered consolidation, including its original receipt keys. */
export function parallelStudySectionsV1(packets: BookPacket[], call: BookCall,
  available: () => number, reserve: (key: string, request: BookRequest) => number): BookCall {
  const ready = new Map<string, { payload: string; result: PromiseSettledResult<unknown> }>();
  const take = (key: string, payload: string) => {
    const cached = ready.get(key)!;
    if (cached.payload !== payload) throw new Error("study_section_mismatch");
    ready.delete(key);
    if (cached.result.status === "rejected") throw cached.result.reason;
    return cached.result.value;
  };
  let cursor = 0;
  return async (key, request) => {
    if (ready.has(key)) return take(key, request.payload);
    if (cursor >= packets.length || key !== "read_" + packets[cursor]!.stratum) return call(key, request);
    const envelope = JSON.parse(request.payload);
    const batch: Array<[string, BookRequest]> = [];
    let room = available();
    while (cursor < packets.length && batch.length < 4) {
      const data = packets[cursor]!, task = "read_" + data.stratum;
      const draft = { ...request, payload: JSON.stringify({ ...envelope, task, data }) };
      const amount = reserve(task, draft);
      if (amount > room) break;
      room -= amount;
      batch.push([task, draft]);
      cursor++;
    }
    if (!batch.length) throw new Error("study_cap_reached");
    // Do not release the lease on a sibling failure until every receipt is durable.
    const results = await Promise.allSettled(batch.map(([task, draft]) => call(task, draft)));
    for (const [index, result] of results.entries()) {
      const [task, draft] = batch[index]!;
      ready.set(task, { payload: draft.payload, result });
    }
    // A failed section is repaired under its own key, never a sibling's.
    return take(key, request.payload);
  };
}

export function bookWriter(database: Database, study: SignalStudyV1, agent: SonnetJsonAgentV1,
  packets: BookPacket[], prefix: string): BookCall {
  const { model, max_tokens } = study.methodology.author!;
  const price = authorPrice(model);
  return parallelStudySectionsV1(packets, (key, request) =>
    agentStep({ database, study, agent, key: prefix + key, author: { model, max_tokens }, ...request }),
    () => studyRemaining(study),
    (key, request) => (study.state.answers as Answers | undefined)?.[prefix + key]?.output != null ? 0 :
      sonnetJsonCostMicroUsdV1({ input_tokens: Buffer.byteLength(request.payload + request.system + JSON.stringify(request.schema)) + 4096,
        output_tokens: max_tokens }, price));
}

/** One judgment of the agent inside a study: stored and charged before anything is built on it, and never asked twice. */
export async function agentStep(args: { database: Database; study: SignalStudyV1; agent: SonnetJsonAgentV1; key: string; system: string; payload: string; schema: unknown; author?: Parameters<SonnetJsonAgentV1>[0]["author"] }): Promise<unknown> {
  const { database, study, key } = args, stored = (study.state.answers as Answers | undefined)?.[key];
  if (stored?.output != null) return stored.output;
  const price=authorPrice(args.author?.model ?? "claude-sonnet-4-6");
  const reserve=args.author ? sonnetJsonCostMicroUsdV1({
    input_tokens:Buffer.byteLength(args.payload+args.system+JSON.stringify(args.schema))+4096,
    output_tokens:args.author.max_tokens
  },price):AGENT_STEP_MIN_MICRO_USD;
  // A restarted worker can retry a pre-send interruption or a recorded refusal.
  // A connection lost after dispatch is not evidence of a zero-dollar call.
  const prior = (study.state.answers ?? {}) as Answers;
  const sent = Object.keys(prior).filter(k => k.startsWith(key + ":sent:"));
  const outstanding=sent.filter(k=>![":unused:",":billed:",":settled:"].some(marker=>prior[k.replace(":sent:",marker)]));
  // Only a journalled interruption of a layer may retry. A lost settlement
  // or an unsafely abandoned dispatch still requires reconciliation.
  const retryLayer=layerKey.test(key) && sent.length===1 && !!prior[key+":unknown:1"];
  if(args.author && outstanding.length && !retryLayer)throw new Error("study_author_delivery_unknown");
  if (studyRemaining(study) < reserve) throw new Error("study_cap_reached");
  // Manual continuation resets the worker attempt counter, never the receipt sequence.
  const attempt=await beginSignalStudyAgentStepV1(database, study, key);
  const dispatch = sent.length + 1;
  if (attempt > MAX_AGENT_ATTEMPTS) throw new Error("study_agent_attempts_exhausted");
  const author=args.author;
  if(author){
    const record=(suffix:string,data:Record<string,unknown>,cost=0)=>recordSignalStudyAgentAnswerV1(
      database,study,key+":"+suffix+":"+dispatch,{...data,cost_micro_usd:cost},cost);
    const start=Date.now();
    return dispatchStep({reserve,price,
      dispatch:()=>record("sent",{model:author.model,attempt,status:"dispatch",reserve,price}),
      async send(){
        const answer=await args.agent({system:args.system,payload:args.payload,schema:args.schema,author});
        return {kind:"written",value:answer.output,usage:answer.usage,model:answer.model};
      },
      interrupted(error){
        if(error instanceof StudyStreamInterrupted)return {kind:"unknown",request:error.requestId};
        if(error instanceof SonnetJsonAgentErrorV1 && error.usage)
          return {kind:"billed",error:error.code,usage:error.usage,model:author.model};
        const status=(error as {status?:number}|null)?.status;
        return {kind:"unused",status:typeof status==="number"&&Number.isInteger(status)&&status>=100&&status<=599?status:"no_stream"};
      },
      async settle(_,result,charge){
        if(result.kind==="unknown"){
          const unknown={attempt,message_id:result.request,reserve,status:"unknown"};
          await record("unknown",unknown);
          // SQL persists the receipt but does not mutate this claim's snapshot.
          study.state.answers=Object.assign(study.state.answers ?? {},{[key+":unknown:"+dispatch]:unknown});
          if(layerKey.test(key) && dispatch===1 && attempt<MAX_AGENT_ATTEMPTS && studyRemaining(study)>=reserve)
            throw Object.assign(Error("study_author_delivery_unknown"),{retryBeforeStart:true});
          throw Error("study_author_delivery_unknown");
        }
        if(result.kind==="unused"){
          await record("unused",{model:author.model,attempt,status:result.status,usage:{input_tokens:0,output_tokens:0}});
          throw Object.assign(Error(result.status==="no_stream"?"study_review_unreachable":"study_review_http_"+result.status),
            {retryBeforeStart:attempt<MAX_AGENT_ATTEMPTS});
        }
        const cost=charge!;
        if(result.kind==="billed"){
          await record("billed",{error:result.error,usage:result.usage,model:result.model},cost);
          study.spent_micro_usd+=cost;
          throw Error("study_"+result.error);
        }
        await recordSignalStudyAgentAnswerV1(database,study,key,{output:result.value,usage:result.usage,cost_micro_usd:cost,
          model:result.model,duration_ms:Date.now()-start,payload_bytes:Buffer.byteLength(args.payload)},cost);
        study.spent_micro_usd+=cost;
        return result.value;
      }
    });
  }
  const started = Date.now();
  let answer: Awaited<ReturnType<SonnetJsonAgentV1>>;
  try { answer = await args.agent({ system: args.system, payload: args.payload, schema: args.schema }); }
  catch (error) {
    // An unusable answer was still billed: the study is charged before it stops.
    if (error instanceof SonnetJsonAgentErrorV1 && error.usage) {
      const cost=sonnetJsonCostMicroUsdV1(error.usage,price);
      await chargeSignalStudyV1(database, study, cost);
      study.spent_micro_usd+=cost;
    }
    throw error instanceof SonnetJsonAgentErrorV1 ? new Error(`study_${error.code}`) : error;
  }
  const cost = sonnetJsonCostMicroUsdV1(answer.usage,price);
  try {
    await recordSignalStudyAgentAnswerV1(database, study, key, { output: answer.output, usage: answer.usage, cost_micro_usd: cost, model: answer.model,
      duration_ms: Date.now() - started, payload_bytes: Buffer.byteLength(args.payload) }, cost);
  } catch (error) {
    // The answer was paid even if it could not be kept.
    await chargeSignalStudyV1(database, study, cost).catch(() => undefined);
    throw error;
  }
  study.spent_micro_usd += cost;
  return answer.output;
}

/**
 * The code a study ends with when one of its passes did not finish. It carries why the pass stopped when the pass says
 * so: the database (`study_run_database_unavailable`, `study_run_statement_timeout`) or the classifier's provider
 * (`study_run_jev_http_402`: out of balance). Otherwise how the pass ended, as before (`study_run_failed`).
 */
export function signalStudyRunStopCodeV1(run: { status: string; error_code?: string | null }) {
  // A pass is given what the study has left under its ceiling. One that ran out of it is the study at its ceiling: a
  // pause a person can go on from, and not a failure.
  if (run.status === "cap_reached") return "study_cap_reached";
  const cause = /^listening_run_(database_unavailable|statement_timeout)$/u.exec(run.error_code ?? "")?.[1] ?? /^jev_http_\d{3}$/u.exec(run.error_code ?? "")?.[0];
  return `study_run_${cause ?? run.status}`;
}

/**
 * Runs one JEV pass of the study, or reports that it is still running. A finished pass is charged to the study in the
 * database, so what the study has spent is read again here: a step that asks for one pass right after another (the
 * market and then the three questions) gives the second one what is really left under the cap, not what was left
 * before the first was charged.
 */
export async function runSignalStudyPassV1(database: Database, study: SignalStudyV1, planner: "study_market_v1" | "study_axes_v1" | "study_motives_v1", pass: number, reserve: number): Promise<"waiting" | "done"> {
  const run_id = (study.state.runs as Record<string, string> | undefined)?.[`${planner}:${pass}`];
  if (!run_id) {
    const budget = studyRemaining(study) - reserve;
    if (budget < 50_000) throw new Error("study_cap_reached");
    await requestSignalStudyRunV1(database, study, planner, pass, budget);
    return "waiting";
  }
  const run = await settleSignalStudyRunV1(database, study, run_id);
  if (run.status === "queued" || run.status === "running") return "waiting";
  if (run.status !== "completed") throw new Error(signalStudyRunStopCodeV1(run));
  const charged = await getSignalStudyV1(database, study.id);
  if (!charged) throw new Error("study_unavailable");
  study.spent_micro_usd = charged.spent_micro_usd;
  return "done";
}
async function jevPass(...args: Parameters<typeof runSignalStudyPassV1>) {
  const [database, study, planner, pass] = args;
  // Always settle a recorded dispatch, even if its answers are now in the cache.
  const runs = study.state.runs as Record<string, string> | undefined;
  if (!runs?.[`${planner}:${pass}`] && !await studyNeedsAnswers(database, study, planner, pass)) return "done";
  return runSignalStudyPassV1(...args);
}
/**
 * Runs one step of a study and says in the worker's log what it was and how long it took, with a count when the step
 * has one. Working out the cut of a large brand takes minutes before anything is asked, and it left no trace: a study
 * that was only slow could not be told from one that was stuck. The line carries the id of the study, the name of the
 * step and numbers: no text of a mention and no name.
 */
export async function timedSignalStudyStepV1<T>(study_id: string, name: string, work: () => Promise<T>,
  options: { counted?: (value: T) => number | null | undefined; quiet_under_ms?: number; log?: Pick<Console, "log" | "warn">; now?: () => number } = {}): Promise<T> {
  const now = options.now ?? Date.now, log = options.log ?? console, started = now();
  try {
    const value = await work(), ms = now() - started, counted = options.counted?.(value);
    if (ms >= (options.quiet_under_ms ?? 0)) log.log(`[study] ${study_id} ${name}: ${ms} ms${typeof counted === "number" ? `, ${counted}` : ""}`);
    return value;
  } catch (error) {
    log.warn(`[study] ${study_id} ${name}: stopped after ${now() - started} ms`);
    throw error;
  }
}
/**
 * The code a study ends with when a step of its own stops on an error it did not raise: the cause when the database or
 * the model's provider gave it, so the study says what stopped it and can go on once that is well again. Anything else
 * keeps the general code.
 */
export function signalStudyErrorCodeV1(error: unknown): string {
  const cause = signalListeningCycleErrorCodeV1(error);
  return /^listening_cycle_(?:statement_timeout|database_unavailable)$/u.test(cause) ? cause.replace("listening_cycle_", "study_")
    : /^listening_review_(?:http_\d{3}|unreachable)$/u.test(cause) ? cause.replace("listening_review_", "study_review_") : "study_failed";
}

const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const count = <T extends string>(values: T[]) => values.reduce<Record<string, number>>((totals, value) => { totals[value] = (totals[value] ?? 0) + 1; return totals; }, {});
const wordingOf = (motive: { wording: SignalStudyWordingV1 }, language: "en" | "original" = "en") => language === "en" ? motive.wording.en : motive.wording.original;
function interleave(groups: StoredGroup[], pass: "a" | "b", limit: number): SignalStudySampleRowV1[] {
  const lists = groups.map(group => pass === "a" ? group.sample : group.sample_b), rows: SignalStudySampleRowV1[] = [];
  for (let index = 0; rows.length < limit && lists.some(list => index < list.length); index++) for (const list of lists) if (index < list.length && rows.length < limit) rows.push(list[index]!);
  return rows;
}

/** Only dispatch both independent readings when both allowances fit. Wait
 * for both receipts before releasing the lease, including on partial failure. */
export async function writeStudyPair<T>(read: (key: "layers_a" | "layers_b") => Promise<T>, remaining: number,
  reserve: number): Promise<[T, T]> {
  if (remaining < Math.max(2 * AGENT_STEP_MIN_MICRO_USD, reserve)) return [await read("layers_a"), await read("layers_b")];
  const [a, b] = await Promise.allSettled([read("layers_a"), read("layers_b")]);
  if (a.status === "rejected") throw a.reason;
  if (b.status === "rejected") throw b.reason;
  return [a.value, b.value];
}

export type StudyStepOutcomeV1 = "continue" | "waiting" | "done";
/**
 * Advances a claimed study by one step. The order is the methodology's:
 * the three questions on the cut → motives discovered from the pooled
 * directions → a layer per motive in two blind passes → every directed root
 * confirmed against its closest motives → checks → the directional result.
 * No step waits for a person.
 */
export async function stepSignalStudyV1(args: { database: Database; study: SignalStudyV1; agent: SonnetJsonAgentV1 }): Promise<StudyStepOutcomeV1> {
  const { database } = args, fresh = await getSignalStudyV1(database, args.study.id);
  if (!fresh) throw new Error("study_unavailable");
  const study: SignalStudyV1 = { ...fresh, lease_token: args.study.lease_token }, template = study.methodology, rules = signalStudyRulesOfV1(study);
  const state = study.state as { groups?: StoredGroup[]; motives?: StoredMotive[]; contrast_done?: boolean; directed_roots?: number; lexicon_matched?: number | null;
    scope_lexicon?: number; scope_parent?: { added: number }; scope_outside?: unknown; motive_support?: unknown };
  const system = (part: keyof typeof template.editorial) => `${template.editorial.base}\n\n${template.editorial[part]}`;

  // A study that counts on the base of the category fixes it before anything reads its cut, and keeps it until it ends.
  // Asked on every turn and answered at once when the base is already fixed: only the turn that fixes it is worth a line.
  await timedSignalStudyStepV1(study.id, "cut: base of the category", () => fixSignalStudyBaseV1(database, study), { quiet_under_ms: 1000 });

  if (study.step === "created") {
    // A scoped cut is worked out first and kept with the study; one that uses the brand's lexicon over private people
    // already has it. In parts (the lexicon, the comments of the publications that name the category, the topics of the
    // category), each kept when it ends, so a restart neither repeats the lexicon nor blurs what each added.
    if (signalStudyCutIsScopedV1(study.cut) && state.lexicon_matched === undefined) {
      const heartbeat = () => renewSignalStudyV1(database, study);
      if (state.scope_lexicon === undefined) {
        const scope_lexicon = await timedSignalStudyStepV1(study.id, "cut: lexicon", () => matchSignalStudyScopeLexiconV1(database, study, heartbeat), { counted: matched => matched });
        await advanceSignalStudyV1(database, study, "created", study.cut.or_category_topic || study.cut.or_parent_names_category
          ? { scope_lexicon } : { scope_lexicon, lexicon_matched: scope_lexicon });
        return "continue";
      }
      if (study.cut.or_parent_names_category && state.scope_parent === undefined) {
        const scope_parent = { added: await timedSignalStudyStepV1(study.id, "cut: comments under publications that name the category",
          () => matchSignalStudyParentV1(database, study, heartbeat), { counted: matched => matched - state.scope_lexicon! }) - state.scope_lexicon };
        await advanceSignalStudyV1(database, study, "created", study.cut.or_category_topic ? { scope_parent } : { scope_parent, lexicon_matched: state.scope_lexicon + scope_parent.added });
        return "continue";
      }
      const before = state.scope_lexicon + (state.scope_parent?.added ?? 0);
      const topics = await timedSignalStudyStepV1(study.id, "cut: topics of the category", () => matchSignalStudyCategoryTopicsV1(database, study, heartbeat), { counted: found => found.matched });
      await advanceSignalStudyV1(database, study, "created", { lexicon_matched: topics.matched,
        category_topics: topics.source && { ...topics.source, added: topics.matched - before } });
      return "continue";
    }
    // Last, what the reviewed map places only in topics outside the brand's subject leaves the study's list. Once: a
    // restart finds it done and takes nothing more out.
    if (study.cut.without_outside_topics && state.scope_outside === undefined) {
      const outside = await timedSignalStudyStepV1(study.id, "cut: outside the brand's subject", () => leaveSignalStudyOutsideTopicsV1(database, study, () => renewSignalStudyV1(database, study)),
        { counted: left => left.matched });
      await advanceSignalStudyV1(database, study, "created", { scope_outside: outside.source, lexicon_matched: outside.matched });
      return "continue";
    }
    // With a market, the pages and accounts are placed once before anything is asked, and kept with the study. In a study
    // made before r16b-v3.8 with the brand's countries, when most of the posts the provider places are in other countries
    // the market is probably not the brand's: the study stops there, before the classifier is paid, and says so.
    const market = signalStudyCutMarketV1(study.cut);
    if (market && study.state.market_pages === undefined) {
      const provider = (await timedSignalStudyStepV1(study.id, "cut: market, as the provider places it", () => countSignalStudyMarketProviderV1(database, study), { counted: found => found?.placed }))!;
      if (signalStudyMarketStopsV1(market, provider)) {
        await finishSignalStudyV1(database, study, { status: "failed", error_code: "study_market_mismatch", output: { error: { code: "study_market_mismatch",
          message: `${provider.elsewhere} of the ${provider.placed} posts the provider places are outside ${market.names.join(", ")}. Are the brand's countries configured right?`,
          message_es: `${provider.elsewhere} de los ${provider.placed} posts con país del proveedor están fuera de ${market.names.join(", ")}. ¿Los países de la marca están bien configurados?`,
          countries: market.countries, provider } } });
        return "done";
      }
      const placed = (await timedSignalStudyStepV1(study.id, "cut: market, by page", () => placeSignalStudyMarketPagesV1(database, study)))!;
      // Countries the request named are not doubted: the study goes on, and its receipt says the market was confirmed.
      await advanceSignalStudyV1(database, study, "created", { market_pages: placed.pages, market_placement: placed.placement, market_provider: provider,
        ...(signalStudyMarketMismatchV1(market, provider) && market.source === "request" ? { market_confirmed: true } : {}) });
      return "continue";
    }
    // When the request named the countries (r16b-v3.8 on), the posts nobody places are asked where their writer is in a
    // pass of their own, before the three questions: what it finds decides who is asked them, and is worked out once
    // and kept with the study. The pass is requested once and its id kept, so a study that restarts here asks nothing
    // again. Where the country is only a label, that question rides with the three.
    const next = (market_pass: boolean) => signalStudyBeforeAxesV1(market, { market_pass, local_placed: study.state.market_local !== undefined });
    if (next(false) === "ask_market" && await jevPass(database, study, "study_market_v1", 1, AGENT_RESERVE_MICRO_USD) === "waiting") return "waiting";
    if (next(true) === "place_local") {
      await advanceSignalStudyV1(database, study, "created", { market_local: await timedSignalStudyStepV1(study.id, "cut: market, by local sign",
        () => placeSignalStudyMarketLocalV1(database, study, () => renewSignalStudyV1(database, study))) });
      return "continue";
    }
    // The cut is what it will be. Before the study asks its questions it says what asking them costs on that cut, and
    // goes on: nobody is waited for, the figure shows in the study's row, and a person who reads it can stop the study.
    // Said once: a study that goes on later keeps the figure it started with.
    if (study.state.quote === undefined) {
      const quote = await timedSignalStudyStepV1(study.id, "quote of the first pass", () => quoteSignalStudyAxesV1(database, study),
        { counted: result => result.cut_mentions });
      const reuse = !market && !study.state.runs && quote?.questions_to_ask === 0;
      await advanceSignalStudyV1(database, study, reuse ? "axes_asked" : "created", { quote });
      return "continue";
    }
    if (await jevPass(database, study, "study_axes_v1", 1, AGENT_RESERVE_MICRO_USD) === "waiting") return "waiting";
    await advanceSignalStudyV1(database, study, "axes_asked");
    return "continue";
  }

  // An edition measures the previously approved questions on a larger cut.
  // The motives and their question IDs were copied atomically at creation.
  if (study.step === "axes_asked" && study.receipt.edition_of) {
    await advanceSignalStudyV1(database,study,"motives_named");
    return "continue";
  }

  if (study.step === "axes_asked" && template.author) {
    const author=template.author;
    const candidates=(await readSignalStudyAxesV1(database,study)).flatMap(row=>{
      const axes=resolveSignalStudyAxesV1(study.subject,row,rules);
      const direction=axes.direction==="none" && axes.discovery ? axes.source_direction : axes.direction;
      if((!rules.direction_balance && direction==="none") || axes.aggregate==="other" || axes.aggregate==="figurative_or_ironic")return [];
      return [{id:row.root_id,direction,discoveryOnly:axes.direction==="none",target:axes.target==="competitor_as_product"?"competitor_brand":axes.target,
        order:hash(study.id+row.root_id)}];
    }).sort((a,b)=>a.order.localeCompare(b.order));
    const sources:BookSource[]=[];
    for(let from=0;from<candidates.length;from+=500){
      const batch=candidates.slice(from,from+500),ids=batch.map(row=>row.id);
      const roots=new Map((await readSignalStudyRootsV1(database,study,ids,{vectors:false})).map(row=>[row.root_id,row]));
      const topics=new Map<string,string[]>();
      for(const row of await readSignalStudyTopicMembershipsV1(database,study,ids)){
        const list=topics.get(row.root_id)??[];
        list.push(row.topic_key);topics.set(row.root_id,list);
      }
      for(const {id,direction,target,order} of batch){
        const root=roots.get(id);
        if(root?.text)sources.push({id:"e"+order.slice(0,20),text:cutSignalStudyTextV1(redactSignalStudyTextV1(root.text,study.subject),author.excerpt_length),
          direction,target,network:root.platform??"other",topics:(topics.get(id)??[]).sort()});
      }
      if(!await renewSignalStudyV1(database,study))throw new Error("study_lease_lost");
    }
    const packets=studyPackets(sources,author.sample_size);
    const brief={subject:study.subject,market:study.cut.market,objective:redactSignalStudyTextV1(study.name,study.subject),questions:template.axes.map(a=>a.text),...author.brief};
    const plan=await proposeStudyBook(template,brief,packets,bookWriter(database,study,args.agent,packets,"book_"));
    await advanceSignalStudyV1(database,study,"plan_ready",{agent_plan:{...plan,revision:1},
      book_packets:packets,pool_roots:sources.length, pool_discovery_only_roots:candidates.filter(row => row.discoveryOnly).length,
      residual_estimate: residualEstimate(template, sources.length)});
    return "waiting";
  }
  if (study.step === "axes_asked") {
    const rows = await readSignalStudyAxesV1(database, study);
    const axes = new Map(rows.map(row => [row.root_id, resolveSignalStudyAxesV1(study.subject, row, rules)]));
    const pool = rows.filter(row => signalStudyInMotivePoolV1(template, axes.get(row.root_id)!)).map(row => row.root_id);
    const groups: StoredGroup[] = [], grouping: Array<Record<string, unknown>> = [];
    if (signalStudyPoolCanGroupV1(pool.length, rules)) {
      const texts: string[] = [], ids: string[] = [], chunks: Float32Array[] = [];
      let dimensions = 0;
      for (let from = 0; from < pool.length; from += 500) {
        for (const row of await readSignalStudyRootsV1(database, study, pool.slice(from, from + 500), { vectors: true })) {
          if (!row.vector) continue;
          dimensions ||= row.vector.length;
          if (row.vector.length !== dimensions) continue;
          ids.push(row.root_id); texts.push(row.text); chunks.push(Float32Array.from(row.vector));
        }
        await renewSignalStudyV1(database, study);
      }
      const vectors = new Float32Array(ids.length * dimensions);
      chunks.forEach((chunk, index) => vectors.set(chunk, index * dimensions));
      // Posts without a vector cannot be grouped: with too few left there are no groups, and the study says so. A template
      // that groups by direction groups the posts that pull and those that hold back apart; otherwise the pool is one part.
      const found: Array<{ rows: number[]; centroid: number[]; similarity: Map<number, number> }> = [];
      for (const part of planSignalStudyGroupingV1(ids.map(id => {
        const read = axes.get(id)!;
        return rules.direction_balance && read.direction === "none" && !read.discovery ? "context" : signalStudyPoolSideV1(read);
      }), rules)) {
        if (!part.groups) { grouping.push({ side: part.side, posts: part.rows.length, groups: 0, kept: 0, posts_in_kept_groups: 0 }); continue; }
        const own = new Float32Array(part.rows.length * dimensions);
        part.rows.forEach((row, index) => own.set(vectors.subarray(row * dimensions, (row + 1) * dimensions), index * dimensions));
        const clustered = clusterSignalListeningOrphansV1({ vectors: own, dimensions, groups: part.groups });
        const members = new Map<number, number[]>(), similarity = new Map<number, number>();
        clustered.assignments.forEach((group, index) => {
          const row = part.rows[index]!, list = members.get(group); similarity.set(row, clustered.similarities[index]!);
          if (list) list.push(row); else members.set(group, [row]);
        });
        const kept = [...members].filter(([, list]) => list.length >= rules.min_group);
        for (const [group, list] of kept) found.push({ rows: list, centroid: Array.from(clustered.centroids.subarray(group * dimensions, (group + 1) * dimensions)), similarity });
        grouping.push({ side: part.side, posts: part.rows.length, groups: part.groups, kept: kept.length, posts_in_kept_groups: kept.reduce((sum, [, list]) => sum + list.length, 0) });
      }
      found.sort((a, b) => b.rows.length - a.rows.length).forEach(({ rows: list, centroid, similarity }, index) => {
        const group_key = `group_${index + 1}`;
        const sampled = list.map(row => ({ root_id: ids[row]!, text: texts[row]!, similarity: similarity.get(row)! }));
        const sample = (pass: "a" | "b") => sampleSignalStudyGroupV1({ group_key, members: sampled, random: rules.random_sample, far: rules.far_sample, pass, excerpt_chars: rules.excerpt_chars });
        groups.push({ group_key, roots: list.length, directions: count(list.map(row => axes.get(ids[row]!)!.direction)), sample: sample("a"), sample_b: sample("b"), centroid });
      });
    }
    // Posts that only help to discover motives are grouped and named with the rest and counted nowhere.
    await advanceSignalStudyV1(database, study, "grouped", { groups, pool_roots: pool.length, pool_discovery_only_roots: pool.filter(root => axes.get(root)!.direction === "none").length,
      directed_roots: rows.filter(row => axes.get(row.root_id)!.direction !== "none").length, ...(rules.group_by_direction ? { grouping } : {}) });
    return "continue";
  }

  if (study.step === "grouped") {
    const groups = state.groups ?? [];
    let motives: StoredMotive[] = [], naming: Record<string, unknown> = { groups: 0 };
    if (groups.length) {
      const output = await agentStep({ database, study, agent: args.agent, key: "motives", system: system("motives"), schema: signalStudyMotivesSchemaV1(template),
        payload: buildSignalStudyMotivesPayloadV1({ subject: study.subject, groups }) });
      const named = applySignalStudyMotivesV1({ groups, output });
      motives = named.motives;
      naming = { groups: groups.length, motives: motives.length, insufficient_groups: named.insufficient_groups, uncovered_groups: named.uncovered_groups, rejected: named.rejected,
        ...(template.rules.motive_literal_min === undefined ? {} : { non_consumption_groups: named.non_consumption_groups }) };
    }
    const byKey = new Map(groups.map(group => [group.group_key, group]));
    await saveSignalStudyMotivesV1(database, study, motives.map(motive => {
      const own = motive.group_keys.map(group => byKey.get(group)!), total = own.reduce((sum, group) => sum + group.roots, 0);
      const centroid = new Float64Array(own[0]!.centroid.length);
      for (const group of own) for (let d = 0; d < centroid.length; d++) centroid[d]! += group.centroid[d]! * group.roots / total;
      return { motive_key: motive.motive_key, wording: motive.wording, layer: "unclear" as const, permission: signalStudyPermissionForLayerV1(template, "unclear"),
        layer_record: {}, group_keys: motive.group_keys, centroid };
    }));
    await advanceSignalStudyV1(database, study, "motives_named", { motives, naming });
    return "continue";
  }

  if (study.step === "plan_approved" && template.author) {
    const book=study.state.agent_plan as StudyBook;
    if (!book?.motives.length) throw new Error("study_plan_invalid");
    const motives=book.motives.map(m=>{
      const words={name:m.name,definition:m.definition};
      return {motive_key:m.key,wording:{original_language:"und",original:words,en:words,es:words},
        permission:signalStudyPermissionForLayerV1(template,m.layer),layer:m.layer,
        layer_record:{revision:book.revision,rationale:m.rationale},group_keys:[],centroid:null};
    });
    await saveSignalStudyMotivesV1(database,study,motives);
    await advanceSignalStudyV1(database,study,"motives_named",{motives,naming:{revision:book.revision}});
    return "continue";
  }

  if (study.step === "motives_named") {
    if (!(await listSignalStudyMotivesV1(database, study.id)).length) { await advanceSignalStudyV1(database, study, "checked"); return "continue"; }
    // The second request uses the same question cache, but has its own receipt.
    if (await jevPass(database, study, "study_motives_v1", study.state.net_done ? 3 : 1, LAYER_READINGS_RESERVE_MICRO_USD) === "waiting") return "waiting";
    await advanceSignalStudyV1(database, study, "motives_asked");
    return "continue";
  }

  const supported = rules.motive_min_mentions !== undefined || rules.motive_min_share !== undefined || rules.motive_merge_overlap !== undefined;
  // Each motive with the posts of the subject confirmed for it, and the motives that fall short of the support the rules ask.
  const measureSupport = async () => {
    const motives = await listSignalStudyMotivesV1(database, study.id), memberships = await readSignalStudyMembershipsV1(database, study);
    const subject = new Set((await readSignalStudyAxesV1(database, study)).filter(row => { const read = resolveSignalStudyAxesV1(study.subject, row, rules);
      return read.direction !== "none" && read.aggregate === "subject"; }).map(row => row.root_id));
    const members = new Map<string, Set<string>>();
    for (const row of memberships) if (subject.has(row.root_id)) members.set(row.motive_key, (members.get(row.motive_key) ?? new Set()).add(row.root_id));
    const support = signalStudyMotiveSupportV1({ motive_keys: motives.map(motive => motive.motive_key), members, subject_roots: subject.size, rules });
    // What is set aside keeps its words and its reason in the study, since its row leaves the motives.
    const wording = new Map(motives.map(motive => [motive.motive_key, motive.wording]));
    return { aside: motives.map(motive => motive.motive_key).filter(key => !support.kept.includes(key)),
      support: { ...describeSignalStudyMotiveSupportV1(support, wording), subject_roots: subject.size } };
  };

  if (study.step === "motives_asked" || study.step === "layers_coded") {
    // A study made when the layer was read before the motives were confirmed stopped at `layers_coded` without its first
    // pass. It takes it here; for a study that already has it, this only reads the finished run.
    if (study.step === "layers_coded" && await jevPass(database, study, "study_motives_v1", 1, LAYER_READINGS_RESERVE_MICRO_USD) === "waiting") return "waiting";
    if(template.author) {
      const current=study.state.agent_plan as StudyBook;
      if(!study.state.net_done){
        const memberships = await readSignalStudyMembershipsV1(database,study);
        const axes = new Map((await readSignalStudyAxesV1(database,study)).map(row =>
          [row.root_id, resolveSignalStudyAxesV1(study.subject,row,rules)]));
        const covered = new Set(memberships.map(m => m.root_id));
        // Use the existing, capped residual reading for missed mechanisms
        // even if a broad first definition already covers the minority.
        if (rules.direction_balance) {
          const own = new Map([...axes].filter(([,a]) => a.aggregate === "subject"));
          const byMotive = new Map<string, string[]>();
          for (const m of memberships) {
            const a = own.get(m.root_id);
            if (!a || a.direction === "none") continue;
            const list = byMotive.get(m.motive_key) ?? [];
            list.push(a.direction);
            byMotive.set(m.motive_key, list);
          }
          const { min_per_side, dominant_share } = rules.direction_balance;
          const dominant = [...byMotive.values()].map(list => {
            const n = count(list);
            return studyDominantDirection({ trigger: n.trigger ?? 0, barrier: n.barrier ?? 0, tension: n.mixed ?? 0 }, dominant_share);
          });
          const base = count([...own.values()].map(a => a.direction));
          if ((base.trigger ?? 0) >= min_per_side && (base.barrier ?? 0) >= min_per_side) {
            for (const [direction, side] of [["trigger","up"],["barrier","down"]]) {
              if (dominant.filter(value => value === side).length < 2)
                for (const [root, a] of own) if (a.direction === direction) covered.delete(root);
            }
          }
        }
        const pool = looseStudyRoots([...axes].flatMap(([id, a]) =>
          signalStudyGroupUsesV1(rules).includes(a.use) ? [{ id, direction: a.direction }] : []), covered);
        const packets=await residualPackets(database,study,pool);
        if(packets.length){
          const author=template.author;
          const extra=await proposeStudyBook(template,{subject:study.subject,market:study.cut.market,
            objective:redactSignalStudyTextV1(study.name,study.subject),...author.brief,existing:current.motives,task:"Only propose missing mechanisms."},
            packets,bookWriter(database,study,args.agent,packets,"net_")).catch((error:unknown)=>{
              if(error instanceof Error && /^study_(book_(schema|duplicate|evidence|dominance)|agent_refused|agent_answer_(invalid|truncated))$/u.test(error.message))
                return {motives:[]};
              throw error;
            });
          const history=(study.state.book_history??[]) as StudyBook[];
          const proposed=supplementStudyBook(current,history,extra.motives);
          if(proposed.proposed.length){
            await advanceSignalStudyV1(database,study,"plan_ready",{agent_plan:proposed,book_history:[...history,current],
              net_done:true,net_packets:packets});
            return "waiting";
          }
        }
      }
      // Contrast rewrites belong to automatic studies only. The team already
      // chose the wording. Keep the independent support and literal checks.
      const measured=await measureSupport();
      await setAsideSignalStudyMotivesV1(database,study,measured.aside,"members_confirmed",{
        motive_support:measured.support,net_done:true});
      return "continue";
    }
    if (state.contrast_done) {
      // The rewritten motives are asked again; everything else is already in the cache.
      if (await jevPass(database, study, "study_motives_v1", 2, LAYER_READINGS_RESERVE_MICRO_USD) === "waiting") return "waiting";
      // A rewritten motive is narrower: it may keep too few posts to stand, or the same posts as another. Its support is
      // measured again on what it kept, and the study moves on in the same transaction that sets it aside.
      if (!supported) { await advanceSignalStudyV1(database, study, "members_confirmed"); return "continue"; }
      const measured = await measureSupport();
      await setAsideSignalStudyMotivesV1(database, study, measured.aside, "members_confirmed",
        { motive_support: { ...measured.support, after_contrast: true }, motive_support_before_contrast: state.motive_support ?? null });
      return "continue";
    }
    // Before anything is paid for them, a motive too small to stand, or the same reason as a larger one, is set aside, once.
    if (supported && state.motive_support === undefined) {
      const measured = await measureSupport();
      await setAsideSignalStudyMotivesV1(database, study, measured.aside, study.step, { motive_support: measured.support });
      return "continue";
    }
    const motives = await listSignalStudyMotivesV1(database, study.id), memberships = await readSignalStudyMembershipsV1(database, study);
    const sizes = count(memberships.map(row => row.motive_key));
    // Layers are not read yet: here only a motive that holds more than half of the cut is rewritten.
    const dominance = signalStudyDominanceV1({ template, directed_roots: state.directed_roots ?? 0, layer_roots: {},
      motives: motives.map(motive => ({ motive_key: motive.motive_key, layer: motive.layer, roots: sizes[motive.motive_key] ?? 0 })) });
    if (!dominance.rewrite.length) { await advanceSignalStudyV1(database, study, "members_confirmed", { checks: { ...dominance, contrast_applied: false } }); return "continue"; }
    // The rewrite is an improvement, not a requirement: without room for it the study goes on as it is, and says so.
    if (!(study.state.answers as Answers | undefined)?.contrast && studyRemaining(study) < AGENT_STEP_MIN_MICRO_USD + LAYER_READINGS_RESERVE_MICRO_USD) {
      await advanceSignalStudyV1(database, study, "members_confirmed", { checks: { ...dominance, contrast_applied: false, contrast_skipped: "budget" } });
      return "continue";
    }
    // More than half of the cut in one motive points at its definition: it is rewritten in contrast, once.
    const groups = new Map((state.groups ?? []).map(group => [group.group_key, group]));
    const rewrite = motives.filter(motive => dominance.rewrite.includes(motive.motive_key));
    const output = await agentStep({ database, study, agent: args.agent, key: "contrast", system: system("contrast"), schema: SIGNAL_STUDY_CONTRAST_SCHEMA_V1,
      payload: buildSignalStudyContrastPayloadV1({ subject: study.subject,
        rewrite: rewrite.map(motive => ({ motive_key: motive.motive_key, ...wordingOf(motive),
          sample: interleave(motive.group_keys.flatMap(group => groups.has(group) ? [groups.get(group)!] : []), "a", rules.random_sample + rules.far_sample) })),
        neighbours: motives.filter(motive => !dominance.rewrite.includes(motive.motive_key)).map(motive => ({ motive_key: motive.motive_key, ...wordingOf(motive) })) }) });
    const reworded = applySignalStudyContrastV1(output, rewrite.map(motive => motive.motive_key));
    await rewordSignalStudyMotivesV1(database, study, reworded, { contrast_done: true, checks: { ...dominance, contrast_applied: true, reworded: [...reworded.keys()] } });
    return "continue";
  }

  if (study.step === "members_confirmed") {
    // A study counted again under higher lines starts here with the motives of the one it comes from, whose members may
    // now be fewer: their support is measured again on what this count keeps, once, before any layer is read. Nothing is asked.
    // The mark is this study's own: a recount never carries it, so a recount of a recount measures again too.
    if (study.state.recount_of && supported && study.state.support_recounted !== study.id) {
      const measured = await measureSupport();
      await setAsideSignalStudyMotivesV1(database, study, measured.aside, "members_confirmed",
        { motive_support: { ...measured.support, recounted: true }, motive_support_of_source: state.motive_support ?? null, support_recounted: study.id });
      return "continue";
    }
    // The layer is read post by post, on posts confirmed for each motive, twice and blind. A motive takes the layer most
    // of its posts show; agreement is measured over the posts, not over a dozen motives.
    const motives = await listSignalStudyMotivesV1(database, study.id), memberships = await readSignalStudyMembershipsV1(database, study);
    const rows = await readSignalStudyAxesV1(database, study);
    const ofSubject = new Set(rows.filter(row => { const axes = resolveSignalStudyAxesV1(study.subject, row, rules); return axes.direction !== "none" && axes.aggregate === "subject"; })
      .map(row => row.root_id));
    const perMotive = rules.layer_mentions_per_motive ?? 20, chosen = new Map<string, string[]>();
    for (const row of [...memberships].sort((a, b) => a.root_id.localeCompare(b.root_id))) {
      if (!ofSubject.has(row.root_id)) continue;
      const list = chosen.get(row.motive_key) ?? [];
      // Repeatable and spread over the motive: the posts are taken in the order of a hash of their id.
      list.push(row.root_id); chosen.set(row.motive_key, list);
    }
    const order = (motive_key: string, root_id: string) => hash(`${study.id}:${motive_key}:${root_id}`);
    const picked = [...chosen].flatMap(([motive_key, roots]) => roots.sort((a, b) => order(motive_key, a).localeCompare(order(motive_key, b))).slice(0, perMotive)
      .map(root_id => ({ motive_key, root_id })));
    const texts = new Map<string, string>();
    const wanted = [...new Set(picked.map(item => item.root_id))];
    for (let from = 0; from < wanted.length; from += 500) {
      for (const row of await readSignalStudyRootsV1(database, study, wanted.slice(from, from + 500), { vectors: false })) texts.set(row.root_id, template.author ? redactSignalStudyTextV1(row.text,study.subject) : row.text);
      await renewSignalStudyV1(database, study);
    }
    const posts: SignalStudyLayerPostV1[] = picked.flatMap((item, index) => texts.has(item.root_id)
      ? [{ id: `p${index + 1}`, motive_key: item.motive_key, text: cutSignalStudyTextV1(texts.get(item.root_id)!, 600) }] : []);
    const layer_sources:Array<{motive:string;layer:string;proof:string;root_id:string}>=[];
    let stability: Record<string, unknown> = { unit: "posts", n: 0, kappa: null, agreement: null }, literal: ReturnType<typeof signalStudyMotiveLiteralV1> | null = null;
    if (posts.length) {
      const named = motives.map(motive => ({ motive_key: motive.motive_key, ...wordingOf(motive) }));
      // Kept under their own names: a study made before the layer was read by post holds readings by motive under the
      // old ones, in another shape, and takes these readings again instead of failing on them.
      const request = (order: "layers_a" | "layers_b") => ({
        key: "post_" + order, system: system("layers"), schema: signalStudyMentionLayersSchemaV1(template),
        payload: buildSignalStudyMentionLayersPayloadV1({ template, subject: study.subject, motives: named, posts, order }),
        // Keep the request and the reserved allowance identical.
        author: { model: SONNET_JSON_AGENT_MODEL_V1, max_tokens: layerTokens(posts) },
      });
      const requests = { layers_a: request("layers_a"), layers_b: request("layers_b") };
      const reserve = Object.values(requests).reduce((total, item) => total + sonnetJsonCostMicroUsdV1({
        input_tokens: Buffer.byteLength(item.payload + item.system + JSON.stringify(item.schema)) + 4096,
        output_tokens: item.author.max_tokens,
      }, authorPrice(item.author.model)), 0);
      const reading = async (key: keyof typeof requests) => applySignalStudyMentionLayersV1({ posts,
        output: await agentStep({ database, study, agent: args.agent, ...requests[key] }) });
      const [first, second] = await writeStudyPair(reading, studyRemaining(study), reserve);
      const readings=[first,second];
      const agreement = signalStudyMentionKappaV1(first, second), both = decideSignalStudyMotiveLayersV1({ template, posts, readings: [first, second] });
      // A motive the two readings leave without a layer gets a third reading of its posts, and the three decide.
      const open = both.filter(item => item.layer === "unclear").map(item => item.motive_key);
      let decided = both, tiebreak: { motives: string[]; settled: string[] } | null = null;
      if (rules.layer_tiebreak_reading && open.length && studyRemaining(study) >= AGENT_STEP_MIN_MICRO_USD) {
        const again = posts.filter(post => open.includes(post.motive_key));
        const third = applySignalStudyMentionLayersV1({ posts: again, output: await agentStep({ database, study, agent: args.agent, key: "post_layers_c",
          author:{model:SONNET_JSON_AGENT_MODEL_V1,max_tokens:layerTokens(again)},
          system: system("layers"), schema: signalStudyMentionLayersSchemaV1(template),
          payload: buildSignalStudyMentionLayersPayloadV1({ template, subject: study.subject, motives: named.filter(motive => open.includes(motive.motive_key)), posts: again, order: "layers_c" }) }) });
        readings.push(third);
        const settled = decideSignalStudyMotiveLayersV1({ template, posts: again, readings: [first, second, third], lead: rules.layer_tiebreak_margin });
        decided = both.map(item => settled.find(other => other.motive_key === item.motive_key) ?? item);
        tiebreak = { motives: open, settled: settled.filter(item => item.layer !== "unclear").map(item => item.motive_key) };
      }
      if(template.author){
        const approved=(study.state.agent_plan as StudyBook).motives;
        decided=decided.map(item=>{
          const choice=approved.find(m=>m.key===item.motive_key);
          return choice?{...item,layer:choice.layer,permission:signalStudyPermissionForLayerV1(template,choice.layer)}:item;
        });
      }
      // Keep the exact post selected by the reading in private state. A
      // matching substring on a different post cannot substantiate a layer.
      for(const item of decided){
        for(const proof of item.proofs){
          const post=posts.find(p=>p.motive_key===item.motive_key && readings.some(reading=>{
            const vote=reading.get(p.id);
            return vote?.layer===item.layer && vote.proof===proof;
          }));
          if(post)layer_sources.push({motive:item.motive_key,layer:item.layer,proof,root_id:picked[Number(post.id.slice(1))-1]!.root_id});
        }
      }
      await setSignalStudyMotiveLayersV1(database, study, decided.map(item => ({ motive_key: item.motive_key, layer: item.layer, permission: item.permission,
        layer_record: { unit: "posts", posts: item.posts, votes: item.votes, share: item.share, proofs: item.proofs } })));
      // A motive whose posts the two readings mostly found not about consuming the subject is set aside below.
      if (rules.motive_literal_min !== undefined) literal = signalStudyMotiveLiteralV1({ posts, readings: [first, second], min: rules.motive_literal_min });
      const without = [...first.values(), ...second.values()].filter(item => item.downgraded !== null).length;
      stability = { unit: "posts", n: agreement.n, kappa: agreement.kappa, agreement: agreement.agreement, kappa_min: rules.kappa_min,
        readings_without_literal_proof: without, motives_without_majority: decided.filter(item => item.layer === "unclear").map(item => item.motive_key),
        ...(tiebreak ? { third_reading: tiebreak } : {}) };
    }
    // Reported, not acted on: a layer that holds more than half of the cut.
    const aside = new Set((literal ?? []).filter(item => !item.stands).map(item => item.motive_key));
    const listed = await listSignalStudyMotivesV1(database, study.id), wording = new Map(listed.map(motive => [motive.motive_key, motive.wording]));
    const after = listed.filter(motive => !aside.has(motive.motive_key)), layerOf = new Map(after.map(motive => [motive.motive_key, motive.layer]));
    const inLayer = new Map<string, Set<string>>();
    for (const row of memberships) {
      if (aside.has(row.motive_key)) continue;
      const layer = layerOf.get(row.motive_key) ?? "unclear", roots = inLayer.get(layer); if (roots) roots.add(row.root_id); else inLayer.set(layer, new Set([row.root_id]));
    }
    // Counted here, not taken from an earlier step: a study counted again under new lines starts at this step.
    const directedNow = rows.filter(row => resolveSignalStudyAxesV1(study.subject, row, rules).direction !== "none").length;
    const dominant_layers = [...inLayer].filter(([, roots]) => roots.size / Math.max(1, directedNow) > rules.dominance_max).map(([layer]) => layer).sort();
    const checked = { layer_sources, layer_stability: stability, checks: { ...(study.state.checks as Record<string, unknown> | undefined ?? {}), dominant_layers } };
    // The motives set aside leave in the same write that moves the study on, so a restart never reads the layers of other posts.
    if (literal) await setAsideSignalStudyMotivesV1(database, study, [...aside].sort(), "checked",
      { ...checked, literal_use: { min: rules.motive_literal_min, motives: describeSignalStudyMotiveLiteralV1(literal, wording) } });
    else await advanceSignalStudyV1(database, study, "checked", checked);
    return "continue";
  }

  if (study.step === "checked") {
    await finishSignalStudyV1(database, study, { status: "completed", output: await buildStudyOutput(database, study) });
    return "done";
  }
  return "done";
}

/** The directional result of a study. Every number is counted here; nothing in it was written by the agent except names, definitions and layers. */
async function buildStudyOutput(database: Database, study: SignalStudyV1): Promise<Record<string, unknown>> {
  const template = study.methodology, rules = signalStudyRulesOfV1(study);
  const [rows, sizes, motives] = await Promise.all([
    readSignalStudyAxesV1(database, study), countSignalStudyCutV1(database, study), listSignalStudyMotivesV1(database, study.id),
  ]);
  const base = signalStudyBaseReceiptV1(study);
  const axes = new Map<string, SignalStudyAxesV1>(rows.map(row => [row.root_id, resolveSignalStudyAxesV1(study.subject, row, rules)]));
  const [memberships, brand, passes] = await Promise.all([
    motives.length ? readSignalStudyMembershipsV1(database, study) : [], readSignalStudyBrandAnswersV1(database, study), readSignalStudyPassesV1(database, study),
  ]);
  const members = new Map<string, string[]>();
  for (const row of memberships) { const list = members.get(row.motive_key); if (list) list.push(row.root_id); else members.set(row.motive_key, [row.root_id]); }
  const directed = rows.filter(row => axes.get(row.root_id)!.direction !== "none"), assigned = new Set(memberships.map(row => row.root_id));
  const subjectRoots = new Set(directed.filter(row => axes.get(row.root_id)!.aggregate === "subject").map(row => row.root_id));
  const subjects = template.named_targets ? studySubjects(study.subject) : undefined;
  const matrix = subjects && subjectMatrix(subjects, directed, axes);
  // Texts and where they were published are read once, for the roots that carry a motive.
  const meta = new Map<string, Evidence>();
  const market = signalStudyCutMarketV1(study.cut);
  const chosen = !!market && signalStudyMarketModeV1(market) === "chosen";
  const places = new Map((await readSignalStudyMarketLabelsV1(database, study, true)).map(label =>
    [label.root_id, placement({ country: null, country_source: null }, label, market?.countries, chosen)]));
  const totals = market ? Object.entries(count([...places.values()].flatMap(p => p.country ? [p.country] : [])))
    .map(([country, mentions]) => ({ country, mentions })) : await studyCountryTotals(database, study);
  const countries = quoteCountries(market?.countries ?? [], totals);
  const verbatims_by_country: Record<string, Record<string, Verbatim[]>> = Object.fromEntries(countries.map(code => [code, {}]));
  const sources = (study.state.layer_sources ?? []) as Parameters<typeof layerProofs>[2];
  const needed = [...new Set([...assigned, ...subjectRoots, ...sources.map(item => item.root_id)])];
  const evidence = await signalStudyEvidenceReaderV1(database, study);
  for (let from = 0; from < needed.length; from += 1000) {
    for (const row of await evidence(needed.slice(from, from + 1000))) meta.set(row.root_id, row);
    if (!await renewSignalStudyV1(database, study)) throw new Error("study_lease_lost");
  }
  const topics = new Map<string, string[]>();
  for (let from = 0; from < needed.length; from += 2000) {
    for (const row of await readSignalStudyTopicMembershipsV1(database, study, needed.slice(from, from + 2000))) {
      const list = topics.get(row.root_id); if (list) list.push(row.topic_key); else topics.set(row.root_id, [row.topic_key]);
    }
  }
  const topic_direction = template.topic_direction && topicDirection(subjectRoots, topics, axes, template.topic_direction, study.cut.stance === "position");
  const month = (value: string | null) => value ? value.slice(0, 7) : "unknown";
  const top = (totals: Record<string, number>, limit: number) => Object.entries(totals).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, limit).map(([key, mentions]) => ({ key, mentions }));
  const motiveRows = motives.map(motive => {
    const all = members.get(motive.motive_key) ?? [], own = all.filter(root => subjectRoots.has(root));
    const directions = count(own.map(root => axes.get(root)!.direction));
    const dominant = rules.direction_balance && studyDominantDirection({ trigger: directions.trigger ?? 0,
      barrier: directions.barrier ?? 0, tension: directions.mixed ?? 0 }, rules.direction_balance.dominant_share);
    const candidates = own.flatMap(root => {
      const row = meta.get(root);
      const candidate = row && quoteCandidate(study.id, motive.motive_key, row, axes.get(root)!.direction,
        places.get(root) ?? placement(row));
      return candidate ? [candidate] : [];
    });
    const verbatims = selectQuotes(candidates, rules.verbatims_per_motive);
    for (const [code, quotes] of countryQuotes(candidates, countries)) verbatims_by_country[code]![motive.motive_key] = quotes;
    const layer_proofs = layerProofs(study.id, motive, sources, meta);
    return { motive_key: motive.motive_key, wording: motive.wording, layer: motive.layer, permission: motive.permission, layer_record: motive.layer_record, layer_proofs,
      ...(matrix ? { by_subject: matrix(all) } : {}),
      ...(dominant ? { dominant_direction: dominant } : {}),
      mentions: own.length, share_of_directed: subjectRoots.size ? own.length / subjectRoots.size : 0,
      mentions_with_trigger_signal: directions.trigger ?? 0, mentions_with_barrier_signal: directions.barrier ?? 0, mentions_with_tension: directions.mixed ?? 0,
      ...(template.author?{by_target:count(all.map(root=>axes.get(root)?.target??"other"))}:{}),
      competitor_mentions: all.filter(root => axes.get(root)?.aggregate === "competitor").length,
      // Of its mentions, those where a competing brand stood for the category: counted, and shown apart.
      mentions_competitor_as_category: own.filter(root => axes.get(root)!.competitor_as_category).length,
      by_channel: top(count(own.map(root => meta.get(root)?.platform ?? "unknown")), 8), by_month: top(count(own.map(root => month(meta.get(root)?.published_at ?? null))), 36)
        .sort((a, b) => a.key.localeCompare(b.key)), listening_topics: top(count(own.flatMap(root => topics.get(root) ?? [])), 6), verbatims };
  }).sort((a, b) => b.mentions - a.mentions || a.motive_key.localeCompare(b.motive_key));
  const layers = template.layers.map(layer => {
    const own = motiveRows.filter(motive => motive.layer === layer.key), mentions = new Set(own.flatMap(motive => (members.get(motive.motive_key) ?? []).filter(root => subjectRoots.has(root)))).size;
    return { layer: layer.key, permission: layer.permission, motives: own.length, mentions, share_of_directed: subjectRoots.size ? mentions / subjectRoots.size : 0 };
  });
  // The balance of directions about the subject at the study's lines and at the common line, where no direction has a
  // lower line than the rest: a template that lowers one line shows how much of its balance comes from that.
  const common = signalStudyCommonLineRulesV1(rules), atCommon = new Map(rows.map(row => [row.root_id, resolveSignalStudyAxesV1(study.subject, row, common)]));
  const balance = (of: (root: string) => SignalStudyAxesV1) => {
    const directions = count(rows.flatMap(row => { const read = of(row.root_id); return read.direction !== "none" && read.aggregate === "subject" ? [read.direction] : []; }));
    return { trigger: directions.trigger ?? 0, barrier: directions.barrier ?? 0, mixed: directions.mixed ?? 0,
      trigger_per_barrier: directions.barrier ? (directions.trigger ?? 0) / directions.barrier : null };
  };
  const counted = balance(root => axes.get(root)!);
  const both = rules.direction_balance && studyHasBothDirections(counted, rules.direction_balance.min_per_side, motiveRows);
  const barrierShare = subjectRoots.size ? directed.filter(row => subjectRoots.has(row.root_id) && axes.get(row.root_id)!.direction === "barrier").length / subjectRoots.size : null;
  // The guard of the methodology: a direction that takes more than its share of the cut means the rules read too much.
  const directionShares = Object.fromEntries(Object.entries(count(directed.map(row => axes.get(row.root_id)!.direction))).map(([key, mentions]) => [key, mentions / rows.length]));
  const tooWide = rules.direction_share_max === undefined ? [] : Object.entries(directionShares).filter(([, share]) => share > rules.direction_share_max!).map(([key]) => key).sort();
  // The brand's own questions, crossed with the study's counts. Read from the answers the listening already has.
  const brandCross = signalStudyBrandCrossV1({ questions: brand.questions, answers: brand.rows,
    posts: rows.map(row => ({ root_id: row.root_id, about_the_subject: subjectRoots.has(row.root_id), direction: axes.get(row.root_id)!.direction })) });
  return {
    contract_version: "signal-study-output-v1", features: [...(motiveRows.some(motive => motive.verbatims.length) ? ["quotes_v2"] : []),
      ...(motiveRows.some(motive => motive.layer_proofs.length) ? ["layer_proofs"] : []),
      ...(Object.values(verbatims_by_country).some(byMotive => Object.values(byMotive).some(quotes => quotes.length)) ? ["quotes_by_country"] : []),
      ...(both ? ["both_directions"] : []),
      ...(subjects ? ["subjects"] : []), ...(topic_direction ? ["topic_direction"] : [])],
    ...(subjects ? { subjects } : {}), ...(topic_direction ? { topic_direction } : {}), status: rules.output_status, generated_at: new Date().toISOString(),
    methodology: { key: template.key, version: template.version }, subject: study.subject,
    // The lines this study raised over the template's, with their evidence, and the study it was counted again from.
    ...(study.cut.direction_lines ? { direction_lines: study.cut.direction_lines } : {}), ...(study.state.recount_of ? { recount_of: study.state.recount_of } : {}), ...(study.state.recount ? { recount: study.state.recount } : {}),
    cut: { ...study.cut, mentions: sizes.cut_roots, corpus_mentions: sizes.corpus_roots, share_of_corpus: sizes.corpus_roots ? sizes.cut_roots / sizes.corpus_roots : 0,
      answered: rows.length,
      // The base the study counted on, beside what it would have counted on the whole category. The universe says what
      // left and why, and carries the digest of the mentions that left; the list itself is never part of this receipt.
      ...(base ? { category_base: { ...base, mentions_on_whole_category: sizes.whole_cut_roots ?? sizes.cut_roots, mentions_on_base: sizes.cut_roots } } : {}),
      // What a scoped cut kept when it started: the posts its lexicon named, and the topics of the category it added.
      ...(typeof study.state.scope_lexicon === "number" ? { scope: { from_lexicon: study.state.scope_lexicon, kept: study.state.lexicon_matched ?? null,
        category_topics: study.state.category_topics ?? null,
        // The comments that entered for the publication they reply to, in a study that counts the thread.
        ...(study.state.scope_parent ? { from_parent_publication: (study.state.scope_parent as { added: number }).added } : {}),
        // What left for sitting only in topics outside the brand's subject, in a study that leaves them out: null when no
        // reviewed map on the study's own map could say.
        ...("scope_outside" in study.state ? { outside_topics: study.state.scope_outside ?? null } : {}) } } : {}),
      // The market: what stayed and what left for its country, and why. Without countries, nothing left for it.
      ...(study.cut.market ? { market: await countSignalStudyMarketV1(database, study) } : {}) },
    axes: { direction: count(rows.map(row => axes.get(row.root_id)!.direction)),
      // Directions the classifier gave below the line that makes them count: kept, read as none.
      direction_probable: count(rows.flatMap(row => axes.get(row.root_id)!.direction_probable ? [axes.get(row.root_id)!.direction_probable!] : [])), target: count(rows.map(row => row.target)), use: count(rows.map(row => row.use)),
      counted_as: count(directed.map(row => axes.get(row.root_id)!.aggregate)) },
    // The counts by each answer of the brand's own questions (who speaks, where, whatever the brand asks of every mention).
    ...(brandCross.length ? { brand_questions: brandCross } : {}),
    // Motives were discovered on more posts than are counted: those with a direction sure enough to group, below the line that counts.
    discovery: { grouped_mentions: Number(study.state.pool_roots ?? 0), of_them_counted: Number(study.state.pool_roots ?? 0) - Number(study.state.pool_discovery_only_roots ?? 0),
      of_them_only_for_discovery: Number(study.state.pool_discovery_only_roots ?? 0),
      // How each side of the pool was grouped, when posts that pull and posts that hold back are grouped apart.
      ...(study.state.grouping ? { grouping: study.state.grouping } : {}) },
    directed: { mentions: directed.length, about_the_subject: subjectRoots.size,
      // How the posts that count toward the subject were used, as the use question read them.
      about_the_subject_by_use: count(directed.filter(row => subjectRoots.has(row.root_id)).map(row => row.use)),
      // Whom they were about. A competing brand that stood for the category counts toward it and is kept apart here.
      about_the_subject_by_target: count(directed.filter(row => subjectRoots.has(row.root_id)).map(row => row.target)),
      competitor_as_category: [...subjectRoots].filter(root => axes.get(root)!.competitor_as_category).length, with_a_motive: [...assigned].filter(root => subjectRoots.has(root)).length,
      without_a_motive: [...subjectRoots].filter(root => !assigned.has(root)).length },
    // The balance of direction depends in part on how the corpus was collected, so its base rates travel with it.
    query_bias: { note: "direction_balance_depends_on_the_corpus_query", cut_share_of_corpus: sizes.corpus_roots ? sizes.cut_roots / sizes.corpus_roots : null,
      directed_share_of_cut: rows.length ? directed.length / rows.length : null, barrier_share_of_directed: barrierShare,
      direction_share_of_cut: directionShares, directions_over_the_share_allowed: tooWide },
    direction_balance: { counted,
      at_the_common_line: { line: rules.direction_min_probability, ...balance(root => atCommon.get(root)!) },
      counted_below_the_common_line: [...subjectRoots].filter(root => atCommon.get(root)!.direction === "none").length },
    layer_stability: study.state.layer_stability ?? null, checks: study.state.checks ?? null, naming: study.state.naming ?? null,
    // Motives set aside before the result, each with its words and why: too small, matching a larger one (set aside, not
    // merged: the larger keeps only its own posts), or not about consuming the subject.
    ...(study.state.motive_support ? { motive_support: study.state.motive_support } : {}),
    ...(study.state.motive_support_before_contrast ? { motive_support_before_contrast: study.state.motive_support_before_contrast } : {}),
    ...(study.state.motive_support_of_source ? { motive_support_of_source: study.state.motive_support_of_source } : {}), ...(study.state.literal_use ? { literal_use: study.state.literal_use } : {}),
    motives: motiveRows, layers, verbatims_by_country,
    ...(template.author?{priorities:studyPriorities(motiveRows,count(directed.map(row=>axes.get(row.root_id)!.target)),rules)}:{}),
    competitor: { mentions: directed.filter(row => axes.get(row.root_id)!.aggregate === "competitor").length,
      motives: motiveRows.filter(motive => motive.competitor_mentions > 0).map(motive => ({ motive_key: motive.motive_key, mentions: motive.competitor_mentions })) },
    series: top(count(directed.filter(row => subjectRoots.has(row.root_id)).map(row => `${month(meta.get(row.root_id)?.published_at ?? null)}|${axes.get(row.root_id)!.direction}`)), 200)
      .map(item => ({ period: item.key.split("|")[0], direction: item.key.split("|")[1], mentions: item.mentions })).sort((a, b) => `${a.period}${a.direction}`.localeCompare(`${b.period}${b.direction}`)),
    spent_micro_usd: study.spent_micro_usd,
    // What each pass of the classifier asked and cost: the market apart from the three questions and from the motives.
    passes,
  };
}

/** Runs queued studies. Off unless `NOISIA_SIGNAL_LISTENING_ENABLED=true`. */
export function startSignalStudyDrainerV1(options: { database?: Database; env?: NodeJS.ProcessEnv; interval_ms?: number; agent?: SonnetJsonAgentV1 } = {}) {
  const env = options.env ?? process.env;
  let ready = false, agent = options.agent;
  let previousWorkspace: string | undefined;
  const tick = async () => {
    if (env.NOISIA_SIGNAL_LISTENING_ENABLED !== "true") return;
    const database = options.database ?? (await import("../db/client")).pool;
    ready ||= Boolean((await database.query("SELECT to_regclass('signal_studies') IS NOT NULL ready")).rows[0]?.ready);
    if (!ready) return;
    const study = await claimSignalStudyV1(database, undefined, previousWorkspace);
    if (!study) return;
    previousWorkspace = study.workspace_id;
    agent ??= createSonnetJsonAgentV1({ apiKey: env.NOISIA_MASS_LABELING_ANTHROPIC_API_KEY ?? env.ANTHROPIC_API_KEY ?? "" });
    let owned = true;
    const beat = setInterval(() => void renewSignalStudyV1(database, study).then(result => { owned &&= result; }).catch(() => undefined), 60_000); beat.unref?.();
    try {
      // Yield at a durable step boundary. Never release a lease mid-call.
      const outcome = await stepSignalStudyV1({ database, study, agent });
      if (outcome === "done") { console.log(`[study] ${study.id} finished`); return; }
      if (!owned) { console.warn(`[study] ${study.id} lease lost`); return; }
      await releaseSignalStudyV1(database, study);
      return outcome;
    } catch (error) {
      const known = error instanceof Error && /^(?:study|listening)_[a-z0-9_]{1,70}$/u.test(error.message) ? error.message : null;
      // A failure that is not one of the study's own (a database hiccup, a provider outage) is tried again a few times.
      const transient = error instanceof Error && "retryBeforeStart" in error && error.retryBeforeStart === true;
      if ((!known || transient) && await countSignalStudyStumbleV1(database, study).catch(() => MAX_STUMBLES + 1) <= MAX_STUMBLES) {
        console.warn(`[study] ${study.id} stumbled; it will be tried again`);
        await releaseSignalStudyV1(database, study).catch(() => undefined);
        return;
      }
      const code = known ?? signalStudyErrorCodeV1(error);
      console.warn(`[study] ${study.id} failed: ${code}`);
      await finishSignalStudyV1(database, study, { status: "failed", error_code: code }).catch(() => undefined);
    } finally { clearInterval(beat); }
  };
  return pollListeningLanesV1(2, options.interval_ms ?? 10_000, tick, "study");
}

/** Estimate one reading per potential residual cluster plus consolidation.
 * Budget for the configured output allowance, with the live cap enforced on each request. */
export function residualEstimate(template:SignalStudyV1["methodology"], size:number) {
  const {author, rules}=template;
  if(!author || size<rules.min_group)return 0;
  const groups=Math.min(rules.max_groups,Math.max(1,Math.floor(size/rules.roots_per_group)));
  const tokens=Math.ceil(groups*author.sample_size*(author.excerpt_length+120)/3.2);
  return sonnetJsonCostMicroUsdV1({input_tokens:tokens+4096*(groups+1),output_tokens:(groups+1)*author.max_tokens},
    authorPrice(author.model));
}

/** The classifier sees the eligible cut. Only a bounded sample of every
 * sufficiently large residual vector cluster goes to the author. */
async function residualPackets(database:Database,study:SignalStudyV1,pool:{id:string;direction:string}[]):Promise<BookPacket[]> {
  const {author,rules}=study.methodology;
  if(!author || pool.length<rules.min_group)return [];
  const samples:BookSource[]=[];
  const dimensions=1024;
  const vectors=new Float32Array(pool.length*dimensions);
  const axes=new Map((await readSignalStudyAxesV1(database,study)).map(row=>[row.root_id,row]));
  for(let i=0;i<pool.length;i+=500){
    const batch=pool.slice(i,i+500);
    for(const row of await readSignalStudyRootsV1(database,study,batch.map(root=>root.id),{vectors:true})){
      if(row.vector?.length!==dimensions)continue;
      const item=axes.get(row.root_id)!;
      vectors.set(row.vector,samples.length*dimensions);
      samples.push({id:"n"+hash(study.id+row.root_id).slice(0,20),direction:resolveSignalStudyAxesV1(study.subject,item,signalStudyRulesOfV1(study)).direction,
        target:item.target,network:row.platform??"other",topics:[],
        text:cutSignalStudyTextV1(redactSignalStudyTextV1(row.text,study.subject),author.excerpt_length)});
    }
    if(!await renewSignalStudyV1(database,study))throw new Error("study_lease_lost");
  }
  if(samples.length<rules.min_group)return [];
  const groups=Math.min(rules.max_groups,Math.max(1,Math.floor(samples.length/rules.roots_per_group)));
  const {assignments,similarities}=clusterSignalListeningOrphansV1({
    vectors:vectors.subarray(0,samples.length*dimensions),dimensions,groups});
  const clusters=new Map<number,number[]>();
  assignments.forEach((group,i)=>{
    const list=clusters.get(group)??[];
    list.push(i);clusters.set(group,list);
  });
  return [...clusters].filter(([,ids])=>ids.length>=rules.min_group).map(([group,ids])=>({
    stratum:"cluster_"+group,extracts:ids.sort((a,b)=>similarities[b]!-similarities[a]!)
      .slice(0,author.sample_size).map(i=>samples[i]!)
  }));
}
