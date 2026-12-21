/**
 * Operator entry for Listening JEV runs. Environment comes from the caller
 * (for UAT: `railway run -s workers-uat -e uat -- pnpm ...`); nothing is read
 * from or written to a file, and no secret or identifier is printed.
 *
 *   request  --workspace <uuid> --map <uuid> --roots <n> --cap-usd <n>   queue a run for the workers
 *   status   --run <uuid>                                                print its receipt
 *   local    --run <uuid>                                                process it in this process
 *   requeue  --run <uuid> [--cap-usd <n>]                                resume a failed or capped run
 *   import   --workspace <uuid> --map <uuid>                             copy the R15 answers into the cache (no provider call)
 *   estimate --workspace <uuid> --actor <uuid>                           what a listening pass would ask now
 *   question --workspace <uuid> --actor <uuid> --file <json>             add or replace one question with options
 *   listen   --workspace <uuid> --actor <uuid> --cap-usd <n>             queue a listening pass (asks only what is pending)
 *   metrics  --workspace <uuid> --actor <uuid> --question <key>          distribution of one question
 *   focus    --workspace <uuid> --actor <uuid> --cap-usd <n> [--key <text>] [--roots-file <file>]   queue the pass that labels each mention of the category as about it or in passing
 *   focus-comments-estimate --workspace <uuid> --actor <uuid> [--roots-file <file>]   what asking the question about the category of the comments under a publication that names it would cost (asks nothing)
 *   focus-comments --workspace <uuid> --actor <uuid> --cap-usd <n> [--key <text>] [--roots-file <file>]   queue that pass: each such comment, with its publication in front
 *   position --workspace <uuid> --actor <uuid> --cap-usd <n> [--key <text>] [--roots-file <file>]   queue the pass that asks support and opposition of each mention of the category (a brand marked as position)
 *   study-stance --workspace <uuid> --actor <uuid> [--set consumption|position]   how the brand's subject is talked about: read it, or set it as a person
 *   focus-universe --workspace <uuid>                                    how many mentions of the category carry each label, and the universe a count is made on
 *   focus-labels --workspace <uuid> --roots-file <file> --out <file>     write the label of the given mentions to a private file
 *   focus-activation --workspace <uuid>                                  the lines the brand turned on, with their evidence
 *   focus-activate --workspace <uuid> --actor <uuid> --file <json>       turn lines on, each with its evidence (`{"article:long":{"line":0.9,"evidence":{...}}}`); `{}` turns them all off
 *   cycle    --workspace <uuid> --actor <uuid> [--cap-usd <n>]           queue the automatic discovery loop
 *   cycle-status --cycle <uuid>                                          rounds, signals and spending of a loop
 *   cycle-set-aside --workspace <uuid> --actor <uuid> --cycle <uuid> --reason <text>   set the last finished loop aside: the map goes back to the loop before it
 *   cycle-local  --cycle <uuid> [--steps <n>]                            advance a loop in this process (no JEV pass)
 *   study    --workspace <uuid> --actor <uuid> --name <text> --subject-file <json> --cap-usd <n> [--lexicon-file <json>]   queue a study
 *   study-recount --workspace <uuid> --actor <uuid> --study <uuid> --name <text> --cap-usd <n> [--template r16b-v3.7 | --default-template] [--direction-lines-file <json>]
 *                                                                        count a finished study again without asking anything
 *   study-continue --workspace <uuid> --actor <uuid> --study <uuid> [--cap-usd <n>]   go on with a study that stopped; with --cap-usd, under that ceiling (never below what it spent)
 *   study-status --study <uuid>                                          steps, counts and spending of a study
 *   study-local  --study <uuid> [--steps <n>]                            advance a study in this process (no JEV pass)
 *   study-requeue --study <uuid>                                         put a failed study back in the queue; paid steps are kept
 *   cycle-continue --cycle <uuid>                                        go on with a loop that reached its ceiling, under a new one
 *   promote  --workspace <uuid> --actor <uuid> --study <uuid> --motives <key,key>   carry motives to the defined topics
 *   map-extend --workspace <uuid> --actor <uuid>                          after a new load, extend the map the brand listens on to today's corpus: same topics, old mentions kept as they are, new ones added
 *   map-add-load --workspace <uuid> --actor <uuid> [--key <text>] [--cap-usd <n>]   the same, and its new mentions are sent to be classified; the extended map becomes the brand's when that finishes
 *   map-status --workspace <uuid> --actor <uuid>                          the latest map, its classification, the map the brand is served from, and what a load not yet added would bring
 *   monitoring-keep --workspace <uuid> [--segment <name>]                keep the default view of the Monitoring page of the brand's served map (without --segment: its four segments)
 *   map-attributes --workspace <uuid> [--map <uuid>]                     keep the country and the label of every mention of a map (without --map: of the brand's served maps that are behind)
 *   map-attributes-status --workspace <uuid> --map <uuid>               what is kept for a map: counts by country and label, when it was written, whether it is up to date
 *   carry-answers --workspace <uuid> --actor <uuid> --from-map <uuid>     hand over to the map the brand listens on today the answers its mentions have on an earlier map, where their text is the same
 *   map-scope --workspace <uuid> --actor <uuid> (--topic <key> | --theme <key>) --outside true|false [--reason <text>]   mark a topic or a theme of the reviewed map as outside the brand's subject, or take the mark back
 *   export   --workspace <uuid> --actor <uuid> --out <dir> [--study <uuid>] [--with-quotes]   write the reviewed map, the study and one line per mention to private files
 */
