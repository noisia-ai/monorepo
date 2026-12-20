import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import {
  compileSignalListeningConfigurationV1, signalListeningPairQuestionV1, signalListeningPlacementOptionsV1, signalListeningPlacementQuestionV1, signalListeningTopicWordingV1,
  signalListeningPurityClosedTopicsV1, type SignalListeningPurityTopicV1,
  SIGNAL_LISTENING_CYCLE_POLICY_V1, SIGNAL_LISTENING_PLACEMENT_NONE_V1, SIGNAL_LISTENING_UNCREATED_REASONS_V1, validateSignalListeningCatalogV1, validateSignalListeningConfigurationV1,
  type SignalListeningAskedQuestionV1, type SignalListeningCatalogTopicV1, type SignalListeningConfigurationV1, type SignalListeningCycleEvidenceV1,
  type SignalListeningCyclePolicyV1, type SignalListeningItemV1, type SignalListeningOrphanGroupV1, type SignalListeningPairChoiceV1,
  type SignalListeningPlacementEvidenceV1, type SignalListeningPurityEvidenceV1, type SignalListeningThemeV1, type SignalTopicLocalizationV1,
  signalCategoryLeavingDigestV1, type SignalCategoryBaseV1,
} from "@noisia/query-engine";
import { resolveSignalCategoryBaseV1 } from "./signal-category-focus";
import { SignalLabelingError } from "./signal-labeling-runs";
import { isSignalSpendCeilingV1, SIGNAL_LISTENING_CYCLE_CEILING_MICRO_USD_V1, SIGNAL_SPEND_CEILING_MAX_MICRO_USD_V1 } from "./signal-spend-ceiling";
import { ensureSignalListeningQuestionsV1, SIGNAL_LISTENING_DEFAULT_PRICE_V1, type SignalListeningRunV1 } from "./signal-listening";
import { signalListeningInternalsV1 as shared } from "./signal-listening-configuration";

type Database = Pick<Pool, "connect" | "query">;
type Queryable = Pick<PoolClient, "query">;
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu;
const LEASE = "interval '5 minutes'";
function fail(code: string, status = 409): never { throw new SignalLabelingError(code, status); }

export type SignalListeningCycleStatusV1 = "queued" | "running" | "completed" | "failed" | "canceled";
export type SignalListeningCycleV1 = {
  id: string; workspace_id: string; base_map_id: string; configuration_id: string; lexicon_revision: number; policy: SignalListeningCyclePolicyV1;
  status: SignalListeningCycleStatusV1; cap_micro_usd: number; spent_micro_usd: number; stop_reason: string | null; error_code: string | null;
  receipt: Record<string, unknown>; lease_token: string | null; created_at: string; started_at: string | null; completed_at: string | null;
};
export type SignalListeningRoundStepV1 = "created" | "asked" | "measured" | "regrouped" | "reviewed";
export type SignalListeningStoredOrphanGroupV1 = SignalListeningOrphanGroupV1 & { centroid: number[] };
export type SignalListeningRoundV1 = {
  id: string; cycle_id: string; workspace_id: string; round_no: number; step: SignalListeningRoundStepV1;
  catalog: SignalListeningCatalogTopicV1[]; themes: SignalListeningThemeV1[]; evidence: SignalListeningCycleEvidenceV1 | null;
  orphan_groups: SignalListeningStoredOrphanGroupV1[] | null; review: Record<string, unknown> | null; run_id: string | null;
};
/**
 * `cycle` ran on the map $2 or on another map of its family (the map it extends, the ones before it, the one that
 * began it). With $1 the workspace. A map that extends nothing is its own family.
 */
export const SIGNAL_LISTENING_CYCLE_OF_FAMILY_SQL_V1 = `cycle.base_map_id IN (SELECT member.id FROM signal_mass_labeling_maps member
    JOIN signal_mass_labeling_maps asked ON asked.workspace_id=member.workspace_id AND asked.id=$2
    WHERE member.workspace_id=$1 AND COALESCE(member.family_map_id,member.id)=COALESCE(asked.family_map_id,asked.id))`;
const CYCLE = `id,workspace_id,base_map_id,configuration_id,lexicon_revision,policy,status,cap_micro_usd::float8 cap_micro_usd,
  spent_micro_usd::float8 spent_micro_usd,stop_reason,error_code,receipt,lease_token,created_at::text,started_at::text,completed_at::text`;
const ROUND = "id,cycle_id,workspace_id,round_no,step,catalog,themes,evidence,orphan_groups,review,run_id";
const vectorText = (values: ArrayLike<number>) => `[${Array.from(values).join(",")}]`;

/** Topics a person renamed or merged (both the one that stays and the one folded into it): the agent
 * must leave them exactly as they are. Correcting one mention does not freeze the topic; that correction stays with the mention. */
async function lockedTopicKeys(client: Queryable, workspace_id: string, display_names: Record<string, unknown>) {
  const rows = (await client.query<{ topic_key: string | null }>(`SELECT topic_key FROM signal_listening_human_edits
    WHERE workspace_id=$1 AND operation IN('merge_topics','rename_topic')
    UNION SELECT payload->>'source_topic_key' FROM signal_listening_human_edits WHERE workspace_id=$1 AND operation='merge_topics'`, [workspace_id])).rows;
  return new Set([...rows.flatMap(row => row.topic_key ? [row.topic_key] : []), ...Object.keys(display_names)]);
}

/**
 * People may correct the map while a loop runs. The topics they merged or renamed since it started are locked in the
 * round before the agent or the rules decide on it, so neither folds a topic a person already placed.
 */
export async function lockSignalListeningEditedTopicsV1(database: Database, cycle: Pick<SignalListeningCycleV1, "workspace_id">,
  round: Pick<SignalListeningRoundV1, "id" | "catalog">): Promise<SignalListeningCatalogTopicV1[]> {
  const display = (await database.query<{ display_names: Record<string, unknown> }>(`SELECT display_names FROM signal_mass_labeling_study_policies
    WHERE workspace_id=$1 ORDER BY revision DESC LIMIT 1`, [cycle.workspace_id])).rows[0]?.display_names ?? {};
  const locked = await lockedTopicKeys(database, cycle.workspace_id, display);
  if (!round.catalog.some(topic => locked.has(topic.topic_key) && !topic.human_locked)) return round.catalog;
  const catalog = round.catalog.map(topic => locked.has(topic.topic_key) ? { ...topic, human_locked: true } : topic);
  await database.query("UPDATE signal_listening_rounds SET catalog=$2::jsonb,updated_at=now() WHERE id=$1", [round.id, JSON.stringify(catalog)]);
  return catalog;
}
function topicQuestion(configuration: SignalListeningConfigurationV1, topic: SignalListeningCatalogTopicV1): SignalListeningAskedQuestionV1 {
  return compileSignalListeningConfigurationV1(configuration).topic(topic.topic_key, signalListeningTopicWordingV1(topic, configuration.candidate_language));
}
async function writeRoundTopics(client: Queryable, round: { id: string; workspace_id: string }, configuration: SignalListeningConfigurationV1,
  catalog: SignalListeningCatalogTopicV1[], centroids: Map<string, { vector: string; members: number }>) {
  const questions = catalog.map(topic => topicQuestion(configuration, topic));
  const ids = await ensureSignalListeningQuestionsV1(client, round.workspace_id, configuration.model, questions);
  await client.query(`INSERT INTO signal_listening_round_topics(round_id,topic_key,question_id,centroid,confirmed_members)
    SELECT $1,topic.topic_key,topic.question_id,topic.centroid::vector,topic.members
    FROM jsonb_to_recordset($2::jsonb) topic(topic_key text,question_id bigint,centroid text,members int)
    ON CONFLICT(round_id,topic_key) DO NOTHING`, [round.id, JSON.stringify(catalog.map((topic, index) => ({ topic_key: topic.topic_key,
      question_id: ids.get(questions[index]!.question_digest), centroid: centroids.get(topic.topic_key)?.vector ?? null,
      members: centroids.get(topic.topic_key)?.members ?? 0 })))]);
  // A round is measured through these rows minutes after they are written. Without fresh statistics the planner takes
  // the new round for empty, and a measurement that takes seconds runs into the statement timeout.
  await client.query("ANALYZE signal_listening_round_topics");
}

/** Registers the question of each pair with the wording both topics have in this round, and leaves the pairs in the round. */
async function writeRoundPairs(client: Queryable, round: { id: string; workspace_id: string }, configuration: SignalListeningConfigurationV1,
  catalog: SignalListeningCatalogTopicV1[], pairs: Array<{ left: string; right: string; jaccard?: number | null }>) {
  const topics = new Map(catalog.map(topic => [topic.topic_key, topic]));
  const asked = pairs.flatMap(pair => {
    const left = topics.get(pair.left), right = topics.get(pair.right);
    return left && right ? [{ ...pair, question: pairQuestion(configuration, left, right) }] : [];
  });
  if (!asked.length) return;
  const ids = await ensureSignalListeningQuestionsV1(client, round.workspace_id, configuration.model, asked.map(pair => pair.question));
  await client.query("UPDATE signal_listening_rounds SET review=COALESCE(review,'{}'::jsonb)||jsonb_build_object('pairs',$2::jsonb) WHERE id=$1",
    [round.id, JSON.stringify(asked.map(pair => ({ left: pair.left, right: pair.right, question_id: ids.get(pair.question.question_digest), jaccard: pair.jaccard ?? null })))]);
}
function pairQuestion(configuration: SignalListeningConfigurationV1, left: SignalListeningCatalogTopicV1, right: SignalListeningCatalogTopicV1) {
  const worded = (topic: SignalListeningCatalogTopicV1) => ({ topic_key: topic.topic_key, ...signalListeningTopicWordingV1(topic, configuration.candidate_language) });
  return signalListeningPairQuestionV1(configuration.model, worded(left), worded(right));
}
/** For repairs by an operator: sets the pairs a round has to settle. Not used by the loop itself. */
export async function setSignalListeningRoundPairsV1(database: Database, round_id: string, pairs: Array<{ left: string; right: string; jaccard?: number | null }>) {
  return shared.transaction(database, async client => {
    const round = (await client.query<{ workspace_id: string; catalog: SignalListeningCatalogTopicV1[]; configuration_id: string }>(
      `SELECT round.workspace_id,round.catalog,cycle.configuration_id FROM signal_listening_rounds round JOIN signal_listening_cycles cycle ON cycle.id=round.cycle_id
       WHERE round.id=$1 FOR UPDATE OF round`, [round_id])).rows[0];
    if (!round) throw new Error("listening_round_unavailable");
    const configuration = await readSignalListeningCycleConfigurationV1(client, round);
    await writeRoundPairs(client, { id: round_id, workspace_id: round.workspace_id }, configuration, round.catalog, pairs);
  });
}

/**
 * Starts the automatic loop over the brand's current population. Round 1 is the
 * map as it stands today with the answers already in the cache; nothing is asked
 * until the first review changes the map. A brand that already finished a loop
 * on this population continues from its reviewed map, so what people merged or
 * renamed there is still in front of the agent, locked. The thresholds, the stop
 * rule and the spending cap are fixed here.
 */
export async function requestSignalListeningCycleV1(args: { database: Database; workspace_id: string; actor_user_id: string;
  /** Nobody types it: without one the loop runs under its automatic ceiling. A loop that reaches it is paused, and goes on with `continueSignalListeningCycleV1`. */
  cap_micro_usd?: number; idempotency_key: string; policy?: SignalListeningCyclePolicyV1 }) {
  if (args.cap_micro_usd !== undefined && !isSignalSpendCeilingV1(args.cap_micro_usd)) fail("listening_cap_invalid", 422);
  const cap_micro_usd = args.cap_micro_usd ?? SIGNAL_LISTENING_CYCLE_CEILING_MICRO_USD_V1;
  if (typeof args.idempotency_key !== "string" || args.idempotency_key.length < 8 || args.idempotency_key.length > 200) fail("listening_request_invalid", 422);
  const policy = args.policy ?? SIGNAL_LISTENING_CYCLE_POLICY_V1;
  return shared.transaction(args.database, async client => {
    await shared.lock(client, args.workspace_id);
    await shared.authorize(client, args, "process");
    const replay = (await client.query<{ id: string }>("SELECT id FROM signal_listening_cycles WHERE workspace_id=$1 AND receipt->>'idempotency_key'=$2",
      [args.workspace_id, args.idempotency_key])).rows[0];
    if (replay) return { cycle_id: replay.id, replayed: true };
    const target = await shared.population(client, args.workspace_id);
    if (!target) fail("listening_population_required");
    if ((await client.query(`SELECT 1 FROM signal_listening_cycles WHERE workspace_id=$1 AND status IN('queued','running')
      UNION ALL SELECT 1 FROM signal_listening_runs WHERE workspace_id=$1 AND status IN('queued','running') LIMIT 1`, [args.workspace_id])).rows.length) {
      fail("listening_run_active");
    }
    const { stored, configuration, configuration_digest, policy_revision } = await shared.compose(client, args.workspace_id);
    const revision = await shared.storeRevision(client, { workspace_id: args.workspace_id, actor_user_id: args.actor_user_id, stored, configuration,
      configuration_digest, provenance: "human", note: "study settings synchronized before a discovery cycle" });
    const map = (await client.query<{ catalog: Array<{ topic_key: string; name: string; definition: string; localization?: SignalTopicLocalizationV1 }> }>(
      "SELECT catalog FROM signal_mass_labeling_maps WHERE workspace_id=$1 AND id=$2", [args.workspace_id, target.map_id])).rows[0]!;
    const localized = new Map(map.catalog.flatMap(topic => topic.localization ? [[topic.topic_key, topic.localization] as const] : []));
    for (const topic of (await client.query<{ topic_key: string; localization: SignalTopicLocalizationV1 }>(
      "SELECT topic_key,localization FROM signal_mass_labeling_localizations WHERE workspace_id=$1 AND map_id=$2", [args.workspace_id, target.map_id])).rows) {
      if (!localized.has(topic.topic_key)) localized.set(topic.topic_key, topic.localization);
    }
    const display = (await client.query<{ display_names: Record<string, unknown> }>(`SELECT display_names FROM signal_mass_labeling_study_policies
      WHERE workspace_id=$1 ORDER BY revision DESC LIMIT 1`, [args.workspace_id])).rows[0]?.display_names ?? {};
    const locked = await lockedTopicKeys(client, args.workspace_id, display);
    const previous = (await client.query<{ round_id: string; catalog: SignalListeningCatalogTopicV1[]; themes: SignalListeningThemeV1[]; review: unknown }>(
      // The loop goes on from the last one of the family: after a new load extended the map, the reviewed map, its
      // topics and their keys are the ones the brand already had, and only what is new is left to discover.
      `SELECT round.id round_id,round.catalog,round.themes,round.review FROM signal_listening_cycles cycle JOIN signal_listening_rounds round ON round.cycle_id=cycle.id
       WHERE cycle.workspace_id=$1 AND ${SIGNAL_LISTENING_CYCLE_OF_FAMILY_SQL_V1} AND cycle.status='completed' ORDER BY cycle.completed_at DESC,round.round_no DESC LIMIT 1`,
      [args.workspace_id, target.map_id])).rows[0];
    const catalog = validateSignalListeningCatalogV1(previous
      ? previous.catalog.map(topic => ({ ...topic, human_locked: locked.has(topic.topic_key), source_topic_keys: [], orphan_group_keys: [] }))
      // Only topics worded in all three languages enter the loop; the rest keep their published state.
      : map.catalog.flatMap(topic => {
        const localization = localized.get(topic.topic_key);
        return localization && /^[a-z][a-z0-9_]{0,119}$/u.test(topic.topic_key) ? [{ topic_key: topic.topic_key, localization, domain: "category" as const,
          theme_key: null, origin: "discovery" as const, human_locked: locked.has(topic.topic_key), source_topic_keys: [], orphan_group_keys: [] }] : [];
      }));
    if (!catalog.length) fail("listening_catalog_required");
    const cycle_id = randomUUID(), round_id = randomUUID();
    await client.query(`INSERT INTO signal_listening_cycles(id,workspace_id,base_map_id,configuration_id,lexicon_revision,policy,cap_micro_usd,requested_by_user_id,receipt)
      VALUES($1,$2,$3,$4,$5,$6::jsonb,$7,$8,jsonb_build_object('idempotency_key',$9::text))`,
      [cycle_id, args.workspace_id, target.map_id, revision.id, policy_revision, JSON.stringify(policy), cap_micro_usd, args.actor_user_id, args.idempotency_key]);
    // A merge the last pass of the previous loop asked for travels with the map: it keeps applying where the map is read
    // until a round of this loop folds the two topics itself. Without it the new loop would bring the folded topic back.
    const carried = previous ? signalListeningCarriedClosingMergesV1(previous.review, catalog) : [];
    await client.query("INSERT INTO signal_listening_rounds(id,cycle_id,workspace_id,round_no,step,catalog,themes,review) VALUES($1,$2,$3,1,'asked',$4::jsonb,$5::jsonb,$6::jsonb)",
      [round_id, cycle_id, args.workspace_id, JSON.stringify(catalog), JSON.stringify(previous?.themes ?? []), carried.length ? JSON.stringify({ closing_merges: carried }) : null]);
    const centroids = new Map((previous
      ? await client.query<{ topic_key: string; centroid: string | null; members: number }>(
        "SELECT topic_key,centroid::text centroid,confirmed_members members FROM signal_listening_round_topics WHERE round_id=$1", [previous.round_id])
      : await client.query<{ topic_key: string; centroid: string | null; members: number }>(
        "SELECT topic_key,centroid::text centroid,0 members FROM signal_mass_labeling_topics WHERE workspace_id=$1 AND map_id=$2", [args.workspace_id, target.map_id])).rows
      .flatMap(row => row.centroid ? [[row.topic_key, { vector: row.centroid, members: row.members }] as const] : []));
    await writeRoundTopics(client, { id: round_id, workspace_id: args.workspace_id }, configuration, catalog, centroids);
    return { cycle_id, replayed: false, topics: catalog.length, locked: catalog.filter(topic => topic.human_locked).length };
  });
}

