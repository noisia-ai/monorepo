import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import {
  readSignalCategoryFocusV1, signalCategoryFocusLeavesSqlV1, signalCategoryFocusQuestionV1, signalCategoryFocusStateV1, signalCategoryUniverseV1, SIGNAL_CATEGORY_FOCUS_RULE_V1, SIGNAL_CATEGORY_FOCUS_EXCLUSION_V1, type SignalCategoryFocusExclusionV1,
  validateSignalListeningConfigurationV1, type SignalCategoryFocusLabelV1, type SignalCategoryFocusRuleV1, type SignalCategoryUniverseV1,
  type SignalListeningConfigurationV1, type SignalListeningItemV1,
} from "@noisia/query-engine";
import { signalListeningInternalsV1 as shared } from "./signal-listening-configuration";
import { ensureSignalListeningQuestionsV1, SIGNAL_LISTENING_DEFAULT_PRICE_V1, type SignalListeningRunV1 } from "./signal-listening";

/**
 * The label «about the category / mentions it in passing», asked once of every mention the lexicon put in the category.
 *
 * It lives as an answer of the classifier, like any other question: one row for a mention, tied to what was read of it.
 * Nothing is removed for it and no topic loses a mention: the label is data of the mention, read by whoever counts.
 * The population is that of the brand's last finished loop (its map, its configuration and its lexicon), so the count of
 * mentions without a topic and this label are made on the same mentions.
 */
type Database = Pick<Pool, "connect" | "query">;
type Queryable = Pick<PoolClient, "query">;
type Access = { database: Database; workspace_id: string; actor_user_id: string };
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu;
function fail(code: string, status = 409): never { throw Object.assign(new Error(code), { status }); }

export type SignalCategoryFocusPlanV1 = { planner: "category_focus_v1"; configuration_id: string; map_id: string; lexicon_revision: number; input_usd_per_mtok: number;
  rule: SignalCategoryFocusRuleV1;
  /** Only these mentions, for a pilot. Absent: every mention of the category. */
  roots?: string[] };
export type SignalCategoryScopeV1 = { workspace_id: string; map_id: string; configuration_id: string; lexicon_revision: number };

/** The population the brand's last finished loop counted on. Null before any loop finished. */
export async function readSignalCategoryScopeV1(client: Queryable, workspace_id: string): Promise<SignalCategoryScopeV1 | null> {
  const row = (await client.query<{ base_map_id: string; configuration_id: string; lexicon_revision: number }>(`SELECT base_map_id,configuration_id,lexicon_revision
    FROM signal_listening_cycles WHERE workspace_id=$1 AND status='completed' ORDER BY completed_at DESC LIMIT 1`, [workspace_id])).rows[0];
  return row ? { workspace_id, map_id: row.base_map_id, configuration_id: row.configuration_id, lexicon_revision: row.lexicon_revision } : null;
}
async function configurationOf(client: Queryable, scope: Pick<SignalCategoryScopeV1, "workspace_id" | "configuration_id">): Promise<SignalListeningConfigurationV1> {
  const stored = (await client.query<{ configuration: SignalListeningConfigurationV1 }>(
    "SELECT configuration FROM signal_listening_configurations WHERE id=$1 AND workspace_id=$2", [scope.configuration_id, scope.workspace_id])).rows[0];
  if (!stored) throw new Error("category_focus_unavailable");
  return validateSignalListeningConfigurationV1(stored.configuration);
}

/**
 * Queues the pass that labels the mentions of the category. Only what has no answer for what it reads now is asked.
 * The cap is fixed here and never grows. The same request sent twice is the same run.
 */
