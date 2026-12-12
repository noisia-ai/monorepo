import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { compileSignalPositionListeningV1, signalStudyAskedTextV1, SIGNAL_POSITION_DIRECTION_V1, validateSignalListeningConfigurationV1,
  type SignalListeningConfigurationV1, type SignalListeningItemV1 } from "@noisia/query-engine";
import { SignalLabelingError } from "./signal-labeling-runs";
import { signalListeningInternalsV1 as shared } from "./signal-listening-configuration";
import { ensureSignalListeningQuestionsV1, SIGNAL_LISTENING_DEFAULT_PRICE_V1, type SignalListeningRunV1 } from "./signal-listening";
import { readSignalCategoryScopeV1 } from "./signal-category-focus";
import { SIGNAL_STUDY_PARENT_TEXT_SQL_V1 } from "./signal-study";
import { readSignalStudyStanceV1 } from "./signal-study-stance";

/**
 * Support and opposition, asked of every mention that names the category of a brand whose subject is a matter of public
 * debate. It is the pass the screens read where a brand of consumers reads the mass classifier's trigger and barrier.
 *
 * The two answers live as answers of the classifier, like any other question. A comment is asked with the publication
 * it replies to in front, exactly as a study asks it, and the answer is tied to the same reading of the mention: so a
 * mention has one answer, the screens and a study of the brand's category cannot disagree about it, and what one of
 * them asked the other does not ask again. The population is that of the brand's last finished loop, as for the label
 * of the category.
 */
type Database = Pick<Pool, "connect" | "query">;
type Queryable = Pick<PoolClient, "query">;
type Access = { database: Database; workspace_id: string; actor_user_id: string };
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu;
function fail(code: string, status = 409): never { throw new SignalLabelingError(code, status); }

export type SignalPositionDirectionPlanV1 = { planner: "position_direction_v1"; configuration_id: string; map_id: string; lexicon_revision: number; input_usd_per_mtok: number;
  /** The wording the pass asks with. Another wording is another contract, and its answers are not these. */
  contract_version: typeof SIGNAL_POSITION_DIRECTION_V1.contract_version;
  /** Only these mentions, for a pilot. Absent: every mention of the category. */
  roots?: string[] };

async function configurationOf(client: Queryable, workspace_id: string, configuration_id: string): Promise<SignalListeningConfigurationV1> {
  const stored = (await client.query<{ configuration: SignalListeningConfigurationV1 }>(
    "SELECT configuration FROM signal_listening_configurations WHERE id=$1 AND workspace_id=$2", [configuration_id, workspace_id])).rows[0];
  if (!stored) throw new Error("position_direction_unavailable");
  return validateSignalListeningConfigurationV1(stored.configuration);
}

/**
 * Queues the pass. Only a brand marked as a matter of position is asked: for a brand of consumers the screens read
 * another answer, and this one would be paid for and read by nobody. Only what has no answer for what it reads now is
 * asked. The cap is fixed here and never grows. The same request sent twice is the same run.
 */
export async function requestSignalPositionDirectionV1(args: Access & { cap_micro_usd: number; idempotency_key: string; roots?: string[] }) {
  if (!Number.isSafeInteger(args.cap_micro_usd) || args.cap_micro_usd < 10_000 || args.cap_micro_usd > 200_000_000) fail("position_direction_cap_invalid", 422);
  if (typeof args.idempotency_key !== "string" || args.idempotency_key.length < 8 || args.idempotency_key.length > 200) fail("position_direction_request_invalid", 422);
  if (args.roots !== undefined && (!Array.isArray(args.roots) || !args.roots.length || args.roots.length > 5_000 || args.roots.some(root => !uuid.test(root)))) {
    fail("position_direction_request_invalid", 422);
  }
  return shared.transaction(args.database, async client => {
    await shared.lock(client, args.workspace_id);
    await shared.authorize(client, args, "process");
    const replay = (await client.query<{ id: string }>(`SELECT id FROM signal_listening_runs WHERE workspace_id=$1 AND kind='listening'
      AND plan->>'planner'='position_direction_v1' AND receipt->>'idempotency_key'=$2`, [args.workspace_id, args.idempotency_key])).rows[0];
    if (replay) return { run_id: replay.id, replayed: true };
    if ((await readSignalStudyStanceV1(client, args.workspace_id)).stance_kind !== "position") fail("position_direction_brand_is_not_of_position");
    const scope = await readSignalCategoryScopeV1(client, args.workspace_id);
    if (!scope) fail("position_direction_map_required");
    if ((await client.query("SELECT 1 FROM signal_listening_runs WHERE workspace_id=$1 AND status IN('queued','running') LIMIT 1", [args.workspace_id])).rows.length) {
      fail("listening_run_active");
    }
    const plan: SignalPositionDirectionPlanV1 = { planner: "position_direction_v1", configuration_id: scope.configuration_id, map_id: scope.map_id, lexicon_revision: scope.lexicon_revision,
      input_usd_per_mtok: SIGNAL_LISTENING_DEFAULT_PRICE_V1, contract_version: SIGNAL_POSITION_DIRECTION_V1.contract_version, ...(args.roots ? { roots: [...new Set(args.roots)].sort() } : {}) };
    const id = (await client.query<{ id: string }>(`INSERT INTO signal_listening_runs(id,workspace_id,kind,plan,cap_micro_usd,requested_by_user_id,receipt)
      VALUES($1,$2,'listening',$3::jsonb,$4,$5,jsonb_build_object('idempotency_key',$6::text)) RETURNING id`,
      [randomUUID(), args.workspace_id, JSON.stringify(plan), args.cap_micro_usd, args.actor_user_id, args.idempotency_key])).rows[0]!.id;
    return { run_id: id, replayed: false };
  });
}