export async function claimSignalListeningCycleV1(database: Database, cycle_id?: string): Promise<SignalListeningCycleV1 | null> {
  return (await database.query<SignalListeningCycleV1>(`UPDATE signal_listening_cycles SET status='running',lease_token=gen_random_uuid(),
    lease_until=now()+${LEASE},started_at=COALESCE(started_at,now()),updated_at=now()
    WHERE id=(SELECT id FROM signal_listening_cycles WHERE status IN('queued','running') AND ($1::uuid IS NULL OR id=$1)
      AND (lease_until IS NULL OR lease_until<now()) ORDER BY updated_at LIMIT 1 FOR UPDATE SKIP LOCKED) RETURNING ${CYCLE}`, [cycle_id ?? null])).rows[0] ?? null;
}
export async function renewSignalListeningCycleV1(database: Database, cycle: Pick<SignalListeningCycleV1, "id" | "lease_token">) {
  return (await database.query(`UPDATE signal_listening_cycles SET lease_until=now()+${LEASE},updated_at=now() WHERE id=$1 AND lease_token=$2 AND status='running'`,
    [cycle.id, cycle.lease_token])).rowCount === 1;
}
export async function releaseSignalListeningCycleV1(database: Database, cycle: Pick<SignalListeningCycleV1, "id" | "lease_token">) {
  await database.query("UPDATE signal_listening_cycles SET lease_token=NULL,lease_until=NULL,updated_at=now() WHERE id=$1 AND lease_token=$2", [cycle.id, cycle.lease_token]);
}
export async function finishSignalListeningCycleV1(database: Database, cycle: Pick<SignalListeningCycleV1, "id" | "lease_token">,
  outcome: { status: "completed" | "failed"; stop_reason?: string | null; error_code?: string | null; receipt?: Record<string, unknown> }) {
  await database.query(`UPDATE signal_listening_cycles SET status=$3,stop_reason=$4,error_code=$5,receipt=receipt||$6::jsonb,lease_token=NULL,lease_until=NULL,
    completed_at=now(),updated_at=now() WHERE id=$1 AND lease_token=$2`,
    [cycle.id, cycle.lease_token, outcome.status, outcome.stop_reason ?? null, outcome.error_code ?? null, JSON.stringify(outcome.receipt ?? {})]);
}
/** A loop that stopped because it reached its ceiling is paused, not lost. */
export const SIGNAL_LISTENING_CYCLE_PAUSED_ERROR_V1 = "listening_cycle_cap_reached";
/**
 * Goes on with a loop that reached its ceiling. The ceiling moves to what it has spent plus another whole ceiling and
 * the loop returns to the queue: its rounds, its answers and what it paid are where it left them, and the job takes it
 * up at the step that had no room. It refuses while other work of the workspace is in the queue, and once a newer loop
 * exists, because that one already started from the map this loop did not get to change.
 */
export async function continueSignalListeningCycleV1(database: Database, cycle_id: string): Promise<boolean> {
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu.test(cycle_id)) return false;
  return shared.transaction(database, async client => {
    const cycle = (await client.query<{ workspace_id: string; created_at: string }>(
      "SELECT workspace_id,created_at::text FROM signal_listening_cycles WHERE id=$1 AND status='failed' AND error_code=$2 FOR UPDATE",
      [cycle_id, SIGNAL_LISTENING_CYCLE_PAUSED_ERROR_V1])).rows[0];
    if (!cycle) return false;
    await shared.lock(client, cycle.workspace_id);
    if ((await client.query(`SELECT 1 FROM signal_listening_cycles WHERE workspace_id=$1 AND id<>$2 AND (status IN('queued','running') OR created_at>$3::timestamptz)
      UNION ALL SELECT 1 FROM signal_listening_runs WHERE workspace_id=$1 AND status IN('queued','running') LIMIT 1`,
      [cycle.workspace_id, cycle_id, cycle.created_at])).rows.length) fail("listening_run_active");
    await client.query(`UPDATE signal_listening_cycles SET status='queued',error_code=NULL,completed_at=NULL,lease_token=NULL,lease_until=NULL,
      cap_micro_usd=LEAST($2::bigint,spent_micro_usd+$3::bigint),updated_at=now() WHERE id=$1`,
      [cycle_id, SIGNAL_SPEND_CEILING_MAX_MICRO_USD_V1, SIGNAL_LISTENING_CYCLE_CEILING_MICRO_USD_V1]);
    return true;
  });
}
/** What the screen of the topic loop shows: whether one can start now, and the last one with what it spent. */
export type SignalListeningCycleStateV1 = {
  contract_version: "signal-listening-cycle-state-v1"; workspace_id: string; can_run: boolean;
  /** Why a loop cannot start now, when the person may start one. */
  blocked: "population_required" | "run_active" | null;
  /** The ceiling a new loop runs under. Nobody types it. */
  ceiling_micro_usd: number;
  /** The last loop of the workspace. `paused`: it reached its ceiling, keeps what it paid for and goes on with one click. */
  latest: { id: string; status: SignalListeningCycleStatusV1; paused: boolean; rounds: number; spent_micro_usd: number; cap_micro_usd: number;
    stop_reason: string | null; error_code: string | null; created_at: string; completed_at: string | null } | null;
};
export async function getSignalListeningCycleStateV1(args: { database: Database; workspace_id: string; actor_user_id: string }): Promise<SignalListeningCycleStateV1> {
  return shared.transaction(args.database, async client => {
    const caps = await shared.authorize(client, args, "view");
    const can_run = caps.can_edit_topics && caps.can_request_processing;
    const target = await shared.population(client, args.workspace_id);
    const active = (await client.query(`SELECT 1 FROM signal_listening_cycles WHERE workspace_id=$1 AND status IN('queued','running')
      UNION ALL SELECT 1 FROM signal_listening_runs WHERE workspace_id=$1 AND status IN('queued','running') LIMIT 1`, [args.workspace_id])).rows.length > 0;
    const latest = (await client.query<NonNullable<SignalListeningCycleStateV1["latest"]>>(`SELECT cycle.id,cycle.status,
        (cycle.status='failed' AND cycle.error_code=$2) paused,
        (SELECT count(*)::int FROM signal_listening_rounds round WHERE round.cycle_id=cycle.id) rounds,
        cycle.spent_micro_usd::float8 spent_micro_usd,cycle.cap_micro_usd::float8 cap_micro_usd,cycle.stop_reason,cycle.error_code,
        cycle.created_at::text,cycle.completed_at::text
      FROM signal_listening_cycles cycle WHERE cycle.workspace_id=$1 ORDER BY cycle.created_at DESC,cycle.id DESC LIMIT 1`,
      [args.workspace_id, SIGNAL_LISTENING_CYCLE_PAUSED_ERROR_V1])).rows[0] ?? null;
    return { contract_version: "signal-listening-cycle-state-v1", workspace_id: args.workspace_id, can_run,
      blocked: !target ? "population_required" : active ? "run_active" : null,
      ceiling_micro_usd: SIGNAL_LISTENING_CYCLE_CEILING_MICRO_USD_V1, latest };
  });
}
/** Goes on with a paused loop of this workspace, for a person who may request processing. A loop of another workspace does not exist here. */
export async function continueSignalListeningCycleForWorkspaceV1(args: { database: Database; workspace_id: string; actor_user_id: string; cycle_id: string }) {
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu.test(args.cycle_id)) fail("listening_request_invalid", 422);
  await shared.transaction(args.database, async client => {
    await shared.authorize(client, args, "process");
    if (!(await client.query("SELECT 1 FROM signal_listening_cycles WHERE id=$1 AND workspace_id=$2", [args.cycle_id, args.workspace_id])).rows.length) {
      fail("listening_cycle_unavailable", 404);
    }
  });
  return { cycle_id: args.cycle_id, continued: await continueSignalListeningCycleV1(args.database, args.cycle_id) };
}
/**
 * Sets a finished loop aside: the map goes back to the one the loop before it left, as if this one had not run. For a
 * loop whose result should not be built on. Nothing is deleted: the loop keeps its rounds, its answers and what it
 * spent, and its receipt says who set it aside, when and why. The map, the studies and the next loop read the last loop
 * that is `completed`, so a loop that is `canceled` is read by none of them: the map and its mentions, the export, a
 * study's topics of the category and the catalog the next loop starts from all go through that one read, and nothing
 * copies a loop's topics anywhere else. Only the last finished loop of the workspace can be set aside, and not once
 * something was built on it: a study that took its topics or is in flight, or a correction a person made to its map.
 */
export async function setAsideSignalListeningCycleV1(args: { database: Database; workspace_id: string; actor_user_id: string; cycle_id: string; reason: string }) {
  if (!uuid.test(args.cycle_id) || typeof args.reason !== "string" || args.reason.trim().length < 8 || args.reason.length > 500) fail("listening_request_invalid", 422);
  return shared.transaction(args.database, async client => {
    await shared.lock(client, args.workspace_id);
    await shared.authorize(client, args, "process");
    const cycle = (await client.query<{ id: string; status: string; stop_reason: string | null; completed_at: string | null; last: boolean }>(
      `SELECT id,status,stop_reason,completed_at::text,
         NOT EXISTS(SELECT 1 FROM signal_listening_cycles later WHERE later.workspace_id=cycle.workspace_id AND later.status='completed' AND later.completed_at>cycle.completed_at) last
       FROM signal_listening_cycles cycle WHERE id=$1 AND workspace_id=$2 FOR UPDATE`, [args.cycle_id, args.workspace_id])).rows[0];
    if (!cycle) fail("listening_cycle_not_found", 404);
    if (cycle.status === "canceled") return { cycle_id: cycle.id, set_aside: false, already: true };
    if (cycle.status !== "completed" || !cycle.last) fail("listening_cycle_not_the_last_finished");
    if ((await client.query(`SELECT 1 FROM signal_listening_cycles WHERE workspace_id=$1 AND status IN('queued','running')
      UNION ALL SELECT 1 FROM signal_listening_runs WHERE workspace_id=$1 AND status IN('queued','running') LIMIT 1`, [args.workspace_id])).rows.length) fail("listening_run_active");
    // A study takes the topics of the category from the last finished loop when it starts: one that already did, or one
    // in flight that may be about to, was built on this loop.
    if ((await client.query(`SELECT 1 FROM signal_studies WHERE workspace_id=$1 AND (state#>>'{category_topics,cycle_id}'=$2 OR status IN('queued','running')) LIMIT 1`,
      [args.workspace_id, cycle.id])).rows.length) {
      fail("listening_cycle_in_use");
    }
    if ((await client.query("SELECT 1 FROM signal_listening_human_edits WHERE workspace_id=$1 AND created_at>=$2::timestamptz LIMIT 1", [args.workspace_id, cycle.completed_at])).rows.length) {
      fail("listening_cycle_edited");
    }
    await client.query(`UPDATE signal_listening_cycles SET status='canceled',receipt=receipt||jsonb_build_object('set_aside',
        jsonb_build_object('by',$2::text,'at',now(),'reason',$3::text,'status_before','completed','stop_reason',stop_reason)),updated_at=now() WHERE id=$1`,
      [cycle.id, args.actor_user_id, args.reason.trim()]);
    return { cycle_id: cycle.id, set_aside: true, already: false };
  });
}
/** The merges recorded with a round that still apply to a catalog: both topics are in it under their own keys. */
export function signalListeningCarriedClosingMergesV1(review: unknown, catalog: Array<{ topic_key: string }>): Array<{ stays: string; folded: string }> {
  const known = new Set(catalog.map(topic => topic.topic_key)), listed = (review as { closing_merges?: unknown } | null)?.closing_merges;
  return (Array.isArray(listed) ? listed : []).flatMap((item: { stays?: unknown; folded?: unknown }) =>
    typeof item?.stays === "string" && typeof item.folded === "string" && item.stays !== item.folded && known.has(item.stays) && known.has(item.folded)
      ? [{ stays: item.stays, folded: item.folded }] : []);
}
/** Merges the classifier's answers in the last pass of a loop ask for. No pass is left to ask the topic that stays about
 * the posts of the other, so they are kept with the round and applied where the map is read, like a person's merge. */
export async function recordSignalListeningClosingMergesV1(database: Database, cycle: Pick<SignalListeningCycleV1, "id" | "lease_token">,
  round: Pick<SignalListeningRoundV1, "id">, merges: Array<{ stays: string; folded: string }>) {
  await database.query(`UPDATE signal_listening_rounds round SET review=COALESCE(round.review,'{}'::jsonb)||jsonb_build_object('closing_merges',$3::jsonb),updated_at=now()
    FROM signal_listening_cycles cycle WHERE round.id=$1 AND cycle.id=round.cycle_id AND cycle.lease_token=$2`, [round.id, cycle.lease_token, JSON.stringify(merges)]);
}
export async function getSignalListeningCycleV1(database: Queryable, cycle_id: string) {
  const cycle = (await database.query<SignalListeningCycleV1>(`SELECT ${CYCLE} FROM signal_listening_cycles WHERE id=$1`, [cycle_id])).rows[0] ?? null;
  const rounds = cycle ? (await database.query<SignalListeningRoundV1>(`SELECT ${ROUND} FROM signal_listening_rounds WHERE cycle_id=$1 ORDER BY round_no`, [cycle_id])).rows : [];
  return cycle ? { cycle, rounds } : null;
}
export async function readSignalListeningCycleConfigurationV1(database: Queryable, cycle: Pick<SignalListeningCycleV1, "configuration_id" | "workspace_id">) {
  const row = (await database.query<{ configuration: SignalListeningConfigurationV1 }>(
    "SELECT configuration FROM signal_listening_configurations WHERE id=$1 AND workspace_id=$2", [cycle.configuration_id, cycle.workspace_id])).rows[0];
  if (!row) throw new Error("listening_cycle_configuration_unavailable");
  return validateSignalListeningConfigurationV1(row.configuration);
}
// Only direct reviewer charges belong here. Run totals are already projected
// on signal_listening_runs. Recording a reserve or the later balance adjustment
// as usage would count the same call twice. Store the settlement atomically.
async function settleCycleCall(database: Queryable, cycle: string, actual: number, reserved: number,
  answer: {model?: unknown; unknown?: boolean}, operation: string) {
  const cost = Math.ceil(actual), held = Math.ceil(reserved);
  if (!cost && !held) return;
  await database.query(`WITH settled AS (
    UPDATE signal_listening_cycles SET spent_micro_usd=spent_micro_usd+$2,updated_at=now()
    WHERE id=$1 RETURNING id, workspace_id, requested_by_user_id, cap_micro_usd, spent_micro_usd
  )
  INSERT INTO noisia_usage_events(source_digest, session_digest, feature, model, actor_id,
    organization_id, brand_id, workspace_id, estimated_cents, actual_cents, paused)
  SELECT sha256(convert_to('cycle:'||s.id::text||':'||$3::text,'UTF8')),
    sha256(convert_to('cycle:'||s.id::text,'UTF8')), 'motor', $4::text, s.requested_by_user_id,
    w.organization_id,w.brand_id,s.workspace_id,$5::numeric/10000,$6::numeric/10000,
    s.spent_micro_usd>=s.cap_micro_usd
  FROM settled s JOIN signal_workspaces w ON w.id=s.workspace_id
  ON CONFLICT (source_digest) DO NOTHING`,
    [cycle, cost-held, operation, typeof answer.model==="string" && /^claude-(?:haiku|sonnet|opus)-[0-9-]{3,16}$/u.test(answer.model)
      ? answer.model : null, held || null, answer.unknown ? null : cost]);
}
/** Adds a cost that has no step to travel with, such as a review that was billed but could not be used. */
export async function chargeSignalListeningCycleV1(database: Database, cycle: Pick<SignalListeningCycleV1, "id">, micro_usd: number) {
  await settleCycleCall(database, cycle.id, micro_usd, 0, {}, "unusable:" + randomUUID());
}
/** Answers of a round that count: this round's topics, for the text the map holds today. Where the classifier
 * was asked to choose between two topics for a post, that choice replaces the two separate answers. */
const VALID = `valid AS MATERIALIZED (
  SELECT answer.root_id,topic.topic_key,COALESCE(decided.belongs,answer.probability>=$4::real) ok,
    CASE WHEN decided.belongs IS NULL THEN answer.probability WHEN decided.belongs THEN 1::real ELSE 0::real END probability,
    answer.probability>=$4::real own
  FROM signal_listening_round_topics topic
  JOIN signal_listening_answers answer ON answer.question_id=topic.question_id AND answer.workspace_id=$1
  JOIN signal_mass_labeling_items item ON item.map_id=$2 AND item.workspace_id=$1 AND item.root_id=answer.root_id
    AND answer.input_sha=decode(substr(item.input_digest,8),'hex')
  LEFT JOIN signal_listening_answer_overrides decided ON decided.cycle_id=(SELECT scoped.cycle_id FROM signal_listening_rounds scoped WHERE scoped.id=$3) AND decided.question_id=topic.question_id AND decided.root_id=answer.root_id AND decided.input_sha=answer.input_sha
  WHERE topic.round_id=$3)`;
/**
 * The planner believes `valid` holds one row: it cannot estimate the join on the digest of the text. With that belief it
 * joins `valid` to itself, and to the category, with nested loops, and the work grows with the square of the answers: a
 * map of 28 thousand posts did not finish inside the statement timeout. A hash or merge join reads each side once
 * whatever the estimate says, so nested loops are discouraged in the transactions that join `valid` to something.
 */
export const SIGNAL_LISTENING_VALID_JOIN_SETTING_V1 = "SET LOCAL enable_nestloop=off";
/** A pair of topics the classifier settles post by post, as a round carries it. */
export type SignalListeningRoundPairV1 = { left: string; right: string; question_id: number; jaccard?: number | null };
const roundPairs = (round: Pick<SignalListeningRoundV1, "review">) => ((round.review as { pairs?: SignalListeningRoundPairV1[] } | null)?.pairs ?? []);

/**
 * Applies what the classifier chose for the pairs of a round: for each post
 * both topics held, its choice (left, right, both or neither) becomes the two
 * memberships. Safe to repeat. Returns how the posts of each pair were shared out.
 */
/**
 * The posts a pair of this round shares, with what the classifier chose for each. Parameters: $1 the workspace, $2 to $4
 * the pair questions and the questions of their left and right topics, $5 the map, $6 the approval line.
 * A post counts when it is in the map, the choice was made on the text it has now, and both topics accept it by their
 * own questions at the line: an answer kept from another map, another text or another line is not this pair's.
 */
