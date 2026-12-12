import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { signalCategoryFocusThreadQuestionV1, signalCategoryFocusThreadStateV1, signalListeningCostMicroUsdV1, SIGNAL_CATEGORY_FOCUS_RULE_V1, validateSignalListeningConfigurationV1,
  type SignalCategoryFocusRuleV1, type SignalListeningAskedQuestionV1, type SignalListeningConfigurationV1, type SignalListeningItemV1 } from "@noisia/query-engine";
import { SignalLabelingError } from "./signal-labeling-runs";
import { signalListeningInternalsV1 as shared } from "./signal-listening-configuration";
import { ensureSignalListeningQuestionsV1, SIGNAL_LISTENING_DEFAULT_PRICE_V1, type SignalListeningRunV1 } from "./signal-listening";
import { readSignalCategoryScopeV1, SIGNAL_CATEGORY_FOCUS_TEXT_SQL_V1 } from "./signal-category-focus";
import { SIGNAL_STUDY_PARENT_TEXT_SQL_V1 } from "./signal-study";

/**
 * The label «about the category / in passing» for the comments the lexicon does not reach.
 *
 * The question about the category is asked of what names the category. A comment that replies to a publication that
 * names it does not name it itself, so it was never asked, and no screen could say whether it belongs to the
 * conversation about the category. This pass asks it, with the publication in front.
 *
 * It asks the question of such comments, which is about the comment and not about the two texts together: asked the
 * question of the category, the classifier answered for the publication. The answer has the same three labels. It is
 * another pass, with its own name: the pass over the category is still the only one that says «every mention of the
 * category was asked».
 *
 * Who is asked: the mentions of the map of the brand's last finished loop that are comments, that the lexicon did not
 * put in the category, and whose publication the lexicon does find — the comments a study adds to its cut for their
 * publication, chosen by the same reading of the same text.
 */
type Database = Pick<Pool, "connect" | "query">;
type Queryable = Pick<PoolClient, "query">;
type Access = { database: Database; workspace_id: string; actor_user_id: string };
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu;
function fail(code: string, status = 409): never { throw new SignalLabelingError(code, status); }

export type SignalCategoryFocusCommentsPlanV1 = { planner: "category_focus_comments_v1"; configuration_id: string; map_id: string; lexicon_revision: number; input_usd_per_mtok: number;
  rule: SignalCategoryFocusRuleV1;
  /** Only these mentions, for a pilot. Absent: every such comment. */
  roots?: string[] };

async function configurationOf(client: Queryable, workspace_id: string, configuration_id: string): Promise<SignalListeningConfigurationV1> {
  const stored = (await client.query<{ configuration: SignalListeningConfigurationV1 }>(
    "SELECT configuration FROM signal_listening_configurations WHERE id=$1 AND workspace_id=$2", [configuration_id, workspace_id])).rows[0];
  if (!stored) throw new Error("category_focus_unavailable");
  return validateSignalListeningConfigurationV1(stored.configuration);
}

/**
 * The comments this pass is about, in the order of the map: each with its own text and the publication it replies to.
 * Four parameters first (workspace, map, the lexicon's revision, the terms), then where to start after, how many, and
 * the mentions of a pilot or null. The lexicon is read against the publication by the function that reads it against a
 * post, as a study's cut does.
 */
export const SIGNAL_CATEGORY_FOCUS_COMMENTS_SQL_V1 = `SELECT item.ordinal,item.root_id::text root_id,${SIGNAL_CATEGORY_FOCUS_TEXT_SQL_V1} text,thread.parent
  FROM signal_mass_labeling_items item
  JOIN mentions mention ON mention.id=item.root_id AND mention.workspace_id=item.workspace_id
  CROSS JOIN LATERAL (SELECT ${SIGNAL_STUDY_PARENT_TEXT_SQL_V1} parent) thread
  WHERE item.workspace_id=$1 AND item.map_id=$2 AND item.ordinal>$5 AND ($7::uuid[] IS NULL OR item.root_id=ANY($7::uuid[]))
    AND thread.parent IS NOT NULL
    AND NOT EXISTS(SELECT 1 FROM signal_mass_labeling_category_matches lexical WHERE lexical.workspace_id=item.workspace_id AND lexical.policy_revision=$3::int
      AND lexical.root_id=item.root_id AND lexical.matched)
    AND signal_mass_labeling_category_matches_v1(thread.parent,$4::text[])
  ORDER BY item.ordinal LIMIT $6`;