import pg from "pg";
import { randomUUID } from "node:crypto";
import { createWriteStream, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { once } from "node:events";
import { join } from "node:path";
import {
  applySignalListeningHumanEditV1, carrySignalListeningAnswersV1, SIGNAL_MENTION_CATEGORY_FOCUS_V1, extendMassLabelingMapV1, findSignalMentionAttributesBehindV1, loadSignalMentionAttributeStateV1, refreshSignalMentionAttributesV1, loadMassLabelingProductStatusV2, requestMassLabelingExtensionV2, readSignalListeningMapV1, readSignalListeningMentionTopicsV1, readSignalStudyAxesV1, readSignalStudyBrandAnswersV1, readSignalStudyMarketLabelsV1, readSignalStudyMembershipsV1, signalStudyRulesOfV1,
  claimSignalStudyV1, getSignalStudyV1, listSignalStudyMotivesV1, promoteSignalStudyMotivesV1, releaseSignalStudyV1, renewSignalStudyV1, recountSignalStudyV1, requestSignalStudyV1, requeueSignalStudyV1,
  claimSignalListeningCycleV1, continueSignalListeningCycleV1, getSignalListeningCycleV1, releaseSignalListeningCycleV1, renewSignalListeningCycleV1, requestSignalListeningCycleV1, setAsideSignalListeningCycleV1,
  claimSignalListeningRunV1, estimateSignalListeningV1, getSignalListeningRunV1, getSignalListeningStateV1, importSignalListeningLegacyAnswersV1,
  readSignalListeningQuestionMetricsV1, requestSignalListeningRunV1, requestSignalListeningV1, requeueSignalListeningRunV1,
  saveSignalListeningQuestionsV1, SIGNAL_LISTENING_DEFAULT_PRICE_V1,
  activateSignalCategoryFocusV1, reconcileStudyDispatch, continueSignalStudyV1, estimateSignalCategoryFocusCommentsV1, requestSignalCategoryFocusCommentsV1, refreshSignalWorkspaceMonitoringAggregateV1, SIGNAL_MONITORING_SEGMENTS_V1, type SignalMonitoringSegmentV1, getSignalStudyStanceV1, setSignalStudyStanceV1, requestSignalPositionDirectionV1, readSignalCategoryFocusActivationV1, readSignalCategoryFocusLabelsV1, readSignalCategoryScopeV1, readSignalCategoryUniverseV1, requestSignalCategoryFocusV1,
} from "@noisia/db";
import { resolveSignalStudyAxesV1, SIGNAL_STUDY_DEFAULT_TEMPLATE_V1, SIGNAL_STUDY_TB_TEMPLATE_V3_13, SIGNAL_STUDY_TB_TEMPLATE_V3_6, SIGNAL_STUDY_TB_TEMPLATE_V3_7, SIGNAL_STUDY_TB_TEMPLATE_V3_8, SIGNAL_STUDY_TB_TEMPLATE_V3_9, SIGNAL_STUDY_TB_TEMPLATE_V3_10, SIGNAL_STUDY_TB_TEMPLATE_V3_11, SIGNAL_STUDY_TB_TEMPLATE_V3_12 } from "@noisia/query-engine";
import { createJevAccountRateLimiter } from "../src/providers/jev-account-rate-limit";
import { createJevPacedClientV1, createLocalJevRateLimiterV1 } from "../src/providers/jev-paced-client";
import { createListeningRawStoreV1, processSignalListeningRunV1, readListeningJevSettingsV1 } from "../src/workers/signal-listening-job";
import { createSonnetListeningReviewerV1, stepSignalListeningCycleV1 } from "../src/workers/signal-listening-cycle-job";
import { createSonnetJsonAgentV1 } from "../src/providers/sonnet-json-agent";
import { stepSignalStudyV1 } from "../src/workers/signal-study-job";
import { signalMonitoringTimezoneV1 } from "../src/workers/signal-monitoring-aggregates-job";

const [mode, ...rest] = process.argv.slice(2);
const flag = (name: string) => { const index = rest.indexOf(`--${name}`); return index >= 0 ? rest[index + 1] : undefined; };
const required = (name: string) => flag(name) ?? (() => { throw new Error(`--${name} is required`); })();
if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required");
const ssl = ["0", "false", "off", "disable"].includes((process.env.DATABASE_SSL ?? "").toLowerCase()) ? false : { rejectUnauthorized: false };
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, ssl, max: 4 });

function report(run: NonNullable<Awaited<ReturnType<typeof getSignalListeningRunV1>>>) {
  console.log(JSON.stringify({ status: run.status, kind: run.kind, roots_done: run.roots_done, roots_failed: run.roots_failed,
    pages: run.pages, input_tokens: run.input_tokens, spent_usd: run.spent_micro_usd / 1e6, cap_usd: run.cap_micro_usd / 1e6,
    error_code: run.error_code, started_at: run.started_at, completed_at: run.completed_at, receipt: run.receipt }, null, 1));
}

