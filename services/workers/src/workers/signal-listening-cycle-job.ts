import { pollListeningLanesV1 } from "./signal-listening-runner";
import { createHash } from "node:crypto";
import Anthropic from "@anthropic-ai/sdk";
import type { Pool } from "pg";
import {
  applySignalListeningPlacementsV1, beginSignalListeningPurityCallV1, readSignalListeningExcerptsV1, readSignalListeningPurityControlsV1, recordSignalListeningPurityAnswerV1,
  scanSignalListeningPlacementsV1, type SignalListeningPlacementV1,
  beginSignalListeningReviewV1, chargeSignalListeningCycleV1, claimSignalListeningCycleV1, finishSignalListeningCycleV1, fixSignalListeningCycleBaseV1, recordSignalListeningReviewAnswerV1, recordSignalListeningClosingMergesV1, lockSignalListeningEditedTopicsV1, signalListeningCarriedClosingMergesV1, getSignalListeningCycleV1, measureSignalListeningRoundV1, openSignalListeningNextRoundV1, readSignalListeningConfirmedCentroidsV1, settleSignalListeningPairChoicesV1,
  listSignalListeningOrphanRootsV1, readSignalListeningCycleConfigurationV1, readSignalListeningRootVectorsV1, releaseSignalListeningCycleV1, renewSignalListeningCycleV1,
  requestSignalListeningRoundRunV1, saveSignalListeningOrphanGroupsV1, saveSignalListeningReviewV1, settleSignalListeningRoundRunV1,
  beginSignalListeningRewriteV1, readSignalListeningTestedGroupsV1, readSignalListeningPurityReadingsV1, readSignalListeningDefinitionAnswersV1, recordSignalListeningDefinitionResultV1, recordSignalListeningRewriteV1, requestSignalListeningDefinitionPassV1,
  settleSignalListeningDefinitionPassV1, signalListeningDefinitionStateV1, trimSignalListeningOrphanGroupsV1, type SignalListeningDefinitionAskV1,
  readSignalListeningMemberSamplesV1, readSignalListeningRedefinitionAnswersV1, refreshSignalListeningSetAsideV1,
  type SignalListeningCycleV1, type SignalListeningRoundV1, type SignalListeningStoredOrphanGroupV1,
} from "@noisia/db";
import {
  applySignalListeningReviewV1, applySignalListeningRuleMergesV1, buildSignalListeningPurityBatchesV1, buildSignalListeningReviewPayloadV1, clusterSignalListeningOrphansV1,
  decideSignalListeningCycleStopV1, decideSignalListeningPurityV1, readSignalListeningPurityVerdictsV1, signalListeningOrphanExamplesV1, signalListeningReviewCostMicroUsdV1,
  signalListeningTopicWordingV1, SIGNAL_LISTENING_PURITY_SCHEMA_V1, SIGNAL_LISTENING_PURITY_SYSTEM_V1, SIGNAL_LISTENING_REVIEW_MODEL_V1, SIGNAL_LISTENING_REVIEW_SCHEMA_V1,
  SIGNAL_LISTENING_ROUND_LIMIT_V1, signalListeningClosingPlacementV1, signalListeningReviewPromptV1, signalListeningReviewsOrphansV1,
  type SignalListeningPlacementEvidenceV1, type SignalListeningPurityEvidenceV1, type SignalListeningPurityItemV1,
  buildSignalListeningRewritePayloadV1, decideSignalListeningDefinitionsV1, markSignalListeningUncreatedGroupsV1, readSignalListeningRewordingsV1,
  signalListeningChecksDefinitionsV1, signalListeningDefinitionSamplesV1, signalListeningDefinitionsToRewriteV1, signalListeningProposedTopicsV1,
  signalListeningReviewOutputAfterCheckV1, signalListeningGroupsAfterReviewV1, signalListeningSetAsideGroupsV1,
  addSignalListeningTestedGroupsV1, markSignalListeningTestedGroupsV1, signalListeningOfferedGroupsV1, signalListeningControlCandidatesV1, signalListeningUnstableReadingsV1, type SignalListeningCatalogTopicV1, SIGNAL_LISTENING_REWRITE_SCHEMA_V1, SIGNAL_LISTENING_REWRITE_SYSTEM_V1,
  type SignalListeningDefinitionCheckV1, type SignalListeningDefinitionVerdictV1, type SignalListeningReviewResultV1, type SignalListeningRewordingV1,
  decideSignalListeningRedefinitionsV1, signalListeningRedefinedTopicsV1, type SignalListeningRedefinitionCheckV1,
  signalListeningRedefinitionAppliesV1, signalListeningUnderFloorTopicsV1, type SignalListeningUnderFloorTopicV1,
} from "@noisia/query-engine";

type Database = Pick<Pool, "connect" | "query">;
export type ListeningReviewUsageV1 = { input_tokens: number; output_tokens: number; cache_creation_input_tokens?: number | null; cache_read_input_tokens?: number | null };
/** One review of the map: a system prompt, one JSON document, one JSON answer. The same model also judges purity samples,
 * with their own schema and a short answer. */
export type ListeningReviewerV1 = (request: { system: string; payload: string; schema?: Record<string, unknown>; max_tokens?: number })
  => Promise<{ output: unknown; usage: ListeningReviewUsageV1; model: string }>;

/** A review that was paid for but cannot be used. Its usage is kept so the cycle is still charged. */
export class ListeningReviewErrorV1 extends Error {
  constructor(readonly code: string, readonly usage?: ListeningReviewUsageV1) { super(code); this.name = "ListeningReviewErrorV1"; }
}
/** Largest review this job will pay for, used to refuse a step the remaining budget cannot cover. */
const REVIEW_RESERVE_MICRO_USD = 1_500_000;
/** A review that fails is tried once more; after that the cycle stops instead of paying again. */
const MAX_REVIEW_ATTEMPTS = 2;
/** Attempts at one purity call: a second one only after a restart cut the first short. Its batch is then not judged and does not stay. */
const MAX_PURITY_ATTEMPTS = 2;
/** A purity answer is a verdict per post: short. */
const PURITY_MAX_TOKENS = 8_000;
/** A rewrite answers a few definitions in three languages. */
const REWRITE_MAX_TOKENS = 16_000;
/** A rewrite call that began and stored no answer (the worker stopped in between) is made once more, and no more. */
const MAX_REWRITE_ATTEMPTS = 2;

/**
 * The map review runs on Claude Sonnet 4.6, streamed because the answer can be
 * long. The answer is constrained to the review schema; a refusal or a
 * truncated answer is an error, never a partial map.
 */
export function createSonnetListeningReviewerV1(options: { apiKey: string; client?: Pick<Anthropic, "messages"> }): ListeningReviewerV1 {
  const client = options.client ?? new Anthropic({ apiKey: options.apiKey, maxRetries: 2 });
  return async request => {
    const message = await client.messages.stream({
      // Thinking shares the output limit with the answer, and a whole map is a long answer: two real
      // reviews with thinking on ran out of room before finishing. The evidence is explicit in the
      // request, so the answer is written directly.
      model: SIGNAL_LISTENING_REVIEW_MODEL_V1, max_tokens: request.max_tokens ?? 64_000, thinking: { type: "disabled" },
      system: request.system,
      output_config: { format: { type: "json_schema", schema: request.schema ?? SIGNAL_LISTENING_REVIEW_SCHEMA_V1 as unknown as Record<string, unknown> } },
      messages: [{ role: "user", content: request.payload }],
    }).finalMessage();
    if (message.stop_reason === "refusal") throw new ListeningReviewErrorV1("listening_review_refused", message.usage);
    if (message.stop_reason === "max_tokens") throw new ListeningReviewErrorV1("listening_review_truncated", message.usage);
    const text = message.content.flatMap(block => block.type === "text" ? [block.text] : []).join("");
    let output: unknown;
    try { output = JSON.parse(text); } catch { throw new ListeningReviewErrorV1("listening_review_output_invalid", message.usage); }
    return { output, usage: message.usage, model: message.model };
  };
}