/**
 * Queues the pass. Only what has no answer for what it reads now is asked. The cap is fixed here and never grows. The
 * same request sent twice is the same run.
 */
export async function requestSignalCategoryFocusCommentsV1(args: Access & { cap_micro_usd: number; idempotency_key: string; roots?: string[] }) {
  if (!Number.isSafeInteger(args.cap_micro_usd) || args.cap_micro_usd < 10_000 || args.cap_micro_usd > 200_000_000) fail("category_focus_cap_invalid", 422);
  if (typeof args.idempotency_key !== "string" || args.idempotency_key.length < 8 || args.idempotency_key.length > 200) fail("category_focus_request_invalid", 422);
  if (args.roots !== undefined && (!Array.isArray(args.roots) || !args.roots.length || args.roots.length > 5_000 || args.roots.some(root => !uuid.test(root)))) {
    fail("category_focus_request_invalid", 422);
  }
  return shared.transaction(args.database, async client => {
    await shared.lock(client, args.workspace_id);
    await shared.authorize(client, args, "process");
    const replay = (await client.query<{ id: string }>(`SELECT id FROM signal_listening_runs WHERE workspace_id=$1 AND kind='listening'
      AND plan->>'planner'='category_focus_comments_v1' AND receipt->>'idempotency_key'=$2`, [args.workspace_id, args.idempotency_key])).rows[0];
    if (replay) return { run_id: replay.id, replayed: true };
    const scope = await readSignalCategoryScopeV1(client, args.workspace_id);
    if (!scope) fail("category_focus_map_required");
    if ((await client.query("SELECT 1 FROM signal_listening_runs WHERE workspace_id=$1 AND status IN('queued','running') LIMIT 1", [args.workspace_id])).rows.length) {
      fail("listening_run_active");
    }
    const plan: SignalCategoryFocusCommentsPlanV1 = { planner: "category_focus_comments_v1", configuration_id: scope.configuration_id, map_id: scope.map_id,
      lexicon_revision: scope.lexicon_revision, input_usd_per_mtok: SIGNAL_LISTENING_DEFAULT_PRICE_V1, rule: SIGNAL_CATEGORY_FOCUS_RULE_V1,
      ...(args.roots ? { roots: [...new Set(args.roots)].sort() } : {}) };
    const id = (await client.query<{ id: string }>(`INSERT INTO signal_listening_runs(id,workspace_id,kind,plan,cap_micro_usd,requested_by_user_id,receipt)
      VALUES($1,$2,'listening',$3::jsonb,$4,$5,jsonb_build_object('idempotency_key',$6::text)) RETURNING id`,
      [randomUUID(), args.workspace_id, JSON.stringify(plan), args.cap_micro_usd, args.actor_user_id, args.idempotency_key])).rows[0]!.id;
    return { run_id: id, replayed: false };
  });
}

function planOf(value: unknown): SignalCategoryFocusCommentsPlanV1 {
  const plan = value as SignalCategoryFocusCommentsPlanV1 | null;
  if (!plan || plan.planner !== "category_focus_comments_v1" || !uuid.test(plan.configuration_id) || !uuid.test(plan.map_id) || !Number.isSafeInteger(plan.lexicon_revision)
    || !Number.isFinite(plan.input_usd_per_mtok) || plan.input_usd_per_mtok <= 0 || plan.rule?.contract_version !== "signal-category-focus-rule-v1"
    || (plan.roots !== undefined && (!Array.isArray(plan.roots) || plan.roots.some(root => !uuid.test(root))))) throw new Error("listening_plan_invalid");
  return plan;
}