const PAIR_SHARED = `pair AS (SELECT * FROM unnest($2::bigint[],$3::bigint[],$4::bigint[]) listed(question_id,left_id,right_id)),
  shared AS MATERIALIZED (
    SELECT pair.question_id pair_question,pair.left_id,pair.right_id,answer.root_id,answer.choice,answer.input_sha
    FROM pair JOIN signal_listening_answers answer ON answer.question_id=pair.question_id AND answer.workspace_id=$1 AND answer.choice IN('left','right','both','neither')
    JOIN signal_mass_labeling_items item ON item.workspace_id=$1 AND item.map_id=$5 AND item.root_id=answer.root_id AND answer.input_sha=decode(substr(item.input_digest,8),'hex')
    JOIN signal_listening_answers on_left ON on_left.question_id=pair.left_id AND on_left.root_id=answer.root_id AND on_left.workspace_id=$1
      AND on_left.input_sha=answer.input_sha AND on_left.probability>=$6::real
    JOIN signal_listening_answers on_right ON on_right.question_id=pair.right_id AND on_right.root_id=answer.root_id AND on_right.workspace_id=$1
      AND on_right.input_sha=answer.input_sha AND on_right.probability>=$6::real)`;
export async function settleSignalListeningPairChoicesV1(database: Database, cycle: Pick<SignalListeningCycleV1, "id" | "workspace_id" | "lease_token" | "base_map_id" | "policy">,
  round: Pick<SignalListeningRoundV1, "id" | "review">,
  /** Pairs that were merged: the decisions they made are taken back, and what the other pairs chose is applied again. */
  merged: Array<{ stays: string; folded: string }> = []): Promise<SignalListeningPairChoiceV1[]> {
  const together = new Set(merged.flatMap(item => [`${item.stays}+${item.folded}`, `${item.folded}+${item.stays}`]));
  const every = roundPairs(round), pairs = every.filter(pair => !together.has(`${pair.left}+${pair.right}`));
  if (!every.length) return [];
  return shared.transaction(database, async client => {
    if (!(await client.query("SELECT 1 FROM signal_listening_cycles WHERE id=$1 AND lease_token=$2 FOR UPDATE", [cycle.id, cycle.lease_token])).rows.length) {
      throw new Error("listening_cycle_lease_lost");
    }
    const topics = new Map((await client.query<{ topic_key: string; question_id: string }>(
      "SELECT topic_key,question_id::text FROM signal_listening_round_topics WHERE round_id=$1", [round.id])).rows.map(row => [row.topic_key, row.question_id]));
    const asked = pairs.flatMap(pair => { const left = topics.get(pair.left), right = topics.get(pair.right); return left && right ? [{ ...pair, left_id: left, right_id: right }] : []; });
    // The posts of a merged pair belong to the topic that stays whichever side they chose. Its decisions are removed, so
    // those posts count again by the topic's own answer; the choices of the other pairs are written again just below.
    const undone = every.filter(pair => together.has(`${pair.left}+${pair.right}`));
    if (undone.length) {
      await client.query(`DELETE FROM signal_listening_answer_overrides WHERE workspace_id=$1 AND decided_by_question_id=ANY($2::bigint[]) AND question_id=ANY($3::bigint[]) AND cycle_id=$4`,
        [cycle.workspace_id, undone.map(pair => pair.question_id), undone.flatMap(pair => [topics.get(pair.left), topics.get(pair.right)]).filter(Boolean), cycle.id]);
    }
    if (!asked.length) return [];
    const params = [cycle.workspace_id, asked.map(pair => pair.question_id), asked.map(pair => pair.left_id), asked.map(pair => pair.right_id), cycle.base_map_id, cycle.policy.approval];
    // A post two pairs share through the same topic gets one decision for that topic, whatever the order of the pairs: it
    // is out of the topic when any of the choices left it out. The decision travels with the digest of the text it was
    // made on, so it never applies to an answer about another text, and to the loop that made it: the map of a loop
    // that already finished is not touched by one that is still running.
    await client.query(`WITH ${PAIR_SHARED}, side AS (
        SELECT left_id question_id,root_id,input_sha,choice IN('left','both') belongs,pair_question FROM shared
        UNION ALL SELECT right_id,root_id,input_sha,choice IN('right','both'),pair_question FROM shared),
      decided AS (SELECT question_id,root_id,bool_and(belongs) belongs,COALESCE(min(pair_question) FILTER (WHERE NOT belongs),min(pair_question)) decided_by,
        (array_agg(input_sha))[1] input_sha FROM side GROUP BY 1,2)
      INSERT INTO signal_listening_answer_overrides(workspace_id,cycle_id,question_id,root_id,belongs,decided_by_question_id,input_sha)
      SELECT $1,$7::uuid,question_id,root_id,belongs,decided_by,input_sha FROM decided
      ON CONFLICT(cycle_id,question_id,root_id) DO UPDATE SET belongs=EXCLUDED.belongs,decided_by_question_id=EXCLUDED.decided_by_question_id,input_sha=EXCLUDED.input_sha`, [...params, cycle.id]);
    const counts = new Map<string, Map<string, number>>();
    for (const row of (await client.query<{ pair_question: string; choice: string; posts: number }>(
      `WITH ${PAIR_SHARED} SELECT pair_question::text,choice,count(*)::int posts FROM shared GROUP BY 1,2`, params)).rows) {
      counts.set(row.pair_question, (counts.get(row.pair_question) ?? new Map()).set(row.choice, row.posts));
    }
    return asked.map(pair => {
      const of = (choice: string) => counts.get(String(pair.question_id))?.get(choice) ?? 0, total = of("left") + of("right") + of("both") + of("neither");
      return { left: pair.left, right: pair.right, shared: total, chose_left: of("left"), chose_right: of("right"), chose_both: of("both"), chose_neither: of("neither"),
        both_share: total ? of("both") / total : null, jaccard: pair.jaccard ?? null };
    });
  });
}
const CATEGORY = `category AS MATERIALIZED (
  SELECT item.root_id FROM signal_mass_labeling_items item
  JOIN signal_mass_labeling_category_matches lexical ON lexical.workspace_id=item.workspace_id AND lexical.policy_revision=$5::int
    AND lexical.root_id=item.root_id AND lexical.matched
  WHERE item.workspace_id=$1 AND item.map_id=$2)`;

/**
 * The base a loop counts on, fixed the first time it is asked for and the same from then on: the mentions that left the
 * category for the lines the brand had on at that moment, and the universe that says why. It is kept with the loop, so
 * a line turned on or off while the loop runs does not change what its rounds are compared on.
 */
export async function fixSignalListeningCycleBaseV1(database: Database, cycle: SignalListeningCycleV1): Promise<SignalCategoryBaseV1> {
  const kept = cycle.receipt?.base as SignalCategoryBaseV1 | undefined;
  // The list kept with the loop must be the one its universe was counted with.
  if (kept?.contract_version === "signal-category-base-v1") {
    if (kept.universe.leaving_digest !== signalCategoryLeavingDigestV1(kept.leaving_roots)) throw new Error("listening_cycle_base_invalid");
    return kept;
  }
  const resolved = await resolveSignalCategoryBaseV1(database, { workspace_id: cycle.workspace_id, map_id: cycle.base_map_id, configuration_id: cycle.configuration_id,
    lexicon_revision: cycle.lexicon_revision });
  // Whoever writes first fixes it; a second writer reads what the first one kept.
  const written = (await database.query<{ base: SignalCategoryBaseV1 }>(`UPDATE signal_listening_cycles SET receipt=receipt||jsonb_build_object('base',$2::jsonb),updated_at=now()
    WHERE id=$1 AND NOT receipt ? 'base' RETURNING receipt->'base' base`, [cycle.id, JSON.stringify(resolved)])).rows[0]?.base
    ?? (await database.query<{ base: SignalCategoryBaseV1 | null }>("SELECT receipt->'base' base FROM signal_listening_cycles WHERE id=$1", [cycle.id])).rows[0]?.base ?? resolved;
  cycle.receipt = { ...cycle.receipt, base: written };
  return written;
}

/** Measures a round without calling any provider: acceptance per topic, possible
 * twins, and roots about the category that no topic accepted. */
export async function measureSignalListeningRoundV1(database: Database, cycle: SignalListeningCycleV1,
  /** With its catalog, the round is also measured against the domains of its topics. */
  round: Pick<SignalListeningRoundV1, "id" | "round_no"> & Partial<Pick<SignalListeningRoundV1, "catalog">>,
  /** The base of the loop (`fixSignalListeningCycleBaseV1`). It is not optional: a round is never counted on the whole
   * category only because nobody asked which mentions left it. */
  categoryBase: SignalCategoryBaseV1,
  /** How the classifier shared out the posts of the pairs it was asked to settle in this round. */
  pair_choices: SignalListeningPairChoiceV1[] = [],
  /** The orphans placed in this round and the blind sample that decided which placements stay. */
  placed?: { placement?: SignalListeningPlacementEvidenceV1; purity?: SignalListeningPurityEvidenceV1 } | null) {
  const policy = cycle.policy, base = [cycle.workspace_id, cycle.base_map_id, round.id, policy.approval];
  const client = await database.connect();
  try {
    await client.query("BEGIN"); await client.query("SET TRANSACTION READ ONLY");
    await client.query(SIGNAL_LISTENING_VALID_JOIN_SETTING_V1);
    const population =(await client.query<{ roots: number; category_roots: number; orphan_roots: number; orphan_roots_probable: number }>(`WITH ${VALID}, ${CATEGORY}
      SELECT (SELECT count(*)::int FROM signal_mass_labeling_items WHERE workspace_id=$1 AND map_id=$2) roots,
        (SELECT count(*)::int FROM category) category_roots,
        (SELECT count(*)::int FROM category WHERE NOT EXISTS(SELECT 1 FROM valid WHERE valid.root_id=category.root_id AND valid.ok)) orphan_roots,
        (SELECT count(*)::int FROM category WHERE NOT EXISTS(SELECT 1 FROM valid WHERE valid.root_id=category.root_id AND valid.probability>=$6::real)) orphan_roots_probable`,
      [...base, cycle.lexicon_revision, policy.probable ?? policy.approval])).rows[0]!;
    const topics = (await client.query<{ topic_key: string; asked: number; approved: number }>(`WITH ${VALID}
      SELECT topic.topic_key,count(valid.root_id)::int asked,count(valid.root_id) FILTER (WHERE valid.ok)::int approved
      FROM signal_listening_round_topics topic LEFT JOIN valid USING(topic_key) WHERE topic.round_id=$3 GROUP BY 1 ORDER BY 1`, base)).rows;
    const examples = (await client.query<{ topic_key: string; ok: boolean; excerpt: string }>(`WITH ${VALID}, ranked AS (
        SELECT valid.topic_key,valid.ok,valid.root_id,row_number() OVER (PARTITION BY valid.topic_key,valid.ok ORDER BY md5(valid.root_id::text||valid.topic_key)) position FROM valid)
      SELECT ranked.topic_key,ranked.ok,left(item.text,$5::int) excerpt FROM ranked
      JOIN signal_mass_labeling_items item ON item.map_id=$2 AND item.root_id=ranked.root_id WHERE ranked.position<=$6::int ORDER BY 1,2,ranked.position`,
      [...base, policy.excerpt_chars, policy.examples_per_stratum])).rows;
    const pairs = (await client.query<{ left_key: string; right_key: string; jointly_asked: number; jointly_approved: number; left_approved: number; right_approved: number }>(
      `WITH ${VALID}, per AS (SELECT topic_key,count(*) FILTER (WHERE ok)::int approved FROM valid GROUP BY 1),
        joint AS (SELECT a.topic_key left_key,b.topic_key right_key,count(*)::int jointly_asked,count(*) FILTER (WHERE a.ok AND b.ok)::int jointly_approved
          FROM valid a JOIN valid b ON b.root_id=a.root_id AND b.topic_key>a.topic_key GROUP BY 1,2)
      SELECT joint.*,l.approved left_approved,r.approved right_approved FROM joint JOIN per l ON l.topic_key=joint.left_key JOIN per r ON r.topic_key=joint.right_key
      WHERE joint.jointly_asked>=$5::int AND joint.jointly_approved>=$6::int`, [...base, policy.twin.min_jointly_asked, policy.twin.min_jointly_approved])).rows;
    const twins = pairs.map(pair => {
      const union = pair.left_approved + pair.right_approved - pair.jointly_approved;
      return { left: pair.left_key, right: pair.right_key, jointly_asked: pair.jointly_asked, jointly_approved: pair.jointly_approved,
        jaccard: union ? pair.jointly_approved / union : 0, coapproval: pair.jointly_approved / pair.jointly_asked,
        overlap: pair.jointly_approved / Math.max(1, Math.min(pair.left_approved, pair.right_approved)) };
    }).filter(pair => pair.jaccard >= policy.twin.jaccard || pair.coapproval >= policy.twin.coapproval || pair.overlap >= policy.twin.overlap_of_smaller)
      .sort((a, b) => b.jaccard - a.jaccard || b.jointly_approved - a.jointly_approved || a.left.localeCompare(b.left)).slice(0, policy.twin.max_pairs);
    const lefts = twins.map(pair => pair.left), rights = twins.map(pair => pair.right);
    const twinRoots = twins.length ? (await client.query<{ roots: number }>(`WITH ${VALID}, ${CATEGORY}
      SELECT count(DISTINCT a.root_id)::int roots FROM unnest($6::text[],$7::text[]) pair(left_key,right_key)
      JOIN valid a ON a.topic_key=pair.left_key AND a.ok JOIN valid b ON b.topic_key=pair.right_key AND b.ok AND b.root_id=a.root_id
      JOIN category ON category.root_id=a.root_id`, [...base, cycle.lexicon_revision, lefts, rights])).rows[0]!.roots : 0;
    const twinExamples = twins.length ? (await client.query<{ left_key: string; right_key: string; excerpt: string }>(`WITH ${VALID}, accepted_by_both AS (
        SELECT pair.left_key,pair.right_key,a.root_id,row_number() OVER (PARTITION BY pair.left_key,pair.right_key ORDER BY md5(a.root_id::text||pair.left_key)) position
        FROM unnest($6::text[],$7::text[]) pair(left_key,right_key)
        JOIN valid a ON a.topic_key=pair.left_key AND a.ok JOIN valid b ON b.topic_key=pair.right_key AND b.ok AND b.root_id=a.root_id)
      SELECT accepted_by_both.left_key,accepted_by_both.right_key,left(item.text,$5::int) excerpt FROM accepted_by_both
      JOIN signal_mass_labeling_items item ON item.map_id=$2 AND item.root_id=accepted_by_both.root_id WHERE accepted_by_both.position<=3`, [...base, policy.excerpt_chars, lefts, rights])).rows : [];
    // Where the roots about the category sit by domain. The literal measure leaves out of the category the roots whose only
    // topics are outside topics a review sent figurative use or another subject to; the orphan rate above keeps them.
    const catalog = round.catalog ?? [], keysOf = (test: (topic: SignalListeningCatalogTopicV1) => boolean) => catalog.filter(test).map(topic => topic.topic_key);
    const domains = round.catalog ? (await client.query<{ category_topic_roots: number; placed_roots: number; figurative_roots: number }>(`WITH ${VALID}, ${CATEGORY},
      held AS (SELECT valid.root_id,bool_or(valid.topic_key=ANY($6::text[])) in_category,bool_or(valid.topic_key=ANY($7::text[])) in_adjacent,
          bool_or(valid.topic_key=ANY($8::text[])) in_figurative
        FROM valid JOIN category USING(root_id) WHERE valid.ok GROUP BY 1)
      SELECT count(*) FILTER (WHERE in_category)::int category_topic_roots,count(*) FILTER (WHERE in_category OR in_adjacent)::int placed_roots,
        count(*) FILTER (WHERE in_figurative AND NOT in_category AND NOT in_adjacent)::int figurative_roots FROM held`,
      [...base, cycle.lexicon_revision, keysOf(topic => topic.domain === "category"), keysOf(topic => topic.domain === "adjacent"),
        keysOf(topic => topic.domain === "outside" && topic.from_outside_disposition === true)])).rows[0] ?? null : null;
    // From the loops that check definitions on, the round also says what each mechanism of the loop gained, and what
    // became of the posts a review set aside: sent to noise, or written for a topic that was not created. Both keep
    // counting as orphans; the count without the noise is given beside the usual one, never instead of it.
    const earlier = round.catalog && policy.definition_check ? (await client.query<{ id: string; round_no: number; created_at: string; keys: string[] | null;
      groups: Array<{ group_key: string; disposition: string | null; applied: boolean; reason?: string }> | null; members: Record<string, string[]> | null;
      under_floor_redefined: string[] | null }>(
      `SELECT id::text id,round_no,created_at::text created_at,(SELECT array_agg(topic->>'topic_key') FROM jsonb_array_elements(catalog) topic) keys,review#>'{dispositions,groups}' groups,
         (SELECT array_agg(decided->>'topic_key') FROM jsonb_array_elements(COALESCE(review#>'{definitions,result,redefinitions}','[]'::jsonb)) decided
           WHERE decided->>'verdict'='applied_under_floor') under_floor_redefined,
         (SELECT jsonb_object_agg(listed->>'group_key',listed->'members') FROM jsonb_array_elements(COALESCE(orphan_groups,'[]'::jsonb)) listed WHERE listed ? 'members') members
       FROM signal_listening_rounds WHERE cycle_id=(SELECT cycle_id FROM signal_listening_rounds WHERE id=$1) AND round_no<=$2 ORDER BY round_no`, [round.id, round.round_no])).rows : null;
    const uncreatedReasons = new Set<string>(SIGNAL_LISTENING_UNCREATED_REASONS_V1);
    const setAside = (test: (group: { disposition: string | null; applied: boolean; reason?: string }) => boolean) => {
      const groups = (earlier ?? []).flatMap(row => (row.groups ?? []).filter(test).map(group => row.members?.[group.group_key] ?? []));
      return { groups: groups.length, roots: [...new Set(groups.flat())] };
    };
    const noise = earlier ? setAside(group => group.disposition === "noise" && group.applied) : null;
    const uncreated = earlier ? setAside(group => !group.applied && uncreatedReasons.has(group.reason ?? "")) : null;
    const started = new Set(earlier?.[0]?.keys ?? []), fresh = earlier ? catalog.map(topic => topic.topic_key).filter(key => !started.has(key)) : [];
    // Who held a topic when the loop started: by the classifier's own answer to a topic of its first round, as it stood
    // then. A later round may ask a first-round topic of posts it had not been asked about; those answers came after.
    const startedSql = (id: number, at: number) => `started AS MATERIALIZED (SELECT answer.root_id,topic.topic_key FROM signal_listening_round_topics topic
        JOIN signal_listening_answers answer ON answer.question_id=topic.question_id AND answer.workspace_id=$1 AND answer.probability>=$4::real AND answer.created_at<=$${at}::timestamptz
        JOIN signal_mass_labeling_items item ON item.map_id=$2 AND item.workspace_id=$1 AND item.root_id=answer.root_id AND answer.input_sha=decode(substr(item.input_digest,8),'hex')
        WHERE topic.round_id=$${id}::uuid)`;
    const startedAt = [earlier?.[0]?.id ?? round.id, earlier?.[1]?.created_at ?? "infinity"];
    const mechanisms = earlier ? (await client.query<{ by_placement: number; by_new_topics: number; from_orphans: number; lost: number; noise_orphans: number; uncreated_orphans: number }>(`WITH ${VALID}, ${CATEGORY},
      ${startedSql(9, 10)},
      held AS (SELECT category.root_id,EXISTS(SELECT 1 FROM started WHERE started.root_id=category.root_id) held_at_start,COALESCE(bool_or(valid.ok),false) placed,COALESCE(bool_or(valid.ok AND valid.own AND NOT valid.topic_key=ANY($6::text[])),false) own_before,
          COALESCE(bool_or(valid.ok AND valid.own AND valid.topic_key=ANY($6::text[])),false) own_new,COALESCE(bool_or(valid.ok AND NOT valid.own),false) by_decision
        FROM category LEFT JOIN valid USING(root_id) GROUP BY 1)
      -- by_placement: holds a topic only because the loop decided so, against no answer of its own that reaches the line.
      SELECT count(*) FILTER (WHERE by_decision AND NOT own_before AND NOT own_new)::int by_placement,count(*) FILTER (WHERE own_new AND NOT own_before)::int by_new_topics,
        count(*) FILTER (WHERE placed AND NOT held_at_start)::int from_orphans,count(*) FILTER (WHERE NOT placed AND held_at_start)::int lost,
        count(*) FILTER (WHERE NOT placed AND root_id=ANY($7::uuid[]))::int noise_orphans,count(*) FILTER (WHERE NOT placed AND root_id=ANY($8::uuid[]))::int uncreated_orphans FROM held`,
      [...base, cycle.lexicon_revision, fresh, noise!.roots, uncreated!.roots, ...startedAt])).rows[0] ?? null : null;
    // Why each post that lost its topic lost it, by the topics it held at the start: a pair settled against it (its own
    // answer still reaches the line), its answer fell under the line (the topic is asked with another wording), or the
    // topic is no longer in the round (taken out for its purity, or folded into another).
    // The topics a review of this loop reworded because their own members did not fit them: what they let go is said apart.
    // A topic reworded that way in any earlier round counts here for the rest of the loop, also if a later review
    // reworded it again in the usual way: the line says how much the rule cost, not which review let each post go.
    const underFloor = [...new Set((earlier ?? []).flatMap(row => row.under_floor_redefined ?? []))].sort();
    const causes = earlier ? (await client.query<{ pair_decision: number; redefinition: number; topic_gone: number; under_floor: number }>(`WITH ${VALID}, ${CATEGORY}, ${startedSql(6, 7)},
      lost AS (SELECT category.root_id FROM category WHERE EXISTS(SELECT 1 FROM started WHERE started.root_id=category.root_id)
        AND NOT EXISTS(SELECT 1 FROM valid WHERE valid.root_id=category.root_id AND valid.ok)),
      why AS (SELECT lost.root_id,COALESCE(bool_or(valid.own AND NOT valid.ok),false) decided_out,COALESCE(bool_or(NOT valid.own),false) answer_fell,
          COALESCE(bool_or(NOT valid.own AND started.topic_key=ANY($8::text[])),false) under_floor
        FROM lost JOIN started USING(root_id) LEFT JOIN valid ON valid.root_id=started.root_id AND valid.topic_key=started.topic_key GROUP BY 1)
      SELECT (count(*) FILTER (WHERE decided_out))::int pair_decision,(count(*) FILTER (WHERE NOT decided_out AND answer_fell AND NOT under_floor))::int redefinition,
        (count(*) FILTER (WHERE NOT decided_out AND NOT answer_fell))::int topic_gone,(count(*) FILTER (WHERE NOT decided_out AND answer_fell AND under_floor))::int under_floor FROM why`,
      [...base, cycle.lexicon_revision, ...startedAt, underFloor])).rows[0] ?? null : null;
    // The same count without the mentions that left the base of the loop.
    const onBase = (await client.query<{ base_roots: number; orphan_roots: number; without_category_topic_roots: number; noise_orphans: number }>(`WITH ${VALID}, ${CATEGORY},
      held AS (SELECT category.root_id,COALESCE(bool_or(valid.ok),false) placed,COALESCE(bool_or(valid.ok AND valid.topic_key=ANY($7::text[])),false) placed_in_category
        FROM category LEFT JOIN valid USING(root_id) WHERE NOT category.root_id=ANY($6::uuid[]) GROUP BY 1)
      SELECT count(*)::int base_roots,(count(*) FILTER (WHERE NOT placed))::int orphan_roots,(count(*) FILTER (WHERE NOT placed_in_category))::int without_category_topic_roots,
        (count(*) FILTER (WHERE NOT placed AND root_id=ANY($8::uuid[])))::int noise_orphans FROM held`,
      [...base, cycle.lexicon_revision, [...categoryBase.leaving_roots], keysOf(topic => topic.domain === "category" || topic.domain === "adjacent"), noise?.roots ?? []])).rows[0]!;
    await client.query("COMMIT");
    const evidence: SignalListeningCycleEvidenceV1 = { round: round.round_no, roots: population.roots, category_roots: population.category_roots,
      orphan_roots: population.orphan_roots, orphan_rate: population.category_roots ? population.orphan_roots / population.category_roots : null,
      ...(policy.probable === undefined ? {} : { orphan_roots_probable: population.orphan_roots_probable,
        orphan_rate_probable: population.category_roots ? population.orphan_roots_probable / population.category_roots : null }),
      ...(pair_choices.length ? { pair_choices } : {}),
      twin_roots: twinRoots, twin_root_rate: population.category_roots ? twinRoots / population.category_roots : null,
      topics: topics.map(topic => ({ topic_key: topic.topic_key, asked: topic.asked, approved: topic.approved, acceptance: topic.asked ? topic.approved / topic.asked : null,
        accepted_examples: examples.filter(row => row.topic_key === topic.topic_key && row.ok).map(row => row.excerpt),
        rejected_examples: examples.filter(row => row.topic_key === topic.topic_key && !row.ok).map(row => row.excerpt) })),
      twins: twins.map(({ overlap: _overlap, ...pair }) => ({ ...pair,
        examples: twinExamples.filter(row => row.left_key === pair.left && row.right_key === pair.right).map(row => row.excerpt) })),
      ...(domains ? (() => {
        const share = (count: number, of: number) => of ? count / of : null, literal = population.category_roots - domains.figurative_roots;
        return { category_topic_roots: domains.category_topic_roots, category_topic_coverage: share(domains.category_topic_roots, population.category_roots),
          without_category_topic_roots: population.category_roots - domains.placed_roots,
          without_category_topic_rate: share(population.category_roots - domains.placed_roots, population.category_roots),
          figurative_roots: domains.figurative_roots, literal_category_roots: literal, literal_orphan_rate: share(population.orphan_roots, literal) };
      })() : {}),
      ...(mechanisms && noise && uncreated ? { gained: { by_placement: mechanisms.by_placement, by_new_topics: mechanisms.by_new_topics, new_topics: fresh.length,
        from_orphans: mechanisms.from_orphans, lost: mechanisms.lost,
        // A loop without the rule keeps the three causes it always gave.
        ...(causes ? { lost_by: policy.definition_check?.under_floor_min_kept === undefined ? { pair_decision: causes.pair_decision, redefinition: causes.redefinition + causes.under_floor,
          topic_gone: causes.topic_gone } : causes } : {}) },
        set_aside: { noise: { groups: noise.groups, roots: noise.roots.length, still_orphans: mechanisms.noise_orphans },
          uncreated: { groups: uncreated.groups, roots: uncreated.roots.length, still_orphans: mechanisms.uncreated_orphans } },
        orphan_roots_without_noise: population.orphan_roots - mechanisms.noise_orphans,
        orphan_rate_without_noise: population.category_roots ? (population.orphan_roots - mechanisms.noise_orphans) / population.category_roots : null } : {}),
      on_base: { universe: categoryBase.universe, base_roots: onBase.base_roots, orphan_roots: onBase.orphan_roots, orphan_rate: onBase.base_roots ? onBase.orphan_roots / onBase.base_roots : null,
        ...(domains ? { without_category_topic_roots: onBase.without_category_topic_roots,
          without_category_topic_rate: onBase.base_roots ? onBase.without_category_topic_roots / onBase.base_roots : null } : {}),
        ...(mechanisms && noise ? { orphan_roots_without_noise: onBase.orphan_roots - onBase.noise_orphans,
          orphan_rate_without_noise: onBase.base_roots ? (onBase.orphan_roots - onBase.noise_orphans) / onBase.base_roots : null } : {}) },
      stop_base: categoryBase.universe.base,
      ...(placed?.placement ? { placement: placed.placement } : {}), ...(placed?.purity ? { purity: placed.purity } : {}) };
    // Kept through the connection the round was read with. The worker has very few connections: asking the pool for a
    // second one while this one is still held waits on whatever else the worker is doing, and a wait that runs out used
    // to fail a loop that had already been measured.
    await client.query("UPDATE signal_listening_rounds SET evidence=$2::jsonb,step='measured',updated_at=now() WHERE id=$1 AND step='asked'", [round.id, JSON.stringify(evidence)]);
    return evidence;
  } catch (error) { await client.query("ROLLBACK").catch(() => undefined); throw error; }
  finally { client.release(); }
}