/** Groups the roots about the category that no topic accepted, to show the reviewer what may be missing. */
export async function regroupListeningOrphansV1(database: Database, cycle: SignalListeningCycleV1, round: Pick<SignalListeningRoundV1, "id">,
  heartbeat: () => Promise<void> = async () => undefined): Promise<SignalListeningStoredOrphanGroupV1[]> {
  const policy = cycle.policy.orphan, excerpts: string[] = [], chunks: Float32Array[] = [], ids: string[] = [];
  // A loop that checks definitions keeps who is in each group: the samples of the check come from there.
  const keep = signalListeningChecksDefinitionsV1(cycle.policy);
  let dimensions = 0;
  const roots = await listSignalListeningOrphanRootsV1(database, cycle, round);
  if (roots.length < policy.min_roots_to_regroup) return [];
  for (let from = 0; from < roots.length; from += 500) {
    for (const row of await readSignalListeningRootVectorsV1(database, cycle, roots.slice(from, from + 500))) {
      dimensions ||= row.vector.length;
      if (row.vector.length !== dimensions) continue;
      excerpts.push(row.excerpt); chunks.push(Float32Array.from(row.vector)); ids.push(row.root_id);
    }
    await heartbeat();
  }
  if (excerpts.length < policy.min_roots_to_regroup) return [];
  const vectors = new Float32Array(excerpts.length * dimensions);
  chunks.forEach((chunk, index) => vectors.set(chunk, index * dimensions));
  const wanted = Math.max(2, Math.min(policy.max_groups, Math.round(excerpts.length / policy.roots_per_group)));
  const clustered = clusterSignalListeningOrphansV1({ vectors, dimensions, groups: wanted });
  const members = new Map<number, number[]>();
  clustered.assignments.forEach((group, row) => { const list = members.get(group); if (list) list.push(row); else members.set(group, [row]); });
  const built = [...members].filter(([, rows]) => rows.length >= policy.min_group).sort((a, b) => b[1].length - a[1].length).slice(0, policy.max_groups)
    .map(([group, rows], index) => {
      const ranked = [...rows].sort((a, b) => clustered.similarities[b]! - clustered.similarities[a]!);
      const cohesion = Math.round(rows.reduce((sum, row) => sum + clustered.similarities[row]!, 0) / rows.length * 1000) / 1000;
      // A loose group gets more examples: a few posts of a mixed group do not show what it holds.
      const examples = signalListeningOrphanExamplesV1(policy, cohesion);
      // Half of the examples are the most typical posts; the rest are spread over the group so its edges are visible too.
      const typical = ranked.slice(0, Math.ceil(examples / 2));
      const step = Math.max(1, Math.floor(ranked.length / Math.max(1, examples - typical.length)));
      const spread = ranked.filter((_, position) => position >= typical.length && (position - typical.length) % step === 0).slice(0, examples - typical.length);
      return { group_key: `orphans_${index + 1}`, roots: rows.length, cohesion,
        examples: [...typical, ...spread].map(row => excerpts[row]!),
        ...(keep ? { members: ranked.map(row => ids[row]!), example_roots: [...typical, ...spread].map(row => ids[row]!) } : {}),
        centroid: Array.from(clustered.centroids.subarray(group * dimensions, (group + 1) * dimensions)) };
    });
  // A group whose posts a check already found undescribable is marked: the review will not be asked about it again.
  const rule = keep ? cycle.policy.definition_check?.tested_groups : undefined;
  return rule ? markSignalListeningTestedGroupsV1(built, await readSignalListeningTestedGroupsV1(database, cycle, round), rule) : built;
}

/** What the placement step of a round recorded with it. Its presence is the mark that the step is done. */
export type ListeningPlacementRecordV1 = { placement: SignalListeningPlacementEvidenceV1; purity?: SignalListeningPurityEvidenceV1 };
type StoredPurityAnswer = { model?: string; usage?: ListeningReviewUsageV1; cost_micro_usd: number; output?: unknown; error?: string;
  /** What the call judged: the post, the topic and the side behind each id of the answer. Kept from the loops that
   * mark unstable readings on, so a verdict can always be traced to its post; answers stored before carry none. */
  items?: SignalListeningPurityItemV1[];
  /** No answer came back, so whether it was billed is unknown: its reserve stays charged. */
  outcome_unknown?: true };
const sampleOrder = (root_id: string, topic_key: string) => createHash("sha256").update(`${topic_key}\0${root_id}`).digest("hex");
type Fit = "yes" | "partial" | "no";
/** The verdict of each control post, by topic: the first half of the control only, the one every round reads. */
function controlVerdictsV1(items: SignalListeningPurityItemV1[], verdicts: Map<string, Fit>): Map<string, Map<string, Fit>> {
  const byTopic = new Map<string, Map<string, Fit>>();
  for (const item of items) {
    if (item.side !== "control" || !verdicts.has(item.id)) continue;
    if (!byTopic.has(item.topic_key)) byTopic.set(item.topic_key, new Map());
    byTopic.get(item.topic_key)!.set(item.root_id, verdicts.get(item.id)!);
  }
  return byTopic;
}
/** The same, read from the answers the round before stored with the list of what each call judged. */
function previousControlVerdictsV1(previous: Pick<SignalListeningRoundV1, "review"> | undefined, topics: Set<string>): Map<string, Map<string, Fit>> {
  const items: SignalListeningPurityItemV1[] = [], verdicts = new Map<string, Fit>();
  for (const [batch_key, answer] of Object.entries((previous?.review as { purity_answers?: Record<string, StoredPurityAnswer> } | null)?.purity_answers ?? {})) {
    if (answer.error || !answer.items) continue;
    const fits = readSignalListeningPurityVerdictsV1(answer.output, answer.items);
    for (const item of answer.items) {
      if (!topics.has(item.topic_key)) continue;
      items.push({ ...item, id: `${batch_key}/${item.id}` });
      if (fits.has(item.id)) verdicts.set(`${batch_key}/${item.id}`, fits.get(item.id)!);
    }
  }
  return controlVerdictsV1(items, verdicts);
}
/** Whether a topic is asked now with the wording the round before asked it with. */
function sameWordingV1(before: SignalListeningCatalogTopicV1[], topic: SignalListeningCatalogTopicV1, language: "en" | "original"): boolean {
  const earlier = before.find(item => item.topic_key === topic.topic_key);
  return Boolean(earlier) && JSON.stringify(signalListeningTopicWordingV1(earlier!, language)) === JSON.stringify(signalListeningTopicWordingV1(topic, language));
}

/**
 * Places the orphans of the previous round that were asked to choose a topic in this round, keeping only the batches a
 * blind sample finds as pure as the topic's own members. In order: read what the classifier chose (read only, paged);
 * judge, per topic that received posts and per topic created from orphans, a sample of placed posts and a sample of
 * members the topic confirmed on its own; store and charge each paid answer before reading it; write the batches that
 * stay as decisions of the loop and record the step with the round. Every part can be repeated after a restart: the
 * samples are deterministic, stored answers are reused, and the record ends the step.
 */