/** Counts and decisions only: no post text and no topic wording is printed. */
async function cycleStatus(cycle_id: string) {
  const state = await getSignalListeningCycleV1(pool, cycle_id);
  if (!state) throw new Error("cycle not found");
  console.log(JSON.stringify({ status: state.cycle.status, stop_reason: state.cycle.stop_reason, error_code: state.cycle.error_code,
    spent_usd: state.cycle.spent_micro_usd / 1e6, cap_usd: state.cycle.cap_micro_usd / 1e6,
    rounds: state.rounds.map(round => ({ round: round.round_no, step: round.step, topics: round.catalog.length, themes: round.themes.length,
      outside: round.catalog.filter(topic => topic.domain === "outside").length, run_id: round.run_id,
      signals: round.evidence ? { category_roots: round.evidence.category_roots, orphan_roots: round.evidence.orphan_roots,
        orphan_rate: round.evidence.orphan_rate, orphan_roots_probable: round.evidence.orphan_roots_probable ?? null,
        orphan_rate_probable: round.evidence.orphan_rate_probable ?? null, twin_pairs: round.evidence.twins.length, twin_roots: round.evidence.twin_roots,
        twin_root_rate: round.evidence.twin_root_rate,
        // The same count on the base of the loop, and the base the decision to stop was made on.
        on_base: round.evidence.on_base ? { base: round.evidence.on_base.universe.base, exclusion: round.evidence.on_base.universe.exclusion, skipped: round.evidence.on_base.universe.exclusion_skipped,
          base_roots: round.evidence.on_base.base_roots, orphan_roots: round.evidence.on_base.orphan_roots, orphan_rate: round.evidence.on_base.orphan_rate,
          without_category_topic_rate: round.evidence.on_base.without_category_topic_rate ?? null, orphan_rate_without_noise: round.evidence.on_base.orphan_rate_without_noise ?? null } : null,
        stop_base: round.evidence.stop_base ?? null,
        pairs_for_the_classifier: state.cycle.policy.twin.choice_coapproval === undefined ? null
          : round.evidence.twins.filter(pair => pair.coapproval >= state.cycle.policy.twin.choice_coapproval!).length,
        // Topic keys are generic English slugs; no post text is printed.
        pair_choices: round.evidence.pair_choices ?? null } : null,
      orphan_groups: round.orphan_groups?.map(group => ({ roots: group.roots, cohesion: group.cohesion })) ?? null,
      review: round.review ? { settling: round.review.settling ?? false, summary: round.review.summary, rejected: round.review.rejected,
        merged_by_rule: Array.isArray(round.review.rule_merges) ? round.review.rule_merges.length : null,
        sent_to_the_classifier: Array.isArray(round.review.probation) ? round.review.probation.length : null,
        pairs_in_this_round: Array.isArray(round.review.pairs) ? round.review.pairs.length : null,
        settled: (round.review.settled as { rule_merges?: unknown[] } | undefined)?.rule_merges?.length ?? null, usage: round.review.usage,
        cost_usd: Number(round.review.cost_micro_usd) / 1e6, duration_ms: round.review.duration_ms, payload_bytes: round.review.payload_bytes } : null })) }, null, 1));
}

/** Counts and decisions only: no post text, no brand name and no motive wording is printed. */
/** The template a recount names by its version. Only those a finished study can be counted again with. */
function recountTemplate(version: string) {
  const known = [SIGNAL_STUDY_TB_TEMPLATE_V3_6, SIGNAL_STUDY_TB_TEMPLATE_V3_7, SIGNAL_STUDY_TB_TEMPLATE_V3_8, SIGNAL_STUDY_TB_TEMPLATE_V3_9, SIGNAL_STUDY_TB_TEMPLATE_V3_10, SIGNAL_STUDY_TB_TEMPLATE_V3_11, SIGNAL_STUDY_TB_TEMPLATE_V3_12, SIGNAL_STUDY_TB_TEMPLATE_V3_13].find(template => template.version === version);
  if (!known) throw new Error(`unknown template ${version}: r16b-v3.6, r16b-v3.7, r16b-v3.8, r16b-v3.9, r16b-v3.10, r16b-v3.11, r16b-v3.12 or r16b-v3.13`);
  return known;
}
async function studyStatus(study_id: string) {
  const study = await getSignalStudyV1(pool, study_id);
  if (!study) throw new Error("study not found");
  const state = study.state as Record<string, any>, motives = await listSignalStudyMotivesV1(pool, study_id), output = study.output as Record<string, any> | null;
  console.log(JSON.stringify({ status: study.status, step: study.step, error_code: study.error_code, spent_usd: study.spent_micro_usd / 1e6, cap_usd: study.cap_micro_usd / 1e6,
    runs: state.runs ?? {}, attempts: state.attempts ?? {}, pool_roots: state.pool_roots ?? null, directed_roots: state.directed_roots ?? null,
    groups: (state.groups ?? []).map((group: { roots: number }) => group.roots), naming: state.naming ? { ...state.naming, rejected: state.naming.rejected?.length } : null,
    layer_stability: state.layer_stability ? { ...state.layer_stability, decision_rules: undefined } : null, checks: state.checks ?? null,
    outstanding_dispatches: Object.keys(state.answers ?? {}).filter(key=>key.includes(":sent:") &&
      (!state.answers[key.split(":sent:")[0]!] || state.answers[key.replace(":sent:",":unknown:")]) && ![":billed:",":unused:",":settled:"].some(m=>state.answers[key.replace(":sent:",m)]))
      .map(dispatch=>({dispatch,message:state.answers[dispatch.replace(":sent:",":unknown:")]?.message_id})),
    agent_costs_usd: Object.fromEntries(Object.entries(state.answers ?? {}).map(([key, value]: [string, any]) => [key, value.cost_micro_usd / 1e6])),
    motives: motives.length, layers: motives.reduce<Record<string, number>>((totals, motive) => { totals[motive.layer] = (totals[motive.layer] ?? 0) + 1; return totals; }, {}),
    output: output ? { status: output.status, cut: { mentions: output.cut?.mentions, corpus_mentions: output.cut?.corpus_mentions, answered: output.cut?.answered, market: output.cut?.market },
      passes: output.passes,
      axes: output.axes, directed: output.directed, query_bias: output.query_bias,
      layers: output.layers, motives: (output.motives ?? []).map((motive: Record<string, any>) => ({ layer: motive.layer, permission: motive.permission, mentions: motive.mentions,
        trigger: motive.mentions_with_trigger_signal, barrier: motive.mentions_with_barrier_signal, tension: motive.mentions_with_tension, verbatims: motive.verbatims?.length })) } : null }, null, 1));
}