export async function requestSignalCategoryFocusV1(args: Access & { cap_micro_usd: number; idempotency_key: string; roots?: string[] }) {
  if (!Number.isSafeInteger(args.cap_micro_usd) || args.cap_micro_usd < 10_000 || args.cap_micro_usd > 200_000_000) fail("category_focus_cap_invalid", 422);
  if (typeof args.idempotency_key !== "string" || args.idempotency_key.length < 8 || args.idempotency_key.length > 200) fail("category_focus_request_invalid", 422);
  if (args.roots !== undefined && (!Array.isArray(args.roots) || !args.roots.length || args.roots.length > 5_000 || args.roots.some(root => !uuid.test(root)))) {
    fail("category_focus_request_invalid", 422);
  }
  return shared.transaction(args.database, async client => {
    await shared.lock(client, args.workspace_id);
    await shared.authorize(client, args, "process");
    const replay = (await client.query<{ id: string }>(`SELECT id FROM signal_listening_runs WHERE workspace_id=$1 AND kind='listening'
      AND plan->>'planner'='category_focus_v1' AND receipt->>'idempotency_key'=$2`, [args.workspace_id, args.idempotency_key])).rows[0];
    if (replay) return { run_id: replay.id, replayed: true };
    const scope = await readSignalCategoryScopeV1(client, args.workspace_id);
    if (!scope) fail("category_focus_map_required");
    if ((await client.query("SELECT 1 FROM signal_listening_runs WHERE workspace_id=$1 AND status IN('queued','running') LIMIT 1", [args.workspace_id])).rows.length) {
      fail("listening_run_active");
    }
    const plan: SignalCategoryFocusPlanV1 = { planner: "category_focus_v1", configuration_id: scope.configuration_id, map_id: scope.map_id, lexicon_revision: scope.lexicon_revision,
      input_usd_per_mtok: SIGNAL_LISTENING_DEFAULT_PRICE_V1, rule: SIGNAL_CATEGORY_FOCUS_RULE_V1, ...(args.roots ? { roots: [...new Set(args.roots)].sort() } : {}) };
    const id = (await client.query<{ id: string }>(`INSERT INTO signal_listening_runs(id,workspace_id,kind,plan,cap_micro_usd,requested_by_user_id,receipt)
      VALUES($1,$2,'listening',$3::jsonb,$4,$5,jsonb_build_object('idempotency_key',$6::text)) RETURNING id`,
      [randomUUID(), args.workspace_id, JSON.stringify(plan), args.cap_micro_usd, args.actor_user_id, args.idempotency_key])).rows[0]!.id;
    return { run_id: id, replayed: false };
  });
}

function planOf(value: unknown): SignalCategoryFocusPlanV1 {
  const plan = value as SignalCategoryFocusPlanV1 | null;
  if (!plan || plan.planner !== "category_focus_v1" || !uuid.test(plan.configuration_id) || !uuid.test(plan.map_id) || !Number.isSafeInteger(plan.lexicon_revision)
    || !Number.isFinite(plan.input_usd_per_mtok) || plan.input_usd_per_mtok <= 0 || plan.rule?.contract_version !== "signal-category-focus-rule-v1"
    || (plan.roots !== undefined && (!Array.isArray(plan.roots) || plan.roots.some(root => !uuid.test(root))))) throw new Error("listening_plan_invalid");
  return plan;
}

/**
 * The mentions of the category, page by page over the map, each with what the classifier reads of it for this question.
 * The whole text of the mention is read here, not the fragment the topic questions read: a long article names the
 * category well after that fragment ends. A mention already answered for exactly what it would be shown is skipped.
 */
export async function createSignalCategoryFocusSourceV1(database: Database, run: Pick<SignalListeningRunV1, "id" | "workspace_id" | "plan">) {
  const plan = planOf(run.plan);
  const configuration = await configurationOf(database, { workspace_id: run.workspace_id, configuration_id: plan.configuration_id });
  const question = signalCategoryFocusQuestionV1(configuration.model, configuration.category);
  const id = (await ensureSignalListeningQuestionsV1(database, run.workspace_id, configuration.model, [question])).get(question.question_digest)!;
  let cursor = 0;
  return {
    model: configuration.model, input_usd_per_mtok: plan.input_usd_per_mtok,
    rewind() { cursor = 0; },
    async next(limit: number): Promise<SignalListeningItemV1[]> {
      for (;;) {
        const rows = (await database.query<{ ordinal: number; root_id: string; text: string }>(`SELECT item.ordinal,item.root_id::text root_id,
            COALESCE(NULLIF(mention.text_clean,''),NULLIF(mention.text_raw,''),item.text) text
          FROM signal_mass_labeling_items item
          JOIN signal_mass_labeling_category_matches lexical ON lexical.workspace_id=item.workspace_id AND lexical.policy_revision=$5::int AND lexical.root_id=item.root_id AND lexical.matched
          LEFT JOIN mentions mention ON mention.id=item.root_id AND mention.workspace_id=item.workspace_id
          WHERE item.workspace_id=$1 AND item.map_id=$2 AND item.ordinal>$3 AND ($6::uuid[] IS NULL OR item.root_id=ANY($6::uuid[])) ORDER BY item.ordinal LIMIT $4`,
          [run.workspace_id, plan.map_id, cursor, limit, plan.lexicon_revision, plan.roots ?? null])).rows;
        if (!rows.length) return [];
        cursor = rows.at(-1)!.ordinal;
        const answered = new Map((await database.query<{ root_id: string; input_sha: string }>(`SELECT root_id::text root_id,encode(input_sha,'hex') input_sha
          FROM signal_listening_answers WHERE workspace_id=$1 AND question_id=$2 AND root_id=ANY($3::uuid[])`, [run.workspace_id, id, rows.map(row => row.root_id)])).rows
          .map(row => [row.root_id, `sha256:${row.input_sha}`]));
        const items: SignalListeningItemV1[] = [], seen = new Set<string>();
        for (const row of rows) {
          if (seen.has(row.root_id)) continue;
          seen.add(row.root_id);
          const read = signalCategoryFocusStateV1({ text: row.text, lexicon_terms: configuration.lexicon_terms, rule: plan.rule });
          // An answer counts only for exactly what was read: another lexicon or another rule shows another fragment.
          if (answered.get(row.root_id) === read.input_digest) continue;
          items.push({ root_id: row.root_id, input_digest: read.input_digest, questions: [{ ...question, request_key: "q0" }],
            request: { model: configuration.model, state: read.state, questions: { q0: question.wire } } });
        }
        if (items.length) return items;
      }
    },
  };
}