export async function placeListeningOrphansV1(args: { database: Database; cycle: SignalListeningCycleV1; round: SignalListeningRoundV1;
  previous: SignalListeningRoundV1 | null; reviewer: ListeningReviewerV1; heartbeat?: () => Promise<void>;
  /** What the purity calls of this round may spend: at most the round's purity reserve, and never what a review of the round still needs. */
  budget_micro_usd: number }): Promise<ListeningPlacementRecordV1 | null> {
  const { database, cycle, round } = args;
  const done = (round.review as { placement?: ListeningPlacementRecordV1 } | null)?.placement;
  if (done) return done;
  const scan = await scanSignalListeningPlacementsV1(database, cycle, round, args.heartbeat);
  if (!scan) {
    // A round that had no room to judge what it places judges nothing, and so cannot judge the topics the last review
    // created either. When the rule asks every new topic for a judge they leave the round here, before it is measured,
    // so a loop that ends on this round does not publish a topic nobody read.
    const rule = cycle.policy.placement ? cycle.policy.purity : undefined, from = rule?.withdraw_new_from_round;
    const known = new Set((args.previous?.catalog ?? []).map(topic => topic.topic_key));
    const unread = rule?.withdraw_unjudged_new && from !== undefined && round.round_no >= from && args.previous
      ? round.catalog.filter(topic => !known.has(topic.topic_key) && topic.orphan_group_keys.length && !topic.source_topic_keys.length).map(topic => topic.topic_key).sort() : [];
    if (!unread.length) return null;
    const applied = await applySignalListeningPlacementsV1(database, cycle, round, { kept: [], dropped: [], withdraw: unread, record: {
      placement: { eligible: 0, chose_topic: 0, chose_none: 0, unanswered: 0, already_member: 0, kept: 0, dropped: 0, not_judged: { topics: 0, placed: 0 }, topics: [] },
      purity: { calls: 0, failed_calls: 0, cost_micro_usd: 0, map_purity_before: null, map_purity_after: null, topics: unread.map(topic_key => ({ topic_key, kind: "new" as const,
        members: 0, placed: 0, sample: { judged: 0, yes: 0, partial: 0 }, control: { judged: 0, yes: 0, partial: 0 }, sample_yes_rate: null, control_yes_rate: null,
        kept: false, reason: "new_not_judged" as const, withdrawn: true as const })) } } });
    if (applied.catalog) round.catalog = applied.catalog;
    return applied.record;
  }
  const byTopic = new Map<string, SignalListeningPlacementV1[]>();
  for (const placed of scan.placements) byTopic.set(placed.topic_key, [...(byTopic.get(placed.topic_key) ?? []), placed]);
  const counts = { eligible: scan.eligible, chose_topic: scan.chose_topic, chose_none: scan.chose_none, unanswered: scan.unanswered, already_member: scan.already_member };
  const policy = cycle.policy.purity;
  let purity: SignalListeningPurityEvidenceV1 | undefined, kept: Set<string>;
  const reasons = new Map<string, SignalListeningPlacementEvidenceV1["topics"][number]["reason"]>();
  if (!policy) {
    // A cycle without the purity rule keeps every placement, as the classifier chose it.
    kept = new Set(byTopic.keys());
    for (const topic_key of kept) reasons.set(topic_key, "unchecked");
  } else {
    const configuration = await readSignalListeningCycleConfigurationV1(database, cycle);
    const catalog = new Map(round.catalog.map(topic => [topic.topic_key, topic])), before = new Set((args.previous?.catalog ?? []).map(topic => topic.topic_key));
    // Topics created from orphans by the review before this round: measured, so the map's purity covers them too.
    const created = args.previous ? round.catalog.filter(topic => !before.has(topic.topic_key) && topic.orphan_group_keys.length && !topic.source_topic_keys.length)
      .map(topic => topic.topic_key) : [];
    const judged = [...new Set([...byTopic.keys(), ...created])].filter(topic_key => catalog.has(topic_key) && scan.topic_ids.has(topic_key)).sort();
    const controls = await readSignalListeningPurityControlsV1(database, cycle, round,
      judged.map(topic_key => ({ topic_key, question_id: scan.topic_ids.get(topic_key)! })), policy.sample * 2);
    const samples = new Map([...byTopic].map(([topic_key, placed]) => [topic_key,
      [...placed].sort((a, b) => sampleOrder(a.root_id, topic_key).localeCompare(sampleOrder(b.root_id, topic_key))).slice(0, policy.sample)]));
    const excerpts = await readSignalListeningExcerptsV1(database, cycle, [...new Set([...samples.values()].flat().map(placed => placed.root_id))]);
    const batches = buildSignalListeningPurityBatchesV1({ posts_per_call: policy.posts_per_call, topics: judged.map(topic_key => {
      const wording = signalListeningTopicWordingV1(catalog.get(topic_key)!, configuration.candidate_language), own = controls.get(topic_key)?.posts ?? [];
      // A new topic's own members are what is judged; a topic that received posts is judged on them, against its members.
      const posts = byTopic.has(topic_key)
        ? [...(samples.get(topic_key) ?? []).flatMap(placed => excerpts.has(placed.root_id) ? [{ root_id: placed.root_id, text: excerpts.get(placed.root_id)!, side: "sample" as const }] : []),
          ...own.slice(0, policy.sample).map(post => ({ ...post, side: "control" as const }))]
        : own.map(post => ({ ...post, side: "sample" as const }));
      // Judged first where the most posts were placed; a new topic that received none weighs its own members.
      return { topic_key, ...wording, posts, weight: byTopic.get(topic_key)?.length ?? controls.get(topic_key)?.members ?? 0 };
    }) });
    const stored = { ...((round.review as { purity_answers?: Record<string, StoredPurityAnswer> } | null)?.purity_answers ?? {}) };
    const reserve = policy.call_reserve_micro_usd;
    let budget = args.budget_micro_usd;
    // Pays the calls nobody answered yet, within what the round has left. Each answer keeps the list of what it judged.
    const pay = async (list: typeof batches) => { for (const batch of list) {
      if (stored[batch.batch_key] || budget < reserve) continue;
      // The reserve is charged with the attempt, before the provider is called; a batch out of attempts is not judged.
      if (await beginSignalListeningPurityCallV1(database, cycle, round, batch.batch_key, { max_attempts: MAX_PURITY_ATTEMPTS, reserve_micro_usd: reserve }) === null) continue;
      budget -= reserve;
      let answer: StoredPurityAnswer;
      try {
        const judged = await args.reviewer({ system: SIGNAL_LISTENING_PURITY_SYSTEM_V1, payload: batch.payload, max_tokens: PURITY_MAX_TOKENS,
          schema: SIGNAL_LISTENING_PURITY_SCHEMA_V1 as unknown as Record<string, unknown> });
        answer = { model: judged.model, usage: judged.usage, cost_micro_usd: signalListeningReviewCostMicroUsdV1(judged.usage), output: judged.output };
      } catch (error) {
        // A failed call never fails the loop: its batch is not judged and keeps no placement. A billed answer that cannot be
        // used costs what it used; a call that never answered (overloaded, cut off) keeps its reserve.
        answer = error instanceof ListeningReviewErrorV1 && error.usage
          ? { usage: error.usage, cost_micro_usd: signalListeningReviewCostMicroUsdV1(error.usage), error: error.code }
          : { cost_micro_usd: reserve, outcome_unknown: true,
            error: error instanceof ListeningReviewErrorV1 ? error.code : "listening_purity_call_failed" };
      }
      if (policy.unstable_reading || policy.under_floor) answer = { ...answer, items: batch.items };
      // The answer is stored, and its charge settled from the reserve to its cost, before anything is decided on it.
      await recordSignalListeningPurityAnswerV1(database, cycle, round, batch.batch_key, answer, answer.cost_micro_usd, reserve);
      stored[batch.batch_key] = answer; budget += reserve - answer.cost_micro_usd;
      await args.heartbeat?.();
    } };
    // Ids are per call: they are made unique across the calls before the verdicts are counted.
    const items: SignalListeningPurityItemV1[] = [], verdicts = new Map<string, "yes" | "partial" | "no">();
    const read = (list: typeof batches) => { for (const batch of list) {
      const answer = stored[batch.batch_key], fits = answer && !answer.error ? readSignalListeningPurityVerdictsV1(answer.output, batch.items) : new Map();
      for (const item of batch.items) {
        items.push({ ...item, id: `${batch.batch_key}/${item.id}` });
        if (fits.has(item.id)) verdicts.set(`${batch.batch_key}/${item.id}`, fits.get(item.id)!);
      }
    } };
    await pay(batches); read(batches);
    const isNew = new Set(created);
    const decide = () => decideSignalListeningPurityV1({ policy, items, verdicts, round_no: round.round_no, topics: judged.map(topic_key => ({ topic_key,
      kind: byTopic.has(topic_key) ? "placed" as const : "new" as const, created: isNew.has(topic_key),
      members: controls.get(topic_key)?.members ?? 0, placed: byTopic.get(topic_key)?.length ?? 0 })) });
    let decided = decide(), asked = batches;
    // A control that read under the floor is not believed on fifteen posts: the other half of it, which the base already
    // gave, is judged in one more call shared by every such topic, and both halves together say whether the topic's own
    // members fit it. What is left of the round pays for it; without room, the first reading stands and nothing is said.
    // A topic an earlier round found under the floor is read whole again: only both halves can take that mark away.
    const marked = policy.under_floor && round.round_no > 1 ? new Set(signalListeningUnderFloorTopicsV1({ catalog: round.catalog, language: configuration.candidate_language,
      min_judged: policy.under_floor.min_judged, rounds: await readSignalListeningPurityReadingsV1(database, cycle, round.round_no - 1) }).map(topic => topic.topic_key)) : new Set<string>();
    const more = signalListeningControlCandidatesV1(policy, decided.topics, marked).flatMap(topic_key => {
      const posts = (controls.get(topic_key)?.posts ?? []).slice(policy.sample, policy.sample * 2);
      return posts.length ? [{ topic_key, ...signalListeningTopicWordingV1(catalog.get(topic_key)!, configuration.candidate_language),
        posts: posts.map(post => ({ ...post, side: "control_more" as const })), weight: controls.get(topic_key)?.members ?? 0 }] : [];
    });
    if (more.length) {
      const extra = buildSignalListeningPurityBatchesV1({ posts_per_call: policy.posts_per_call, topics: more });
      await pay(extra); read(extra);
      decided = decide(); asked = [...batches, ...extra];
    }
    // The same control posts read very differently in the round before, with the same wording: said, never decided on.
    const unstable = signalListeningUnstableReadingsV1({ rule: policy.unstable_reading, now: controlVerdictsV1(items, verdicts),
      before: previousControlVerdictsV1(args.previous ?? undefined, new Set(judged.filter(topic_key => args.previous && sameWordingV1(args.previous.catalog, catalog.get(topic_key)!, configuration.candidate_language)))) });
    if (unstable.size) decided = { ...decided, topics: decided.topics.map(topic => unstable.has(topic.topic_key)
      ? { ...topic, unstable_reading: { against_round: args.previous!.round_no, ...unstable.get(topic.topic_key)! } } : topic) };
    const paid = asked.flatMap(batch => stored[batch.batch_key] ? [stored[batch.batch_key]!] : []);
    purity = { calls: paid.length, failed_calls: paid.filter(answer => answer.error).length, cost_micro_usd: paid.reduce((sum, answer) => sum + answer.cost_micro_usd, 0), ...decided };
    kept = new Set(decided.topics.filter(topic => topic.kept).map(topic => topic.topic_key));
    for (const topic of decided.topics) reasons.set(topic.topic_key, topic.reason);
  }
  const keep = scan.placements.filter(placed => kept.has(placed.topic_key)), drop = scan.placements.filter(placed => !kept.has(placed.topic_key));
  const withdraw = (purity?.topics ?? []).filter(topic => topic.withdrawn).map(topic => topic.topic_key);
  const placedTopics = [...byTopic].sort(([a], [b]) => a.localeCompare(b))
    .map(([topic_key, placed]) => ({ topic_key, placed: placed.length, kept: kept.has(topic_key), reason: reasons.get(topic_key) ?? "not_judged" as const }));
  const unread = placedTopics.filter(topic => topic.reason === "not_judged");
  const record: ListeningPlacementRecordV1 = {
    // What the budget of the round left without a judge is said first, apart from what a judge rejected.
    placement: { ...counts, kept: keep.length, dropped: drop.length, ...(policy ? { not_judged: { topics: unread.length, placed: unread.reduce((sum, topic) => sum + topic.placed, 0) } } : {}),
      topics: placedTopics,
      // The topics an earlier round closed: nothing was placed in them here, so nothing of theirs was judged again.
      ...(scan.closed_by_purity ? { closed_by_purity: scan.closed_by_purity } : {}) },
    ...(purity ? { purity } : {}) };
  const applied = await applySignalListeningPlacementsV1(database, cycle, round, { kept: keep, dropped: drop, withdraw, record });
  // A topic taken out leaves the round before it is measured.
  if (applied.catalog) round.catalog = applied.catalog;
  return applied.record;
}