try {
  if (mode === "request") {
    const run = await requestSignalListeningRunV1({ database: pool, workspace_id: required("workspace"), kind: "legacy_request",
      cap_micro_usd: Math.round(Number(required("cap-usd")) * 1e6),
      plan: { planner: "r15_request_v2", map_id: required("map"), root_limit: Number(required("roots")),
        input_usd_per_mtok: SIGNAL_LISTENING_DEFAULT_PRICE_V1 } });
    console.log(JSON.stringify({ run_id: run.id, status: run.status }));
  } else if (mode === "status") {
    const run = await getSignalListeningRunV1(pool, required("run"));
    if (!run) throw new Error("run not found");
    report(run);
  } else if (mode === "local") {
    const claimed = await claimSignalListeningRunV1(pool, required("run"));
    if (!claimed) throw new Error("the run is not claimable: it is finished or another worker holds it");
    const settings = readListeningJevSettingsV1();
    let quit: (() => Promise<unknown>) | undefined;
    let limiter = createLocalJevRateLimiterV1(settings);
    if (process.env.REDIS_URL) {
      const { default: Redis } = await import("ioredis");
      const redis = new Redis(process.env.REDIS_URL, { maxRetriesPerRequest: 2, tls: process.env.REDIS_URL.startsWith("rediss://") ? {} : undefined });
      quit = () => redis.quit();
      limiter = createJevAccountRateLimiter(settings, (script, keys, values) => redis.eval(script, keys.length, ...keys, ...values));
    }
    const client = createJevPacedClientV1({ api_key: process.env.TYPESAFE_API_KEY ?? "", limiter,
      max_input_tokens_per_request: Math.min(65_536, settings.input_tokens_per_second) });
    try {
      await processSignalListeningRunV1({ database: pool, run: claimed, client, store_raw: createListeningRawStoreV1(),
        max_in_flight: settings.max_in_flight, page_size: settings.page_size });
    } finally { await quit?.().catch(() => undefined); }
    report((await getSignalListeningRunV1(pool, claimed.id))!);
  } else if (mode === "requeue") {
    const cap = flag("cap-usd");
    console.log(JSON.stringify({ requeued: await requeueSignalListeningRunV1(pool, required("run"), cap ? Math.round(Number(cap) * 1e6) : undefined) }));
  } else if (mode === "import") {
    const result = await importSignalListeningLegacyAnswersV1({ database: pool, workspace_id: required("workspace"), map_id: required("map"),
      on_progress: (done, total) => console.error(`imported roots ${done}/${total}`) });
    console.log(JSON.stringify({ answers: result.answers, questions: result.questions, roots: result.roots }));
  } else if (mode === "estimate") {
    const estimate = await estimateSignalListeningV1({ database: pool, workspace_id: required("workspace"), actor_user_id: required("actor") });
    console.log(JSON.stringify({ ...estimate, estimated_usd: estimate.estimated_micro_usd / 1e6 }, null, 1));
  } else if (mode === "question") {
    const access = { database: pool, workspace_id: required("workspace"), actor_user_id: required("actor") };
    const state = await getSignalListeningStateV1(access), question = JSON.parse(readFileSync(required("file"), "utf8")) as { key: string };
    const saved = await saveSignalListeningQuestionsV1({ ...access, expected_revision: state.revision,
      questions: [...state.configuration.questions.filter(existing => existing.key !== question.key), question] });
    console.log(JSON.stringify({ revision: saved.revision, questions: saved.configuration.questions.map(item => item.key) }));
  } else if (mode === "listen") {
    const queued = await requestSignalListeningV1({ database: pool, workspace_id: required("workspace"), actor_user_id: required("actor"),
      cap_micro_usd: Math.round(Number(required("cap-usd")) * 1e6), idempotency_key: flag("key") ?? randomUUID() });
    console.log(JSON.stringify(queued));
  } else if (mode === "metrics") {
    const metrics = await readSignalListeningQuestionMetricsV1({ database: pool, workspace_id: required("workspace"), actor_user_id: required("actor"),
      question_key: required("question") });
    console.log(JSON.stringify({ ...metrics, by_topic: metrics.by_topic.slice(0, 12), trend: metrics.trend.slice(-12) }, null, 1));
  } else if (mode === "focus") {
    // One mention id a line, or a JSON list: only for a pilot. Without the file every mention of the category is asked.
    const file = flag("roots-file"), listed = file ? readFileSync(file, "utf8").trim() : null;
    const roots = listed === null ? undefined : listed.startsWith("[") ? JSON.parse(listed) as string[] : listed.split(/\s+/u).filter(Boolean);
    console.log(JSON.stringify(await requestSignalCategoryFocusV1({ database: pool, workspace_id: required("workspace"), actor_user_id: required("actor"),
      cap_micro_usd: Math.round(Number(required("cap-usd")) * 1e6), idempotency_key: flag("key") ?? randomUUID(), ...(roots ? { roots } : {}) })));
  } else if (mode === "focus-comments-estimate" || mode === "focus-comments") {
    // The comments the lexicon does not reach, under a publication it does. A roots file only for a pilot.
    const file = flag("roots-file"), listed = file ? readFileSync(file, "utf8").trim() : null;
    const roots = listed === null ? undefined : listed.startsWith("[") ? JSON.parse(listed) as string[] : listed.split(/\s+/u).filter(Boolean);
    const who = { database: pool, workspace_id: required("workspace"), actor_user_id: required("actor"), ...(roots ? { roots } : {}) };
    console.log(JSON.stringify(mode === "focus-comments-estimate" ? await estimateSignalCategoryFocusCommentsV1(who)
      : await requestSignalCategoryFocusCommentsV1({ ...who, cap_micro_usd: Math.round(Number(required("cap-usd")) * 1e6), idempotency_key: flag("key") ?? randomUUID() })));
  } else if (mode === "position") {
    // Support and opposition for the screens, of a brand marked as position. A roots file only for a pilot.
    const file = flag("roots-file"), listed = file ? readFileSync(file, "utf8").trim() : null;
    const roots = listed === null ? undefined : listed.startsWith("[") ? JSON.parse(listed) as string[] : listed.split(/\s+/u).filter(Boolean);
    console.log(JSON.stringify(await requestSignalPositionDirectionV1({ database: pool, workspace_id: required("workspace"), actor_user_id: required("actor"),
      cap_micro_usd: Math.round(Number(required("cap-usd")) * 1e6), idempotency_key: flag("key") ?? randomUUID(), ...(roots ? { roots } : {}) })));
  } else if (mode === "focus-activation") {
    console.log(JSON.stringify(await readSignalCategoryFocusActivationV1(pool, required("workspace")), null, 1));
  } else if (mode === "study-stance") {
    // Reads how the brand's subject is talked about, or sets it as a person: `--set consumption` or `--set position`.
    const access = { database: pool, workspace_id: required("workspace"), actor_user_id: required("actor") }, set = flag("set");
    console.log(JSON.stringify(set ? await setSignalStudyStanceV1({ ...access, stance_kind: set as "consumption" | "position", provenance: "human" }) : await getSignalStudyStanceV1(access)));
  } else if (mode === "focus-activate") {
    console.log(JSON.stringify(await activateSignalCategoryFocusV1({ database: pool, workspace_id: required("workspace"), actor_user_id: required("actor"),
      exclusion: JSON.parse(readFileSync(required("file"), "utf8")) })));
  } else if (mode === "focus-universe" || mode === "focus-labels") {
    const scope = await readSignalCategoryScopeV1(pool, required("workspace"));
    if (!scope) throw new Error("the brand has no finished loop: there is no population to label");
    if (mode === "focus-universe") console.log(JSON.stringify(await readSignalCategoryUniverseV1(pool, scope)));
    else {
      const listed = readFileSync(required("roots-file"), "utf8").trim();
      const roots = listed.startsWith("[") ? JSON.parse(listed) as string[] : listed.split(/\s+/u).filter(Boolean);
      const labels = await readSignalCategoryFocusLabelsV1(pool, scope, roots);
      writeFileSync(required("out"), JSON.stringify(labels), { mode: 0o600 });
      // Only counts are printed: the file holds the ids.
      console.log(JSON.stringify({ asked: roots.length, labelled: labels.length, by_label: labels.reduce((tally: Record<string, number>, item) => { tally[item.label] = (tally[item.label] ?? 0) + 1; return tally; }, {}) }));
    }
  } else if (mode === "cycle") {
    // Without --cap-usd the loop runs under its automatic ceiling.
    const cap = flag("cap-usd");
    console.log(JSON.stringify(await requestSignalListeningCycleV1({ database: pool, workspace_id: required("workspace"), actor_user_id: required("actor"),
      ...(cap ? { cap_micro_usd: Math.round(Number(cap) * 1e6) } : {}), idempotency_key: flag("key") ?? randomUUID() })));
  } else if (mode === "cycle-continue") {
    console.log(JSON.stringify({ continued: await continueSignalListeningCycleV1(pool, required("cycle")) }));
  } else if (mode === "cycle-set-aside") {
    // Takes the map back to the loop before this one. Nothing is deleted; the loop's receipt says who, when and why.
    console.log(JSON.stringify(await setAsideSignalListeningCycleV1({ database: pool, workspace_id: required("workspace"), actor_user_id: required("actor"),
      cycle_id: required("cycle"), reason: required("reason") })));
  } else if (mode === "cycle-status") {
    await cycleStatus(required("cycle"));
  } else if (mode === "cycle-local") {
    const cycle = await claimSignalListeningCycleV1(pool, required("cycle"));
    if (!cycle) throw new Error("the cycle is not claimable: it is finished or another worker holds it");
    const reviewer = createSonnetListeningReviewerV1({ apiKey: process.env.NOISIA_MASS_LABELING_ANTHROPIC_API_KEY ?? process.env.ANTHROPIC_API_KEY ?? "" });
    // A review can take longer than the lease: it is renewed so no worker starts a second, paid one.
    const beat = setInterval(() => void renewSignalListeningCycleV1(pool, cycle).catch(() => undefined), 60_000);
    try {
      for (let step = 0; step < Number(flag("steps") ?? 1); step++) {
        const outcome = await stepSignalListeningCycleV1({ database: pool, cycle, reviewer });
        console.error(`step ${step + 1}: ${outcome}`);
        if (outcome !== "continue") break;
      }
    } finally { clearInterval(beat); await releaseSignalListeningCycleV1(pool, cycle); }
    await cycleStatus(cycle.id);
  } else if (mode === "study") {
    // The subject names the brand and its competitors: it is read from a private file and never printed.
    console.log(JSON.stringify(await requestSignalStudyV1({ database: pool, workspace_id: required("workspace"), actor_user_id: required("actor"), name: required("name"),
      subject: JSON.parse(readFileSync(required("subject-file"), "utf8")), cap_micro_usd: Math.round(Number(required("cap-usd")) * 1e6),
      // Optional: the study's own lexicon for its cut, as a JSON array of terms in a private file.
      ...(flag("lexicon-file") ? { lexicon_terms: JSON.parse(readFileSync(flag("lexicon-file")!, "utf8")) } : {}),
      // Optional: the countries of the market, comma separated, when they are not the brand's.
      ...(flag("countries") ? { countries: flag("countries")!.split(",") } : {}),
      idempotency_key: flag("key") ?? randomUUID() })));
  } else if (mode === "study-recount") {
    // Counts a finished study again under today's template without asking anything. Lines raised for it come with their blind evidence.
    console.log(JSON.stringify(await recountSignalStudyV1({ database: pool, workspace_id: required("workspace"), actor_user_id: required("actor"), source_study_id: required("study"),
      name: required("name"), cap_micro_usd: Math.round(Number(required("cap-usd")) * 1e6),
      ...(flag("direction-lines-file") ? { direction_lines: JSON.parse(readFileSync(flag("direction-lines-file")!, "utf8")) } : {}),
      // With --template the count is made with that template instead of the study's own, when only its line of membership is
      // lower: r16b-v3.7 for a study made with r16b-v3.6. --default-template names the one new studies take (r16b-v3.8),
      // whose market rule differs from the earlier ones, so a study made before it is refused.
      ...(flag("template") ? { template: recountTemplate(flag("template")!) } : rest.includes("--default-template") ? { template: SIGNAL_STUDY_DEFAULT_TEMPLATE_V1 } : {}),
      idempotency_key: flag("key") ?? randomUUID() })));
  } else if (mode === "study-reconcile") {
    console.log(JSON.stringify(await reconcileStudyDispatch({
      database:pool, workspace_id:required("workspace"), actor_user_id:required("actor"), study_id:required("study"),
      dispatch:required("dispatch"), receipt:required("receipt"), cost_micro_usd:Number(required("micro-usd"))
    })));
  } else if (mode === "study-continue") {
    // A study stopped at its ceiling or by something outside it. The ceiling named here is the one somebody approved.
    console.log(JSON.stringify(await continueSignalStudyV1({ database: pool, workspace_id: required("workspace"), actor_user_id: required("actor"), study_id: required("study"),
      ...(flag("cap-usd") ? { cap_micro_usd: Math.round(Number(flag("cap-usd")) * 1e6) } : {}) })));
  } else if (mode === "study-status") {
    await studyStatus(required("study"));
  } else if (mode === "study-local") {
    const study = await claimSignalStudyV1(pool, required("study"));
    if (!study) throw new Error("the study is not claimable: it is finished or another worker holds it");
    const agent = createSonnetJsonAgentV1({ apiKey: process.env.NOISIA_MASS_LABELING_ANTHROPIC_API_KEY ?? process.env.ANTHROPIC_API_KEY ?? "" });
    const beat = setInterval(() => void renewSignalStudyV1(pool, study).catch(() => undefined), 60_000);
    try {
      for (let step = 0; step < Number(flag("steps") ?? 1); step++) {
        const outcome = await stepSignalStudyV1({ database: pool, study, agent });
        console.error(`step ${step + 1}: ${outcome}`);
        if (outcome !== "continue") break;
      }
    } finally { clearInterval(beat); await releaseSignalStudyV1(pool, study); }
    await studyStatus(study.id);
  } else if (mode === "study-requeue") {
    console.log(JSON.stringify({ requeued: await requeueSignalStudyV1(pool, required("study")) }));
  } else if (mode === "promote") {
    console.log(JSON.stringify(await promoteSignalStudyMotivesV1({ database: pool, workspace_id: required("workspace"), actor_user_id: required("actor"),
      study_id: required("study"), motive_keys: required("motives").split(",").map(item => item.trim()).filter(Boolean) })));
  } else if (mode === "map-extend") {
    // After a new load: the map the brand listens on is extended to the corpus it has today. The mentions it held keep
    // their digest and their answers; the new ones get their closest topics. Nothing is asked.
    console.log(JSON.stringify(await extendMassLabelingMapV1({ database: pool, workspace_id: required("workspace"), actor_user_id: required("actor") })));
  } else if (mode === "map-add-load") {
    // One step, as the screen does it: extend, and send what is new to be classified under the server's ceiling.
    const asked = flag("cap-usd"), cap = asked === undefined ? undefined : Math.round(Number(asked) * 1_000_000);
    console.log(JSON.stringify(await requestMassLabelingExtensionV2({ database: pool, workspace_id: required("workspace"), actor_user_id: required("actor"),
      idempotency_key: flag("key") ?? randomUUID(), provider_available: true, ...(cap === undefined ? {} : { cap_micro_usd: cap }) })));
  } else if (mode === "map-status") {
    console.log(JSON.stringify(await loadMassLabelingProductStatusV2({ database: pool, workspace_id: required("workspace"), actor_user_id: required("actor") })));
  } else if (mode === "map-attributes") {
    // The country and the label of every mention of a map, kept for the screens to filter by. The worker does this by
    // itself when what they are read from changes; this is the same step by hand, for a map it has not reached yet.
    // Without --map: the maps the brand is served from whose kept attributes are behind, one after another.
    const workspace_id = required("workspace"), one = flag("map");
    if (one) console.log(JSON.stringify(await refreshSignalMentionAttributesV1({ database: pool, workspace_id, map_id: one })));
    else for (const done: string[] = [];;) {
      const behind = await findSignalMentionAttributesBehindV1(pool, done);
      if (!behind) break;
      done.push(behind.map_id);
      if (behind.workspace_id === workspace_id) console.log(JSON.stringify(await refreshSignalMentionAttributesV1({ database: pool, ...behind })));
    }
  } else if (mode === "monitoring-keep") {
    // The default view of the Monitoring page, kept for the brand's served map. The worker does this by itself when
    // what the page is computed from changes; this is the same step by hand. Without --segment: the four of them.
    const workspace_id = required("workspace"), one = flag("segment");
    const timezone = signalMonitoringTimezoneV1((await pool.query<{ timezone: string | null }>("SELECT timezone FROM signal_workspaces WHERE id=$1", [workspace_id])).rows[0]?.timezone);
    for (const conversation_segment of one ? [one as SignalMonitoringSegmentV1] : SIGNAL_MONITORING_SEGMENTS_V1) {
      const started = Date.now();
      console.log(JSON.stringify({ ...await refreshSignalWorkspaceMonitoringAggregateV1({ database: pool, workspace_id, conversation_segment, timezone }), ms: Date.now() - started }));
    }
  } else if (mode === "map-attributes-status") {
    console.log(JSON.stringify(await loadSignalMentionAttributeStateV1(pool, { workspace_id: required("workspace"), map_id: required("map") })));
  } else if (mode === "carry-answers") {
    // After a new load made a new map: the answers the brand's mentions already have follow them to the map it listens on
    // today, where their text is the same. Nothing is asked.
    console.log(JSON.stringify(await carrySignalListeningAnswersV1({ database: pool, workspace_id: required("workspace"), actor_user_id: required("actor"),
      from_map_id: required("from-map") })));
  } else if (mode === "map-scope") {
    // Marks a topic of the reviewed map, or every topic of a theme, as outside the brand's subject, or takes the mark back.
    const outside = required("outside"), topic = flag("topic"), theme = flag("theme"), reason = flag("reason");
    if (!["true", "false"].includes(outside) || Boolean(topic) === Boolean(theme)) throw new Error("map-scope needs --outside true|false and one of --topic <key> or --theme <key>");
    const mark = { outside: outside === "true", ...(reason ? { reason } : {}) };
    console.log(JSON.stringify(await applySignalListeningHumanEditV1({ database: pool, workspace_id: required("workspace"), actor_user_id: required("actor"),
      edit: topic ? { operation: "set_topic_scope", topic_key: topic, ...mark } : { operation: "set_theme_scope", theme_key: theme!, ...mark },
      ...(flag("key") ? { intent_key: flag("key")! } : {}) })));
  } else if (mode === "export") {
    // Private files for an audit: identifiers, links and answers. No text of a mention is written unless the operator
    // asks for the study's quotes with --with-quotes. Only counts are printed.
    const access = { database: pool, workspace_id: required("workspace"), actor_user_id: required("actor") }, out = required("out");
    mkdirSync(out, { recursive: true, mode: 0o700 });
    // Every mention, whatever its label: an audit counts the whole map, not what a page shows by default.
    const map = await readSignalListeningMapV1({ ...access, attributes: { category_focus: [...SIGNAL_MENTION_CATEGORY_FOCUS_V1] } }), topics = await readSignalListeningMentionTopicsV1(access);
    const study = flag("study") ? await getSignalStudyV1(pool, required("study")) : null;
    if (flag("study") && (!study || study.workspace_id !== access.workspace_id)) throw new Error("study not found in this workspace");
    // Only a finished study: in one still asking, a mention without its three answers would read as outside the cut.
    if (study && study.status !== "completed") throw new Error("the study is not finished");
    const base_map_id = topics.base_map_id ?? study?.base_map_id;
    if (!base_map_id) throw new Error("nothing to export: the brand has no finished cycle and no study was given");
    const names = new Map(map.themes.flatMap(theme => theme.topics.map(topic => [topic.topic_key, topic.name.original] as const)));
    const outside = new Set(map.themes.flatMap(theme => theme.topics.flatMap(topic => topic.out_of_subject ? [topic.topic_key] : [])));
    const held = new Map<string, { confirmed: unknown[]; probable: unknown[] }>();
    for (const row of topics.rows) {
      if (!held.has(row.root_id)) held.set(row.root_id, { confirmed: [], probable: [] });
      held.get(row.root_id)![row.level].push({ topic_key: row.topic_key, name: names.get(row.topic_key) ?? null, probability: row.probability,
        ...(row.by_person ? { by_person: true } : {}) });
    }
    const rules = study ? signalStudyRulesOfV1(study) : null, motives = study ? await listSignalStudyMotivesV1(pool, study.id) : [];
    const layer = new Map(motives.map(motive => [motive.motive_key, motive.layer]));
    const axes = new Map((study ? await readSignalStudyAxesV1(pool, study) : []).map(row => [row.root_id, row]));
    const members = new Map<string, Array<{ motive_key: string; layer: string | null }>>();
    for (const row of study ? await readSignalStudyMembershipsV1(pool, study) : []) {
      if (!members.has(row.root_id)) members.set(row.root_id, []);
      members.get(row.root_id)!.push({ motive_key: row.motive_key, layer: layer.get(row.motive_key) ?? null });
    }
    // Where each post of the cut before its market is, as far as it is known: the label a study with a market leaves.
    const placed = new Map((study ? await readSignalStudyMarketLabelsV1(pool, study) : []).map(({ root_id, ...label }) => [root_id, label]));
    // What each post answered to the brand's own questions (who speaks, where…), for every post of the study's map and
    // not only its cut: read from what the listening already has.
    const brand = new Map<string, Record<string, string>>();
    for (const row of study ? (await readSignalStudyBrandAnswersV1(pool, study, { whole_map: true })).rows : []) {
      const own = brand.get(row.root_id); if (own) own[row.question_key] = row.choice; else brand.set(row.root_id, { [row.question_key]: row.choice });
    }
    const file = createWriteStream(join(out, "menciones.jsonl"), { mode: 0o600 });
    let written = 0, after = "00000000-0000-0000-0000-000000000000";
    for (;;) {
      const page = (await pool.query<{ root_id: string; provider_record_id: string | null; url: string | null; platform: string | null; content_type: string | null;
        country: string | null; language: string | null; published_at: string | null; inclusion_status: string; exclusion_reason: string | null; in_map: boolean }>(
        `SELECT mention.id root_id,mention.provider_record_id,mention.url,COALESCE(mention.resolved_platform,mention.platform) platform,mention.content_type,
          mention.country,mention.language,mention.published_at::text,mention.inclusion_status,mention.exclusion_reason,(item.root_id IS NOT NULL) in_map
        FROM mentions mention LEFT JOIN signal_mass_labeling_items item ON item.workspace_id=mention.workspace_id AND item.map_id=$2 AND item.root_id=mention.id
        WHERE mention.workspace_id=$1 AND mention.id>$3::uuid ORDER BY mention.id LIMIT 5000`, [access.workspace_id, base_map_id, after])).rows;
      if (!page.length) break;
      for (const mention of page) {
        const answer = axes.get(mention.root_id);
        const record = { ...mention, topics: held.get(mention.root_id) ?? { confirmed: [], probable: [] },
          ...(placed.has(mention.root_id) ? { market: placed.get(mention.root_id) } : {}),
          ...(brand.has(mention.root_id) ? { brand_questions: brand.get(mention.root_id) } : {}),
          // Every confirmed topic of the mention is outside the brand's subject: a study that leaves those out does not count it.
          ...((held.get(mention.root_id)?.confirmed.length ?? 0) > 0 && (held.get(mention.root_id)!.confirmed as Array<{ topic_key: string }>).every(topic => outside.has(topic.topic_key))
            ? { out_of_subject: true } : {}),
          study: !study ? null : !answer ? { in_cut: false } : (() => {
            // As the study counts it: a direction under its line is none, and for an alternative subject a rejection
            // of the conventional category is a move toward the alternative. The classifier's own choice stays beside it.
            const read = resolveSignalStudyAxesV1(study.subject, answer, rules!);
            return { in_cut: true, direction: read.direction, direction_answered: read.source_direction, direction_probability: answer.direction_probability,
              direction_counts: read.direction !== "none", counted_as: read.aggregate, target: answer.target, use: answer.use,
              motives: members.get(mention.root_id) ?? [] };
          })() };
        if (!file.write(`${JSON.stringify(record)}\n`)) await once(file, "drain");
        written += 1;
      }
      after = page.at(-1)!.root_id;
    }
    file.end();
    await once(file, "finish");
    writeFileSync(join(out, "mapa.json"), JSON.stringify(map, null, 1), { mode: 0o600 });
    // The study's output carries excerpts of the posts it quotes: they are dropped here, and the mention each one comes from stays.
    const quoted = rest.includes("--with-quotes"), output = study?.output ? structuredClone(study.output) as Record<string, any> : null;
    if (output && !quoted) for (const motive of Array.isArray(output.motives) ? output.motives : []) {
      for (const verbatim of Array.isArray(motive?.verbatims) ? motive.verbatims : []) delete verbatim.quote;
    }
    if (study) writeFileSync(join(out, "estudio.json"), JSON.stringify({ id: study.id, name: study.name, status: study.status, subject: study.subject, cut: study.cut,
      rules, spent_usd: study.spent_micro_usd / 1e6, quotes_included: quoted, output, motives }, null, 1), { mode: 0o600 });
    console.log(JSON.stringify({ mentions: written, with_a_topic: held.size, cycle: topics.cycle_id !== null, topics: names.size,
      confirmed_rows: topics.rows.filter(row => row.level === "confirmed").length, probable_rows: topics.rows.filter(row => row.level === "probable").length,
      study: study ? { answered: axes.size, with_motive: members.size, motives: motives.length } : null }));
  } else throw new Error("usage: signal-listening-run.ts request|status|local|requeue|import|estimate|question|listen|metrics|cycle|cycle-status|cycle-set-aside|cycle-local|study|study-recount|study-status|study-local|study-requeue|promote|map-extend|map-add-load|map-status|map-attributes|map-attributes-status|carry-answers|map-scope|export");
} finally { await pool.end(); }