/** Roots about the category that no topic of the round accepted. Identifiers only: one pass over the answers. */
export async function listSignalListeningOrphanRootsV1(database: Database, cycle: SignalListeningCycleV1, round: Pick<SignalListeningRoundV1, "id">): Promise<string[]> {
  const client = await database.connect();
  try {
    await client.query("BEGIN"); await client.query("SET TRANSACTION READ ONLY");
    await client.query(SIGNAL_LISTENING_VALID_JOIN_SETTING_V1);
    const roots = (await client.query<{ root_id: string }>(`WITH ${VALID}, ${CATEGORY}, accepted AS MATERIALIZED (SELECT DISTINCT root_id FROM valid WHERE ok)
      SELECT category.root_id FROM category LEFT JOIN accepted USING(root_id) WHERE accepted.root_id IS NULL ORDER BY 1`,
      [cycle.workspace_id, cycle.base_map_id, round.id, cycle.policy.approval, cycle.lexicon_revision])).rows.map(row => row.root_id);
    await client.query("COMMIT");
    return roots;
  } catch (error) { await client.query("ROLLBACK").catch(() => undefined); throw error; }
  finally { client.release(); }
}
/**
 * A round is measured before its own review, so what that review sets aside (groups sent to noise, groups written for a
 * topic that was not created) is counted by the next round's measurement. When the review is the last thing the loop
 * does, no round follows: this counts them into the evidence of the round the loop ends on, without asking anything.
 * Only the counts of what was set aside and the orphans without noise change; the rest of the evidence stays as measured.
 */
export async function refreshSignalListeningSetAsideV1(database: Database, cycle: SignalListeningCycleV1, round: Pick<SignalListeningRoundV1, "id" | "round_no">,
  /** The base of the loop: the count without noise is refreshed on it too. */
  categoryBase: SignalCategoryBaseV1) {
  if (!cycle.policy.definition_check) return null;
  const client = await database.connect();
  try {
    await client.query("BEGIN");
    await client.query(SIGNAL_LISTENING_VALID_JOIN_SETTING_V1);
    if (!(await client.query("SELECT 1 FROM signal_listening_cycles WHERE id=$1 AND lease_token=$2 FOR UPDATE", [cycle.id, cycle.lease_token])).rows.length) {
      throw new Error("listening_cycle_lease_lost");
    }
    const rows = (await client.query<{ groups: Array<{ group_key: string; disposition: string | null; applied: boolean; reason?: string }> | null; members: Record<string, string[]> | null }>(
      `SELECT review#>'{dispositions,groups}' groups,
         (SELECT jsonb_object_agg(listed->>'group_key',listed->'members') FROM jsonb_array_elements(COALESCE(orphan_groups,'[]'::jsonb)) listed WHERE listed ? 'members') members
       FROM signal_listening_rounds WHERE cycle_id=$1 AND round_no<=$2 ORDER BY round_no`, [cycle.id, round.round_no])).rows;
    const reasons = new Set<string>(SIGNAL_LISTENING_UNCREATED_REASONS_V1);
    const setAside = (test: (group: { disposition: string | null; applied: boolean; reason?: string }) => boolean) => {
      const groups = rows.flatMap(row => (row.groups ?? []).filter(test).map(group => row.members?.[group.group_key] ?? []));
      return { groups: groups.length, roots: [...new Set(groups.flat())] };
    };
    const noise = setAside(group => group.disposition === "noise" && group.applied), uncreated = setAside(group => !group.applied && reasons.has(group.reason ?? ""));
    const counted = (await client.query<{ category_roots: number; orphan_roots: number; noise_orphans: number; uncreated_orphans: number; base_roots: number; base_orphans: number; base_noise_orphans: number }>(`WITH ${VALID}, ${CATEGORY},
      held AS (SELECT category.root_id,EXISTS(SELECT 1 FROM valid WHERE valid.root_id=category.root_id AND valid.ok) placed,NOT category.root_id=ANY($8::uuid[]) in_base FROM category)
      SELECT count(*)::int category_roots,(count(*) FILTER (WHERE NOT placed))::int orphan_roots,(count(*) FILTER (WHERE NOT placed AND root_id=ANY($6::uuid[])))::int noise_orphans,
        (count(*) FILTER (WHERE NOT placed AND root_id=ANY($7::uuid[])))::int uncreated_orphans,(count(*) FILTER (WHERE in_base))::int base_roots,
        (count(*) FILTER (WHERE in_base AND NOT placed))::int base_orphans,(count(*) FILTER (WHERE in_base AND NOT placed AND root_id=ANY($6::uuid[])))::int base_noise_orphans FROM held`,
      [cycle.workspace_id, cycle.base_map_id, round.id, cycle.policy.approval, cycle.lexicon_revision, noise.roots, uncreated.roots, [...categoryBase.leaving_roots]])).rows[0];
    if (!counted) { await client.query("ROLLBACK"); return null; }
    const patch = { set_aside: { noise: { groups: noise.groups, roots: noise.roots.length, still_orphans: counted.noise_orphans },
        uncreated: { groups: uncreated.groups, roots: uncreated.roots.length, still_orphans: counted.uncreated_orphans } },
      orphan_roots_without_noise: counted.orphan_roots - counted.noise_orphans,
      orphan_rate_without_noise: counted.category_roots ? (counted.orphan_roots - counted.noise_orphans) / counted.category_roots : null, set_aside_counted_after_review: true };
    // On the base, only what the review changed: the count without noise. The rest of that count stays as measured.
    const onBase = { orphan_roots_without_noise: counted.base_orphans - counted.base_noise_orphans,
      orphan_rate_without_noise: counted.base_roots ? (counted.base_orphans - counted.base_noise_orphans) / counted.base_roots : null };
    await client.query(`UPDATE signal_listening_rounds SET evidence=COALESCE(evidence,'{}'::jsonb)||$2::jsonb
        ||CASE WHEN evidence ? 'on_base' THEN jsonb_build_object('on_base',(evidence->'on_base')||$3::jsonb) ELSE '{}'::jsonb END,updated_at=now() WHERE id=$1`,
      [round.id, JSON.stringify(patch), JSON.stringify(onBase)]);
    await client.query("COMMIT");
    return { ...patch, on_base: onBase };
  } catch (error) { await client.query("ROLLBACK").catch(() => undefined); throw error; }
  finally { client.release(); }
}
/** The classified fragment of each given root and its vector. */
export async function readSignalListeningRootVectorsV1(database: Database, cycle: SignalListeningCycleV1, root_ids: string[]) {
  return (await database.query<{ root_id: string; excerpt: string; vector: number[] }>(`SELECT item.root_id,left(item.text,$4::int) excerpt,embedding.embedding::real[] vector
    FROM signal_mass_labeling_items item
    JOIN signal_mass_labeling_maps map ON map.id=item.map_id AND map.workspace_id=item.workspace_id
    JOIN signal_workspace_chunk_embeddings embedding ON embedding.workspace_id=item.workspace_id AND embedding.config_digest=map.embedding_config_digest
      AND embedding.chunk_sha256=item.chunk_sha256
    WHERE item.workspace_id=$1 AND item.map_id=$2 AND item.root_id=ANY($3::uuid[]) ORDER BY item.root_id`,
    [cycle.workspace_id, cycle.base_map_id, root_ids, cycle.policy.excerpt_chars])).rows;
}
export async function saveSignalListeningOrphanGroupsV1(database: Database, round: Pick<SignalListeningRoundV1, "id">, groups: SignalListeningStoredOrphanGroupV1[]) {
  await database.query("UPDATE signal_listening_rounds SET orphan_groups=$2::jsonb,step='regrouped',updated_at=now() WHERE id=$1 AND step='measured'",
    [round.id, JSON.stringify(groups)]);
}

/** One confirmed centroid per topic of a measured round. */
export type SignalListeningConfirmedCentroidsV1 = Map<string, { members: number; centroid: number[] }>;
/**
 * The mean vector of the roots each topic of the round accepted. Read in pages
 * and summed here: one statement over every confirmed root does not fit in the
 * statement timeout of a real brand.
 */