/** What the definition check of a review leaves for the review to be applied with. */
export type ListeningDefinitionCheckV1 = {
  /** The review's answer with the rewritten wordings in, and without the topics that create nothing. */
  output: unknown;
  /** Proposed topics that are not created, and why. Their groups keep no destination: the posts stay orphans. */
  uncreated: Map<string, Exclude<SignalListeningDefinitionVerdictV1, "passed" | "passed_rewritten">>;
  /** The groups each of those topics was written for, as the check recorded them before the map was rebuilt without it. */
  written_for: Map<string, string[]>;
  /** Stored with the round under `review.definitions.result`. Null when the loop does not check definitions. */
  receipt: Record<string, unknown> | null };
/**
 * Checks the definition of every topic a review proposes to create from orphans, before any is created. Reanudable:
 * each classifier pass is requested once and its id kept, the rewrite marks its attempt and charges its reserve before
 * the provider is called, its answer is stored and settled to its cost before it is used, and the decision is stored last. `waiting` while a pass runs; `again` after something was stored, so the step is entered
 * anew with what the cycle has really spent.
 *
 * 1. Each proposed topic is asked over sample A of its own groups: posts the review did not read.
 * 2. The ones the classifier accepts on too few are rewritten once, in one call, seeing what was accepted and rejected.
 * 3. A rewritten definition is asked over A again (reported) and over sample B, which nobody saw (decisive). A
 *    definition that stood is asked over B too, to report how it holds further from the centre of its group.
 * 4. A topic that fails, that could not be checked, or that nobody answered about is not created.
 *
 * A redefinition is checked in the first pass too, on a sample of the topic's own confirmed members that the review
 * did not read: it is applied when it keeps enough of them, and otherwise the topic keeps the wording it had. It is
 * never rewritten, and each topic is decided on its own sample, whatever happens to the twin it was contrasted with.
 */