type Read = { root_id: string; state: string; input_digest: string; answered: boolean };
/**
 * The comments, page by page, each with what the classifier would read of it and whether it already has an answer for
 * exactly that. One reader for the pass and for its estimate: what is estimated is what would be sent.
 */
function reader(database: Queryable, at: { workspace_id: string; map_id: string; lexicon_revision: number; roots?: string[] },
  configuration: Pick<SignalListeningConfigurationV1, "lexicon_terms">, rule: SignalCategoryFocusRuleV1, question_id: number | null) {
  let cursor = 0;
  const terms = [...new Set(configuration.lexicon_terms)];
  return {
    rewind() { cursor = 0; },
    /** The next page: empty when the map has no more such comments. */
    async next(limit: number): Promise<Read[] | null> {
      if (!terms.length) return null;
      const rows = (await database.query<{ ordinal: number; root_id: string; text: string | null; parent: string }>(SIGNAL_CATEGORY_FOCUS_COMMENTS_SQL_V1,
        [at.workspace_id, at.map_id, at.lexicon_revision, terms, cursor, limit, at.roots ?? null])).rows;
      if (!rows.length) return null;
      cursor = rows.at(-1)!.ordinal;
      const answered = question_id === null ? new Map<string, string>() : new Map((await database.query<{ root_id: string; input_sha: string }>(
        `SELECT root_id::text root_id,encode(input_sha,'hex') input_sha FROM signal_listening_answers WHERE workspace_id=$1 AND question_id=$2 AND root_id=ANY($3::uuid[])`,
        [at.workspace_id, question_id, rows.map(row => row.root_id)])).rows.map(row => [row.root_id, `sha256:${row.input_sha}`]));
      const out: Read[] = [], seen = new Set<string>();
      for (const row of rows) {
        if (seen.has(row.root_id)) continue;
        seen.add(row.root_id);
        const read = signalCategoryFocusThreadStateV1({ text: row.text ?? "", parent: row.parent, lexicon_terms: terms, rule });
        // An answer counts only for exactly what was read: another publication, lexicon or rule shows another text.
        out.push({ root_id: row.root_id, state: read.state, input_digest: read.input_digest, answered: answered.get(row.root_id) === read.input_digest });
      }
      return out;
    },
  };
}

/** The comments still to ask, page by page over the map, each as the classifier is shown it. */
export async function createSignalCategoryFocusCommentsSourceV1(database: Database, run: Pick<SignalListeningRunV1, "id" | "workspace_id" | "plan">) {
  const plan = planOf(run.plan);
  const configuration = await configurationOf(database, run.workspace_id, plan.configuration_id);
  const question = signalCategoryFocusThreadQuestionV1(configuration.model, configuration.category);
  const id = (await ensureSignalListeningQuestionsV1(database, run.workspace_id, configuration.model, [question])).get(question.question_digest)!;
  const pages = reader(database, { workspace_id: run.workspace_id, map_id: plan.map_id, lexicon_revision: plan.lexicon_revision, ...(plan.roots ? { roots: plan.roots } : {}) },
    configuration, plan.rule, id);
  return {
    model: configuration.model, input_usd_per_mtok: plan.input_usd_per_mtok,
    rewind() { pages.rewind(); },
    async next(limit: number): Promise<SignalListeningItemV1[]> {
      for (;;) {
        const page = await pages.next(limit);
        if (!page) return [];
        const items = page.filter(read => !read.answered).map((read): SignalListeningItemV1 => ({ root_id: read.root_id, input_digest: read.input_digest,
          questions: [{ ...question, request_key: "q0" }], request: { model: configuration.model, state: read.state, questions: { q0: question.wire } } }));
        if (items.length) return items;
      }
    },
  };
}