export async function readSignalListeningConfirmedCentroidsV1(database: Database, cycle: SignalListeningCycleV1, round: Pick<SignalListeningRoundV1, "id">,
  heartbeat: () => Promise<void> = async () => undefined, page_size = 500): Promise<SignalListeningConfirmedCentroidsV1> {
  const accepted = (await database.query<{ root_id: string; topic_keys: string[] }>(`WITH ${VALID}
    SELECT root_id,array_agg(topic_key ORDER BY topic_key) topic_keys FROM valid WHERE ok GROUP BY 1 ORDER BY 1`,
    [cycle.workspace_id, cycle.base_map_id, round.id, cycle.policy.approval])).rows;
  const sums = new Map<string, { members: number; sum: Float64Array }>();
  for (let from = 0; from < accepted.length; from += page_size) {
    const page = accepted.slice(from, from + page_size), topics = new Map(page.map(row => [row.root_id, row.topic_keys]));
    for (const row of await readSignalListeningRootVectorsV1(database, cycle, page.map(item => item.root_id))) {
      for (const topic_key of topics.get(row.root_id) ?? []) {
        let entry = sums.get(topic_key);
        if (!entry) sums.set(topic_key, entry = { members: 0, sum: new Float64Array(row.vector.length) });
        // A root without a vector of the map's size cannot move a centroid.
        if (entry.sum.length !== row.vector.length) continue;
        for (let d = 0; d < entry.sum.length; d++) entry.sum[d]! += row.vector[d]!;
        entry.members += 1;
      }
    }
    await heartbeat();
  }
  return new Map([...sums].map(([topic_key, entry]) => [topic_key, { members: entry.members, centroid: Array.from(entry.sum, value => value / entry.members) }]));
}

/**
 * Stores the review and opens the next round with the reviewed map. Each topic
 * of the new round gets the centroid of the roots that were confirmed for it
 * (or for the topics merged into it); a new topic gets the centroid of the
 * orphan groups that support it.
 */
export async function openSignalListeningNextRoundV1(args: { database: Database; cycle: SignalListeningCycleV1; round: SignalListeningRoundV1;
  catalog: SignalListeningCatalogTopicV1[]; themes: SignalListeningThemeV1[]; review: Record<string, unknown>;
  /** Confirmed members of every topic of the measured round, so merges can be weighted. */
  confirmed: SignalListeningConfirmedCentroidsV1;
  /** A last round with no review: it only asks what the merges of the rule left pending. Opened right after measuring. */
  settling?: boolean;
  /** The step the round is left from: after measuring for a settling round, after its review otherwise. A review that
   * changed nothing can still open a settling round, to place its orphans. */
  from_step?: "measured" | "regrouped";
  /** Pairs accepted together very often that are still two topics: the posts both hold are asked to choose. */
  pairs?: Array<{ left: string; right: string; jaccard?: number | null }> }): Promise<{ round_id: string }> {
  const { cycle, round, confirmed } = args, configuration = await readSignalListeningCycleConfigurationV1(args.database, cycle);
  return shared.transaction(args.database, async client => {
    const owned = (await client.query("SELECT 1 FROM signal_listening_cycles WHERE id=$1 AND lease_token=$2 FOR UPDATE", [cycle.id, cycle.lease_token])).rows.length;
    if (!owned) throw new Error("listening_cycle_lease_lost");
    await client.query("UPDATE signal_listening_rounds SET review=$2::jsonb,step='reviewed',updated_at=now() WHERE id=$1 AND step=$3",
      [round.id, JSON.stringify(args.review), args.from_step ?? (args.settling ? "measured" : "regrouped")]);
    const existing = (await client.query<{ id: string }>("SELECT id FROM signal_listening_rounds WHERE cycle_id=$1 AND round_no=$2", [cycle.id, round.round_no + 1])).rows[0];
    if (existing) return { round_id: existing.id };
    const previous = new Map((await client.query<{ topic_key: string; centroid: string | null }>(
      "SELECT topic_key,centroid::text centroid FROM signal_listening_round_topics WHERE round_id=$1", [round.id])).rows.map(row => [row.topic_key, row.centroid]));
    const groups = new Map((round.orphan_groups ?? []).map(group => [group.group_key, group]));
    const centroids = new Map<string, { vector: string; members: number }>();
    for (const topic of args.catalog) {
      const sources = topic.source_topic_keys.length ? topic.source_topic_keys : [topic.topic_key];
      const parts: Array<{ weight: number; vector: number[] }> = [
        ...sources.flatMap(source => confirmed.has(source) ? [{ weight: confirmed.get(source)!.members, vector: confirmed.get(source)!.centroid }] : []),
        ...topic.orphan_group_keys.flatMap(group => groups.has(group) ? [{ weight: groups.get(group)!.roots, vector: groups.get(group)!.centroid }] : [])];
      if (parts.length) {
        const total = parts.reduce((sum, part) => sum + part.weight, 0), mean = new Float64Array(parts[0]!.vector.length);
        for (const part of parts) for (let d = 0; d < mean.length; d++) mean[d]! += part.vector[d]! * part.weight / total;
        centroids.set(topic.topic_key, { vector: vectorText(mean), members: sources.reduce((sum, source) => sum + (confirmed.get(source)?.members ?? 0), 0) });
      } else {
        // Nobody was confirmed for it yet: it keeps the centroid it had, so it can still be a candidate.
        const fallback = sources.map(source => previous.get(source)).find(Boolean);
        if (fallback) centroids.set(topic.topic_key, { vector: fallback, members: 0 });
      }
    }
    const round_id = randomUUID();
    // Merges recorded with the round before stay with the map while both of their topics are still in it.
    const carried = signalListeningCarriedClosingMergesV1(args.review, args.catalog);
    const opening = { ...(args.settling ? { settling: true } : {}), ...(carried.length ? { closing_merges: carried } : {}) };
    await client.query(`INSERT INTO signal_listening_rounds(id,cycle_id,workspace_id,round_no,step,catalog,themes,review)
      VALUES($1,$2,$3,$4,'created',$5::jsonb,$6::jsonb,$7::jsonb)`,
      [round_id, cycle.id, cycle.workspace_id, round.round_no + 1, JSON.stringify(args.catalog), JSON.stringify(args.themes), Object.keys(opening).length ? JSON.stringify(opening) : null]);
    await writeRoundTopics(client, { id: round_id, workspace_id: cycle.workspace_id }, configuration, args.catalog, centroids);
    await writeRoundPairs(client, { id: round_id, workspace_id: cycle.workspace_id }, configuration, args.catalog, args.pairs ?? []);
    return { round_id };
  });
}
/** Records a review that changed nothing: the map stays and no new round is opened. */
export async function saveSignalListeningReviewV1(database: Database, cycle: Pick<SignalListeningCycleV1, "id" | "lease_token">,
  round: Pick<SignalListeningRoundV1, "id">, review: Record<string, unknown>,
  placement: { catalog: SignalListeningCatalogTopicV1[]; themes: SignalListeningThemeV1[] }) {
  await shared.transaction(database, async client => {
    if (!(await client.query("SELECT 1 FROM signal_listening_cycles WHERE id=$1 AND lease_token=$2 FOR UPDATE", [cycle.id, cycle.lease_token])).rows.length) {
      throw new Error("listening_cycle_lease_lost");
    }
    await client.query(`UPDATE signal_listening_rounds SET review=$2::jsonb,catalog=$3::jsonb,themes=$4::jsonb,step='reviewed',updated_at=now()
      WHERE id=$1 AND step='regrouped'`, [round.id, JSON.stringify(review), JSON.stringify(placement.catalog), JSON.stringify(placement.themes)]);
  });
}
/** Counts a review attempt before the provider is called, so a round that keeps dying cannot keep paying. */
export async function beginSignalListeningReviewV1(database: Database, round: Pick<SignalListeningRoundV1, "id">): Promise<number> {
  return (await database.query<{ attempts: number }>(`UPDATE signal_listening_rounds SET review=jsonb_set(COALESCE(review,'{}'::jsonb),'{attempts}',
    to_jsonb(COALESCE((review->>'attempts')::int,0)+1)),updated_at=now() WHERE id=$1 AND step='regrouped' RETURNING (review->>'attempts')::int attempts`, [round.id])).rows[0]?.attempts ?? 0;
}
/** Stores the answer of a review and charges it, in one small transaction, before anything is built on it.
 * A restart then applies the stored answer instead of paying for another one. */
export async function recordSignalListeningReviewAnswerV1(database: Database, cycle: Pick<SignalListeningCycleV1, "id" | "lease_token">,
  round: Pick<SignalListeningRoundV1, "id">, answer: Record<string, unknown>, cost_micro_usd: number) {
  await shared.transaction(database, async client => {
    if (!(await client.query("SELECT 1 FROM signal_listening_cycles WHERE id=$1 AND lease_token=$2 FOR UPDATE", [cycle.id, cycle.lease_token])).rows.length) {
      throw new Error("listening_cycle_lease_lost");
    }
    const stored = await client.query(`UPDATE signal_listening_rounds SET review=COALESCE(review,'{}'::jsonb)||jsonb_build_object('answer',$2::jsonb),updated_at=now()
      WHERE id=$1 AND cycle_id=$3 AND step='regrouped' AND NOT COALESCE(review,'{}'::jsonb) ? 'answer'`, [round.id, JSON.stringify(answer), cycle.id]);
    if (stored.rowCount === 1) await settleCycleCall(client, cycle.id, cost_micro_usd, 0, {model:answer.model}, `review:${round.id}`);
  });
}

export type SignalListeningRoundPlanV1 = { planner: "topics_round_v1"; round_id: string; input_usd_per_mtok: number;
  /** False when the round asks no orphan to choose a topic: the budget left no room to judge what it would place. */
  place?: false };
/** Queues the JEV pass of a round: every root is asked its closest topics, and only those it was never asked. */
export async function requestSignalListeningRoundRunV1(database: Database, cycle: SignalListeningCycleV1, round: Pick<SignalListeningRoundV1, "id">, cap_micro_usd: number,
  options: { place?: boolean } = {}) {
  return shared.transaction(database, async client => {
    const current = (await client.query<{ run_id: string | null }>("SELECT run_id FROM signal_listening_rounds WHERE id=$1 FOR UPDATE", [round.id])).rows[0];
    if (current?.run_id) return { run_id: current.run_id };
    const plan: SignalListeningRoundPlanV1 = { planner: "topics_round_v1", round_id: round.id, input_usd_per_mtok: SIGNAL_LISTENING_DEFAULT_PRICE_V1,
      ...(options.place === false ? { place: false as const } : {}) };
    const run_id = randomUUID();
    await client.query(`INSERT INTO signal_listening_runs(id,workspace_id,kind,plan,cap_micro_usd) VALUES($1,$2,'topics_round',$3::jsonb,$4)`,
      [run_id, cycle.workspace_id, JSON.stringify(plan), Math.max(1, Math.floor(cap_micro_usd))]);
    await client.query(`UPDATE signal_listening_rounds SET run_id=$2,review=CASE WHEN $3::boolean THEN COALESCE(review,'{}'::jsonb)||'{"placement_off":"no_room_for_purity"}'::jsonb
      ELSE review END,updated_at=now() WHERE id=$1`, [round.id, run_id, options.place === false]);
    return { run_id };
  });
}
/** Looks at the JEV pass of a round. When it finished, the round moves on and its cost is added to the cycle, once. */
export async function settleSignalListeningRoundRunV1(database: Database, cycle: Pick<SignalListeningCycleV1, "id" | "lease_token">,
  round: Pick<SignalListeningRoundV1, "id" | "run_id">): Promise<{ status: SignalListeningRunV1["status"]; error_code:string|null; spent_micro_usd: number; roots_done: number }> {
  return shared.transaction(database, async client => {
    const run = (await client.query<{ status: SignalListeningRunV1["status"]; error_code:string|null; spent_micro_usd: number; roots_done: number }>(
      "SELECT status,error_code,spent_micro_usd::float8 spent_micro_usd,roots_done FROM signal_listening_runs WHERE id=$1", [round.run_id])).rows[0];
    if (!run) throw new Error("listening_round_run_unavailable");
    if (run.status === "queued" || run.status === "running") return run;
    if (!(await client.query("SELECT 1 FROM signal_listening_cycles WHERE id=$1 AND lease_token=$2 FOR UPDATE", [cycle.id, cycle.lease_token])).rows.length) {
      throw new Error("listening_cycle_lease_lost");
    }
    // What the pass spent is charged once it stops, whether it finished or not.
    const settled = await client.query(`UPDATE signal_listening_rounds SET review=COALESCE(review,'{}'::jsonb)||'{"run_charged":true}'::jsonb,
      step=CASE WHEN $2::boolean THEN 'asked' ELSE step END,updated_at=now() WHERE id=$1 AND step='created' AND NOT COALESCE(review,'{}'::jsonb) ? 'run_charged'`,
      [round.id, run.status === "completed"]);
    if (settled.rowCount === 1) await client.query("UPDATE signal_listening_cycles SET spent_micro_usd=spent_micro_usd+$2,updated_at=now() WHERE id=$1",
      [cycle.id, Math.ceil(run.spent_micro_usd)]);
    return run;
  });
}

// ---------- placing the orphans just below the line

type Standing = Array<{ topic_key: string; probability: number; ok: boolean }>;
/** What some roots hold in some rounds of a cycle, read as `valid` reads it: per round and root, the answers on the text
 * each root has now, with the decisions of the loop in place. Bounded by the roots given, so it is read page by page. */
async function standingOf(database: Queryable, args: { workspace_id: string; cycle_id: string; round_ids: string[]; approval: number;
  roots: Array<{ root_id: string; input_digest: string }>;
  /** Decisions made by these questions are not read: what a later round decided does not change what an earlier one held. */
  ignore_decided_by?: number[] }): Promise<Map<string, Map<string, Standing>>> {
  const digests = new Map(args.roots.map(row => [row.root_id, row.input_digest])), standing = new Map<string, Map<string, Standing>>();
  if (!args.roots.length || !args.round_ids.length) return standing;
  for (const row of (await database.query<{ round_id: string; root_id: string; topic_key: string; input_sha: string; probability: number; ok: boolean }>(
    `SELECT topic.round_id::text round_id,answer.root_id::text root_id,topic.topic_key,encode(answer.input_sha,'hex') input_sha,
       (CASE WHEN decided.belongs IS NULL THEN answer.probability WHEN decided.belongs THEN 1 ELSE 0 END)::float8 probability,
       COALESCE(decided.belongs,answer.probability>=$5::real) ok
     FROM signal_listening_round_topics topic
     JOIN signal_listening_answers answer ON answer.question_id=topic.question_id AND answer.workspace_id=$1 AND answer.root_id=ANY($2::uuid[])
     LEFT JOIN signal_listening_answer_overrides decided ON decided.cycle_id=$3 AND decided.question_id=topic.question_id AND decided.root_id=answer.root_id
       AND decided.input_sha=answer.input_sha AND decided.decided_by_question_id<>ALL($6::bigint[])
     WHERE topic.round_id=ANY($4::uuid[])`, [args.workspace_id, args.roots.map(row => row.root_id), args.cycle_id, args.round_ids, args.approval,
      args.ignore_decided_by ?? []])).rows) {
    // An answer about another text of the root does not count, as in `valid`.
    if (`sha256:${row.input_sha}` !== digests.get(row.root_id)) continue;
    const round = standing.get(row.round_id) ?? standing.set(row.round_id, new Map()).get(row.round_id)!;
    (round.get(row.root_id) ?? round.set(row.root_id, []).get(row.root_id)!).push({ topic_key: row.topic_key, probability: row.probability, ok: row.ok });
  }
  return standing;
}
async function questionIdsOf(database: Queryable, workspace_id: string, digests: string[]): Promise<Map<string, number>> {
  if (!digests.length) return new Map();
  return new Map((await database.query<{ id: string; question_digest: string }>(
    "SELECT id::text,question_digest FROM signal_listening_questions WHERE workspace_id=$1 AND question_digest=ANY($2::text[])", [workspace_id, digests])).rows
    .map(row => [row.question_digest, Number(row.id)]));
}
type PlacementPlan = { options: string[]; question: SignalListeningAskedQuestionV1 };
/**
 * Which roots of a page a round asks to choose a topic, and with which question. A root qualifies when the lexicon counts
 * it as the category, it held no topic in the previous round of the cycle and its most likely topic there reached the
 * line. Its options are the topics of this round that stand for its most likely ones. The pass that asks and the step
 * that reads the answers use this same plan, so both see the same roots and the same questions.
 */
function placementPlanner(scope: { workspace_id: string; cycle_id: string; previous_round_id: string; lexicon_revision: number;
  policy: SignalListeningCyclePolicyV1; catalog: SignalListeningCatalogTopicV1[]; configuration: SignalListeningConfigurationV1;
  /** The pair questions of the round that places. Their decisions can rewrite answers of a topic both rounds share; read
   * with them, a post that held two topics in the previous round would look like an orphan that was never asked. */
  round_pair_question_ids: number[];
  /** Topics that take no placements in this round: an earlier round dropped their batch for purity. */
  closed?: ReadonlySet<string> }) {
  const placement = scope.policy.placement!, byKey = new Map(scope.catalog.map(topic => [topic.topic_key, topic]));
  const heirs = new Map<string, string[]>();
  for (const topic of scope.catalog) for (const source of topic.source_topic_keys) heirs.set(source, [...(heirs.get(source) ?? []), topic.topic_key]);
  const current = (topic_key: string) => byKey.has(topic_key) ? [topic_key] : heirs.get(topic_key) ?? [];
  const questions = new Map<string, SignalListeningAskedQuestionV1>();
  const questionFor = (options: string[]) => {
    const key = options.join("+");
    if (!questions.has(key)) questions.set(key, signalListeningPlacementQuestionV1(scope.configuration.model,
      options.map(topic_key => ({ topic_key, ...signalListeningTopicWordingV1(byKey.get(topic_key)!, scope.configuration.candidate_language) }))));
    return questions.get(key)!;
  };
  return {
    async plan(database: Queryable, rows: Array<{ root_id: string; input_digest: string }>): Promise<Map<string, PlacementPlan>> {
      const planned = new Map<string, PlacementPlan>();
      if (!rows.length) return planned;
      const category = new Set((await database.query<{ root_id: string }>(`SELECT root_id::text root_id FROM signal_mass_labeling_category_matches
        WHERE workspace_id=$1 AND policy_revision=$2::int AND matched AND root_id=ANY($3::uuid[])`, [scope.workspace_id, scope.lexicon_revision, rows.map(row => row.root_id)])).rows
        .map(row => row.root_id));
      const candidates = rows.filter(row => category.has(row.root_id));
      const before = (await standingOf(database, { workspace_id: scope.workspace_id, cycle_id: scope.cycle_id, round_ids: [scope.previous_round_id],
        approval: scope.policy.approval, roots: candidates, ignore_decided_by: scope.round_pair_question_ids })).get(scope.previous_round_id);
      for (const row of candidates) {
        const options = signalListeningPlacementOptionsV1(placement, before?.get(row.root_id) ?? [], current, scope.closed);
        if (options) planned.set(row.root_id, { options, question: questionFor(options) });
      }
      return planned;
    },
  };
}