export async function checkListeningDefinitionsV1(args: { database: Database; cycle: SignalListeningCycleV1; round: SignalListeningRoundV1;
  groups: SignalListeningStoredOrphanGroupV1[]; output: unknown; apply: (output: unknown) => SignalListeningReviewResultV1; reviewer: ListeningReviewerV1;
  remaining_micro_usd: number }): Promise<"waiting" | "again" | ListeningDefinitionCheckV1> {
  const { database, cycle, round } = args, rule = cycle.policy.definition_check;
  if (!rule || !signalListeningChecksDefinitionsV1(cycle.policy)) return { output: args.output, uncreated: new Map(), written_for: new Map(), receipt: null };
  const state = signalListeningDefinitionStateV1(round);
  type Stored = { checks: SignalListeningDefinitionCheckV1[]; reworded: Record<string, SignalListeningRewordingV1>; redefinitions?: SignalListeningRedefinitionCheckV1[];
    /** The topics under the floor when the review was decided, and what became of each. */
    under_floor?: SignalListeningUnderFloorTopicV1[] };
  const finish = (result: Stored): ListeningDefinitionCheckV1 => {
    const uncreated = new Map(result.checks.flatMap(check => check.verdict === "passed" || check.verdict === "passed_rewritten" ? [] : [[check.topic_key, check.verdict] as const]));
    const reworded = new Map(result.checks.flatMap(check => check.verdict === "passed_rewritten" && result.reworded[check.topic_key] ? [[check.topic_key, result.reworded[check.topic_key]!] as const] : []));
    const kept_previous = new Set((result.redefinitions ?? []).filter(item => !signalListeningRedefinitionAppliesV1(item.verdict)).map(item => item.topic_key));
    return { output: signalListeningReviewOutputAfterCheckV1(args.output, { reworded, dropped: new Set(uncreated.keys()), kept_previous }), uncreated,
      written_for: new Map(result.checks.filter(check => uncreated.has(check.topic_key)).map(check => [check.topic_key, check.orphan_group_keys])),
      receipt: result as unknown as Record<string, unknown> };
  };
  if (state.result) return finish(state.result as unknown as Stored);
  const applied = args.apply(args.output).catalog, proposed = signalListeningProposedTopicsV1(round.catalog, applied);
  const redefined = rule.redefinition_min_kept === undefined ? [] : signalListeningRedefinedTopicsV1(round.catalog, applied);
  const configuration = await readSignalListeningCycleConfigurationV1(database, cycle), language = configuration.candidate_language;
  // The topics whose own members clearly do not fit the wording they have, by the last control read with that wording.
  const floor = cycle.policy.purity?.under_floor;
  const under = rule.under_floor_min_kept === undefined || !floor ? [] : signalListeningUnderFloorTopicsV1({ catalog: round.catalog, language, min_judged: floor.min_judged,
    rounds: await readSignalListeningPurityReadingsV1(database, cycle, round.round_no) });
  const listed = (redefinitions: SignalListeningRedefinitionCheckV1[]) => under.length ? { under_floor: under.map(topic => ({ ...topic,
    redefinition: redefinitions.find(item => item.topic_key === topic.topic_key)?.verdict ?? "none" as const })) } : {};
  // A review that creates and redefines nothing has nothing to check: nothing is asked and nothing is stored on its own.
  // A topic under the floor is still listed with it: nobody proposed to reword it, and a person should know.
  if (!proposed.length && !redefined.length) return finish({ checks: [], reworded: {}, ...listed([]) });
  // Each redefined topic is asked its new wording over members it confirmed under the old one.
  const memberSamples = await readSignalListeningMemberSamplesV1(database, cycle, round, redefined.map(topic => topic.topic_key), rule.sample);
  const asksRedefined = redefined.flatMap(topic => (memberSamples.get(topic.topic_key)?.roots.length ?? 0) >= rule.min_sample
    ? [{ topic_key: topic.topic_key, wording: signalListeningTopicWordingV1(topic, language), roots: memberSamples.get(topic.topic_key)!.roots }] : []);
  const topics = proposed.map(topic => {
    const samples = signalListeningDefinitionSamplesV1(args.groups, topic.orphan_group_keys, rule);
    return { topic, samples, checkable: samples.available >= rule.min_sample && samples.a.length > 0,
      roots: args.groups.filter(group => topic.orphan_group_keys.includes(group.group_key)).reduce((sum, group) => sum + group.roots, 0) };
  });
  const checkable = topics.filter(item => item.checkable);
  const pass = async (number: 1 | 2, asks: SignalListeningDefinitionAskV1[]): Promise<"waiting" | "again" | "ready" | "skipped"> => {
    if (!asks.length) return "ready";
    let run_id = state.runs?.[String(number)];
    if (!run_id) {
      // Without room for the pass nothing is asked, and what was not asked creates no topic.
      if (args.remaining_micro_usd < rule.pass_cap_micro_usd + 50_000) return "skipped";
      await requestSignalListeningDefinitionPassV1(database, cycle, round, number, asks, rule.pass_cap_micro_usd);
      return "waiting";
    }
    const run = await settleSignalListeningDefinitionPassV1(database, cycle, round, number, run_id);
    if (run.status === "queued" || run.status === "running") return "waiting";
    if(run.status==="failed" && run.error_code && /^jev_(http_40[123]|configuration_invalid)$/u.test(run.error_code))
      throw Error(run.error_code);
    // The pass was charged just now: the step ends here, so whatever is spent next is checked against what is really left.
    // A pass that stopped short is read as far as it got: a sample it answered only in part decides nothing.
    return run.charged_now ? "again" : "ready";
  };
  const asks1 = checkable.map(item => ({ topic_key: item.topic.topic_key, wording: signalListeningTopicWordingV1(item.topic, language), roots: item.samples.a }));
  const firstPass = await pass(1, [...asks1, ...asksRedefined]);
  if (firstPass === "waiting" || firstPass === "again") return firstPass;
  const first = await readSignalListeningDefinitionAnswersV1(database, cycle, asks1, rule.shown);
  const failing = signalListeningDefinitionsToRewriteV1(rule, asks1.map(ask => ({ topic_key: ask.topic_key, sample: ask.roots.length, a: first.get(ask.topic_key) ?? null })));
  if (failing.length && !state.rewrite) {
    // One rewrite per review, in one call for every definition that failed. Without room for it they stay as they failed.
    const reserve = rule.rewrite_reserve_micro_usd;
    // Calls that began before and stored no answer: the worker stopped between the call and its storing. Whether they
    // were billed is unknown, so the reserve each one charged stays charged, and the rewrite says how much that is.
    const held = (began: number) => began > 0 ? { held_micro_usd: began * reserve } : {};
    if (args.remaining_micro_usd < reserve + 50_000) {
      await recordSignalListeningRewriteV1(database, cycle, round, { cost_micro_usd: 0, error: "listening_rewrite_no_budget", topics: failing, ...held(state.rewrite_attempts ?? 0) });
      return "again";
    }
    // The attempt is marked and its reserve charged before the provider is called: a restart from here on finds both.
    const attempt = await beginSignalListeningRewriteV1(database, cycle, round, { max_attempts: MAX_REWRITE_ATTEMPTS, reserve_micro_usd: reserve });
    if (attempt === null) {
      // Every attempt began and none stored an answer. No other call is made: the definitions stay as they failed.
      await recordSignalListeningRewriteV1(database, cycle, round, { cost_micro_usd: 0, error: "listening_rewrite_interrupted", topics: failing, ...held(state.rewrite_attempts ?? MAX_REWRITE_ATTEMPTS) });
      return "again";
    }
    const payload = buildSignalListeningRewritePayloadV1({ category: configuration.category, question_language: language, topics: checkable
      .filter(item => failing.includes(item.topic.topic_key)).map(item => ({ topic: item.topic, ...first.get(item.topic.topic_key)! })) });
    let rewrite: NonNullable<ReturnType<typeof signalListeningDefinitionStateV1>["rewrite"]>;
    try {
      const answered = await args.reviewer({ system: SIGNAL_LISTENING_REWRITE_SYSTEM_V1, payload, schema: SIGNAL_LISTENING_REWRITE_SCHEMA_V1 as unknown as Record<string, unknown>, max_tokens: REWRITE_MAX_TOKENS });
      rewrite = { model: answered.model, usage: answered.usage, cost_micro_usd: signalListeningReviewCostMicroUsdV1(answered.usage), output: answered.output, topics: failing, attempt, ...held(attempt - 1) };
    } catch (error) {
      // A failed rewrite never fails the loop: the definitions stay as they failed. A billed answer costs what it used;
      // one that never came back keeps the reserve, since whether it was billed is unknown.
      rewrite = error instanceof ListeningReviewErrorV1 && error.usage
        ? { usage: error.usage, cost_micro_usd: signalListeningReviewCostMicroUsdV1(error.usage), error: error.code, topics: failing, attempt, ...held(attempt - 1) }
        : { cost_micro_usd: reserve, error: error instanceof ListeningReviewErrorV1 ? error.code : "listening_rewrite_call_failed", topics: failing, attempt, ...held(attempt - 1) };
    }
    await recordSignalListeningRewriteV1(database, cycle, round, rewrite, reserve);
    return "again";
  }
  const rewordings = state.rewrite?.output ? readSignalListeningRewordingsV1(state.rewrite.output, failing) : new Map<string, SignalListeningRewordingV1>();
  const asked = (wording: SignalListeningRewordingV1) => language === "en" ? wording.en : wording.original;
  // The second pass: a rewritten definition over A (to report) and over B (to decide); one that stood, over B (to report).
  const asks2 = checkable.flatMap(item => {
    const key = item.topic.topic_key, rewording = rewordings.get(key);
    if (rewording) return [{ topic_key: key, wording: asked(rewording), roots: [...item.samples.a, ...item.samples.b] }];
    return failing.includes(key) || !item.samples.b.length ? [] : [{ topic_key: key, wording: signalListeningTopicWordingV1(item.topic, language), roots: item.samples.b }];
  });
  const second = await pass(2, asks2);
  if (second === "waiting" || second === "again") return second;
  const over = async (side: "a" | "b") => readSignalListeningDefinitionAnswersV1(database, cycle, second === "skipped" ? [] : asks2.map(ask => ({ ...ask,
    roots: checkable.find(item => item.topic.topic_key === ask.topic_key)!.samples[side] })), 0);
  const afterA = await over("a"), overB = await over("b");
  const count = (answers: Map<string, { asked: number; approved: number }>, key: string) => answers.has(key) ? { asked: answers.get(key)!.asked, approved: answers.get(key)!.approved } : null;
  const checks = decideSignalListeningDefinitionsV1({ rule, topics: topics.map(item => {
    const key = item.topic.topic_key, rewritten = rewordings.has(key);
    return { topic_key: key, domain: item.topic.domain, orphan_group_keys: item.topic.orphan_group_keys, roots: item.roots, available: item.samples.available,
      sample_a: item.samples.a.length, sample_b: item.samples.b.length, a_before: item.checkable ? count(first, key) : null,
      a_after: rewritten ? count(afterA, key) : null, b: count(overB, key), rewritten, rewrite_failed: failing.includes(key) && !rewritten };
  }) });
  const kept = await readSignalListeningRedefinitionAnswersV1(database, cycle, round, asksRedefined);
  const redefinitions = decideSignalListeningRedefinitionsV1({ rule, under_floor: new Set(under.map(topic => topic.topic_key)), topics: redefined.map(topic => ({ topic_key: topic.topic_key,
    members: memberSamples.get(topic.topic_key)?.members ?? 0, sample: memberSamples.get(topic.topic_key)?.roots.length ?? 0, answered: kept.get(topic.topic_key) ?? null })) });
  await recordSignalListeningDefinitionResultV1(database, cycle, round, { checks, reworded: Object.fromEntries(rewordings), redefinitions, ...listed(redefinitions),
    min_approval: rule.min_approval, rewrite_cost_micro_usd: state.rewrite?.cost_micro_usd ?? 0, ...(state.rewrite?.error ? { rewrite_error: state.rewrite.error } : {}),
    ...(state.rewrite?.held_micro_usd ? { rewrite_held_micro_usd: state.rewrite.held_micro_usd } : {}) });
  return "again";
}