/**
 * How many mentions of the category carry each label, and the universe a count has. A mention leaves it only when its
 * kind of text (its content type) has a line in `exclusion` and the classifier labelled it as not about the category
 * with at least that probability. With no line for any kind, which is how it starts, nothing leaves and the universe is
 * the whole category; the labels are counted all the same, as mentions that stayed.
 *
 * The probability read is `chosen_probability`: the one the classifier gave to the label it chose, from the stored
 * probabilities of the answer. The answer also carries a confidence in another column; it is another number, and the
 * lines were measured against a judge on the probability of the chosen label. Whether a mention leaves is decided by
 * `signalCategoryFocusLeavesSqlV1`, the same rule as `signalCategoryFocusLeavesV1`: exact, at or over the line.
 *
 * An answer is counted while it is the stored answer of its mention, even when it was given for a reading that is no
 * longer the one the mention would be shown (after a change of lexicon or of the reading rule, say). The next pass
 * asks that mention again and replaces it; until then the count holds some labels of the old reading.
 */
export async function readSignalCategoryUniverseV1(database: Queryable, scope: SignalCategoryScopeV1,
  exclusion: SignalCategoryFocusExclusionV1 = SIGNAL_CATEGORY_FOCUS_EXCLUSION_V1): Promise<SignalCategoryUniverseV1> {
  const configuration = await configurationOf(database, scope);
  const digest = signalCategoryFocusQuestionV1(configuration.model, configuration.category).question_digest;
  const id = (await shared.questionIds(database, scope.workspace_id, [digest])).get(digest) ?? null;
  const counts = (await database.query<{ category_roots: number; about_roots: number; passing_roots: number; other_sense_roots: number; unsure_roots: number }>(`WITH category AS (
      SELECT DISTINCT item.root_id FROM signal_mass_labeling_items item
      JOIN signal_mass_labeling_category_matches lexical ON lexical.workspace_id=item.workspace_id AND lexical.policy_revision=$3::int AND lexical.root_id=item.root_id AND lexical.matched
      WHERE item.workspace_id=$1 AND item.map_id=$2),
    decided AS (SELECT answer.choice,${signalCategoryFocusLeavesSqlV1({ choice: "answer.choice", probabilities: "answer.probabilities", content_type: "mention.content_type", exclusion: "$5::jsonb" })} leaves
      FROM category LEFT JOIN signal_listening_answers answer ON answer.question_id=$4::bigint AND answer.root_id=category.root_id AND answer.workspace_id=$1
      LEFT JOIN mentions mention ON mention.id=category.root_id AND mention.workspace_id=$1)
    SELECT count(*)::int category_roots,(count(*) FILTER (WHERE choice='about'))::int about_roots,(count(*) FILTER (WHERE choice='passing' AND leaves))::int passing_roots,
      (count(*) FILTER (WHERE choice='other_sense' AND leaves))::int other_sense_roots,(count(*) FILTER (WHERE choice IN('passing','other_sense') AND NOT leaves))::int unsure_roots
    FROM decided`,
    [scope.workspace_id, scope.map_id, scope.lexicon_revision, id, JSON.stringify(exclusion)])).rows[0]!;
  return signalCategoryUniverseV1(counts, exclusion);
}

/** The label of each of the given mentions, with how sure the classifier was. Mentions without an answer are not listed. */
export async function readSignalCategoryFocusLabelsV1(database: Queryable, scope: SignalCategoryScopeV1, roots: string[]):
  Promise<Array<{ root_id: string; label: SignalCategoryFocusLabelV1; chosen_probability: number }>> {
  const configuration = await configurationOf(database, scope);
  const digest = signalCategoryFocusQuestionV1(configuration.model, configuration.category).question_digest;
  const id = (await shared.questionIds(database, scope.workspace_id, [digest])).get(digest);
  if (id === undefined || !roots.length) return [];
  return (await database.query<{ root_id: string; choice: string | null; chosen_probability: number }>(`SELECT root_id::text root_id,choice,
      (probabilities->>choice)::float8 chosen_probability
    FROM signal_listening_answers WHERE workspace_id=$1 AND question_id=$2 AND root_id=ANY($3::uuid[]) ORDER BY root_id`, [scope.workspace_id, id, roots])).rows
    .flatMap(row => { const label = readSignalCategoryFocusV1(row.choice); return label ? [{ root_id: row.root_id, label, chosen_probability: row.chosen_probability }] : []; });
}
