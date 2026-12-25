import { listeningIncrement, listeningPageRange, type ListeningIncrement } from "./signal-listening-increment";
import { estimateFocus, focusQuestions, listeningFocusSource } from "./signal-listening-focus";
import {recordListeningReceipt,type ListeningReceipt} from "./listening-receipt";
import type { SignalMentionKeptFiltersV1 } from "./signal-mention-attributes-store";
import { createHash, randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import {
  compileSignalListeningConfigurationV1, signalListeningConfigurationDigestV1,
  selectSignalListeningPendingV1, signalListeningQuestionIdentityV1, validateSignalListeningConfigurationV1,
  SIGNAL_LISTENING_CONSUMER_CUT_V1,
  type SignalListeningAskedQuestionV1, type SignalListeningChoiceQuestionV1,
  type SignalListeningConfigurationV1, type SignalListeningItemV1, type SignalTopicLocalizationV1,
} from "@noisia/query-engine";
import type { JevQuestionV1 } from "@noisia/query-engine/src/signal-mention-facets-jev-v1";
import { SignalLabelingError } from "./signal-labeling-runs";
import { isSignalSpendCeilingV1, signalAutomaticCeilingMicroUsdV1 } from "./signal-spend-ceiling";
import { loadMassLabelingStudyPolicyWithClientV1 } from "./signal-mass-labeling-study-policy";
import { loadSignalWorkspaceCapabilitiesStoreV1 } from "./signal-workspace-capabilities";
import { ensureSignalListeningQuestionsV1, SIGNAL_LISTENING_DEFAULT_PRICE_V1, validateSignalListeningPlanV1,
  type SignalListeningListeningPlanV1, type SignalListeningRunV1 } from "./signal-listening";

type Database = Pick<Pool, "connect" | "query">;
type Queryable = Pick<PoolClient, "query">;
type Access = { database: Database; workspace_id: string; actor_user_id: string };
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu;
function fail(code: string, status = 409): never { throw new SignalLabelingError(code, status); }

async function transaction<T>(database: Database, work: (client: PoolClient) => Promise<T>) {
  const client = await database.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL search_path=public,extensions,pg_temp");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) { await client.query("ROLLBACK").catch(() => undefined); throw error; }
  finally { client.release(); }
}
async function authorize(client: Queryable, access: Omit<Access, "database">, need: "view" | "edit" | "process") {
  if (!uuid.test(access.workspace_id) || !uuid.test(access.actor_user_id)) fail("listening_scope_invalid", 422);
  const caps = await loadSignalWorkspaceCapabilitiesStoreV1({ queryable: client, workspace_id: access.workspace_id,
    actor_user_id: access.actor_user_id, lock_authority: need !== "view" });
  if (!caps.can_view || (need !== "view" && !caps.can_edit_topics) || (need === "process" && !caps.can_request_processing)) {
    fail("listening_forbidden", 403);
  }
  return caps;
}

type Stored = { id: string; revision: number; configuration: SignalListeningConfigurationV1; configuration_digest: string };
async function latestStored(client: Queryable, workspace_id: string): Promise<Stored | null> {
  return (await client.query<Stored>(`SELECT id,revision,configuration,configuration_digest FROM signal_listening_configurations
    WHERE workspace_id=$1 ORDER BY revision DESC LIMIT 1`, [workspace_id])).rows[0] ?? null;
}
/** The effective configuration: category, lexicon and defined topics come from
 * the brand's study settings; questions with options come from the last stored
 * listening revision. Composing them here keeps a single place of truth for each. */
async function compose(client: Queryable, workspace_id: string, questions?: SignalListeningChoiceQuestionV1[]) {
  const stored = await latestStored(client, workspace_id);
  const policy = await loadMassLabelingStudyPolicyWithClientV1(client, workspace_id);
  if (!policy.category.trim()) fail("listening_category_required");
  let configuration: SignalListeningConfigurationV1;
  try {
    configuration = validateSignalListeningConfigurationV1({ contract_version: "signal-listening-config-v1", model: "jev-1.13.0",
      category: policy.category, lexicon_terms: policy.lexicon_terms, candidate_language: policy.candidate_language, base: ["voice", "promotion"],
      defined_topics: policy.interests.map(interest => ({ key: interest.key, name: interest.name, definition: interest.definition,
        active: interest.active, origin: "brand_os", human_locked: false })),
      discovered: { candidates_per_root: 4 }, questions: questions ?? stored?.configuration.questions ?? [] });
  } catch { fail("listening_configuration_invalid", 422); }
  // Without a lexicon no root matches the category, so a consumer question would silently never be asked.
  if (!configuration.lexicon_terms.length && configuration.questions.some(question => question.active && question.scope === "consumer_category")) {
    fail("listening_lexicon_required", 422);
  }
  return { stored, configuration, configuration_digest: signalListeningConfigurationDigestV1(configuration), policy_revision: policy.revision };
}
async function storeRevision(client: Queryable, args: { workspace_id: string; actor_user_id: string | null; stored: Stored | null;
  configuration: SignalListeningConfigurationV1; configuration_digest: string; provenance: "human" | "agent" | "migration"; note?: string }): Promise<Stored> {
  if (args.stored?.configuration_digest === args.configuration_digest) return args.stored;
  const revision = (args.stored?.revision ?? 0) + 1;
  const id = (await client.query<{ id: string }>(`INSERT INTO signal_listening_configurations
    (workspace_id,revision,configuration,configuration_digest,provenance,note,created_by_user_id) VALUES($1,$2,$3::jsonb,$4,$5,$6,$7) RETURNING id`,
    [args.workspace_id, revision, JSON.stringify(args.configuration), args.configuration_digest, args.provenance, args.note ?? null, args.actor_user_id])).rows[0]!.id;
  return { id, revision, configuration: args.configuration, configuration_digest: args.configuration_digest };
}
const lock = (client: Queryable, workspace_id: string) =>
  client.query("SELECT pg_advisory_xact_lock(hashtextextended('signal-listening:'||$1,0))", [workspace_id]);

/** Shared with the discovery cycle, which composes, locks and authorizes the same way. Not part of the package surface. */
export const signalListeningInternalsV1 = { transaction, authorize, lock, compose, storeRevision, population: (client: Queryable, workspace_id: string) => population(client, workspace_id),
  consumerRootsSql: (first: number) => consumerRootsSql(first), questionIds: (client: Queryable, workspace_id: string, digests: string[]) => questionIds(client, workspace_id, digests) };

export type SignalListeningStateV1 = {
  contract_version: "signal-listening-state-v1"; workspace_id: string; revision: number; configuration: SignalListeningConfigurationV1;
  /** True when the study settings changed after the last stored revision. */
  unsaved_settings: boolean; can_edit: boolean; can_run: boolean;
  population: { map_id: string; roots: number } | null;
  run: Pick<SignalListeningRunV1, "id" | "status" | "roots_done" | "roots_failed" | "spent_micro_usd" | "cap_micro_usd" | "created_at" | "completed_at" | "error_code"> | null;
};
async function population(client: Queryable, workspace_id: string) {
  const row = (await client.query<{ map_id: string; roots: number }>(`SELECT map.id map_id,map.root_count roots
    FROM signal_mass_labeling_selections selection JOIN signal_mass_labeling_maps map ON map.workspace_id=selection.workspace_id AND map.id=selection.map_id
    WHERE selection.workspace_id=$1`, [workspace_id])).rows[0];
  return row ?? null;
}
/**
 * The last listening pass of the brand, the one "ask what is pending" starts. The relevance pass and the rounds of the map
 * review write runs too; they are not the brand's listening and are never shown as its last update. The planner of the
 * plan says which is which. Whether a run is active is asked elsewhere and looks at every run: two cannot run at once.
 */
export const SIGNAL_LISTENING_LAST_RUN_SQL_V1 = `SELECT id,status,roots_done,roots_failed,spent_micro_usd::float8 spent_micro_usd,
  cap_micro_usd::float8 cap_micro_usd,created_at::text,completed_at::text,error_code FROM signal_listening_runs
  WHERE workspace_id=$1 AND kind='listening' AND COALESCE(plan->>'planner','listening_v1')='listening_v1' ORDER BY created_at DESC LIMIT 1`;
export async function getSignalListeningStateV1(access: Access): Promise<SignalListeningStateV1> {
  return transaction(access.database, async client => {
    const caps = await authorize(client, access, "view");
    const { stored, configuration, configuration_digest } = await compose(client, access.workspace_id);
    const run = (await client.query<NonNullable<SignalListeningStateV1["run"]>>(SIGNAL_LISTENING_LAST_RUN_SQL_V1, [access.workspace_id])).rows[0] ?? null;
    return { contract_version: "signal-listening-state-v1", workspace_id: access.workspace_id, revision: stored?.revision ?? 0, configuration,
      unsaved_settings: stored !== null && stored.configuration_digest !== configuration_digest, can_edit: caps.can_edit_topics,
      can_run: caps.can_edit_topics && caps.can_request_processing, population: await population(client, access.workspace_id), run };
  });
}

/** Saves the questions with options as a new revision. Nothing is asked yet. */
export async function saveSignalListeningQuestionsV1(args: Access & {
  expected_revision: number; questions: unknown; provenance?: "human" | "agent";
}) {
  return transaction(args.database, async client => {
    await lock(client, args.workspace_id);
    await authorize(client, args, "edit");
    const before = await latestStored(client, args.workspace_id);
    if ((before?.revision ?? 0) !== args.expected_revision) fail("listening_revision_conflict");
    if (!Array.isArray(args.questions)) fail("listening_configuration_invalid", 422);
    const composed = await compose(client, args.workspace_id, args.questions as SignalListeningChoiceQuestionV1[]);
    // A person's edit freezes the question for any later agent proposal.
    const provenance = args.provenance ?? "human";
    const configuration = provenance === "human" ? validateSignalListeningConfigurationV1({ ...composed.configuration,
      questions: composed.configuration.questions.map(question => ({ ...question, human_locked: true })) }) : composed.configuration;
    const stored = await storeRevision(client, { workspace_id: args.workspace_id, actor_user_id: args.actor_user_id, stored: before,
      configuration, configuration_digest: signalListeningConfigurationDigestV1(configuration), provenance });
    return { revision: stored.revision, configuration: stored.configuration };
  });
}

/** What a run would ask right now, question by question, without asking it. */
export async function estimateSignalListeningV1(access: Access) {
  return transaction(access.database, async client => {
    await authorize(client, access, "view");
    const { configuration, policy_revision } = await compose(client, access.workspace_id);
    const target = await population(client, access.workspace_id);
    if (!target) return { contract_version: "signal-listening-estimate-v1" as const, roots: 0, questions: [], estimated_micro_usd: 0, requests: 0, topics_without_wording: 0 };
    return { contract_version: "signal-listening-estimate-v1" as const,
      ...await estimateWithClient(client, access.workspace_id, target.map_id, configuration, policy_revision) };
  });
}
async function estimateWithClient(client: Queryable, workspace_id: string, map_id: string, configuration: SignalListeningConfigurationV1, lexicon_revision: number) {
  const compiled = compileSignalListeningConfigurationV1(configuration);
  const fixed = [compiled.base.voice, compiled.base.promotion, ...compiled.defined, ...compiled.choices];
  const ids = await questionIds(client, workspace_id, [...fixed, ...focusQuestions(configuration)].map(question => question.question_digest));
  const sizes = (await client.query<{ roots: number; text_chars: string }>(`SELECT count(*)::int roots,COALESCE(sum(length(text)),0)::text text_chars
    FROM signal_mass_labeling_items WHERE workspace_id=$1 AND map_id=$2`, [workspace_id, map_id])).rows[0]!;
  const cutArgs = [ids.get(compiled.base.voice.question_digest) ?? -1, ids.get(compiled.base.promotion.question_digest) ?? -1,
    SIGNAL_LISTENING_CONSUMER_CUT_V1.voice, SIGNAL_LISTENING_CONSUMER_CUT_V1.promotion_max, lexicon_revision];
  const consumer = compiled.choices.some(question => question.scope === "consumer_category")
    ? (await client.query<{ roots: number }>(`SELECT count(*)::int roots FROM (${consumerRootsSql(3)}) cut`, [workspace_id, map_id, ...cutArgs])).rows[0]!.roots
    : 0;
  // An answer only counts for the text fragment the map holds today, exactly as the run decides.
  const answered = new Map((await client.query<{ question_id: string; roots: number }>(`SELECT answer.question_id::text,count(*)::int roots
    FROM signal_listening_answers answer JOIN signal_mass_labeling_items item ON item.root_id=answer.root_id AND item.map_id=$2
      AND item.workspace_id=answer.workspace_id AND answer.input_sha=decode(substr(item.input_digest,8),'hex')
    WHERE answer.workspace_id=$1 AND answer.question_id=ANY($3::bigint[]) GROUP BY 1`, [workspace_id, map_id, [...ids.values()]])).rows
    .map(row => [Number(row.question_id), row.roots]));
  const scopedAnswered = new Map(consumer ? (await client.query<{ question_id: string; roots: number }>(`SELECT answer.question_id::text,count(*)::int roots
    FROM (${consumerRootsSql(4)}) cut JOIN signal_mass_labeling_items item ON item.map_id=$2 AND item.root_id=cut.root_id AND item.workspace_id=$1
    JOIN signal_listening_answers answer ON answer.root_id=cut.root_id AND answer.workspace_id=$1 AND answer.question_id=ANY($3::bigint[])
      AND answer.input_sha=decode(substr(item.input_digest,8),'hex') GROUP BY 1`,
    [workspace_id, map_id, compiled.choices.filter(question => question.scope === "consumer_category").map(question => ids.get(question.question_digest) ?? -1),
      ...cutArgs])).rows.map(row => [Number(row.question_id), row.roots] as const) : []);
  // Discovered topics: each root is asked its closest candidates. Pairs without an answer are pending.
  const catalog = await catalogTopics(client, workspace_id, map_id, configuration, compiled), topics = catalog?.topics;
  const topicIds = topics ? await questionIds(client, workspace_id, [...topics.values()].map(topic => topic.question_digest)) : new Map<string, number>();
  const topicKeys = topics ? [...topics.keys()] : [];
  const discovered = topics ? (await client.query<{ pairs: number; pending: number; roots: number }>(`SELECT count(*)::int pairs,
      count(*) FILTER (WHERE answer.root_id IS NULL)::int pending,count(DISTINCT item.root_id) FILTER (WHERE answer.root_id IS NULL)::int roots
    FROM signal_mass_labeling_items item
    CROSS JOIN LATERAL (SELECT candidate.value->>'topic_key' topic_key FROM jsonb_array_elements(item.candidates) candidate
      ORDER BY (candidate.value->>'similarity')::float8 DESC,candidate.value->>'topic_key' LIMIT $5) candidate
    JOIN unnest($3::text[],$4::bigint[]) known(topic_key,question_id) ON known.topic_key=candidate.topic_key
    LEFT JOIN signal_listening_answers answer ON answer.question_id=known.question_id AND answer.root_id=item.root_id
      AND answer.workspace_id=item.workspace_id AND answer.input_sha=decode(substr(item.input_digest,8),'hex')
    WHERE item.workspace_id=$1 AND item.map_id=$2`,
    [workspace_id, map_id, topicKeys, topicKeys.map(key => topicIds.get(topics.get(key)!.question_digest) ?? -1), configuration.discovered.candidates_per_root])).rows[0]!
    : { pairs: 0, pending: 0, roots: 0 };
  const tokens = (value: unknown) => Math.ceil(JSON.stringify(value).length / 3.2);
  const questions = fixed.map(question => {
    const scope = "scope" in question ? (question as { scope: string }).scope : "all";
    const population_roots = scope === "consumer_category" ? consumer : sizes.roots;
    const id = ids.get(question.question_digest) ?? -1;
    const done = (scope === "consumer_category" ? scopedAnswered.get(id) : answered.get(id)) ?? 0;
    return { label: question.label, scope, roots: population_roots, pending: Math.max(0, population_roots - done), question_tokens: tokens(question.wire) };
  });
  if (topics?.size) {
    const sample = [...topics.values()].slice(0, 20);
    questions.push({ label: "topics", scope: "all", roots: sizes.roots, pending: discovered.pending,
      question_tokens: Math.ceil(sample.reduce((sum, topic) => sum + tokens(topic.wire), 0) / sample.length) });
  }
  const requests = Math.max(discovered.roots, ...questions.filter(question => question.label !== "topics").map(question => question.pending));
  const textTokens = sizes.roots ? Number(sizes.text_chars) / sizes.roots / 3.2 : 0;
  const inputTokens = requests * (textTokens + 30) + questions.reduce((sum, question) => sum + question.pending * question.question_tokens, 0);
  const focus = await estimateFocus(client, { incremental:true, workspace: workspace_id, map: map_id, revision: lexicon_revision, configuration }, ids, sizes.roots);
  questions.push(focus.question);
  return { roots: sizes.roots, questions, requests: requests + focus.question.pending,
    estimated_micro_usd: Math.ceil((inputTokens + focus.tokens) * SIGNAL_LISTENING_DEFAULT_PRICE_V1),
    topics_without_wording: catalog?.without_wording ?? 0 };
}
async function questionIds(client: Queryable, workspace_id: string, digests: string[]) {
  const rows = (await client.query<{ id: string; question_digest: string }>(`SELECT id::text,question_digest FROM signal_listening_questions
    WHERE workspace_id=$1 AND question_digest=ANY($2::text[])`, [workspace_id, digests])).rows;
  return new Map(rows.map(row => [row.question_digest, Number(row.id)]));
}

/** Queue a listening pass over the brand's current population. Only what the
 * cache does not hold will be asked. Nobody types a ceiling: without one, the pass
 * runs under three times what it is estimated to cost. A pass that reaches it stops with
 * what it answered, and the next pass asks only what is left. */
export async function requestSignalListeningV1(args: Access & { expected_map_id?: string; automatic_policy_id?: string; cap_micro_usd?: number; idempotency_key: string }) {
  if (args.cap_micro_usd !== undefined && !isSignalSpendCeilingV1(args.cap_micro_usd)) fail("listening_cap_invalid", 422);
  if (typeof args.idempotency_key !== "string" || args.idempotency_key.length < 8 || args.idempotency_key.length > 200) fail("listening_request_invalid", 422);
  return transaction(args.database, async client => {
    await lock(client, args.workspace_id);
    await authorize(client, args, "process");
    // The same request sent twice is the same run, never a second one.
    const replay = (await client.query<{ id: string; revision: number }>(`SELECT run.id,configuration.revision FROM signal_listening_runs run
      JOIN signal_listening_configurations configuration ON configuration.id=(run.plan->>'configuration_id')::uuid
      WHERE run.workspace_id=$1 AND run.kind='listening' AND run.receipt->>'idempotency_key'=$2`, [args.workspace_id, args.idempotency_key])).rows[0];
    if (replay) return { run_id: replay.id, revision: replay.revision, replayed: true };
    const target = await population(client, args.workspace_id);
    // Admission and policy revocation serialize on the same version row.
    if(args.expected_map_id || args.automatic_policy_id) {
      if(!args.expected_map_id || !args.automatic_policy_id || !args.cap_micro_usd ||
        !(await client.query(`SELECT 1 FROM signal_workspaces w
          JOIN signal_processing_policy_versions v ON v.organization_id=w.organization_id
          JOIN signal_processing_policy_actions a ON a.policy_version_id=v.id
          WHERE w.id=$1 AND v.id=$2 AND v.status='active' AND v.valid_from<=now() AND v.valid_until>now()
            AND a.action='listening_jev' AND a.automatic_allowed AND a.max_execution_micro_usd>=$3
          FOR SHARE OF v`,[args.workspace_id,args.automatic_policy_id,args.cap_micro_usd])).rowCount)
        fail("automatic_action_not_allowed",403);
    }
    if(args.expected_map_id && target?.map_id!==args.expected_map_id) fail("listening_population_required");
    if (!target) fail("listening_population_required");
    if ((await client.query("SELECT 1 FROM signal_listening_runs WHERE workspace_id=$1 AND status IN('queued','running') LIMIT 1", [args.workspace_id])).rows.length) {
      fail("listening_run_active");
    }
    const { stored, configuration, configuration_digest, policy_revision } = await compose(client, args.workspace_id);
    const revision = await storeRevision(client, { workspace_id: args.workspace_id, actor_user_id: args.actor_user_id, stored, configuration,
      configuration_digest, provenance: "human", note: "study settings synchronized before a run" });
    const plan: SignalListeningListeningPlanV1 = { planner: "listening_v1", configuration_id: revision.id, map_id: target.map_id,
      input_usd_per_mtok: SIGNAL_LISTENING_DEFAULT_PRICE_V1, lexicon_revision: policy_revision, category_focus: "all_roots_v1" };
    const cap = args.cap_micro_usd ?? signalAutomaticCeilingMicroUsdV1(
      (await estimateWithClient(client, args.workspace_id, target.map_id, configuration, policy_revision)).estimated_micro_usd);
    const id = (await client.query<{ id: string }>(`INSERT INTO signal_listening_runs(id,workspace_id,kind,plan,cap_micro_usd,requested_by_user_id,receipt)
      VALUES($1,$2,'listening',$3::jsonb,$4,$5,jsonb_build_object('idempotency_key',$6::text)) RETURNING id`,
      [randomUUID(), args.workspace_id, JSON.stringify(plan), cap, args.actor_user_id, args.idempotency_key])).rows[0]!.id;
    return { run_id: id, revision: revision.revision, replayed: false, cap_micro_usd: cap };
  });
}

/** Discovered topics of a map, worded as they are asked. */
async function catalogTopics(client: Queryable, workspace_id: string, map_id: string, configuration: SignalListeningConfigurationV1,
  compiled: ReturnType<typeof compileSignalListeningConfigurationV1>) {
  const map = (await client.query<{ catalog: Array<{ topic_key: string; name: string; definition: string; localization?: SignalTopicLocalizationV1 }> }>(
    "SELECT catalog FROM signal_mass_labeling_maps WHERE workspace_id=$1 AND id=$2", [workspace_id, map_id])).rows[0];
  if (!map) return null;
  const localized = new Map(map.catalog.flatMap(topic => topic.localization ? [[topic.topic_key, topic.localization] as const] : []));
  for (const topic of (await client.query<{ topic_key: string; localization: SignalTopicLocalizationV1 }>(
    "SELECT topic_key,localization FROM signal_mass_labeling_localizations WHERE workspace_id=$1 AND map_id=$2", [workspace_id, map_id])).rows) {
    if (!localized.has(topic.topic_key)) localized.set(topic.topic_key, topic.localization);
  }
  const topics = new Map<string, SignalListeningAskedQuestionV1>();
  let without_wording = 0;
  for (const topic of map.catalog) {
    const wording = configuration.candidate_language === "en" ? localized.get(topic.topic_key)?.en
      : localized.get(topic.topic_key)?.original ?? { name: topic.name, definition: topic.definition };
    if (wording?.name.trim() && wording.definition.trim()) topics.set(topic.topic_key, compiled.topic(topic.topic_key, wording));
    else without_wording++;
  }
  // A topic that has no wording in the question language cannot be asked; the estimate reports how many.
  return { topics, without_wording };
}
/** SQL for the roots of a map that are consumer voice and match the category lexicon. The lexicon
 * match is read from the table the study settings keep per revision, not recomputed per root.
 * Parameters: $1 workspace, $2 map, then voice id, promotion id, voice option, promotion ceiling, lexicon revision. */
const consumerRootsSql = (first: number) => `SELECT item.root_id FROM signal_mass_labeling_items item
  JOIN signal_mass_labeling_category_matches lexical ON lexical.workspace_id=item.workspace_id AND lexical.policy_revision=$${first + 4}::int
    AND lexical.root_id=item.root_id AND lexical.matched
  JOIN signal_mass_labeling_root_segments segment ON segment.map_id=item.map_id AND segment.root_id=item.root_id
  JOIN signal_listening_answers voice ON voice.question_id=$${first} AND voice.root_id=item.root_id AND voice.workspace_id=item.workspace_id
    AND voice.choice=$${first + 2} AND voice.input_sha=decode(substr(item.input_digest,8),'hex')
  JOIN signal_listening_answers promotion ON promotion.question_id=$${first + 1} AND promotion.root_id=item.root_id
    AND promotion.workspace_id=item.workspace_id AND promotion.probability<=$${first + 3} AND promotion.input_sha=decode(substr(item.input_digest,8),'hex')
  WHERE item.workspace_id=$1 AND item.map_id=$2 AND NOT segment.hashtag_only`;

type ItemRow = { ordinal: number; root_id: string; input_digest: string; text: string; hashtag_only: boolean | null; category_match: boolean;
  candidates: Array<{ topic_key: string; name: string; definition: string; similarity: number }> };
// Bound the ordinal range before joining the segment, lexicon and answer cache.
// The lateral aggregate visits only this root, including on a sparse retry.
export async function readListeningPageV1(database: Pick<Database, "query">, workspace: string, map: string,
  cursor: number, limit: number, revision: number, ids: number[], cut?: ListeningIncrement) {
  type Answer = { question_id: string; probability: number; choice: string | null };
  return (await database.query<ItemRow & { answers: Answer[] }>(`WITH page AS MATERIALIZED (
      ${listeningPageRange("ordinal,root_id,input_digest,text,candidates,map_id,workspace_id",cut,7)}
    )
    SELECT item.ordinal,item.root_id,item.input_digest,item.text,item.candidates,segment.hashtag_only,
      COALESCE(lexical.matched,false) category_match, COALESCE(cache.answers,'[]'::json) answers
    FROM page item
    LEFT JOIN signal_mass_labeling_root_segments segment ON segment.map_id=item.map_id AND segment.root_id=item.root_id
    LEFT JOIN signal_mass_labeling_category_matches lexical ON lexical.workspace_id=item.workspace_id
      AND lexical.policy_revision=$5::int AND lexical.root_id=item.root_id
    CROSS JOIN LATERAL (
      SELECT json_agg(json_build_object('question_id',question_id::text,'probability',probability,'choice',choice)) answers
      FROM signal_listening_answers WHERE workspace_id=$1 AND root_id=item.root_id
        AND question_id=ANY($6::bigint[]) AND input_sha=CASE WHEN item.input_digest ~ '^sha256:[0-9a-f]{64}$' THEN decode(substr(item.input_digest,8),'hex') END
    ) cache ORDER BY item.ordinal`, [workspace,map,cursor,limit,revision,ids,...(cut?[cut.prefix,cut.changed]:[])])).rows;
}

/** Source of a `listening_v1` run: pages of roots with only their pending questions. */
export async function createSignalListeningSourceV1(database: Database, run: Pick<SignalListeningRunV1, "id" | "workspace_id" | "plan">) {
  const plan = validateSignalListeningPlanV1(run.plan);
  if (plan.planner !== "listening_v1") throw new Error("listening_plan_invalid");
  const client = await database.connect();
  try {
    const stored = (await client.query<{ configuration: SignalListeningConfigurationV1 }>(
      "SELECT configuration FROM signal_listening_configurations WHERE id=$1 AND workspace_id=$2", [plan.configuration_id, run.workspace_id])).rows[0];
    if (!stored) throw new Error("listening_plan_unavailable");
    const configuration = validateSignalListeningConfigurationV1(stored.configuration), compiled = compileSignalListeningConfigurationV1(configuration);
    const topics = (await catalogTopics(client, run.workspace_id, plan.map_id, configuration, compiled))?.topics;
    if (!topics) throw new Error("listening_plan_unavailable");
    const fixed = [compiled.base.voice, compiled.base.promotion, ...compiled.defined, ...compiled.choices];
    const ids = await ensureSignalListeningQuestionsV1(client, run.workspace_id, compiled.model,
      [...fixed, ...topics.values(), ...(plan.category_focus ? focusQuestions(configuration) : [])]);
    const byId = new Map([...ids].map(([digest, id]) => [id, digest]));
    const voiceId = ids.get(compiled.base.voice.question_digest)!, promotionId = ids.get(compiled.base.promotion.question_digest)!;
    const scoped = compiled.choices.some(question => question.scope === "consumer_category");
    // The wording may have changed even when the configuration has not.
    const questionSet = createHash("sha256").update(JSON.stringify([
      fixed.map(q=>q.question_digest), [...topics].map(([key,q])=>[key,q.question_digest]),
    ])).digest("hex");
    const cut = plan.category_focus ? await listeningIncrement(client, {
      workspace:run.workspace_id, map:plan.map_id, revision:plan.lexicon_revision, configuration, questionSet,
    }) : undefined;
    let cursor = 0, askedBase = false;
    const baseDigests = new Set([compiled.base.voice.question_digest, compiled.base.promotion.question_digest]);
    return {
      model: compiled.model, input_usd_per_mtok: plan.input_usd_per_mtok,
      questionSet,
      focus: plan.category_focus ? listeningFocusSource(database, { incremental:true,
        workspace: run.workspace_id, map: plan.map_id, revision: plan.lexicon_revision, configuration,
      }, ids) : null,
      /** A question that waits for the base answers needs a second look at every root, but
       * only when this pass asked a base question: otherwise nothing new can have become askable. */
      needs_rescan() { return scoped && askedBase; },
      rewind() { cursor = 0; askedBase = false; },
      async next(limit: number): Promise<SignalListeningItemV1[]> {
        for (;;) {
          const rows = await readListeningPageV1(database, run.workspace_id, plan.map_id, cursor, limit, plan.lexicon_revision, [...ids.values()], cut);
          if (!rows.length) return [];
          cursor = rows.at(-1)!.ordinal;
          const items: SignalListeningItemV1[] = [];
          for (const row of rows) {
            // An answer only counts for the same text fragment.
            const valid = row.answers;
            const voice = valid.find(answer => Number(answer.question_id) === voiceId), promotion = valid.find(answer => Number(answer.question_id) === promotionId);
            const candidates = [...row.candidates].sort((a, b) => b.similarity - a.similarity || a.topic_key.localeCompare(b.topic_key))
              .slice(0, configuration.discovered.candidates_per_root).flatMap(candidate => topics.has(candidate.topic_key) ? [topics.get(candidate.topic_key)!] : []);
            const pending = selectSignalListeningPendingV1({ compiled, topics: candidates, category_match: row.category_match,
              answered: new Set(valid.map(answer => byId.get(Number(answer.question_id))!)),
              // A root without its segment row is treated as outside the cut, as the estimate does.
              base: { voice_choice: voice?.choice ?? null, promotion: promotion?.probability ?? null, hashtag_only: row.hashtag_only ?? true } });
            if (!pending.length) continue;
            askedBase ||= pending.some(question => baseDigests.has(question.question_digest));
            // Request keys are neutral positions; identity travels in the question digest.
            const questions = pending.map((question, index) => ({ ...question, request_key: `q${index}` }));
            items.push({ root_id: row.root_id, input_digest: row.input_digest, questions,
              request: { model: compiled.model, state: row.text, questions: Object.fromEntries(questions.map(question => [question.request_key, question.wire])) } });
          }
          if (items.length) return items;
        }
      },
    };
  } finally { client.release(); }
}

/**
 * Brings the answers R15 already paid for into the cache, without calling the
 * provider. The wire of each question is read from the stored R15 request, so
 * its identity is exactly what was asked. `trigger_barrier` stays in the R15
 * tables as history: it is no longer part of the base.
 */
export async function importSignalListeningLegacyAnswersV1(args: { database: Database; workspace_id: string; map_id: string; batch?: number;
  on_progress?: (done: number, total: number) => void }) {
  const { database, workspace_id, map_id } = args, batch = args.batch ?? 4000;
  if (!uuid.test(workspace_id) || !uuid.test(map_id)) throw new Error("listening_import_invalid");
  const total = (await database.query<{ roots: number }>("SELECT max(ordinal)::int roots FROM signal_mass_labeling_items WHERE workspace_id=$1 AND map_id=$2",
    [workspace_id, map_id])).rows[0]?.roots ?? 0;
  if (!total) throw new Error("listening_import_map_unavailable");
  const prior = (await database.query<{ id: string }>(`SELECT id FROM signal_listening_runs WHERE workspace_id=$1 AND kind='legacy_request'
    AND plan->>'planner'='r15_import' AND plan->>'map_id'=$2 ORDER BY created_at LIMIT 1`, [workspace_id, map_id])).rows[0];
  // The record is written as finished from the start: the drainer never claims it and it never blocks a pass.
  // Answers are inserted with ON CONFLICT DO NOTHING, so running the import again is harmless.
  const run_id = prior?.id ?? (await database.query<{ id: string }>(`INSERT INTO signal_listening_runs(id,workspace_id,kind,plan,status,cap_micro_usd,started_at,completed_at,receipt)
    VALUES($1,$2,'legacy_request',$3::jsonb,'completed',1,now(),now(),'{"import":"in_progress"}'::jsonb) RETURNING id`,
    [randomUUID(), workspace_id, JSON.stringify({ planner: "r15_import", map_id })])).rows[0]!.id;
  const known = new Set<string>();
  let answers = 0;
  for (let from = 0; from < total; from += batch) {
    const range = [workspace_id, map_id, from, from + batch];
    const wires = (await database.query<{ model: string; wire: JevQuestionV1; key: string }>(`SELECT DISTINCT ON (call.request->>'model',question.value)
        call.request->>'model' model,question.value wire,question.key
      FROM signal_mass_labeling_items item
      JOIN signal_mass_labeling_results result ON result.map_id=item.map_id AND result.root_id=item.root_id AND result.status='labeled'
      JOIN signal_labeling_calls call ON call.id=result.call_id AND call.workspace_id=result.workspace_id
      CROSS JOIN LATERAL jsonb_each(call.request->'questions') question
      WHERE item.workspace_id=$1 AND item.map_id=$2 AND item.ordinal>$3 AND item.ordinal<=$4 AND question.key<>'trigger_barrier'`, range)).rows;
    const fresh = wires.map(row => ({ row, question_digest: signalListeningQuestionIdentityV1(row.model, row.wire) })).filter(entry => !known.has(entry.question_digest));
    for (const model of new Set(fresh.map(entry => entry.row.model))) {
      await ensureSignalListeningQuestionsV1(database, workspace_id, model, fresh.filter(entry => entry.row.model === model).map(entry => ({
        request_key: entry.row.key, question_digest: entry.question_digest, kind: entry.row.wire.type, wire: entry.row.wire,
        label: entry.row.key.startsWith("topic_") ? `topic:${String((entry.row.wire.criteria as { true?: { name?: string } } | undefined)?.true?.name ?? "").slice(0, 80)}`
          : entry.row.key.startsWith("interest_") ? `interest:${entry.row.key.slice(9)}` : entry.row.key })));
    }
    for (const entry of fresh) known.add(entry.question_digest);
    answers += (await database.query(`INSERT INTO signal_listening_answers(question_id,root_id,workspace_id,input_sha,probability,choice,probabilities,run_id)
      SELECT known.id,item.root_id,item.workspace_id,decode(substr(item.input_digest,8),'hex'),
        CASE WHEN known.kind='noul' THEN (result.probabilities->question.key->>'noul')::real ELSE (result.probabilities->question.key->>'confidence')::real END,
        CASE WHEN known.kind='choice' THEN result.probabilities->question.key->>'choice' END,
        CASE WHEN known.kind='choice' THEN result.probabilities->question.key->'probabilities' END,$5
      FROM signal_mass_labeling_items item
      JOIN signal_mass_labeling_results result ON result.map_id=item.map_id AND result.root_id=item.root_id AND result.status='labeled'
      JOIN signal_labeling_calls call ON call.id=result.call_id AND call.workspace_id=result.workspace_id
      CROSS JOIN LATERAL jsonb_each(call.request->'questions') question
      JOIN signal_listening_questions known ON known.workspace_id=item.workspace_id AND known.model=call.request->>'model' AND known.wire=question.value
      WHERE item.workspace_id=$1 AND item.map_id=$2 AND item.ordinal>$3 AND item.ordinal<=$4 AND question.key<>'trigger_barrier'
        AND result.probabilities ? question.key
      ON CONFLICT(question_id,root_id) DO NOTHING`, [...range, run_id])).rowCount ?? 0;
    args.on_progress?.(Math.min(total, from + batch), total);
  }
  await database.query(`UPDATE signal_listening_runs SET completed_at=now(),updated_at=now(),
    receipt=jsonb_build_object('import','finished','imported_answers',$2::int,'questions',$3::int,'provider_requests',0) WHERE id=$1`, [run_id, answers, known.size]);
  return { run_id, answers, questions: known.size, roots: total };
}

export type SignalListeningQuestionMetricsV1 = {
  question_key: string; revision: number; answered: number;
  distribution: Array<{ option: string; roots: number }>;
  by_topic: Array<{ topic_key: string; option: string; roots: number }>;
  trend: Array<{ period: string; option: string; roots: number }>;
};
/** Distribution, cross with topics and monthly trend of one question with options. */
export async function readSignalListeningQuestionMetricsV1(access: Access & { question_key: string;
  lens?: SignalMentionKeptFiltersV1 & { timezone: string; date_from?: string; date_to?: string; conversation_segment?: string;
    audience?: { networks: string[]; language: string; author: string } }
}): Promise<SignalListeningQuestionMetricsV1> {
  return transaction(access.database, async client => {
    await client.query("SET TRANSACTION READ ONLY");
    await authorize(client, access, "view");
    const { stored, configuration, policy_revision } = await compose(client, access.workspace_id);
    const compiled = compileSignalListeningConfigurationV1(configuration);
    const question = compiled.choices.find(candidate => candidate.label === `question:${access.question_key}`);
    if (!question) fail("listening_question_unavailable", 404);
    const id = (await questionIds(client, access.workspace_id, [question.question_digest])).get(question.question_digest);
    const empty = { question_key: access.question_key, revision: stored?.revision ?? 0, answered: 0, distribution: [], by_topic: [], trend: [] };
    const target = await population(client, access.workspace_id);
    if (id === undefined || !target) return empty;
    // The cache keeps every answer ever paid for; the view shows only the roots the
    // question covers today: this map, this text, and the consumer cut when it applies.
    const baseIds = await questionIds(client, access.workspace_id, [compiled.base.voice.question_digest, compiled.base.promotion.question_digest]);
    const cutArgs = [baseIds.get(compiled.base.voice.question_digest) ?? -1, baseIds.get(compiled.base.promotion.question_digest) ?? -1,
      SIGNAL_LISTENING_CONSUMER_CUT_V1.voice, SIGNAL_LISTENING_CONSUMER_CUT_V1.promotion_max, policy_revision];
    const consumerOnly = question.scope === "consumer_category";
    const args: unknown[] = [access.workspace_id, target.map_id, id, ...(consumerOnly ? cutArgs : [])];
    const {listeningAudienceSql,listeningSegmentJoin,signalMentionKeptConditionSqlV1,signalMentionNamesCategoryJoinSqlV1}
      = await import("./signal-mention-attributes-store");
    const {SIGNAL_LISTENING_RIGHTS_SQL_V1} = await import("./signal-workspace-topics-serving");
    const lens = access.lens;
    const from = `$${args.length+1}`, to = `$${args.length+2}`, zone = `$${args.length+3}`;
    const named = signalMentionNamesCategoryJoinSqlV1({ workspace: "$1", root: "item.root_id" });
    const condition = signalMentionKeptConditionSqlV1({ country:"kept.country",
      category_focus:"COALESCE(kept.category_focus,'undetermined')", names_category:named.names }, lens);
    const extra = lens ? `JOIN root_rights rights ON rights.root_id=item.root_id AND rights.metrics
      ${listeningSegmentJoin("item.root_id", lens.conversation_segment)}
      LEFT JOIN signal_mass_labeling_root_attributes kept ON kept.map_id=$2 AND kept.root_id=item.root_id
      ${named.join}` : "";
    if (lens) args.push(lens.date_from ?? null, lens.date_to ?? null, lens.timezone);
    const audience = lens?.audience ? ` AND ${listeningAudienceSql(args.length+1,"rights.evidence")}` : "";
    if (lens?.audience) args.push(lens.audience.networks.map(n=>n.toLowerCase()),lens.audience.language||null,lens.audience.author||null);
    const current = `${lens ? SIGNAL_LISTENING_RIGHTS_SQL_V1+", " : ""}current AS MATERIALIZED (
      SELECT answer.root_id,answer.choice,a.published_at${lens ? ` AT TIME ZONE ${zone}::text` : ""} AS civil
      FROM signal_listening_answers answer
      JOIN signal_mass_labeling_items item ON item.map_id=$2 AND item.root_id=answer.root_id AND item.workspace_id=answer.workspace_id
        AND answer.input_sha=decode(substr(item.input_digest,8),'hex')
      JOIN mentions a ON a.workspace_id=$1 AND a.id=item.root_id
      ${extra}
      WHERE answer.workspace_id=$1 AND answer.question_id=$3 AND answer.choice IS NOT NULL
        ${lens ? `AND a.canonical_mention_id=a.id AND a.inclusion_status='included'
          AND (${from}::date IS NULL OR a.published_at >= (${from}::date::timestamp AT TIME ZONE ${zone}::text))
          AND (${to}::date IS NULL OR a.published_at < ((${to}::date+1)::timestamp AT TIME ZONE ${zone}::text))
          AND ${condition ?? "true"}${audience}` : ""}
        ${consumerOnly ? `AND answer.root_id IN (${consumerRootsSql(4)})` : ""})`;
    // One statement: the answers the question covers today are read once and counted three ways. They were read three
    // times, once for each count, and on a large brand each reading is most of the wait.
    const read = (await client.query<Pick<SignalListeningQuestionMetricsV1, "distribution" | "by_topic" | "trend">>(`WITH ${current}
      , distribution AS (SELECT choice option,count(*)::int roots FROM current GROUP BY 1)
      , crossed AS MATERIALIZED (SELECT membership.concept_key topic_key,current.choice option,count(*)::int roots FROM current
        JOIN signal_mass_labeling_memberships_v1 membership ON membership.workspace_id=$1 AND membership.map_id=$2
          AND membership.root_id=current.root_id AND membership.belongs GROUP BY 1,2)
      -- Whole topics are kept or dropped, so the shares within a topic stay correct.
      , by_topic AS (SELECT crossed.topic_key,crossed.option,crossed.roots FROM crossed
        JOIN (SELECT topic_key FROM crossed GROUP BY 1 ORDER BY sum(roots) DESC,1 LIMIT 15) top USING(topic_key))
      , trend AS (SELECT to_char(date_trunc('month',current.civil),'YYYY-MM') period,current.choice option,count(*)::int roots FROM current
        WHERE current.civil IS NOT NULL GROUP BY 1,2)
      SELECT (SELECT COALESCE(jsonb_agg(jsonb_build_object('option',option,'roots',roots) ORDER BY roots DESC,option),'[]'::jsonb) FROM distribution) distribution,
        (SELECT COALESCE(jsonb_agg(jsonb_build_object('topic_key',topic_key,'option',option,'roots',roots) ORDER BY roots DESC,topic_key,option),'[]'::jsonb) FROM by_topic) by_topic,
        (SELECT COALESCE(jsonb_agg(jsonb_build_object('period',period,'option',option,'roots',roots) ORDER BY period,option),'[]'::jsonb) FROM trend) trend`, args)).rows[0]!;
    const { distribution, by_topic, trend } = read;
    return { ...empty, answered: distribution.reduce((sum, row) => sum + row.roots, 0), distribution, by_topic, trend };
  });
}

export function settleListeningDeliveryV1(args:Access & ListeningReceipt){
  return transaction(args.database,async client=>{
    await authorize(client,args,"process");
    if(!await recordListeningReceipt(client,args))fail("listening_receipt_conflict");
    return {reconciled:true};
  });
}