export type ListeningCycleStepV1 = "continue" | "waiting" | "done";
/**
 * Advances a claimed cycle by one step. Every step is recorded before the next
 * begins, so a restart resumes after the last finished one. The order is:
 * ask (rounds after the first) → measure → stop or regroup orphans → review → next round.
 */
export async function stepSignalListeningCycleV1(args: { database: Database; cycle: SignalListeningCycleV1; reviewer: ListeningReviewerV1;
  heartbeat?: () => Promise<void> }): Promise<ListeningCycleStepV1> {
  const { database, cycle } = args, state = await getSignalListeningCycleV1(database, cycle.id);
  if (!state || !state.rounds.length) throw new Error("listening_cycle_unavailable");
  const round = state.rounds.at(-1)!, previous = state.rounds.at(-2) ?? null;
  const remaining = state.cycle.cap_micro_usd - state.cycle.spent_micro_usd;
  // A settling round only makes the last merges real: it is asked and measured, never reviewed.
  const settling = Boolean((round.review as { settling?: boolean } | null)?.settling);
  // A round that may still be reviewed leaves the price of that review untouched.
  const reviewReserve = !settling && round.round_no < Math.min(cycle.policy.stop.max_rounds, SIGNAL_LISTENING_ROUND_LIMIT_V1) ? REVIEW_RESERVE_MICRO_USD : 0;
  // The purity sample of the posts a round places is paid after its classifier pass.
  const purityReserve = cycle.policy.placement && cycle.policy.purity ? cycle.policy.purity.round_reserve_micro_usd : 0;
  if (round.step === "created") {
    if (!round.run_id) {
      // So does the purity sample, when there is room for it. Without room the pass still runs, but asks no orphan to
      // choose a topic: what it placed could not be judged, and ending a loop that used to finish would be worse.
      const room = remaining - reviewReserve - purityReserve >= 50_000, reserve = reviewReserve + (room ? purityReserve : 0);
      if (remaining - reserve < 50_000) { await finishSignalListeningCycleV1(database, cycle, { status: "failed", error_code: "listening_cycle_cap_reached" }); return "done"; }
      await requestSignalListeningRoundRunV1(database, cycle, round, remaining - reserve, purityReserve && !room ? { place: false } : {});
      return "waiting";
    }
    const run = await settleSignalListeningRoundRunV1(database, cycle, round);
    if (run.status === "completed") return "continue";
    if (run.status === "queued" || run.status === "running") return "waiting";
    if(run.status==="failed" && run.error_code && /^jev_(http_40[123]|configuration_invalid)$/u.test(run.error_code))
      throw Error(run.error_code);
    await finishSignalListeningCycleV1(database, cycle, { status: "failed", error_code: `listening_round_run_${run.status}` });
    return "done";
  }
  if (round.step === "asked") {
    // What the classifier chose for the pairs of this round becomes membership before anything is counted, and so do the
    // orphans it placed, once a blind sample says their batch is as pure as the topic.
    const choices = await settleSignalListeningPairChoicesV1(database, cycle, round);
    // The purity sample spends at most its round reserve: the rest of the budget is for the rounds still to come.
    const placed = cycle.policy.placement ? await placeListeningOrphansV1({ database, cycle, round, previous, reviewer: args.reviewer, heartbeat: args.heartbeat,
      budget_micro_usd: Math.min(remaining - reviewReserve, purityReserve || Infinity) }) : null;
    await measureSignalListeningRoundV1(database, cycle, round, await fixSignalListeningCycleBaseV1(database, cycle), choices, placed);
    return "continue";
  }
  // What people corrected while the loop ran is locked before the rules or the review decide on this round.
  if (round.step === "measured" || round.step === "regrouped") round.catalog = await lockSignalListeningEditedTopicsV1(database, cycle, round);
  if (round.step === "measured") {
    if (settling) {
      // The choices of this last pass can show that two topics are one. Their merge is recorded with the round and
      // applied where the map is read, so the published map does not carry them as two.
      const closing = applySignalListeningRuleMergesV1({ catalog: round.catalog, themes: round.themes, policy: cycle.policy, evidence: round.evidence! }).rule_merges;
      if (closing.length) {
        // Added to the merges this map already carried from an earlier loop; a topic is folded once.
        const merges = [...signalListeningCarriedClosingMergesV1(round.review, round.catalog), ...closing.map(item => ({ stays: item.stays, folded: item.folded }))];
        await recordSignalListeningClosingMergesV1(database, cycle, round, merges.filter((item, index) => merges.findIndex(other => other.folded === item.folded) === index));
      }
      const reason = (previous?.review as { settled?: { stop_reason?: string } } | null)?.settled?.stop_reason ?? "max_rounds";
      await finishSignalListeningCycleV1(database, cycle, { status: "completed", stop_reason: reason });
      return "done";
    }
    const decision = decideSignalListeningCycleStopV1({ policy: cycle.policy, current: round.evidence!, previous: previous?.evidence ?? null, map_changed: true });
    if (decision.stop) {
      // The loop ends here. Pairs the classifier found to be one topic are merged now, and the pairs still above the
      // line that it was never asked about go to it as they are worded. One last pass asks what that leaves pending,
      // so the map that is published carries neither two topics that are one nor posts counted in both of a pair.
      const merges = decision.reason === "no_category_population" ? null
        : applySignalListeningRuleMergesV1({ catalog: round.catalog, themes: round.themes, policy: cycle.policy, evidence: round.evidence! });
      if (merges && round.round_no >= SIGNAL_LISTENING_ROUND_LIMIT_V1) {
        // No round can follow the last one the store accepts. The merges its own choices ask for are recorded with it, as
        // a settling round records them; the pairs it was not asked about are reported with the cycle.
        if (merges.rule_merges.length) {
          const all = [...signalListeningCarriedClosingMergesV1(round.review, round.catalog), ...merges.rule_merges.map(item => ({ stays: item.stays, folded: item.folded }))];
          await recordSignalListeningClosingMergesV1(database, cycle, round, all.filter((item, index) => all.findIndex(other => other.folded === item.folded) === index));
        }
        await finishSignalListeningCycleV1(database, cycle, { status: "completed", stop_reason: decision.reason,
          receipt: { pairs_not_asked: merges.probation.map(pair => ({ left: pair.left, right: pair.right })) } });
        return "done";
      }
      // Orphans just below the line are placed in the last pass too, when there is room to judge what it places.
      const placing = signalListeningClosingPlacementV1({ policy: cycle.policy, orphan_roots: round.evidence?.orphan_roots ?? 0, round_no: round.round_no,
        remaining_micro_usd: remaining, purity_reserve_micro_usd: purityReserve });
      if (merges && (merges.rule_merges.length || merges.probation.length || placing) && remaining >= 50_000) {
        if (merges.rule_merges.length) await settleSignalListeningPairChoicesV1(database, cycle, round, merges.rule_merges);
        const confirmed = await readSignalListeningConfirmedCentroidsV1(database, cycle, round, args.heartbeat);
        await openSignalListeningNextRoundV1({ database, cycle, round, catalog: merges.catalog, themes: merges.themes, confirmed, settling: true, pairs: merges.probation,
          review: { ...(round.review ?? {}), settled: { stop_reason: decision.reason, rule_merges: merges.rule_merges, rejected: merges.rejected, pairs_asked: merges.probation.length } } });
        return "continue";
      }
      await finishSignalListeningCycleV1(database, cycle, { status: "completed", stop_reason: decision.reason });
      return "done";
    }
    await saveSignalListeningOrphanGroupsV1(database, round, await regroupListeningOrphansV1(database, cycle, round, args.heartbeat));
    return "continue";
  }
  if (round.step === "regrouped") {
    const groups = round.orphan_groups ?? [];
    // The groups already tested are neither read by the review nor given a destination: only the rest is offered.
    const offered = signalListeningOfferedGroupsV1(groups);
    type StoredAnswer = { model: string; usage: ListeningReviewUsageV1; cost_micro_usd: number; duration_ms: number; payload_bytes: number; output: unknown };
    let answer = (round.review as { answer?: StoredAnswer } | null)?.answer;
    // What is left after this round's review: a stored answer is already in what the cycle spent, one paid now is not.
    let balance = remaining;
    if (!answer) {
      // The measured round is a valid result on its own: when the budget cannot pay for a review, the cycle ends there.
      if (remaining < REVIEW_RESERVE_MICRO_USD) { await finishSignalListeningCycleV1(database, cycle, { status: "completed", stop_reason: "budget" }); return "done"; }
      if (await beginSignalListeningReviewV1(database, round) > MAX_REVIEW_ATTEMPTS) {
        await finishSignalListeningCycleV1(database, cycle, { status: "failed", error_code: "listening_review_attempts_exhausted" }); return "done";
      }
      const configuration = await readSignalListeningCycleConfigurationV1(database, cycle), prompt = signalListeningReviewPromptV1(cycle.policy);
      const payload = buildSignalListeningReviewPayloadV1({ category: configuration.category, question_language: configuration.candidate_language,
        catalog: round.catalog, themes: round.themes, evidence: round.evidence!, policy: cycle.policy,
        orphan_groups: offered.map(({ centroid: _centroid, members: _members, example_roots: _seen, ...group }) => group) });
      const started = Date.now();
      let reviewed: Awaited<ReturnType<ListeningReviewerV1>>;
      // A loop stored before orphan destinations is asked exactly as it was: same prompt, no schema of its own.
      try { reviewed = await args.reviewer(signalListeningReviewsOrphansV1(cycle.policy) ? { ...prompt, payload } : { system: prompt.system, payload }); }
      catch (error) {
        // An unusable answer was still billed: the cycle is charged before it stops.
        if (error instanceof ListeningReviewErrorV1 && error.usage) await chargeSignalListeningCycleV1(database, cycle, signalListeningReviewCostMicroUsdV1(error.usage));
        throw error;
      }
      answer = { model: reviewed.model, usage: reviewed.usage, cost_micro_usd: signalListeningReviewCostMicroUsdV1(reviewed.usage),
        duration_ms: Date.now() - started, payload_bytes: Buffer.byteLength(payload), output: reviewed.output };
      // The paid answer is stored and charged before anything is built on it.
      await recordSignalListeningReviewAnswerV1(database, cycle, round, answer, answer.cost_micro_usd);
      balance -= answer.cost_micro_usd;
    }
    // With orphan destinations, a new topic that is only the category or its lexicon is refused.
    const scope = signalListeningReviewsOrphansV1(cycle.policy) ? await readSignalListeningCycleConfigurationV1(database, cycle)
      .then(configuration => ({ category: configuration.category, lexicon_terms: configuration.lexicon_terms })) : undefined;
    const apply = (output: unknown) => applySignalListeningReviewV1({ catalog: round.catalog, themes: round.themes, orphan_groups: offered, output,
      rules: { policy: cycle.policy, evidence: round.evidence!, ...(scope ? { scope } : {}) } });
    // Before any topic is created, the definition of each new one is asked to the classifier over posts of its own group.
    const checked = await checkListeningDefinitionsV1({ database, cycle, round, groups: offered, output: answer.output, apply, reviewer: args.reviewer, remaining_micro_usd: balance });
    if (checked === "waiting") return "waiting";
    if (checked === "again") return "continue";
    const result = apply(checked.output);
    const dispositions = addSignalListeningTestedGroupsV1(markSignalListeningUncreatedGroupsV1(result.dispositions, checked.uncreated, checked.written_for), groups);
    // The review is decided: of who was in each group, the round keeps only what its receipt needs.
    if (cycle.policy.definition_check && groups.some(group => group.members)) {
      await trimSignalListeningOrphanGroupsV1(database, cycle, round, signalListeningGroupsAfterReviewV1(groups, signalListeningSetAsideGroupsV1(dispositions), cycle.policy.definition_check));
    }
    const review = { ...(round.review ?? {}), answer, summary: result.summary, rejected: result.rejected, map_changed: result.map_changed,
      rule_merges: result.rule_merges, probation: result.probation, ...(dispositions ? { dispositions } : {}),
      ...(checked.receipt ? { definitions: { ...signalListeningDefinitionStateV1(round), result: checked.receipt } } : {}),
      usage: answer.usage, cost_micro_usd: answer.cost_micro_usd, duration_ms: answer.duration_ms, payload_bytes: answer.payload_bytes };
    if (!result.map_changed) {
      // Nothing to ask again: the map keeps its wording and only gains its themes and domains. Its orphans close to a topic
      // are still asked once, in a last pass that places them and closes the loop, as when it stops on its own.
      if (signalListeningClosingPlacementV1({ policy: cycle.policy, orphan_roots: round.evidence?.orphan_roots ?? 0, round_no: round.round_no,
        remaining_micro_usd: balance, purity_reserve_micro_usd: purityReserve })) {
        const confirmed = await readSignalListeningConfirmedCentroidsV1(database, cycle, round, args.heartbeat);
        await openSignalListeningNextRoundV1({ database, cycle, round, catalog: result.catalog, themes: result.themes, confirmed, settling: true, pairs: [],
          from_step: "regrouped", review: { ...review, settled: { stop_reason: "map_unchanged", rule_merges: [], rejected: result.rejected, pairs_asked: 0 } } });
        return "continue";
      }
      await saveSignalListeningReviewV1(database, cycle, round, review, { catalog: result.catalog, themes: result.themes });
      // No round follows to measure what this review set aside: it is counted into this round's evidence now.
      await refreshSignalListeningSetAsideV1(database, cycle, round, await fixSignalListeningCycleBaseV1(database, cycle));
      await finishSignalListeningCycleV1(database, cycle, { status: "completed", stop_reason: "map_unchanged" });
      return "done";
    }
    // A pair the rule merged gives back the decisions it made: its posts belong to the topic that stays.
    if (result.rule_merges.length) await settleSignalListeningPairChoicesV1(database, cycle, round, result.rule_merges);
    const confirmed = await readSignalListeningConfirmedCentroidsV1(database, cycle, round, args.heartbeat);
    await openSignalListeningNextRoundV1({ database, cycle, round, catalog: result.catalog, themes: result.themes, review, confirmed, pairs: result.probation });
    return "continue";
  }
  // `reviewed` on the last round means the review changed nothing and the cycle only needs closing. A restart between
  // saving that review and closing lands here: what the review set aside is counted again, which changes nothing.
  await refreshSignalListeningSetAsideV1(database, cycle, round, await fixSignalListeningCycleBaseV1(database, cycle));
  await finishSignalListeningCycleV1(database, cycle, { status: "completed", stop_reason: "map_unchanged" });
  return "done";
}