/**
 * The topics a round of a loop places nothing in, each with the round that dropped its batch for purity. Read from what
 * the earlier rounds of the same loop recorded, so the pass that asks and the step that reads its answers agree. Empty
 * when the rule of the loop does not close rejected topics.
 */
async function closedByPurity(database: Queryable, scope: { cycle_id: string; policy: SignalListeningCyclePolicyV1; catalog: SignalListeningCatalogTopicV1[];
  configuration: SignalListeningConfigurationV1 }, round_no: number): Promise<Map<string, number>> {
  if (!scope.policy.purity?.close_rejected) return new Map();
  const earlier = (await database.query<{ round_no: number; catalog: SignalListeningCatalogTopicV1[]; purity_topics: SignalListeningPurityTopicV1[] | null }>(
    `SELECT round_no,catalog,evidence#>'{purity,topics}' purity_topics FROM signal_listening_rounds WHERE cycle_id=$1 AND round_no<$2::int ORDER BY round_no`,
    [scope.cycle_id, round_no])).rows;
  return signalListeningPurityClosedTopicsV1({ earlier, catalog: scope.catalog, language: scope.configuration.candidate_language });
}
/** What each round of a loop, up to and including `round_no`, recorded of the purity of its topics, with the map it had. */
export async function readSignalListeningPurityReadingsV1(database: Queryable, cycle: Pick<SignalListeningCycleV1, "id">, round_no: number) {
  return (await database.query<{ round_no: number; catalog: SignalListeningCatalogTopicV1[]; purity_topics: SignalListeningPurityTopicV1[] | null }>(
    `SELECT round_no,catalog,evidence#>'{purity,topics}' purity_topics FROM signal_listening_rounds WHERE cycle_id=$1 AND round_no<=$2::int ORDER BY round_no`,
    [cycle.id, round_no])).rows;
}
/** A post placed in a topic: the topic question whose answer it overrides, the question that placed it, and the text it was placed on. */
export type SignalListeningPlacementV1 = { root_id: string; topic_key: string; question_id: number; decided_by_question_id: number; input_sha: string };
/**
 * Reads what the classifier chose for the posts this round asked to place. Read only, page by page over the map. A post
 * counts as placed when it chose one of its options, still holds no topic in this round by its own answers, and has the
 * answer of the chosen topic on the same text: the placement is written as a decision on that answer, like a pair's.
 * Null when the round has no previous round in its cycle, or the cycle does not place.
 */
export async function scanSignalListeningPlacementsV1(database: Database, cycle: SignalListeningCycleV1,
  round: Pick<SignalListeningRoundV1, "id" | "round_no" | "catalog" | "review">, heartbeat: () => Promise<void> = async () => undefined, page_size = 1000) {
  // A round whose budget left no room to judge what it places asked no one to choose a topic.
  if (!cycle.policy.placement || round.round_no < 2 || (round.review as { placement_off?: unknown } | null)?.placement_off) return null;
  const previous = (await database.query<{ id: string }>("SELECT id FROM signal_listening_rounds WHERE cycle_id=$1 AND round_no=$2", [cycle.id, round.round_no - 1])).rows[0];
  if (!previous) return null;
  const configuration = await readSignalListeningCycleConfigurationV1(database, cycle);
  const closed = await closedByPurity(database, { cycle_id: cycle.id, policy: cycle.policy, catalog: round.catalog, configuration }, round.round_no);
  const planner = placementPlanner({ workspace_id: cycle.workspace_id, cycle_id: cycle.id, previous_round_id: previous.id, lexicon_revision: cycle.lexicon_revision,
    policy: cycle.policy, catalog: round.catalog, configuration, round_pair_question_ids: roundPairs(round).map(pair => pair.question_id), closed: new Set(closed.keys()) });
  const topics = new Map((await database.query<{ topic_key: string; question_id: string }>(
    "SELECT topic_key,question_id::text FROM signal_listening_round_topics WHERE round_id=$1", [round.id])).rows.map(row => [row.topic_key, Number(row.question_id)]));
  const placements: SignalListeningPlacementV1[] = [];
  const counts = { eligible: 0, chose_topic: 0, chose_none: 0, unanswered: 0, already_member: 0 };
  for (let cursor = -1; ;) {
    const rows = (await database.query<{ ordinal: number; root_id: string; input_digest: string }>(`SELECT item.ordinal,item.root_id::text root_id,item.input_digest
      FROM signal_mass_labeling_items item WHERE item.workspace_id=$1 AND item.map_id=$2 AND item.ordinal>$3 ORDER BY item.ordinal LIMIT $4`,
      [cycle.workspace_id, cycle.base_map_id, cursor, page_size])).rows;
    if (!rows.length) break;
    cursor = rows.at(-1)!.ordinal;
    const planned = await planner.plan(database, rows);
    if (planned.size) {
      const digests = new Map(rows.map(row => [row.root_id, row.input_digest])), roots = [...planned.keys()];
      const now = (await standingOf(database, { workspace_id: cycle.workspace_id, cycle_id: cycle.id, round_ids: [round.id], approval: cycle.policy.approval,
        roots: roots.map(root_id => ({ root_id, input_digest: digests.get(root_id)! })) })).get(round.id);
      const ids = await questionIdsOf(database, cycle.workspace_id, [...new Set([...planned.values()].map(plan => plan.question.question_digest))]);
      const chosen = new Map<string, string | null>();
      if (ids.size) for (const answer of (await database.query<{ root_id: string; question_id: string; choice: string | null; input_sha: string }>(
        `SELECT root_id::text root_id,question_id::text question_id,choice,encode(input_sha,'hex') input_sha FROM signal_listening_answers
         WHERE workspace_id=$1 AND root_id=ANY($2::uuid[]) AND question_id=ANY($3::bigint[])`, [cycle.workspace_id, roots, [...ids.values()]])).rows) {
        const plan = planned.get(answer.root_id);
        if (plan && ids.get(plan.question.question_digest) === Number(answer.question_id) && `sha256:${answer.input_sha}` === digests.get(answer.root_id)) {
          chosen.set(answer.root_id, answer.choice);
        }
      }
      for (const [root_id, plan] of planned) {
        counts.eligible++;
        const held = now?.get(root_id) ?? [], choice = chosen.get(root_id);
        if (held.some(answer => answer.ok)) { counts.already_member++; continue; }
        if (choice === SIGNAL_LISTENING_PLACEMENT_NONE_V1) { counts.chose_none++; continue; }
        // The chosen topic must carry an answer of its own on this text: the decision replaces that answer.
        if (!choice || !plan.options.includes(choice) || !topics.has(choice) || !held.some(answer => answer.topic_key === choice)) { counts.unanswered++; continue; }
        counts.chose_topic++;
        placements.push({ root_id, topic_key: choice, question_id: topics.get(choice)!, decided_by_question_id: ids.get(plan.question.question_digest)!,
          input_sha: digests.get(root_id)!.slice(7) });
      }
    }
    await heartbeat();
  }
  return { ...counts, placements, topic_ids: topics,
    /** Null when the rule of the loop does not close rejected topics; else the topics this round placed nothing in. */
    closed_by_purity: cycle.policy.purity?.close_rejected
      ? [...closed].sort(([a], [b]) => a.localeCompare(b)).map(([topic_key, rejected_in_round]) => ({ topic_key, rejected_in_round })) : null };
}

/**
 * Members each topic confirmed on its own answer in the round (no decision of the loop in between), with a deterministic
 * sample of them and their text: the control a placed batch is compared with. Read in one read-only transaction with
 * nested loops discouraged, like every read that joins answers to the text they were given on.
 */
export async function readSignalListeningPurityControlsV1(database: Database, cycle: SignalListeningCycleV1, round: Pick<SignalListeningRoundV1, "id">,
  topics: Array<{ topic_key: string; question_id: number }>, sample: number): Promise<Map<string, { members: number; posts: Array<{ root_id: string; text: string }> }>> {
  const controls = new Map<string, { members: number; posts: Array<{ root_id: string; text: string }> }>();
  if (!topics.length) return controls;
  const client = await database.connect();
  try {
    await client.query("BEGIN"); await client.query("SET TRANSACTION READ ONLY");
    await client.query(SIGNAL_LISTENING_VALID_JOIN_SETTING_V1);
    const rows = (await client.query<{ topic_key: string; members: number; root_id: string; text: string }>(`WITH wanted AS (
        SELECT * FROM unnest($3::text[],$4::bigint[]) listed(topic_key,question_id)),
      own AS MATERIALIZED (
        SELECT wanted.topic_key,answer.root_id FROM wanted
        JOIN signal_listening_answers answer ON answer.question_id=wanted.question_id AND answer.workspace_id=$1 AND answer.probability>=$5::real
        JOIN signal_mass_labeling_items item ON item.workspace_id=$1 AND item.map_id=$2 AND item.root_id=answer.root_id AND answer.input_sha=decode(substr(item.input_digest,8),'hex')
        LEFT JOIN signal_listening_answer_overrides decided ON decided.cycle_id=$6 AND decided.question_id=answer.question_id AND decided.root_id=answer.root_id
          AND decided.input_sha=answer.input_sha
        WHERE decided.belongs IS NULL),
      ranked AS (SELECT topic_key,root_id,count(*) OVER (PARTITION BY topic_key)::int members,
        row_number() OVER (PARTITION BY topic_key ORDER BY md5(root_id::text||topic_key)) position FROM own)
      SELECT ranked.topic_key,ranked.members,ranked.root_id::text root_id,left(item.text,$7::int) text FROM ranked
      JOIN signal_mass_labeling_items item ON item.workspace_id=$1 AND item.map_id=$2 AND item.root_id=ranked.root_id
      WHERE ranked.position<=$8::int ORDER BY 1,ranked.position`,
      [cycle.workspace_id, cycle.base_map_id, topics.map(topic => topic.topic_key), topics.map(topic => topic.question_id), cycle.policy.approval, cycle.id,
        cycle.policy.purity?.text_chars ?? cycle.policy.excerpt_chars, sample])).rows;
    await client.query("COMMIT");
    for (const row of rows) {
      const entry = controls.get(row.topic_key) ?? controls.set(row.topic_key, { members: row.members, posts: [] }).get(row.topic_key)!;
      entry.posts.push({ root_id: row.root_id, text: row.text });
    }
    return controls;
  } catch (error) { await client.query("ROLLBACK").catch(() => undefined); throw error; }
  finally { client.release(); }
}
/** The classified fragment of each given root for the purity judge: cut to the length its rule gives, or to the excerpt
 * length of the cycle when it gives none. */
export async function readSignalListeningExcerptsV1(database: Database, cycle: SignalListeningCycleV1, root_ids: string[]): Promise<Map<string, string>> {
  const excerpts = new Map<string, string>(), chars = cycle.policy.purity?.text_chars ?? cycle.policy.excerpt_chars;
  for (let from = 0; from < root_ids.length; from += 1000) {
    for (const row of (await database.query<{ root_id: string; text: string }>(`SELECT root_id::text root_id,left(text,$4::int) text FROM signal_mass_labeling_items
      WHERE workspace_id=$1 AND map_id=$2 AND root_id=ANY($3::uuid[])`, [cycle.workspace_id, cycle.base_map_id, root_ids.slice(from, from + 1000), chars])).rows) {
      excerpts.set(row.root_id, row.text);
    }
  }
  return excerpts;
}
/**
 * Counts an attempt at a purity call and charges its reserve before the provider is called, in one transaction: a call
 * that never answers has still been paid for at its reserve, and one that keeps dying cannot keep paying. Null when the
 * batch already has an answer, has used its attempts, or the round is past placing.
 */
export async function beginSignalListeningPurityCallV1(database: Database, cycle: Pick<SignalListeningCycleV1, "id" | "lease_token">,
  round: Pick<SignalListeningRoundV1, "id">, batch_key: string, args: { max_attempts: number; reserve_micro_usd: number }): Promise<number | null> {
  return shared.transaction(database, async client => {
    if (!(await client.query("SELECT 1 FROM signal_listening_cycles WHERE id=$1 AND lease_token=$2 FOR UPDATE", [cycle.id, cycle.lease_token])).rows.length) {
      throw new Error("listening_cycle_lease_lost");
    }
    const attempts = (await client.query<{ attempts: number }>(`UPDATE signal_listening_rounds SET review=COALESCE(review,'{}'::jsonb)||jsonb_build_object('purity_attempts',
        COALESCE(review->'purity_attempts','{}'::jsonb)||jsonb_build_object($2::text,COALESCE((review->'purity_attempts'->>$2::text)::int,0)+1)),updated_at=now()
      WHERE id=$1 AND cycle_id=$4 AND step='asked' AND COALESCE((review->'purity_attempts'->>$2::text)::int,0)<$3::int AND NOT COALESCE(review->'purity_answers','{}'::jsonb) ? $2::text
      RETURNING (review->'purity_attempts'->>$2::text)::int attempts`, [round.id, batch_key, args.max_attempts, cycle.id])).rows[0]?.attempts;
    if (attempts === undefined) return null;
    await client.query("UPDATE signal_listening_cycles SET spent_micro_usd=spent_micro_usd+$2,updated_at=now() WHERE id=$1", [cycle.id, Math.ceil(args.reserve_micro_usd)]);
    return attempts;
  });
}
/** Stores the answer of a purity call and settles its charge from the reserve taken when it began to its cost, in one small
 * transaction, before anything is decided on it. A call that failed is stored the same way, with its error and the cost
 * that stays charged, so it is never paid again and its batch is not judged. */
export async function recordSignalListeningPurityAnswerV1(database: Database, cycle: Pick<SignalListeningCycleV1, "id" | "lease_token">,
  round: Pick<SignalListeningRoundV1, "id">, batch_key: string, answer: Record<string, unknown>, cost_micro_usd: number, reserved_micro_usd = 0) {
  await shared.transaction(database, async client => {
    if (!(await client.query("SELECT 1 FROM signal_listening_cycles WHERE id=$1 AND lease_token=$2 FOR UPDATE", [cycle.id, cycle.lease_token])).rows.length) {
      throw new Error("listening_cycle_lease_lost");
    }
    const stored = await client.query(`UPDATE signal_listening_rounds SET review=COALESCE(review,'{}'::jsonb)||jsonb_build_object('purity_answers',
        COALESCE(review->'purity_answers','{}'::jsonb)||jsonb_build_object($2::text,$3::jsonb)),updated_at=now()
      WHERE id=$1 AND cycle_id=$4 AND step='asked' AND NOT COALESCE(review->'purity_answers','{}'::jsonb) ? $2::text`, [round.id, batch_key, JSON.stringify(answer), cycle.id]);
    if (stored.rowCount === 1) await settleCycleCall(client, cycle.id, cost_micro_usd, reserved_micro_usd,
      {model:answer.model, unknown:answer.outcome_unknown===true}, `purity:${round.id}:${batch_key}`);
  });
}
/**
 * Writes the placements that stay as decisions of the loop on the answer of the chosen topic, takes back any decision of
 * a batch that does not stay, takes out of the round the new topics that failed their own purity, and records what was
 * done with the round, all in one transaction. The record is the mark that the step is done: a restart reads it instead of
 * placing again. Placements are counted as written: a post the loop had already decided on for that topic keeps that
 * decision. A topic a person edited is never taken out.
 */
export async function applySignalListeningPlacementsV1<R extends { placement: object }>(database: Database,
  cycle: Pick<SignalListeningCycleV1, "id" | "workspace_id" | "lease_token">, round: Pick<SignalListeningRoundV1, "id">,
  args: { kept: SignalListeningPlacementV1[]; dropped: SignalListeningPlacementV1[]; withdraw?: string[]; record: R }): Promise<{
    record: R & { placement: R["placement"] & { kept: number; already_decided: number; withdrawn?: string[]; withdrawal_refused?: string[] } };
    catalog: SignalListeningCatalogTopicV1[] | null }> {
  return shared.transaction(database, async client => {
    if (!(await client.query("SELECT 1 FROM signal_listening_cycles WHERE id=$1 AND lease_token=$2 FOR UPDATE", [cycle.id, cycle.lease_token])).rows.length) {
      throw new Error("listening_cycle_lease_lost");
    }
    const columns = (rows: SignalListeningPlacementV1[]) => [rows.map(row => row.question_id), rows.map(row => row.root_id), rows.map(row => row.decided_by_question_id)];
    const inserted = args.kept.length ? (await client.query(`INSERT INTO signal_listening_answer_overrides(workspace_id,cycle_id,question_id,root_id,belongs,decided_by_question_id,input_sha)
      SELECT $1,$2::uuid,placed.question_id,placed.root_id,true,placed.decided_by,decode(placed.input_sha,'hex')
      FROM unnest($3::bigint[],$4::uuid[],$5::bigint[],$6::text[]) placed(question_id,root_id,decided_by,input_sha)
      ON CONFLICT(cycle_id,question_id,root_id) DO NOTHING`, [cycle.workspace_id, cycle.id, ...columns(args.kept), args.kept.map(row => row.input_sha)])).rowCount ?? 0 : 0;
    if (args.dropped.length) await client.query(`DELETE FROM signal_listening_answer_overrides decided
      USING unnest($2::bigint[],$3::uuid[],$4::bigint[]) dropped(question_id,root_id,decided_by)
      WHERE decided.cycle_id=$1 AND decided.question_id=dropped.question_id AND decided.root_id=dropped.root_id AND decided.decided_by_question_id=dropped.decided_by`,
      [cycle.id, ...columns(args.dropped)]);
    let withdrawn: string[] = [], catalog: SignalListeningCatalogTopicV1[] | null = null;
    if (args.withdraw?.length) {
      const current = (await client.query<{ catalog: SignalListeningCatalogTopicV1[] }>("SELECT catalog FROM signal_listening_rounds WHERE id=$1 AND step='asked' FOR UPDATE",
        [round.id])).rows[0]?.catalog ?? [];
      const display = (await client.query<{ display_names: Record<string, unknown> }>(`SELECT display_names FROM signal_mass_labeling_study_policies
        WHERE workspace_id=$1 ORDER BY revision DESC LIMIT 1`, [cycle.workspace_id])).rows[0]?.display_names ?? {};
      const locked = await lockedTopicKeys(client, cycle.workspace_id, display);
      withdrawn = [...new Set(args.withdraw)].filter(key => !locked.has(key) && current.some(topic => topic.topic_key === key && !topic.human_locked)).sort();
      if (withdrawn.length) {
        // Its answers stay stored; without its row in the round no read of the round, nor the published map, counts them.
        catalog = validateSignalListeningCatalogV1(current.filter(topic => !withdrawn.includes(topic.topic_key)));
        await client.query("DELETE FROM signal_listening_round_topics WHERE round_id=$1 AND topic_key=ANY($2::text[])", [round.id, withdrawn]);
        await client.query("UPDATE signal_listening_rounds SET catalog=$2::jsonb,updated_at=now() WHERE id=$1", [round.id, JSON.stringify(catalog)]);
      }
    }
    const record = { ...args.record, placement: { ...args.record.placement, kept: inserted, already_decided: args.kept.length - inserted,
      ...(args.withdraw?.length ? { withdrawn, withdrawal_refused: [...new Set(args.withdraw)].filter(key => !withdrawn.includes(key)).sort() } : {}) } };
    await client.query("UPDATE signal_listening_rounds SET review=COALESCE(review,'{}'::jsonb)||jsonb_build_object('placement',$2::jsonb),updated_at=now() WHERE id=$1 AND step='asked'",
      [round.id, JSON.stringify(record)]);
    return { record, catalog };
  });
}