function planOf(value: unknown): SignalPositionDirectionPlanV1 {
  const plan = value as SignalPositionDirectionPlanV1 | null;
  if (!plan || plan.planner !== "position_direction_v1" || !uuid.test(plan.configuration_id) || !uuid.test(plan.map_id) || !Number.isSafeInteger(plan.lexicon_revision)
    || !Number.isFinite(plan.input_usd_per_mtok) || plan.input_usd_per_mtok <= 0 || plan.contract_version !== SIGNAL_POSITION_DIRECTION_V1.contract_version
    || (plan.roots !== undefined && (!Array.isArray(plan.roots) || plan.roots.some(root => !uuid.test(root))))) throw new Error("listening_plan_invalid");
  return plan;
}

/**
 * The mentions that name the category, page by page over the map, each with the questions it still lacks an answer to
 * for what it reads now: both, one of them when a study already asked the other, or none.
 */
export async function createSignalPositionDirectionSourceV1(database: Database, run: Pick<SignalListeningRunV1, "id" | "workspace_id" | "plan">) {
  const plan = planOf(run.plan);
  const configuration = await configurationOf(database, run.workspace_id, plan.configuration_id);
  const asked = compileSignalPositionListeningV1(configuration.model, configuration.category), both = [asked.support, asked.opposition];
  const ids = await ensureSignalListeningQuestionsV1(database, run.workspace_id, configuration.model, both);
  let cursor = 0;
  return {
    model: configuration.model, input_usd_per_mtok: plan.input_usd_per_mtok,
    rewind() { cursor = 0; },
    async next(limit: number): Promise<SignalListeningItemV1[]> {
      for (;;) {
        const rows = (await database.query<{ ordinal: number; root_id: string; input_digest: string; text: string; parent: string | null }>(
          `SELECT item.ordinal,item.root_id::text root_id,item.input_digest,item.text,${SIGNAL_STUDY_PARENT_TEXT_SQL_V1} parent
          FROM signal_mass_labeling_items item
          JOIN signal_mass_labeling_category_matches lexical ON lexical.workspace_id=item.workspace_id AND lexical.policy_revision=$5::int AND lexical.root_id=item.root_id AND lexical.matched
          LEFT JOIN mentions mention ON mention.id=item.root_id AND mention.workspace_id=item.workspace_id
          WHERE item.workspace_id=$1 AND item.map_id=$2 AND item.ordinal>$3 AND ($6::uuid[] IS NULL OR item.root_id=ANY($6::uuid[])) ORDER BY item.ordinal LIMIT $4`,
          [run.workspace_id, plan.map_id, cursor, limit, plan.lexicon_revision, plan.roots ?? null])).rows;
        if (!rows.length) return [];
        cursor = rows.at(-1)!.ordinal;
        const digests = new Map(rows.map(row => [row.root_id, row.input_digest])), answered = new Map<string, Set<number>>();
        for (const answer of (await database.query<{ root_id: string; question_id: string; input_sha: string }>(
          `SELECT root_id::text root_id,question_id::text,encode(input_sha,'hex') input_sha FROM signal_listening_answers
           WHERE workspace_id=$1 AND root_id=ANY($2::uuid[]) AND question_id=ANY($3::bigint[])`, [run.workspace_id, rows.map(row => row.root_id), [...ids.values()]])).rows) {
          // An answer counts only for exactly what the mention reads now.
          if (`sha256:${answer.input_sha}` !== digests.get(answer.root_id)) continue;
          const set = answered.get(answer.root_id); if (set) set.add(Number(answer.question_id)); else answered.set(answer.root_id, new Set([Number(answer.question_id)]));
        }
        const items: SignalListeningItemV1[] = [], seen = new Set<string>();
        for (const row of rows) {
          if (seen.has(row.root_id)) continue;
          seen.add(row.root_id);
          const done = answered.get(row.root_id), pending = both.filter(question => !done?.has(ids.get(question.question_digest)!));
          if (!pending.length) continue;
          const questions = pending.map((question, index) => ({ ...question, request_key: `q${index}` }));
          items.push({ root_id: row.root_id, input_digest: row.input_digest, questions,
            request: { model: configuration.model, state: signalStudyAskedTextV1(row.text, row.parent), questions: Object.fromEntries(questions.map(question => [question.request_key, question.wire])) } });
        }
        if (items.length) return items;
      }
    },
  };
}