/** What node-postgres says when the pool gave no connection inside its wait. The worker shares very few connections
 * among all its jobs, so a long statement of another job can use up that wait. */
export function signalListeningCycleWaitsForConnectionV1(error: unknown) {
  return error instanceof Error && error.message === "timeout exceeded when trying to connect";
}

/**
 * The code a loop that ends on an error is kept with. An error the loop raised itself carries its own code. One that came
 * from the model's provider carries the HTTP status it answered with, as a classifier run does (`jev_http_402`): a key
 * the provider refuses is `listening_review_http_401`. One that came from the database says so: the statement ran out of
 * time, or the database could not be reached. Only what is none of these keeps the general code.
 */
export function signalListeningCycleErrorCodeV1(error: unknown) {
  if (!(error instanceof Error)) return "listening_cycle_failed";
  if (/^[a-z0-9_]{1,80}$/u.test(error.message)) return error.message;
  if (error instanceof Anthropic.APIError) {
    // Without a status the provider was never reached: the request did not leave, or its answer did not arrive.
    return Number.isInteger(error.status) ? `listening_review_http_${error.status}` : "listening_review_unreachable";
  }
  // Postgres gives a five-character state; the socket gives an errno name; node-postgres only words the rest.
  const state = (error as { code?: unknown }).code, kind = typeof state === "string" ? state : "";
  if (kind === "57014") return "listening_cycle_statement_timeout";
  if (/^08/u.test(kind) || ["57P01", "57P02", "57P03", "53300", "ECONNRESET", "ECONNREFUSED", "ETIMEDOUT", "EPIPE", "ENOTFOUND", "EAI_AGAIN"].includes(kind)
    || /^(Connection terminated|Client has encountered a connection error|timeout exceeded when trying to connect)/u.test(error.message)
    || /max clients reached/iu.test(error.message)) return "listening_cycle_database_unavailable";
  return "listening_cycle_failed";
}