/**
 * What a request is estimated to weigh: its text and the wording of its question at about 3.2 characters a token, as
 * the listening estimates, and what every request of this question carries besides.
 *
 * That last part is measured, not supposed. The two passes over a real category that asked the question of the
 * category sent 43,605 requests with 23,073,984 characters of text and were charged 30,793,408 tokens: with the 30
 * tokens a request the listening supposes, the estimate came to 24,042,150, and the charge was 1.28 times that. With
 * 185 it comes to what was charged. A request of this pass has the same shape, with a longer text and its own wording,
 * which is counted as it is: a pass over 300 such comments was estimated at 256,845 tokens and charged 257,707.
 */
export const SIGNAL_CATEGORY_FOCUS_COMMENTS_ESTIMATE_V1 = Object.freeze({ characters_per_token: 3.2, tokens_per_request: 185 });
export function signalCategoryFocusCommentsEstimatedTokensV1(sizes: { to_ask: number; characters: number }, question: Pick<SignalListeningAskedQuestionV1, "wire">): number {
  const rule = SIGNAL_CATEGORY_FOCUS_COMMENTS_ESTIMATE_V1, wording = Math.ceil(JSON.stringify(question.wire).length / rule.characters_per_token);
  return Math.ceil(sizes.characters / rule.characters_per_token + sizes.to_ask * (rule.tokens_per_request + wording));
}
export type SignalCategoryFocusCommentsEstimateV1 = { contract_version: "signal-category-focus-comments-estimate-v1"; map_id: string; lexicon_revision: number;
  /** Comments the lexicon does not reach whose publication names the category. */
  comments: number;
  /** Of them, the ones with no answer for what they read now, and the ones that have it and are not paid again. */
  to_ask: number; already_answered: number;
  /** The characters of what the classifier would be shown of the comments to ask. */
  characters: number; estimated_input_tokens: number; estimated_micro_usd: number; input_usd_per_mtok: number; estimated_at: string };
/**
 * What the pass would ask now and what that is estimated to cost, without asking anything: every comment is read as the
 * pass would read it, and what is counted is the text it would send. Nothing is written, and no provider is called.
 * Null before the brand has a finished loop.
 */
export async function estimateSignalCategoryFocusCommentsV1(args: Access & { roots?: string[] }): Promise<SignalCategoryFocusCommentsEstimateV1 | null> {
  if (args.roots !== undefined && (!Array.isArray(args.roots) || !args.roots.length || args.roots.length > 5_000 || args.roots.some(root => !uuid.test(root)))) {
    fail("category_focus_request_invalid", 422);
  }
  const scope = await shared.transaction(args.database, async client => { await shared.authorize(client, args, "process"); return readSignalCategoryScopeV1(client, args.workspace_id); });
  if (!scope) return null;
  const configuration = await configurationOf(args.database, args.workspace_id, scope.configuration_id);
  const question = signalCategoryFocusThreadQuestionV1(configuration.model, configuration.category);
  const id = (await shared.questionIds(args.database, args.workspace_id, [question.question_digest])).get(question.question_digest) ?? null;
  const pages = reader(args.database, { workspace_id: args.workspace_id, map_id: scope.map_id, lexicon_revision: scope.lexicon_revision, ...(args.roots ? { roots: [...new Set(args.roots)] } : {}) },
    configuration, SIGNAL_CATEGORY_FOCUS_RULE_V1, id === null ? null : Number(id));
  let comments = 0, to_ask = 0, characters = 0;
  for (let page = await pages.next(2000); page; page = await pages.next(2000)) {
    for (const read of page) { comments++; if (!read.answered) { to_ask++; characters += read.state.length; } }
  }
  const estimated_input_tokens = signalCategoryFocusCommentsEstimatedTokensV1({ to_ask, characters }, question);
  return { contract_version: "signal-category-focus-comments-estimate-v1", map_id: scope.map_id, lexicon_revision: scope.lexicon_revision, comments, to_ask,
    already_answered: comments - to_ask, characters, estimated_input_tokens, input_usd_per_mtok: SIGNAL_LISTENING_DEFAULT_PRICE_V1,
    estimated_micro_usd: signalListeningCostMicroUsdV1(estimated_input_tokens, SIGNAL_LISTENING_DEFAULT_PRICE_V1), estimated_at: new Date().toISOString() };
}