type RoundRow = { ordinal: number; root_id: string; input_digest: string; text: string; candidates: string[] | null };
/** Question identity includes the wording and configuration. Reordering the
 * nearest centroids alone is not a new question. */
export function pendingListeningTopicsV1(candidates: string[], ids: ReadonlyMap<string, number>, done?: ReadonlySet<number>) {
  return [...new Set(candidates)].filter(key => ids.has(key) && !done?.has(ids.get(key)!));
}

export function changedListeningTopicsV1(current: ReadonlyMap<string, number>, previous: ReadonlyMap<string, number>) {
  return new Set([...current].filter(([key,id]) => previous.get(key) !== id).map(([key]) => key));
}

/** Source of a `topics_round_v1` run. Candidates are the closest topics of the
 * round by vector; cached answers for the same text are never asked again. */
export async function createSignalListeningRoundSourceV1(database: Database, run: Pick<SignalListeningRunV1, "id" | "workspace_id" | "plan">) {
  const plan = run.plan as unknown as SignalListeningRoundPlanV1;
  if (plan.planner !== "topics_round_v1" || !uuid.test(plan.round_id) || !Number.isFinite(plan.input_usd_per_mtok) || plan.input_usd_per_mtok <= 0) {
    throw new Error("listening_plan_invalid");
  }
  const scope = (await database.query<{ base_map_id: string; configuration_id: string; policy: SignalListeningCyclePolicyV1; catalog: SignalListeningCatalogTopicV1[]; workspace_id: string;
    previous_round_id: string | null; review: Record<string, unknown> | null; cycle_id: string; lexicon_revision: number; round_no: number }>(
    `SELECT cycle.base_map_id,cycle.configuration_id,cycle.policy,round.catalog,cycle.workspace_id,round.review,cycle.id cycle_id,cycle.lexicon_revision,round.round_no,
       (SELECT earlier.id FROM signal_listening_rounds earlier WHERE earlier.cycle_id=round.cycle_id AND earlier.round_no=round.round_no-1) previous_round_id
     FROM signal_listening_rounds round
     JOIN signal_listening_cycles cycle ON cycle.id=round.cycle_id WHERE round.id=$1 AND round.workspace_id=$2`, [plan.round_id, run.workspace_id])).rows[0];
  if (!scope) throw new Error("listening_plan_unavailable");
  // A topic that was redefined, or that took another one in, is asked of every root its sources held:
  // being close to its centre is not the only reason to ask.
  const heirs = new Map<string, string[]>();
  for (const topic of scope.catalog) for (const source of topic.source_topic_keys) heirs.set(source, [...(heirs.get(source) ?? []), topic.topic_key]);
  const configuration = await readSignalListeningCycleConfigurationV1(database, scope);
  const questions = new Map(validateSignalListeningCatalogV1(scope.catalog).map(topic => [topic.topic_key, topicQuestion(configuration, topic)]));
  const ids = new Map((await database.query<{ topic_key: string; question_id: string }>(
    "SELECT topic_key,question_id::text FROM signal_listening_round_topics WHERE round_id=$1", [plan.round_id])).rows.map(row => [row.topic_key, Number(row.question_id)]));
  const previous = scope.previous_round_id ? (await database.query<{ topic_key: string; question_id: string }>(
    "SELECT topic_key,question_id::text FROM signal_listening_round_topics WHERE round_id=$1", [scope.previous_round_id])).rows : [];
  const changed = changedListeningTopicsV1(ids, new Map(previous.map(row => [row.topic_key, Number(row.question_id)])));
  for (const [source, targets] of heirs) {
    const revised = targets.filter(key => changed.has(key));
    if (revised.length) heirs.set(source, revised);
    else heirs.delete(source);
  }
  // A rewritten topic may retain its key without listing itself as an ancestor.
  for (const { topic_key } of previous) if (changed.has(topic_key))
    heirs.set(topic_key, [...new Set([...(heirs.get(topic_key) ?? []), topic_key])]);
  // Pairs the classifier settles: asked only of the posts both topics held in the previous round.
  const byKey = new Map(scope.catalog.map(topic => [topic.topic_key, topic]));
  const pairs = roundPairs(scope).flatMap(pair => byKey.has(pair.left) && byKey.has(pair.right)
    ? [{ ...pair, question: pairQuestion(configuration, byKey.get(pair.left)!, byKey.get(pair.right)!) }] : []);
  const watched = [...new Set([...heirs.keys(), ...pairs.flatMap(pair => [pair.left, pair.right])])];
  // Orphans of the previous round whose most likely topic reached the line are asked to choose among their likeliest topics.
  const placer = plan.place !== false && scope.policy.placement && scope.previous_round_id ? placementPlanner({ workspace_id: scope.workspace_id, cycle_id: scope.cycle_id,
    previous_round_id: scope.previous_round_id, lexicon_revision: scope.lexicon_revision, policy: scope.policy, catalog: validateSignalListeningCatalogV1(scope.catalog),
    configuration, round_pair_question_ids: roundPairs(scope).map(pair => pair.question_id),
    // The same topics the step that reads the answers leaves out: a post is not asked about a topic that takes none.
    closed: new Set((await closedByPurity(database, { cycle_id: scope.cycle_id, policy: scope.policy, catalog: scope.catalog, configuration }, scope.round_no)).keys()) }) : null;
  let cursor = 0;
  return {
    model: configuration.model, input_usd_per_mtok: plan.input_usd_per_mtok,
    rewind() { cursor = 0; },
    async next(limit: number): Promise<SignalListeningItemV1[]> {
      for (;;) {
        const rows = (await database.query<RoundRow>(`SELECT item.ordinal,item.root_id,item.input_digest,item.text,
            (SELECT array_agg(closest.topic_key ORDER BY closest.distance,closest.topic_key) FROM (
              SELECT topic.topic_key,topic.centroid <=> embedding.embedding distance FROM signal_listening_round_topics topic
              WHERE topic.round_id=$5 AND topic.centroid IS NOT NULL AND embedding.embedding IS NOT NULL ORDER BY 2,1 LIMIT $6) closest) candidates
          FROM signal_mass_labeling_items item
          JOIN signal_mass_labeling_maps map ON map.id=item.map_id AND map.workspace_id=item.workspace_id
          LEFT JOIN signal_workspace_chunk_embeddings embedding ON embedding.workspace_id=item.workspace_id AND embedding.config_digest=map.embedding_config_digest
            AND embedding.chunk_sha256=item.chunk_sha256
          WHERE item.workspace_id=$1 AND item.map_id=$2 AND item.ordinal>$3 ORDER BY item.ordinal LIMIT $4`,
          [run.workspace_id, scope.base_map_id, cursor, limit, plan.round_id, scope.policy.candidates_per_root])).rows;
        if (!rows.length) return [];
        cursor = rows.at(-1)!.ordinal;
        const digests = new Map(rows.map(row => [row.root_id, row.input_digest]));
        const placements = placer ? await placer.plan(database, rows) : new Map<string, PlacementPlan>();
        // A placement question already registered may already be answered for this text: it is never paid twice.
        const placementIds = await questionIdsOf(database, run.workspace_id, [...new Set([...placements.values()].map(plan => plan.question.question_digest))]);
        const answered = new Map<string, Set<number>>();
        for (const answer of (await database.query<{ root_id: string; question_id: string; input_sha: string }>(
          `SELECT root_id,question_id::text,encode(input_sha,'hex') input_sha FROM signal_listening_answers
           WHERE workspace_id=$1 AND root_id=ANY($2::uuid[]) AND question_id=ANY($3::bigint[])`,
          [run.workspace_id, rows.map(row => row.root_id), [...ids.values(), ...pairs.map(pair => pair.question_id), ...placementIds.values()]])).rows) {
          if (`sha256:${answer.input_sha}` !== digests.get(answer.root_id)) continue;
          const set = answered.get(answer.root_id); if (set) set.add(Number(answer.question_id)); else answered.set(answer.root_id, new Set([Number(answer.question_id)]));
        }
        // What each root held in the previous round, among the topics that matter here.
        const held = new Map<string, Set<string>>();
        if (watched.length && scope.previous_round_id) {
          for (const member of (await database.query<{ root_id: string; topic_key: string }>(`SELECT answer.root_id,topic.topic_key FROM signal_listening_round_topics topic
            JOIN signal_listening_answers answer ON answer.question_id=topic.question_id AND answer.workspace_id=$1 AND answer.root_id=ANY($2::uuid[])
            LEFT JOIN signal_listening_answer_overrides decided ON decided.cycle_id=(SELECT scoped.cycle_id FROM signal_listening_rounds scoped WHERE scoped.id=$3) AND decided.question_id=topic.question_id AND decided.root_id=answer.root_id AND decided.input_sha=answer.input_sha
            JOIN signal_mass_labeling_items prior_item ON prior_item.map_id=$6 AND prior_item.root_id=answer.root_id AND prior_item.workspace_id=$1 AND prior_item.input_digest='sha256:'||encode(answer.input_sha,'hex')
            WHERE topic.round_id=$3 AND topic.topic_key=ANY($5::text[]) AND COALESCE(decided.belongs,answer.probability>=$4::real)`,
            [run.workspace_id, rows.map(row => row.root_id), scope.previous_round_id, scope.policy.approval, watched, scope.base_map_id])).rows) {
            const set = held.get(member.root_id); if (set) set.add(member.topic_key); else held.set(member.root_id, new Set([member.topic_key]));
          }
        }
        const items: SignalListeningItemV1[] = [];
        for (const row of rows) {
          const before = held.get(row.root_id), done = answered.get(row.root_id);
          const inherited = [...(before ?? [])].flatMap(source => heirs.get(source) ?? []);
          // A placement is a decision on the answer of the chosen topic, so every topic offered must be answered on its own too.
          const plan = placements.get(row.root_id), placementId = plan ? placementIds.get(plan.question.question_digest) : undefined;
          // An unchanged question can enter this root's top K for the first time.
          const pending = pendingListeningTopicsV1([...(row.candidates ?? []), ...inherited, ...(plan?.options ?? [])], ids, done)
            .filter(key => questions.has(key));
          const choosing = pairs.filter(pair => before?.has(pair.left) && before.has(pair.right) && !done?.has(pair.question_id));
          const placed = plan && (placementId === undefined || !done?.has(placementId)) ? [plan.question] : [];
          if (!pending.length && !choosing.length && !placed.length) continue;
          const asked = [...pending.map(topic_key => questions.get(topic_key)!), ...choosing.map(pair => pair.question), ...placed]
            .map((question, index) => ({ ...question, request_key: `q${index}` }));
          items.push({ root_id: row.root_id, input_digest: row.input_digest, questions: asked,
            request: { model: configuration.model, state: row.text, questions: Object.fromEntries(asked.map(question => [question.request_key, question.wire])) } });
        }
        if (items.length) return items;
      }
    },
  };
}

// ---------- checking the definition of a new topic against the classifier, before the topic is created

/** One definition to ask: the topic it would create, its wording in the language questions are asked in, and the posts to ask. */
export type SignalListeningDefinitionAskV1 = { topic_key: string; wording: { name: string; definition: string }; roots: string[] };
export type SignalListeningDefinitionPlanV1 = { planner: "topics_definition_v1"; round_id: string; pass: 1 | 2; input_usd_per_mtok: number; asks: SignalListeningDefinitionAskV1[] };
/** The question a definition is asked with: the one the topic will be asked with if it is created, so those answers are reused. */
const definitionQuestion = (configuration: SignalListeningConfigurationV1, ask: Pick<SignalListeningDefinitionAskV1, "topic_key" | "wording">) =>
  compileSignalListeningConfigurationV1(configuration).topic(ask.topic_key, ask.wording);
/** What a round keeps of its definition check, under `review.definitions`. Each part is stored before the next begins. */
export type SignalListeningDefinitionStateV1 = { runs?: Record<string, string>; charged?: Record<string, true>;
  /** How many rewrite calls began. Each one charged its reserve before the provider was called. */
  rewrite_attempts?: number;
  /** The paid rewrite, stored and charged before it is used. Absent when no definition failed, or none was rewritten yet.
   * `held_micro_usd` is what stays charged for calls that began and never stored an answer: whether they were billed is
   * unknown, so their reserve is not given back. */
  rewrite?: { model?: string; usage?: unknown; cost_micro_usd: number; output?: unknown; error?: string; topics: string[]; attempt?: number; held_micro_usd?: number };
  /** Written last: the mark that the check is done. */
  result?: Record<string, unknown> };
export const signalListeningDefinitionStateV1 = (round: Pick<SignalListeningRoundV1, "review">): SignalListeningDefinitionStateV1 =>
  ((round.review as { definitions?: SignalListeningDefinitionStateV1 } | null)?.definitions ?? {});
/**
 * Queues one classifier pass of the definition check of a round, once: its id is kept with the round, so a loop that
 * restarts finds it and asks nothing again. The questions are registered here.
 */
export async function requestSignalListeningDefinitionPassV1(database: Database, cycle: SignalListeningCycleV1, round: Pick<SignalListeningRoundV1, "id">,
  pass: 1 | 2, asks: SignalListeningDefinitionAskV1[], cap_micro_usd: number): Promise<{ run_id: string }> {
  return shared.transaction(database, async client => {
    if (!(await client.query("SELECT 1 FROM signal_listening_cycles WHERE id=$1 AND lease_token=$2 FOR UPDATE", [cycle.id, cycle.lease_token])).rows.length) {
      throw new Error("listening_cycle_lease_lost");
    }
    const current = (await client.query<{ run_id: string | null }>("SELECT review#>>ARRAY['definitions','runs',$2::text] run_id FROM signal_listening_rounds WHERE id=$1 AND step='regrouped' FOR UPDATE",
      [round.id, String(pass)])).rows[0];
    if (!current) throw new Error("listening_round_unavailable");
    if (current.run_id) return { run_id: current.run_id };
    const configuration = await readSignalListeningCycleConfigurationV1(client, cycle);
    await ensureSignalListeningQuestionsV1(client, cycle.workspace_id, configuration.model, asks.map(ask => definitionQuestion(configuration, ask)));
    const plan: SignalListeningDefinitionPlanV1 = { planner: "topics_definition_v1", round_id: round.id, pass, input_usd_per_mtok: SIGNAL_LISTENING_DEFAULT_PRICE_V1, asks };
    const run_id = randomUUID();
    await client.query("INSERT INTO signal_listening_runs(id,workspace_id,kind,plan,cap_micro_usd) VALUES($1,$2,'topics_round',$3::jsonb,$4)",
      [run_id, cycle.workspace_id, JSON.stringify(plan), Math.max(1, Math.floor(cap_micro_usd))]);
    await client.query(`UPDATE signal_listening_rounds SET review=jsonb_set(jsonb_set(jsonb_set(COALESCE(review,'{}'::jsonb),'{definitions}',COALESCE(review->'definitions','{}'::jsonb),true),
        '{definitions,runs}',COALESCE(review#>'{definitions,runs}','{}'::jsonb),true),ARRAY['definitions','runs',$2::text],to_jsonb($3::text),true),updated_at=now() WHERE id=$1`,
      [round.id, String(pass), run_id]);
    return { run_id };
  });
}
/** Looks at a pass of the definition check. When it stops, what it spent is charged to the cycle, once; `charged_now`
 * says this call did it, so the caller ends its step and reads what the cycle has left before it spends again. */
export async function settleSignalListeningDefinitionPassV1(database: Database, cycle: Pick<SignalListeningCycleV1, "id" | "lease_token">,
  round: Pick<SignalListeningRoundV1, "id">, pass: 1 | 2, run_id: string): Promise<{ status: SignalListeningRunV1["status"]; error_code:string|null; spent_micro_usd: number; roots_done: number; charged_now?: boolean }> {
  return shared.transaction(database, async client => {
    const run = (await client.query<{ status: SignalListeningRunV1["status"]; error_code:string|null; spent_micro_usd: number; roots_done: number }>(
      "SELECT status,error_code,spent_micro_usd::float8 spent_micro_usd,roots_done FROM signal_listening_runs WHERE id=$1", [run_id])).rows[0];
    if (!run) throw new Error("listening_round_run_unavailable");
    if (run.status === "queued" || run.status === "running") return run;
    if (!(await client.query("SELECT 1 FROM signal_listening_cycles WHERE id=$1 AND lease_token=$2 FOR UPDATE", [cycle.id, cycle.lease_token])).rows.length) {
      throw new Error("listening_cycle_lease_lost");
    }
    const settled = await client.query(`UPDATE signal_listening_rounds SET review=jsonb_set(jsonb_set(review,'{definitions,charged}',COALESCE(review#>'{definitions,charged}','{}'::jsonb),true),
        ARRAY['definitions','charged',$2::text],'true'::jsonb,true),updated_at=now()
      WHERE id=$1 AND step='regrouped' AND NOT COALESCE(review#>'{definitions,charged}','{}'::jsonb) ? $2::text`, [round.id, String(pass)]);
    if (settled.rowCount === 1) await client.query("UPDATE signal_listening_cycles SET spent_micro_usd=spent_micro_usd+$2,updated_at=now() WHERE id=$1",
      [cycle.id, Math.ceil(run.spent_micro_usd)]);
    return { ...run, charged_now: settled.rowCount === 1 };
  });
}
/** Stores the paid rewrite with the round and charges it, once, before anything is built on it. */
/**
 * Marks that a rewrite call is about to be made and charges its reserve, in one small transaction, before the provider is
 * called. A worker that stops between the call and the storing of its answer then finds the attempt and its charge: the
 * next call is made against what is really left, and never more than `max_attempts` are made. Returns the number of this
 * attempt, or null when a rewrite is already stored or no attempt is left.
 */