/**
 * What the worker's log says of an error beside its code, so that the cause is read in one line. The provider, the
 * database and the socket word their own errors and none of them repeats what was sent, so their message is kept. Any
 * other error could carry text of the mentions it was working on: of those only the kind and the place are kept.
 */
export function signalListeningCycleErrorDetailV1(error: unknown) {
  if (!(error instanceof Error)) return typeof error;
  const short = (text: string) => text.replace(/\s+/gu, " ").trim().slice(0, 300);
  if (/^[a-z0-9_]{1,80}$/u.test(error.message)) return error.name;
  if (error instanceof Anthropic.APIError) return short(`${error.name}: ${error.message}`);
  const state = (error as { code?: unknown }).code;
  if (typeof state === "string" && /^([0-9A-Z]{5}|E[A-Z_]+)$/u.test(state)) return short(`${error.name} ${state}: ${error.message}`);
  if (/^(Connection terminated|Client has encountered a connection error|timeout exceeded when trying to connect)/u.test(error.message) || /max clients reached/iu.test(error.message)) {
    return short(`${error.name}: ${error.message}`);
  }
  // Where it was raised, without the folders of the machine it ran on.
  const frame = error.stack?.split("\n").find(line => /^\s+at /u.test(line))?.trim().replace(/\(?(?:file:\/\/)?[^\s()]*[\\/]([^\\/\s()]+:\d+):\d+\)?$/u, "$1");
  return frame ? `${error.name} ${frame}` : error.name;
}

/** Runs queued discovery cycles. Off unless `NOISIA_SIGNAL_LISTENING_ENABLED=true`. */
export function startSignalListeningCycleDrainerV1(options: { database?: Database; env?: NodeJS.ProcessEnv; interval_ms?: number; reviewer?: ListeningReviewerV1 } = {}) {
  const env = options.env ?? process.env;
  let ready = false, reviewer = options.reviewer;
  const tick = async () => {
    if (env.NOISIA_SIGNAL_LISTENING_ENABLED !== "true") return;
    const database = options.database ?? (await import("../db/client")).pool;
    ready ||= Boolean((await database.query("SELECT to_regclass('signal_listening_cycles') IS NOT NULL ready")).rows[0]?.ready);
    if (!ready) return;
    const cycle = await claimSignalListeningCycleV1(database);
    if (!cycle) return;
    reviewer ??= createSonnetListeningReviewerV1({ apiKey: env.NOISIA_MASS_LABELING_ANTHROPIC_API_KEY ?? env.ANTHROPIC_API_KEY ?? "" });
    let owned = true;
    const heartbeat = async () => { owned = await renewSignalListeningCycleV1(database, cycle) && owned; };
    const beat = setInterval(() => void heartbeat().catch(() => undefined), 60_000); beat.unref?.();
    try {
      for (;;) {
        const outcome = await stepSignalListeningCycleV1({ database, cycle, reviewer, heartbeat });
        if (outcome === "done") { console.log(`[listening-cycle] ${cycle.id} finished`); return; }
        // While JEV answers a round, the cycle is released and looked at again on a later tick.
        if (outcome === "waiting") { await releaseSignalListeningCycleV1(database, cycle); return; }
        await heartbeat();
        // Another worker owns the cycle now: this one stops without touching it.
        if (!owned) { console.warn(`[listening-cycle] ${cycle.id} lease lost`); return; }
      }
    } catch (error) {
      // No connection came free in time: nothing about the loop went wrong. Every step is recorded before the next one
      // begins, so the loop is let go and a later tick goes on after its last finished step, as after a restart.
      if (signalListeningCycleWaitsForConnectionV1(error)) {
        console.warn(`[listening-cycle] ${cycle.id} waits: no database connection`);
        await releaseSignalListeningCycleV1(database, cycle).catch(() => undefined);
        return;
      }
      const code = signalListeningCycleErrorCodeV1(error);
      console.warn(`[listening-cycle] ${cycle.id} failed: ${code} (${signalListeningCycleErrorDetailV1(error)})`);
      await finishSignalListeningCycleV1(database, cycle, { status: "failed", error_code: code }).catch(() => undefined);
    } finally { clearInterval(beat); }
  };
  return pollListeningLanesV1(2, options.interval_ms ?? 10_000, tick, "listening-cycle");
}
