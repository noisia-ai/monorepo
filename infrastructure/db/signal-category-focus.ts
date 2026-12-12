import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import {
  readSignalCategoryFocusV1, signalCategoryBaseV1, signalCategoryFocusActivationDigestV1, signalCategoryFocusEvidenceCompleteV1, signalCategoryFocusGovernedTypesV1, signalCategoryFocusLinesV1,
  signalCategoryFocusQuestionV1, signalCategoryFocusReadingV1, signalCategoryFocusStateV1, SIGNAL_CATEGORY_FOCUS_RULE_V1, validateSignalListeningConfigurationV1,
  type SignalCategoryBaseMentionV1, type SignalCategoryBaseV1, type SignalCategoryFocusActivationV1, type SignalCategoryFocusLabelV1, type SignalCategoryFocusRuleV1, type SignalCategoryUniverseV1,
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
/**
 * The text of a mention this question is about: the whole text as it is stored, and only when there is none the
 * fragment of the map. It is written once because two readers must see the same text: the pass, which shows it to the
 * classifier and stores the digest of what it showed, and the base of a count, which checks that digest against what
 * the mention reads today. If they read different texts every label would look like one of another reading, and every
 * line would be turned off without anything saying why. Both take `mention` and `item` as the names of the two rows.
 */
const FOCUS_TEXT_SQL = "COALESCE(NULLIF(mention.text_clean,''),NULLIF(mention.text_raw,''),item.text)";
/** The same text, for the pass that asks the question of the comments under a publication: one text of a mention. */
export const SIGNAL_CATEGORY_FOCUS_TEXT_SQL_V1 = FOCUS_TEXT_SQL;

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
            ${FOCUS_TEXT_SQL} text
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

/** The lines the brand turned on, as stored with its workspace. Null: none. It is read as it is; whether it may be applied is decided with the labels. */
export async function readSignalCategoryFocusActivationV1(client: Queryable, workspace_id: string): Promise<SignalCategoryFocusActivationV1 | null> {
  const stored = (await client.query<{ activation: SignalCategoryFocusActivationV1 | null }>(
    "SELECT metadata->'category_focus' activation FROM signal_workspaces WHERE id=$1", [workspace_id])).rows[0];
  return stored?.activation ?? null;
}
/**
 * Turns lines on for a brand, each with the evidence it rests on, or turns them all off with an empty set. A line
 * without complete evidence is refused here, and again by every count. Who wrote it and when is stored with it, and its
 * digest is what a count copies: the workspace keeps only the last activation, so the history is in the counts.
 */
export async function activateSignalCategoryFocusV1(args: Access & { exclusion: SignalCategoryFocusActivationV1["exclusion"] }) {
  const entries = args.exclusion && typeof args.exclusion === "object" ? Object.entries(args.exclusion) : null;
  if (!entries || entries.length > 32 || entries.some(([kind, entry]) => !/^[a-z_]{1,40}(?::long)?$/u.test(kind) || typeof entry?.line !== "number" || !(entry.line > 0 && entry.line <= 1)
    || !signalCategoryFocusEvidenceCompleteV1(entry.evidence))) fail("category_focus_activation_invalid", 422);
  return shared.transaction(args.database, async client => {
    await shared.lock(client, args.workspace_id);
    await shared.authorize(client, args, "process");
    const exclusion = Object.fromEntries(entries!.map(([kind, entry]) => [kind, { line: entry.line, evidence: entry.evidence }]));
    const activation: SignalCategoryFocusActivationV1 | null = entries!.length ? { contract_version: "signal-category-focus-activation-v1", exclusion,
      activated_at: new Date().toISOString(), activated_by: args.actor_user_id, activation_digest: signalCategoryFocusActivationDigestV1(exclusion) } : null;
    const written = await client.query(`UPDATE signal_workspaces SET updated_at=clock_timestamp(),
        metadata=CASE WHEN $2::jsonb IS NULL THEN metadata - 'category_focus' ELSE jsonb_set(metadata,'{category_focus}',$2::jsonb) END
      WHERE id=$1 AND status='active'`, [args.workspace_id, activation ? JSON.stringify(activation) : null]);
    if (!written.rowCount) fail("category_focus_unavailable", 404);
    return { activation_digest: activation?.activation_digest ?? null, kinds: Object.keys(exclusion).sort() };
  });
}

/**
 * The base every count of the category is made on: which mentions left, and the universe that says why.
 *
 * It reads the label of every mention of the category, and the lines the brand turned on. A line is applied only when
 * its evidence was measured with the question, the reading rule and the classifier of these labels, and when every
 * mention of its kind has a label for what it reads today. To know that, and to know which texts are long, the text of
 * the mentions of a content type some line speaks of is read here and passed through the function that builds what the
 * classifier is shown: there is no second rule for «long» or for «the same reading». Mentions of other content types
 * are counted by their stored label, whatever reading it was given for: no line can take them out.
 *
 * The probability read is that of the label the classifier chose (`chosen_probability`), from the stored
 * probabilities of the answer; the answer also carries a confidence in another column, which is another number.
 */
export async function resolveSignalCategoryBaseV1(database: Queryable, scope: SignalCategoryScopeV1, rule: SignalCategoryFocusRuleV1 = SIGNAL_CATEGORY_FOCUS_RULE_V1): Promise<SignalCategoryBaseV1> {
  return resolveSignalCategoryBaseOfV1(database, scope, await configurationOf(database, scope), rule);
}
/**
 * The same base, for a listening that is already in hand: a screen reads the brand's listening as it is today, a loop
 * the one it was started with. Nothing else differs: the lines, their evidence, the coverage and the readings are
 * decided by the one function above and below.
 */
export async function resolveSignalCategoryBaseOfV1(database: Queryable, scope: Pick<SignalCategoryScopeV1, "workspace_id" | "map_id" | "lexicon_revision">,
  configuration: Pick<SignalListeningConfigurationV1, "model" | "category" | "lexicon_terms">, rule: SignalCategoryFocusRuleV1 = SIGNAL_CATEGORY_FOCUS_RULE_V1): Promise<SignalCategoryBaseV1> {
  const digest = signalCategoryFocusQuestionV1(configuration.model, configuration.category).question_digest;
  const id = (await shared.questionIds(database, scope.workspace_id, [digest])).get(digest) ?? null;
  const lines = signalCategoryFocusLinesV1({ activation: await readSignalCategoryFocusActivationV1(database, scope.workspace_id), question_digest: digest, rule, model: configuration.model });
  const governed = signalCategoryFocusGovernedTypesV1(lines.lines);
  // The label, its probability and the digest of what it was given for are read together, from one row of one query:
  // a pass that replaces an answer while this runs cannot leave an old label beside the digest of the new one.
  const mentions = new Map<string, SignalCategoryBaseMentionV1>(), answered = new Map<string, string | null>();
  for (const row of (await database.query<{ root_id: string; content_type: string | null; choice: string | null; chosen_probability: number | null; answered: string | null }>(`SELECT DISTINCT ON (item.root_id) item.root_id::text root_id,
      mention.content_type,answer.choice,(answer.probabilities->>answer.choice)::float8 chosen_probability,'sha256:'||encode(answer.input_sha,'hex') answered
    FROM signal_mass_labeling_items item
    JOIN signal_mass_labeling_category_matches lexical ON lexical.workspace_id=item.workspace_id AND lexical.policy_revision=$3::int AND lexical.root_id=item.root_id AND lexical.matched
    LEFT JOIN mentions mention ON mention.id=item.root_id AND mention.workspace_id=item.workspace_id
    LEFT JOIN signal_listening_answers answer ON answer.question_id=$4::bigint AND answer.root_id=item.root_id AND answer.workspace_id=item.workspace_id
    WHERE item.workspace_id=$1 AND item.map_id=$2 ORDER BY item.root_id`, [scope.workspace_id, scope.map_id, scope.lexicon_revision, id])).rows) {
    mentions.set(row.root_id, { root_id: row.root_id, content_type: row.content_type, label: readSignalCategoryFocusV1(row.choice), chosen_probability: row.chosen_probability });
    answered.set(row.root_id, row.answered);
  }
  // The texts, only of the content types a line speaks of, page by page: an article can be long.
  for (let cursor = 0; governed.length;) {
    const rows = (await database.query<{ ordinal: number; root_id: string; text: string }>(`SELECT item.ordinal,item.root_id::text root_id,${FOCUS_TEXT_SQL} text
      FROM signal_mass_labeling_items item
      JOIN signal_mass_labeling_category_matches lexical ON lexical.workspace_id=item.workspace_id AND lexical.policy_revision=$3::int AND lexical.root_id=item.root_id AND lexical.matched
      JOIN mentions mention ON mention.id=item.root_id AND mention.workspace_id=item.workspace_id AND mention.content_type=ANY($5::text[])
      WHERE item.workspace_id=$1 AND item.map_id=$2 AND item.ordinal>$4 ORDER BY item.ordinal LIMIT 1000`,
      [scope.workspace_id, scope.map_id, scope.lexicon_revision, cursor, governed])).rows;
    if (!rows.length) break;
    cursor = rows.at(-1)!.ordinal;
    for (const row of rows) {
      const mention = mentions.get(row.root_id);
      if (mention && !mention.reading) mention.reading = signalCategoryFocusReadingV1({ text: row.text, lexicon_terms: configuration.lexicon_terms, rule, answered_digest: answered.get(row.root_id) ?? null });
    }
  }
  return signalCategoryBaseV1({ lines, mentions: mentions.values(), asked_whole: await signalCategoryAskedWholeV1(database, scope, configuration, rule) });
}
/**
 * Whether a pass over every mention of the category of this map has finished, with this lexicon, this question (the
 * classifier and the category it names) and this reading rule. A pass for some mentions only, one that stopped at its
 * cap or failed, or one over another map, does not count: what it left without a label was not asked. A map does not
 * gain mentions once it is made, so after such a pass a mention with no label is one the classifier could not answer.
 */
export const SIGNAL_CATEGORY_ASKED_WHOLE_SQL_V1 = `SELECT 1 FROM signal_listening_runs run
  JOIN signal_listening_configurations asked ON asked.workspace_id=run.workspace_id AND asked.id::text=run.plan->>'configuration_id'
  WHERE run.workspace_id=$1 AND run.kind='listening' AND run.status='completed' AND run.plan->>'planner'='category_focus_v1'
    AND run.plan->>'map_id'=$2::text AND run.plan->>'lexicon_revision'=$3::text AND NOT run.plan ? 'roots' AND run.plan->'rule'=$4::jsonb
    AND asked.configuration->>'model'=$5 AND btrim(asked.configuration->>'category')=btrim($6) LIMIT 1`;
async function signalCategoryAskedWholeV1(database: Queryable, scope: Pick<SignalCategoryScopeV1, "workspace_id" | "map_id" | "lexicon_revision">,
  configuration: Pick<SignalListeningConfigurationV1, "model" | "category">, rule: SignalCategoryFocusRuleV1): Promise<boolean> {
  return (await database.query(SIGNAL_CATEGORY_ASKED_WHOLE_SQL_V1, [scope.workspace_id, scope.map_id, String(scope.lexicon_revision), JSON.stringify(rule),
    configuration.model, configuration.category])).rows.length > 0;
}
/** The universe a count of the category would be made on now: the receipt of its base, without the list of mentions. */
export async function readSignalCategoryUniverseV1(database: Queryable, scope: SignalCategoryScopeV1): Promise<SignalCategoryUniverseV1> {
  return (await resolveSignalCategoryBaseV1(database, scope)).universe;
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