export async function beginSignalListeningRewriteV1(database: Database, cycle: Pick<SignalListeningCycleV1, "id" | "lease_token">,
  round: Pick<SignalListeningRoundV1, "id">, args: { max_attempts: number; reserve_micro_usd: number }): Promise<number | null> {
  return shared.transaction(database, async client => {
    if (!(await client.query("SELECT 1 FROM signal_listening_cycles WHERE id=$1 AND lease_token=$2 FOR UPDATE", [cycle.id, cycle.lease_token])).rows.length) {
      throw new Error("listening_cycle_lease_lost");
    }
    const attempts = (await client.query<{ attempts: number }>(`UPDATE signal_listening_rounds SET review=jsonb_set(jsonb_set(COALESCE(review,'{}'::jsonb),'{definitions}',
        COALESCE(review->'definitions','{}'::jsonb),true),'{definitions,rewrite_attempts}',to_jsonb(COALESCE((review#>>'{definitions,rewrite_attempts}')::int,0)+1),true),updated_at=now()
      WHERE id=$1 AND cycle_id=$3 AND step='regrouped' AND NOT COALESCE(review->'definitions','{}'::jsonb) ? 'rewrite' AND COALESCE((review#>>'{definitions,rewrite_attempts}')::int,0)<$2::int
      RETURNING (review#>>'{definitions,rewrite_attempts}')::int attempts`, [round.id, args.max_attempts, cycle.id])).rows[0]?.attempts;
    if (attempts === undefined) return null;
    await client.query("UPDATE signal_listening_cycles SET spent_micro_usd=spent_micro_usd+$2,updated_at=now() WHERE id=$1", [cycle.id, Math.ceil(args.reserve_micro_usd)]);
    return attempts;
  });
}
/** Stores the rewrite and settles its charge from the reserve taken when its call began to its cost, in one small
 * transaction, before it is used. A rewrite that was never called (no room for it, no attempt left) reserved nothing. */
export async function recordSignalListeningRewriteV1(database: Database, cycle: Pick<SignalListeningCycleV1, "id" | "lease_token">,
  round: Pick<SignalListeningRoundV1, "id">, rewrite: NonNullable<SignalListeningDefinitionStateV1["rewrite"]>, reserved_micro_usd = 0) {
  await shared.transaction(database, async client => {
    if (!(await client.query("SELECT 1 FROM signal_listening_cycles WHERE id=$1 AND lease_token=$2 FOR UPDATE", [cycle.id, cycle.lease_token])).rows.length) {
      throw new Error("listening_cycle_lease_lost");
    }
    const stored = await client.query(`UPDATE signal_listening_rounds SET review=jsonb_set(jsonb_set(COALESCE(review,'{}'::jsonb),'{definitions}',COALESCE(review->'definitions','{}'::jsonb),true),
        '{definitions,rewrite}',$2::jsonb,true),updated_at=now() WHERE id=$1 AND cycle_id=$3 AND step='regrouped' AND review#>'{definitions,rewrite}' IS NULL`, [round.id, JSON.stringify(rewrite), cycle.id]);
    if (stored.rowCount === 1) await settleCycleCall(client, cycle.id, rewrite.cost_micro_usd, reserved_micro_usd,
      {model:rewrite.model, unknown:!!rewrite.error && !rewrite.usage}, `rewrite:${round.id}`);
  });
}
/**
 * The posts of every orphan group a definition check found undescribable over this corpus: in the earlier rounds of this
 * loop and in every other loop of the workspace on the same map and with the same configuration. One list per group. A
 * round keeps who was in a group that was set aside, so the posts are read from there.
 *
 * A loop on another map is another corpus, and is not read. Nor is a loop with another configuration: the configuration
 * is how the classifier is asked (its model, the text it reads of each post and whatever context goes with it), so a
 * definition that failed under one was not tested under another. Whatever changes how a post is asked about must be a
 * new configuration, never a setting beside it: that is what opens these groups again.
 */
export async function readSignalListeningTestedGroupsV1(database: Database, cycle: Pick<SignalListeningCycleV1, "workspace_id" | "base_map_id" | "configuration_id">,
  round: Pick<SignalListeningRoundV1, "id">): Promise<string[][]> {
  return (await database.query<{ members: string[] }>(`SELECT listed->'members' members
    FROM signal_listening_cycles cycle JOIN signal_listening_rounds round ON round.cycle_id=cycle.id
    CROSS JOIN LATERAL jsonb_array_elements(COALESCE(round.review#>'{dispositions,groups}','[]'::jsonb)) decided
    CROSS JOIN LATERAL jsonb_array_elements(COALESCE(round.orphan_groups,'[]'::jsonb)) listed
    WHERE cycle.workspace_id=$1 AND ${SIGNAL_LISTENING_CYCLE_OF_FAMILY_SQL_V1} AND cycle.configuration_id=$4 AND round.id<>$3 AND decided->>'reason'='undescribable' AND decided->>'applied'='false'
      AND listed->>'group_key'=decided->>'group_key' AND jsonb_typeof(listed->'members')='array'
    ORDER BY cycle.created_at,round.round_no,listed->>'group_key'`, [cycle.workspace_id, cycle.base_map_id, round.id, cycle.configuration_id])).rows.map(row => row.members);
}
/** Replaces the orphan groups of a round under review with a shorter copy: who was in each group is only kept where the
 * receipt of the round needs it. */
export async function trimSignalListeningOrphanGroupsV1(database: Database, cycle: Pick<SignalListeningCycleV1, "id" | "lease_token">,
  round: Pick<SignalListeningRoundV1, "id">, groups: SignalListeningStoredOrphanGroupV1[]) {
  await shared.transaction(database, async client => {
    if (!(await client.query("SELECT 1 FROM signal_listening_cycles WHERE id=$1 AND lease_token=$2 FOR UPDATE", [cycle.id, cycle.lease_token])).rows.length) {
      throw new Error("listening_cycle_lease_lost");
    }
    await client.query("UPDATE signal_listening_rounds SET orphan_groups=$2::jsonb,updated_at=now() WHERE id=$1 AND step='regrouped'", [round.id, JSON.stringify(groups)]);
  });
}
/** Stores what the definition check decided with the round: the mark that the check is done. */
export async function recordSignalListeningDefinitionResultV1(database: Database, cycle: Pick<SignalListeningCycleV1, "id" | "lease_token">,
  round: Pick<SignalListeningRoundV1, "id">, result: Record<string, unknown>) {
  await shared.transaction(database, async client => {
    if (!(await client.query("SELECT 1 FROM signal_listening_cycles WHERE id=$1 AND lease_token=$2 FOR UPDATE", [cycle.id, cycle.lease_token])).rows.length) {
      throw new Error("listening_cycle_lease_lost");
    }
    await client.query(`UPDATE signal_listening_rounds SET review=jsonb_set(jsonb_set(COALESCE(review,'{}'::jsonb),'{definitions}',COALESCE(review->'definitions','{}'::jsonb),true),
        '{definitions,result}',$2::jsonb,true),updated_at=now() WHERE id=$1 AND step='regrouped'`, [round.id, JSON.stringify(result)]);
  });
}
export type SignalListeningDefinitionAnswersV1 = { asked: number; approved: number; accepted: Array<{ text: string; probability: number }>;
  rejected: Array<{ text: string; probability: number }> };
/**
 * How the classifier answered each definition over its posts: how many were answered on the text as it is, how many
 * reached the approval line, and a few of each side with their probability, most telling first (the surest accepted,
 * the closest rejected). Read only.
 */
export async function readSignalListeningDefinitionAnswersV1(database: Database, cycle: SignalListeningCycleV1, asks: SignalListeningDefinitionAskV1[], shown: number):
  Promise<Map<string, SignalListeningDefinitionAnswersV1>> {
  const found = new Map<string, SignalListeningDefinitionAnswersV1>();
  if (!asks.length) return found;
  const configuration = await readSignalListeningCycleConfigurationV1(database, cycle);
  const digests = asks.map(ask => definitionQuestion(configuration, ask).question_digest), ids = await questionIdsOf(database, cycle.workspace_id, digests);
  for (const [index, ask] of asks.entries()) {
    const question_id = ids.get(digests[index]!);
    if (question_id === undefined || !ask.roots.length) { found.set(ask.topic_key, { asked: 0, approved: 0, accepted: [], rejected: [] }); continue; }
    const rows = (await database.query<{ probability: number; text: string }>(`SELECT answer.probability::float8 probability,left(item.text,$5::int) text
      FROM signal_listening_answers answer
      JOIN signal_mass_labeling_items item ON item.workspace_id=$1 AND item.map_id=$2 AND item.root_id=answer.root_id AND answer.input_sha=decode(substr(item.input_digest,8),'hex')
      WHERE answer.workspace_id=$1 AND answer.question_id=$3 AND answer.root_id=ANY($4::uuid[]) AND answer.probability IS NOT NULL ORDER BY answer.probability DESC,answer.root_id`,
      [cycle.workspace_id, cycle.base_map_id, question_id, ask.roots, cycle.policy.purity?.text_chars ?? cycle.policy.excerpt_chars])).rows;
    const accepted = rows.filter(row => row.probability >= cycle.policy.approval), rejected = rows.filter(row => row.probability < cycle.policy.approval);
    found.set(ask.topic_key, { asked: rows.length, approved: accepted.length, accepted: accepted.slice(0, shown).map(row => ({ text: row.text, probability: row.probability })),
      rejected: rejected.slice(0, shown).map(row => ({ text: row.text, probability: row.probability })) });
  }
  return found;
}
/**
 * A sample of the members each topic confirmed in a round, for checking a redefinition: posts whose membership stands
 * (by their own answer or a decision of the loop), in the same order the review's accepted examples are taken from, and
 * starting after them, so no post of the sample is one the review read. Read only.
 */
export async function readSignalListeningMemberSamplesV1(database: Database, cycle: SignalListeningCycleV1, round: Pick<SignalListeningRoundV1, "id">,
  topic_keys: string[], take: number): Promise<Map<string, { members: number; roots: string[] }>> {
  const samples = new Map<string, { members: number; roots: string[] }>();
  if (!topic_keys.length) return samples;
  const client = await database.connect();
  try {
    await client.query("BEGIN"); await client.query("SET TRANSACTION READ ONLY");
    await client.query(SIGNAL_LISTENING_VALID_JOIN_SETTING_V1);
    const rows = (await client.query<{ topic_key: string; members: number; root_id: string | null }>(`WITH ${VALID}, ranked AS (
        SELECT valid.topic_key,valid.root_id,count(*) OVER (PARTITION BY valid.topic_key)::int members,
          row_number() OVER (PARTITION BY valid.topic_key ORDER BY md5(valid.root_id::text||valid.topic_key)) position
        FROM valid WHERE valid.ok AND valid.topic_key=ANY($5::text[]))
      SELECT topic_key,members,root_id::text root_id FROM ranked WHERE position>$6::int AND position<=$6::int+$7::int ORDER BY 1,position`,
      [cycle.workspace_id, cycle.base_map_id, round.id, cycle.policy.approval, topic_keys, cycle.policy.examples_per_stratum, take])).rows;
    await client.query("COMMIT");
    for (const row of rows) {
      const entry = samples.get(row.topic_key) ?? samples.set(row.topic_key, { members: row.members, roots: [] }).get(row.topic_key)!;
      if (row.root_id) entry.roots.push(row.root_id);
    }
    return samples;
  } catch (error) { await client.query("ROLLBACK").catch(() => undefined); throw error; }
  finally { client.release(); }
}
/**
 * How the classifier answered a redefinition over the sample of the topic's members: how many it was asked about on
 * the text as it is, how many it still accepts, and of those it loses, how many hold another topic of the round by the
 * answers already stored. Read only.
 */
export async function readSignalListeningRedefinitionAnswersV1(database: Database, cycle: SignalListeningCycleV1, round: Pick<SignalListeningRoundV1, "id">,
  asks: SignalListeningDefinitionAskV1[]): Promise<Map<string, { asked: number; approved: number; lost_with_another_topic: number }>> {
  const found = new Map<string, { asked: number; approved: number; lost_with_another_topic: number }>();
  if (!asks.length) return found;
  const configuration = await readSignalListeningCycleConfigurationV1(database, cycle);
  const digests = asks.map(ask => definitionQuestion(configuration, ask).question_digest), ids = await questionIdsOf(database, cycle.workspace_id, digests);
  const client = await database.connect();
  try {
    await client.query("BEGIN"); await client.query("SET TRANSACTION READ ONLY");
    await client.query(SIGNAL_LISTENING_VALID_JOIN_SETTING_V1);
    for (const [index, ask] of asks.entries()) {
      const question_id = ids.get(digests[index]!);
      if (question_id === undefined || !ask.roots.length) continue;
      const row = (await client.query<{ asked: number; approved: number; lost_with_another_topic: number }>(`WITH ${VALID}, asked AS MATERIALIZED (
          SELECT answer.root_id,answer.probability>=$4::real kept FROM signal_listening_answers answer
          JOIN signal_mass_labeling_items item ON item.workspace_id=$1 AND item.map_id=$2 AND item.root_id=answer.root_id AND answer.input_sha=decode(substr(item.input_digest,8),'hex')
          WHERE answer.workspace_id=$1 AND answer.question_id=$5 AND answer.root_id=ANY($6::uuid[]) AND answer.probability IS NOT NULL)
        SELECT count(*)::int asked,(count(*) FILTER (WHERE kept))::int approved,
          (count(*) FILTER (WHERE NOT kept AND EXISTS(SELECT 1 FROM valid WHERE valid.root_id=asked.root_id AND valid.ok AND valid.topic_key<>$7)))::int lost_with_another_topic FROM asked`,
        [cycle.workspace_id, cycle.base_map_id, round.id, cycle.policy.approval, question_id, ask.roots, ask.topic_key])).rows[0];
      if (row) found.set(ask.topic_key, { asked: row.asked, approved: row.approved, lost_with_another_topic: row.lost_with_another_topic });
    }
    await client.query("COMMIT");
    return found;
  } catch (error) { await client.query("ROLLBACK").catch(() => undefined); throw error; }
  finally { client.release(); }
}
/** Source of a `topics_definition_v1` run: each post of a sample is asked the definitions it is a sample of. Cached answers on the same text are never asked again. */
export async function createSignalListeningDefinitionSourceV1(database: Database, run: Pick<SignalListeningRunV1, "id" | "workspace_id" | "plan">) {
  const plan = run.plan as unknown as SignalListeningDefinitionPlanV1;
  if (plan.planner !== "topics_definition_v1" || !uuid.test(plan.round_id) || !Number.isFinite(plan.input_usd_per_mtok) || plan.input_usd_per_mtok <= 0 || !Array.isArray(plan.asks)) {
    throw new Error("listening_plan_invalid");
  }
  const scope = (await database.query<{ base_map_id: string; configuration_id: string; workspace_id: string }>(
    `SELECT cycle.base_map_id,cycle.configuration_id,cycle.workspace_id FROM signal_listening_rounds round JOIN signal_listening_cycles cycle ON cycle.id=round.cycle_id
     WHERE round.id=$1 AND round.workspace_id=$2`, [plan.round_id, run.workspace_id])).rows[0];
  if (!scope) throw new Error("listening_plan_unavailable");
  const configuration = await readSignalListeningCycleConfigurationV1(database, scope);
  const questions = plan.asks.map(ask => definitionQuestion(configuration, ask));
  const ids = await questionIdsOf(database, run.workspace_id, questions.map(question => question.question_digest));
  // Which definitions each post is a sample of, and every post once, in a stable order.
  const wanted = new Map<string, number[]>();
  plan.asks.forEach((ask, index) => { for (const root of ask.roots) { const list = wanted.get(root); if (list) list.push(index); else wanted.set(root, [index]); } });
  const roots = [...wanted.keys()].sort();
  let cursor = 0;
  return {
    model: configuration.model, input_usd_per_mtok: plan.input_usd_per_mtok,
    rewind() { cursor = 0; },
    async next(limit: number): Promise<SignalListeningItemV1[]> {
      for (;;) {
        const page = roots.slice(cursor, cursor + limit);
        if (!page.length) return [];
        cursor += page.length;
        const rows = (await database.query<{ root_id: string; input_digest: string; text: string }>(`SELECT root_id::text root_id,input_digest,text FROM signal_mass_labeling_items
          WHERE workspace_id=$1 AND map_id=$2 AND root_id=ANY($3::uuid[]) ORDER BY root_id`, [run.workspace_id, scope.base_map_id, page])).rows;
        const digests = new Map(rows.map(row => [row.root_id, row.input_digest])), answered = new Map<string, Set<number>>();
        if (ids.size) for (const answer of (await database.query<{ root_id: string; question_id: string; input_sha: string }>(
          `SELECT root_id::text root_id,question_id::text,encode(input_sha,'hex') input_sha FROM signal_listening_answers
           WHERE workspace_id=$1 AND root_id=ANY($2::uuid[]) AND question_id=ANY($3::bigint[])`, [run.workspace_id, page, [...ids.values()]])).rows) {
          if (`sha256:${answer.input_sha}` !== digests.get(answer.root_id)) continue;
          const set = answered.get(answer.root_id); if (set) set.add(Number(answer.question_id)); else answered.set(answer.root_id, new Set([Number(answer.question_id)]));
        }
        const items: SignalListeningItemV1[] = [];
        for (const row of rows) {
          const done = answered.get(row.root_id);
          const asked = (wanted.get(row.root_id) ?? []).map(index => questions[index]!).filter(question => !done?.has(ids.get(question.question_digest) ?? -1))
            .map((question, index) => ({ ...question, request_key: `q${index}` }));
          if (!asked.length) continue;
          items.push({ root_id: row.root_id, input_digest: row.input_digest, questions: asked,
            request: { model: configuration.model, state: row.text, questions: Object.fromEntries(asked.map(question => [question.request_key, question.wire])) } });
        }
        if (items.length) return items;
      }
    },
  };
}

/** Shared with the reader of the reviewed map. */
export const signalListeningCycleInternalsV1 = { VALID };
