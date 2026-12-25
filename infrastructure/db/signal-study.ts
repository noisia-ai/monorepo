import { SIGNAL_STUDY_PARENT_TEXT_SQL_V1 } from "./signal-focus-input";
import { marketLanguage, type StudyLanguage } from "./study-book/language";
import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import {
  reviseStudyBook, studyTarget, type StudyBook,
  redactSignalStudyTextV1, compileSignalListeningConfigurationV1, compileSignalStudyAxesV1, signalListeningMarketQuestionV1, signalStudyAskedTextV1, signalStudyGroupUsesV1, signalStudyMotiveQuestionV1, SIGNAL_LISTENING_CONSUMER_CUT_V1, signalStudyDirectionLineV1, signalStudyDirectionProbabilitySqlV1, SIGNAL_STUDY_PARENT_CHARS_V1, signalStudyPositionDirectionSqlV1, signalStudyPositionRulesV1, signalStudyRulesWithLinesV1, validateSignalStudyDirectionLinesV1, SIGNAL_STUDY_DEFAULT_TEMPLATE_V1, signalStudyCategoryTopicKeysV1, signalStudyCutIsScopedV1, signalStudyCutRulesV1, type SignalStudyDirectionLinesV1,
  signalStudyCutMarketV1, signalStudyCutMarketOfRequestV1, type SignalStudyBrandQuestionV1, signalStudyLocalTermsV1, signalStudyMarketModeV1, signalStudyPageSqlV1, validateSignalStudyCountriesV1, SIGNAL_STUDY_PAGE_PATTERN_V1, type SignalStudyCutMarketV1, type SignalStudyMarketV1,
  validateSignalListeningConfigurationV1, validateSignalStudyLexiconV1, validateSignalStudySubjectV1, validateSignalStudyTemplateV1,
  signalCategoryLeavingDigestV1, type SignalCategoryBaseV1, type SignalCategoryUniverseV1,
  type SignalListeningAskedQuestionV1, type SignalListeningConfigurationV1, type SignalListeningItemV1, type SignalStudyLayerV1,
  type SignalStudyPermissionV1, type SignalStudySubjectV1, type SignalStudyTemplateV1, type SignalStudyWordingV1,
} from "@noisia/query-engine";
import { SignalLabelingError } from "./signal-labeling-runs";
import { isSignalSpendCeilingV1, SIGNAL_SPEND_CEILING_MAX_MICRO_USD_V1, SIGNAL_STUDY_CEILING_MICRO_USD_V1 } from "./signal-spend-ceiling";
import { ensureSignalListeningQuestionsV1, SIGNAL_LISTENING_DEFAULT_PRICE_V1, type SignalListeningRunV1 } from "./signal-listening";
import { studioStudyBase, studyFocus } from "./signal-study-focus";
import { resolveSignalCategoryBaseV1 } from "./signal-category-focus";
import { readSignalStudyStanceV1 } from "./signal-study-stance";
import { signalListeningInternalsV1 as shared } from "./signal-listening-configuration";
import { SIGNAL_MENTION_PROVIDER_COUNTRY_SQL_V1, signalMentionBrandCountrySqlV1, signalMentionCountrySqlV1, signalMentionPageCountrySqlV1 } from "./signal-mention-country";
import { SIGNAL_LISTENING_VALID_JOIN_SETTING_V1 } from "./signal-listening-cycle";
import { signalListeningEditsInternalsV1 as edits } from "./signal-listening-edits";
import { getMassLabelingStudyPolicyV1, updateMassLabelingStudyPolicyV1 } from "./signal-mass-labeling-study-policy";

type Database = Pick<Pool, "connect" | "query">;
type Queryable = Pick<PoolClient, "query">;
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu;
const LEASE = "interval '5 minutes'";
function fail(code: string, status = 409): never { throw new SignalLabelingError(code, status); }
/**
 * Whether two JSON values say the same, whatever the order of their keys. A study's template comes back from the
 * database with its keys in the database's order, not the file's, so comparing the two as written text would call the
 * same rules different.
 */
function sameJson(left: unknown, right: unknown): boolean {
  const ordered = (value: unknown): unknown => Array.isArray(value) ? value.map(ordered)
    : value && typeof value === "object" ? Object.fromEntries(Object.keys(value).sort().map(key => [key, ordered((value as Record<string, unknown>)[key])])) : value;
  return JSON.stringify(ordered(left)) === JSON.stringify(ordered(right));
}
const vectorText = (values: ArrayLike<number>) => `[${Array.from(values).join(",")}]`;
/** JSON for a jsonb column. Posts can carry half characters or NUL, which jsonb refuses: they are replaced, never the reason a paid step is lost. */
const json = (value: unknown) => JSON.stringify(value, (_key, item: unknown) => typeof item === "string"
  ? item.replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, "\uFFFD").replaceAll("\u0000", "") : item);

export type SignalStudyCutV1 = { voice: "individual"; promotion_max: number; exclude_hashtag_only: true; require_category_lexicon: true;
  /** Frozen at creation. Older records may predate editorial language. */
  language?: StudyLanguage;
  /** Other voices counted as people speaking, each with its ceiling of promotion (template r16b-v3.6 on). */
  also_voices?: Partial<Record<string, number>>;
  /** Also the posts the map places in a confirmed topic of the category, worked out when the study starts. */
  or_category_topic?: true;
  /** Also the comments under a publication that names the category (template r16b-v3.10 on), asked with it in front. */
  or_parent_names_category?: true;
  /** Not the posts the reviewed map places only in topics outside the brand's subject (template r16b-v3.12 on). */
  without_outside_topics?: true;
  /** The study counts on the base of the category (template r16b-v3.9 on): see `fixSignalStudyBaseV1`. */
  base?: "category_not_passing";
  studio_focus?: string;
  quote_countries?: string[];
  /** Optional period, as ISO timestamps. Without it the whole corpus is the cut. */
  start_at: string | null; end_at: string | null;
  /** The study's own lexicon. With it the cut is the posts these terms match, not the ones the brand's lexicon matches. */
  lexicon_terms?: string[];
  /** Lines of direction this study raises above the template's, each with the blind evidence that justifies it. */
  direction_lines?: SignalStudyDirectionLinesV1;
  /** The market the study counts (template r16b-v3.6 on): the rule of the template with the countries frozen at creation.
   * Without countries nothing is left out for its country. */
  market?: Partial<SignalStudyCutMarketV1>;
  /** The brand's subject was a matter of public debate when the study was made (template r16b-v3.13 on): direction is
   * asked as support and opposition, and read with the one line of those two questions. Frozen: what the brand says
   * later does not move a study already made. Without it the study asks consumers, as every study did. */
  stance?: "position" };
/** The rules of a template as a cut reads them: its own, or the ones of its two questions when the study is of position. */
function templateRulesOf(template: Pick<SignalStudyTemplateV1, "rules" | "position_direction">, cut: Pick<SignalStudyCutV1, "stance">): SignalStudyTemplateV1["rules"] {
  return cut.stance === "position" ? signalStudyPositionRulesV1(template) : template.rules;
}
/** The rules a study counts with: its template's, with the lines it raised for itself. */
export function signalStudyRulesOfV1(study: Pick<SignalStudyV1, "methodology" | "cut">): SignalStudyTemplateV1["rules"] {
  return signalStudyRulesWithLinesV1(templateRulesOf(study.methodology, study.cut), study.cut.direction_lines);
}
/**
 * The relation a study reads the direction of its posts from, joined as `direction` after the post it is read for,
 * `item`. A study of consumers reads the answers to its question of direction. A study of position has two answers
 * per post and reads them as one: the same columns, with the direction and its probability worked out from both.
 *
 * The two answers are looked up post by post (`LATERAL`, and `OFFSET 0` so the planner keeps it that way). Left free,
 * it took the pair of answers first and worked the whole cut out again for each of them: rehearsed on a real brand,
 * a read that takes half a minute did not end in two.
 */
function directionAnswersSql(study: Pick<SignalStudyV1, "methodology" | "cut">, ids: { direction: number | string; opposition?: number | string }): string {
  if (study.cut.stance !== "position") return "signal_listening_answers";
  const position = study.methodology.position_direction, support = Number(ids.direction), opposition = Number(ids.opposition);
  if (!position || ![support, opposition].every(id => Number.isSafeInteger(id) && id > 0)) throw new Error("study_position_invalid");
  const read = signalStudyPositionDirectionSqlV1(position.line);
  return `LATERAL (SELECT support.question_id,support.workspace_id,support.root_id,support.input_sha,${read.choice} choice,${read.probability} probability
    FROM signal_listening_answers support JOIN signal_listening_answers opposition ON opposition.question_id=${opposition} AND opposition.root_id=support.root_id
      AND opposition.workspace_id=support.workspace_id AND opposition.input_sha=support.input_sha
    WHERE support.question_id=${support} AND support.root_id=item.root_id AND support.workspace_id=item.workspace_id OFFSET 0)`;
}
export type SignalStudyStepV1 = "created" | "plan_ready" | "plan_approved" | "axes_asked" | "grouped" | "motives_named" | "layers_coded" | "motives_asked" | "members_confirmed" | "checked" | "published";
export type SignalStudyV1 = {
  id: string; workspace_id: string; base_map_id: string; configuration_id: string; lexicon_revision: number; name: string;
  methodology: SignalStudyTemplateV1; subject: SignalStudySubjectV1; cut: SignalStudyCutV1;
  status: "queued" | "running" | "completed" | "failed" | "canceled"; step: SignalStudyStepV1; cap_micro_usd: number; spent_micro_usd: number;
  state: Record<string, unknown>; output: Record<string, unknown> | null; error_code: string | null; receipt: Record<string, unknown>;
  lease_token: string | null; created_at: string; started_at: string | null; completed_at: string | null;
};
const STUDY = `id,workspace_id,base_map_id,configuration_id,lexicon_revision,name,methodology,subject,cut,status,step,cap_micro_usd::float8 cap_micro_usd,
  spent_micro_usd::float8 spent_micro_usd,state,output,error_code,receipt,lease_token,created_at::text,started_at::text,completed_at::text`;
export type SignalStudyMotiveRowV1 = { study_id: string; motive_key: string; wording: SignalStudyWordingV1; layer: SignalStudyLayerV1; permission: SignalStudyPermissionV1;
  layer_record: Record<string, unknown>; group_keys: string[]; question_id: number | null };

/**
 * Creates a study on the brand's corpus: the cut, the methodology as it is
 * today and the subject are frozen here, with a spending cap. Nothing is imported
 * or embedded again.
 */
export async function requestSignalStudyV1(args: { database: Database; workspace_id: string; actor_user_id: string; name: string; subject: unknown;
  language?: StudyLanguage;
  /** Nobody types it: without one the study runs under its automatic ceiling, and goes on with one click if it reaches it. */
  step_estimate?: number; cap_micro_usd?: number; idempotency_key: string; period?: { start_at: string; end_at: string } | null; template?: unknown;
  /** The study's own lexicon for its cut, when it is not about the category the brand listens to. */
  lexicon_terms?: unknown;
  /** Lines of direction raised for this study, with their blind evidence. */
  direction_lines?: unknown;
  /** The countries of the study's market, when they are not the brand's. */
  quoteCountries?: string[];
  countries?: unknown }) {
  if (args.cap_micro_usd !== undefined && !isSignalSpendCeilingV1(args.cap_micro_usd)) fail("study_cap_invalid", 422);
  const cap_micro_usd = args.cap_micro_usd ?? SIGNAL_STUDY_CEILING_MICRO_USD_V1;
  if (typeof args.idempotency_key !== "string" || args.idempotency_key.length < 8 || args.idempotency_key.length > 200) fail("study_request_invalid", 422);
  if (typeof args.name !== "string" || !args.name.trim() || args.name.length > 200) fail("study_request_invalid", 422);
  if (args.language !== undefined && args.language !== "es-MX" && args.language !== "en-US") fail("study_request_invalid",422);
  let subject: SignalStudySubjectV1, template: SignalStudyTemplateV1, lexicon: string[] | null, lines: SignalStudyDirectionLinesV1 | null, market: SignalStudyMarketV1 | null, requested: SignalStudyMarketV1 | null;
  try {
    subject = validateSignalStudySubjectV1(args.subject); template = validateSignalStudyTemplateV1(args.template ?? SIGNAL_STUDY_DEFAULT_TEMPLATE_V1);
    market = requested = args.countries === undefined || args.countries === null ? null : validateSignalStudyCountriesV1(args.countries);
    if (market && !template.rules.cut.market) throw new Error("study_template_has_no_market");
    lexicon = args.lexicon_terms === undefined || args.lexicon_terms === null ? null : validateSignalStudyLexiconV1(args.lexicon_terms);
    lines = args.direction_lines === undefined || args.direction_lines === null ? null : validateSignalStudyDirectionLinesV1(args.direction_lines, template.rules);
  } catch { fail("study_request_invalid", 422); }
  const period = args.period ?? null;
  if (period && (!Number.isFinite(Date.parse(period.start_at)) || !Number.isFinite(Date.parse(period.end_at)) || Date.parse(period.start_at) >= Date.parse(period.end_at))) {
    fail("study_period_invalid", 422);
  }
  return shared.transaction(args.database, async client => {
    await shared.lock(client, args.workspace_id);
    await shared.authorize(client, args, "process");
    const replay = (await client.query<{ id: string }>("SELECT id FROM signal_studies WHERE workspace_id=$1 AND receipt->>'idempotency_key'=$2",
      [args.workspace_id, args.idempotency_key])).rows[0];
    if (replay) return { study_id: replay.id, replayed: true };
    const target = await shared.population(client, args.workspace_id);
    if (!target) fail("listening_population_required");
    const { stored, configuration, configuration_digest, policy_revision } = await shared.compose(client, args.workspace_id);
    if (!lexicon && !configuration.lexicon_terms.length) fail("listening_lexicon_required", 422);
    // The market is the brand's countries unless the request names others. A brand without countries leaves none out.
    const countries = market?.countries ?? await studyCountries(client,args.workspace_id);
    if (template.rules.cut.market && !market) {
      try { market = validateSignalStudyCountriesV1(countries); } catch { fail("study_countries_invalid", 422); }
    }
    // A brand whose subject is a matter of public debate is asked for support and opposition, when the template knows how.
    const position = Boolean(template.position_direction) && (await readSignalStudyStanceV1(client, args.workspace_id)).stance_kind === "position";
    // Its lines are the one of its two questions, so a line the request raises is checked against that one.
    if (position && lines) { try { validateSignalStudyDirectionLinesV1(lines, signalStudyPositionRulesV1(template)); } catch { fail("study_request_invalid", 422); } }
    const cut: SignalStudyCutV1 = { ...signalStudyCutRulesV1(template.rules.cut, Boolean(lexicon)), start_at: period?.start_at ?? null, end_at: period?.end_at ?? null, ...(lexicon ? { lexicon_terms: lexicon } : {}), ...(lines ? { direction_lines: lines } : {}),
      // A custom lexicon broadens the candidates. The screen rule still decides what is on topic.
      base: "category_not_passing", studio_focus: studyFocus.studio_focus,
      quote_countries: args.quoteCountries?.length ? args.quoteCountries : countries,
      language: args.language ?? marketLanguage(args.quoteCountries?.length ? args.quoteCountries : countries),
      ...(position ? { stance: "position" as const } : {}),
      ...(template.rules.cut.market ? { market: signalStudyCutMarketOfRequestV1(template.rules.cut.market, requested, market) } : {}) };
    // The cut is read from the base listening answers (who speaks, and whether it is promotion). Without them it would be
    // empty and the study would finish with nothing in it, so the brand is asked to listen first.
    const base = compileSignalListeningConfigurationV1(configuration).base;
    const baseIds = await shared.questionIds(client, args.workspace_id, [base.voice.question_digest, base.promotion.question_digest]);
    const voiceId = baseIds.get(base.voice.question_digest), promotionId = baseIds.get(base.promotion.question_digest);
    // A scoped cut (its own lexicon, the category topics people corrected, or voices beyond individuals) is only known once
    // the study starts and reads it; the plain consumer cut cannot see it, so only the base answers are required then.
    if (voiceId === undefined || promotionId === undefined || (!signalStudyCutIsScopedV1(cut) && !(await client.query(`SELECT 1 FROM (${shared.consumerRootsSql(3)}) consumer LIMIT 1`,
      [args.workspace_id, target.map_id, voiceId, promotionId, SIGNAL_LISTENING_CONSUMER_CUT_V1.voice, cut.promotion_max, policy_revision])).rows.length)) {
      fail("study_listening_required");
    }
    const revision = await shared.storeRevision(client, { workspace_id: args.workspace_id, actor_user_id: args.actor_user_id, stored, configuration,
      configuration_digest, provenance: "human", note: "study settings synchronized before a study" });
    const id = randomUUID();
    await client.query(`INSERT INTO signal_studies(id,workspace_id,base_map_id,configuration_id,lexicon_revision,name,methodology,subject,cut,cap_micro_usd,requested_by_user_id,receipt)
      VALUES($1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb,$9::jsonb,$10,$11,jsonb_strip_nulls(jsonb_build_object('idempotency_key',$12::text,'step_estimate',$13::bigint,'step_baseline',0)))`,
      [id, args.workspace_id, target.map_id, revision.id, policy_revision, args.name.trim(), JSON.stringify(template), JSON.stringify(subject), JSON.stringify(cut),
        cap_micro_usd, args.actor_user_id, args.idempotency_key, args.step_estimate ?? null]);
    return { study_id: id, replayed: false };
  });
}

/**
 * Counts a finished study again, without asking anything: the new study keeps the subject, the cut, the motives and their
 * questions of the finished one, and starts where the layer is read. It is for a change of rules that leaves every
 * question as it was, such as a line of direction; if a question differs it refuses. Its rules are the study's own
 * template unless another one is passed.
 */
export async function recountSignalStudyV1(args: { database: Database; workspace_id: string; actor_user_id: string; source_study_id: string; name: string;
  cap_micro_usd?: number; idempotency_key: string; direction_lines?: unknown; template?: unknown }) {
  if (args.cap_micro_usd !== undefined && !isSignalSpendCeilingV1(args.cap_micro_usd)) fail("study_cap_invalid", 422);
  const cap_micro_usd = args.cap_micro_usd ?? SIGNAL_STUDY_CEILING_MICRO_USD_V1;
  if (typeof args.idempotency_key !== "string" || args.idempotency_key.length < 8 || args.idempotency_key.length > 200) fail("study_request_invalid", 422);
  if (typeof args.name !== "string" || !args.name.trim() || args.name.length > 200) fail("study_request_invalid", 422);
  return shared.transaction(args.database, async client => {
    await shared.lock(client, args.workspace_id);
    await shared.authorize(client, args, "process");
    const replay = (await client.query<{ id: string }>("SELECT id FROM signal_studies WHERE workspace_id=$1 AND receipt->>'idempotency_key'=$2", [args.workspace_id, args.idempotency_key])).rows[0];
    if (replay) return { study_id: replay.id, replayed: true };
    const source = (await client.query<SignalStudyV1>(`SELECT ${STUDY} FROM signal_studies WHERE id=$1 AND workspace_id=$2 AND status='completed'`, [args.source_study_id, args.workspace_id])).rows[0];
    if (!source) fail("study_not_found", 404);
    let template: SignalStudyTemplateV1, lines: SignalStudyDirectionLinesV1 | null;
    try {
      // The study's own template unless another one is passed. One whose questions differ is refused just below.
      template = validateSignalStudyTemplateV1(args.template ?? source.methodology);
      lines = args.direction_lines === undefined || args.direction_lines === null ? null : validateSignalStudyDirectionLinesV1(args.direction_lines, templateRulesOf(template, source.cut));
    } catch { fail("study_request_invalid", 422); }
    // Every question has to be the one already answered, read the same way, or the motives and their members would not be these.
    const before = compileSignalStudyAxesV1(source.methodology, source.subject, source.cut.market, source.cut.stance), now = compileSignalStudyAxesV1(template, source.subject, source.cut.market, source.cut.stance);
    const same = (["direction", "opposition", "target", "use", "market"] as const).every(role => before[role]?.question_digest === now[role]?.question_digest)
      && sameJson(template.motive_question, source.methodology.motive_question) && template.instructions === source.methodology.instructions
      && template.rules.direction_probability_of === source.methodology.rules.direction_probability_of
      && sameJson(cutRulesLike(template.rules.cut, source.methodology.rules.cut), source.methodology.rules.cut);
    if (!same) fail("study_recount_questions_differ", 422);
    // The line a post is a member of a motive from may come down, and only on its own. A post with a direction is asked
    // its closest motives whatever that line is, so a lower one reads more of the answers already paid and asks nothing.
    // It moves with no other rule and no line of direction, so what the count shows is the effect of that line alone.
    // A higher one is refused: a motive set aside for matching another under the lower line would not come back.
    const lineWas = source.methodology.rules.motive_approval_min, lineIs = template.rules.motive_approval_min;
    if (lineIs !== lineWas) {
      // The cut was compared just above.
      const { motive_approval_min: _is, cut: _cutIs, ...rulesAre } = template.rules, { motive_approval_min: _was, cut: _cutWas, ...rulesWere } = source.methodology.rules;
      if (lineIs > lineWas || lines || !sameJson(rulesAre, rulesWere)) fail("study_recount_questions_differ", 422);
    }
    // A line of direction can only leave posts out. One lower than the study ran with would count posts that were
    // never asked their motives, so it is refused: that change needs a study of its own.
    const ran = signalStudyRulesOfV1(source), asked = signalStudyRulesWithLinesV1(templateRulesOf(template, source.cut), lines);
    if (["trigger", "barrier", "mixed"].some(direction => (signalStudyDirectionLineV1(asked, direction) ?? 0) < (signalStudyDirectionLineV1(ran, direction) ?? 0))
      || JSON.stringify(signalStudyGroupUsesV1(asked)) !== JSON.stringify(signalStudyGroupUsesV1(ran))) fail("study_recount_widens_the_count", 422);
    // What the count was made from and with: the template of the study it comes from and its own, and the line of each.
    // A count keeps the motives its source ended with. One the source set aside for holding too few posts might hold enough
    // under a lower line, and the count does not bring it back: it is named here, so the count is not read as all a study
    // made with this template would find.
    const small = (source.state.motive_support as { too_small?: Array<{ motive_key?: unknown }> } | undefined)?.too_small ?? [];
    const recounted = { template_of_source: source.methodology.version, template: template.version, motive_approval_min_of_source: lineWas, motive_approval_min: lineIs,
      ...(lineIs < lineWas ? { set_aside_for_size_not_reconsidered: small.flatMap(item => typeof item?.motive_key === "string" ? [item.motive_key] : []) } : {}) };
    const { direction_lines: _earlier, ...kept } = source.cut;
    const cut: SignalStudyCutV1 = { ...kept, ...(lines ? { direction_lines: lines } : {}) }, id = randomUUID();
    // The scope travels with the posts it kept, so the count says what its cut was made of. So does the base the study
    // was counted on: a recount asks nothing, so it counts the posts the finished study asked about, not the ones the
    // brand's lines would leave today.
    const carried = Object.fromEntries(["groups", "naming", "pool_roots", "pool_discovery_only_roots", "checks", "contrast_done", "lexicon_matched", "scope_lexicon",
      "category_topics", "scope_parent", "scope_outside", "grouping", "motive_support", "motive_support_before_contrast", "market_pages", "market_placement", "market_provider", "market_confirmed", "market_local",
      "category_base"].flatMap(key => key in source.state ? [[key, source.state[key]]] : []));
    await client.query(`INSERT INTO signal_studies(id,workspace_id,base_map_id,configuration_id,lexicon_revision,name,methodology,subject,cut,step,state,cap_micro_usd,requested_by_user_id,receipt)
      VALUES($1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb,$9::jsonb,'members_confirmed',$10::jsonb,$11,$12,$13::jsonb)`,
      [id, args.workspace_id, source.base_map_id, source.configuration_id, source.lexicon_revision, args.name.trim(), JSON.stringify(template), JSON.stringify(source.subject),
        JSON.stringify(cut), JSON.stringify({ ...carried, recount_of: source.id, recount: recounted }), cap_micro_usd, args.actor_user_id,
        JSON.stringify({ idempotency_key: args.idempotency_key, recount_of: source.id, ...recounted })]);
    await client.query(`INSERT INTO signal_study_motives(study_id,motive_key,wording,layer,permission,layer_record,group_keys,centroid,question_id)
      SELECT $1,motive_key,wording,'unclear','no_permission','{}'::jsonb,group_keys,centroid,question_id FROM signal_study_motives WHERE study_id=$2`, [id, source.id]);
    await client.query("INSERT INTO signal_study_lexicon_matches(study_id,root_id) SELECT $1,root_id FROM signal_study_lexicon_matches WHERE study_id=$2", [id, source.id]);
    return { study_id: id, replayed: false };
  });
}

export async function claimSignalStudyV1(database: Database, study_id?: string, previousWorkspace?: string): Promise<SignalStudyV1 | null> {
  return (await database.query<SignalStudyV1>(`UPDATE signal_studies SET status='running',lease_token=gen_random_uuid(),lease_until=now()+${LEASE},
    started_at=COALESCE(started_at,now()),updated_at=now()
    WHERE id=(SELECT id FROM signal_studies WHERE status IN('queued','running') AND step <> 'plan_ready' AND ($1::uuid IS NULL OR id=$1)
      AND (NOT methodology ? 'author' OR coalesce((SELECT f.enabled FROM signal_workspaces w JOIN noisia_features f
        ON f.feature='studies' AND (f.organization_id IS NULL OR f.organization_id=w.organization_id)
        WHERE w.id=signal_studies.workspace_id ORDER BY f.organization_id NULLS LAST LIMIT 1),true))
      AND (lease_until IS NULL OR lease_until<now()) ORDER BY (workspace_id=$2::uuid),updated_at,id LIMIT 1 FOR UPDATE SKIP LOCKED) RETURNING ${STUDY}`, [study_id ?? null, previousWorkspace ?? null])).rows[0] ?? null;
}
export async function renewSignalStudyV1(database: Database, study: Pick<SignalStudyV1, "id" | "lease_token">) {
  return (await database.query(`UPDATE signal_studies SET lease_until=now()+${LEASE},updated_at=now() WHERE id=$1 AND lease_token=$2 AND status='running'`,
    [study.id, study.lease_token])).rowCount === 1;
}
export async function releaseSignalStudyV1(database: Database, study: Pick<SignalStudyV1, "id" | "lease_token">) {
  await database.query("UPDATE signal_studies SET lease_token=NULL,lease_until=NULL,updated_at=now() WHERE id=$1 AND lease_token=$2", [study.id, study.lease_token]);
}
export async function finishSignalStudyV1(database: Database, study: Pick<SignalStudyV1, "id" | "lease_token">,
  outcome: { status: "completed" | "failed"; error_code?: string | null; output?: Record<string, unknown> }) {
  await database.query(`UPDATE signal_studies SET status=$3,error_code=$4,output=COALESCE($5::jsonb,output),step=CASE WHEN $3='completed' THEN 'published' ELSE step END,
    lease_token=NULL,lease_until=NULL,completed_at=now(),updated_at=now() WHERE id=$1 AND lease_token=$2`,
    [study.id, study.lease_token, outcome.status, outcome.error_code ?? null, outcome.output ? json(outcome.output) : null]);
}
/** Counts an unexpected failure of a step, so a study is tried again a few times before it is given up. */
export async function countSignalStudyStumbleV1(database: Database, study: Pick<SignalStudyV1, "id" | "lease_token">): Promise<number> {
  const row = (await database.query<{ stumbles: number }>(`UPDATE signal_studies SET receipt=jsonb_set(receipt,'{stumbles}',to_jsonb(COALESCE((receipt->>'stumbles')::int,0)+1),true),
    updated_at=now() WHERE id=$1 AND lease_token=$2 RETURNING (receipt->>'stumbles')::int stumbles`, [study.id, study.lease_token])).rows[0];
  return row?.stumbles ?? Number.MAX_SAFE_INTEGER;
}
/**
 * Puts a failed study back in the queue. Finished steps and paid answers are
 * kept. A JEV pass that did not complete is requested again, and only what is
 * still pending in it is asked.
 */
export async function requeueSignalStudyV1(database: Database, study_id: string): Promise<boolean> {
  if (!uuid.test(study_id)) return false;
  return shared.transaction(database, async client => {
    const study = (await client.query<{ runs: Record<string, string> | null }>("SELECT state->'runs' runs FROM signal_studies WHERE id=$1 AND status='failed' FOR UPDATE", [study_id])).rows[0];
    if (!study) return false;
    // Older workers wrote a paid failure at the successful answer key. Keep
    // its receipt under its dispatch number, freeing only the failed step.
    await client.query(`UPDATE signal_studies s SET state=jsonb_set(state,'{answers}',(
        SELECT jsonb_object_agg(CASE WHEN entry.value->'output'='null'::jsonb AND entry.value ? 'error'
          THEN entry.key||':billed:'||(SELECT count(*) FROM jsonb_object_keys(s.state->'answers') AS k
            WHERE starts_with(k,entry.key||':sent:')) ELSE entry.key END,entry.value)
        FROM jsonb_each(s.state->'answers') AS entry))
      WHERE id=$1 AND EXISTS(SELECT FROM jsonb_each(state->'answers') e
        WHERE e.value->'output'='null'::jsonb AND e.value ? 'error')`,[study_id]);
    const ids = Object.values(study.runs ?? {});
    const usable = new Set(ids.length ? (await client.query<{ id: string }>("SELECT id FROM signal_listening_runs WHERE id=ANY($1::uuid[]) AND status IN('queued','running','completed')",
      [ids])).rows.map(row => row.id) : []);
    await client.query(`UPDATE signal_studies SET status='queued',error_code=NULL,completed_at=NULL,lease_token=NULL,lease_until=NULL,
      state=jsonb_set(state,'{runs}',$2::jsonb,true)-'attempts',receipt=receipt-'stumbles',updated_at=now() WHERE id=$1`,
      [study_id, JSON.stringify(Object.fromEntries(Object.entries(study.runs ?? {}).filter(([, id]) => usable.has(id))))]);
    return true;
  });
}
/** Match only the outstanding dispatch to its provider statement. A
 * continuation is separate so recording a receipt cannot itself spend. */
export async function reconcileStudyDispatch(args: {
  database: Database; workspace_id: string; actor_user_id: string; study_id: string;
  dispatch: string; receipt: string; cost_micro_usd: number;
}) {
  const { dispatch, receipt, cost_micro_usd: cost } = args;
  const layer=/^post_layers_[abc]:sent:[1-9]\d*$/u.test(dispatch);
  const edition=/^edition_xl:sent:([1-9]\d{0,8})$/u.exec(dispatch);
  if (!uuid.test(args.study_id) || (!edition && !layer && !/^(?:book|net)_[^:]{1,160}:sent:[1-9]\d*$/u.test(dispatch))
    || !/^[\w.-]{1,128}$/u.test(receipt) || !Number.isSafeInteger(cost) || cost < 0) fail("study_receipt_invalid",422);
  return shared.transaction(args.database, async client => {
    if(edition)await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))",["study-example:"+args.workspace_id]);
    await shared.authorize(client, args, "process");
    if(layer){
      const marker=dispatch.replace(":sent:",":settled:");
      const response=await client.query(`UPDATE signal_studies
        SET state=jsonb_set(state,ARRAY['answers',$4::text],$5::jsonb),spent_micro_usd=spent_micro_usd+$6,
          error_code=CASE WHEN error_code='study_author_delivery_unknown' THEN 'study_review_unreachable' ELSE error_code END,
          updated_at=now()
        WHERE id=$1 AND workspace_id=$2 AND status IN ('completed','failed','canceled')
          AND state->'answers' ? $3 AND NOT (state->'answers' ?| $7::text[])
          AND $6::bigint BETWEEN 0 AND (state->'answers'->$3::text->>'reserve')::bigint
          AND (state->'answers' ? $8 OR (error_code='study_author_delivery_unknown' AND NOT (state->'answers' ? $9)))
          AND NOT EXISTS(SELECT FROM jsonb_each(state->'answers') e WHERE e.value->>'receipt'=$10)`,
        [args.study_id,args.workspace_id,dispatch,marker,json({receipt,cost_micro_usd:cost,actor:args.actor_user_id}),
          cost,[marker,dispatch.replace(":sent:",":unused:"),dispatch.replace(":sent:",":billed:")],
          dispatch.replace(":sent:",":unknown:"),dispatch.split(":sent:")[0],receipt]);
      if(response.rowCount!==1)fail("study_receipt_conflict");
      return {reconciled:true};
    }
    if(edition){
      // A crash may leave only :sent:. Never reconcile a request that can
      // still return within the two-minute transport deadline.
      const marker={receipt,cost_micro_usd:cost,actor:args.actor_user_id};
      const job=await client.query(`UPDATE study_writing_jobs SET status='rejected',
        spent_micro_usd=$4,receipt=$5,settled_at=clock_timestamp()
        WHERE workspace_id=$1 AND study_id=$2 AND attempt=$3 AND $4::bigint BETWEEN 0 AND reserved_micro_usd AND
          (status='unknown' OR (status='dispatched' AND dispatched_at<clock_timestamp()-interval '3 minutes'))
          AND EXISTS(SELECT FROM users WHERE id=$6 AND user_type='noisia_internal' AND status='active')`,
        [args.workspace_id,args.study_id,Number(edition[1]),cost,marker,args.actor_user_id]);
      if(job.rowCount!==1)fail("study_receipt_conflict");
      const settled=await client.query(`UPDATE signal_studies SET state=jsonb_set(state,ARRAY['answers',$4::text],$5::jsonb),
        spent_micro_usd=spent_micro_usd+$6::bigint,error_code=NULL,updated_at=now()
        WHERE id=$1 AND workspace_id=$2 AND status='completed' AND state->'answers' ? $3::text
          AND NOT (state->'answers' ?| $7::text[])
          AND NOT EXISTS(SELECT FROM jsonb_each(state->'answers') e WHERE e.value->>'receipt'=$8 OR e.value->>'request'=$8)`,
        [args.study_id,args.workspace_id,dispatch,dispatch.replace(":sent:",":settled:"),marker,cost,
          [":settled:",":billed:",":unused:"].map(part=>dispatch.replace(":sent:",part)),receipt]);
      if(settled.rowCount!==1)fail("study_receipt_conflict");
      return {reconciled:true};
    }
    const result = await client.query(`UPDATE signal_studies
      SET state=jsonb_set(state,ARRAY['answers',$4::text],$5::jsonb),
        spent_micro_usd=spent_micro_usd+$6::bigint,error_code='study_review_unreachable',updated_at=now()
      WHERE id=$1 AND workspace_id=$2 AND status='failed' AND error_code='study_author_delivery_unknown'
        AND state->'answers' ? $3::text AND NOT (state->'answers' ?| $7::text[])
        AND $6::bigint BETWEEN 0 AND (state->'answers'->$3::text->>'reserve')::bigint
        AND NOT EXISTS (SELECT FROM jsonb_each(state->'answers') e WHERE e.value->>'receipt'=$8)`,
      [args.study_id,args.workspace_id,dispatch,dispatch.replace(":sent:",":settled:"),
        json({receipt,cost_micro_usd:cost,actor:args.actor_user_id}),cost,
        [dispatch.split(":sent:")[0], ...[":settled:",":billed:",":unused:"].map(marker=>dispatch.replace(":sent:",marker))],receipt]);
    if (result.rowCount !== 1) fail("study_receipt_conflict");
    return { reconciled:true };
  });
}
/** A study that stopped because it reached its ceiling is paused, not lost: every other failure is a failure. */
export const SIGNAL_STUDY_PAUSED_ERROR_V1 = "study_cap_reached";
/**
 * Why a stopped study can go on, or null when it cannot.
 * - `ceiling`: it reached its ceiling, in a step of its own or in one of its passes (a pass is given what the study has
 *   left, so a pass that ran out is the study that ran out). Going on moves the ceiling.
 * - `retry`: something outside the study stopped it and may be well again: the database could not be reached or took too
 *   long, the provider of a pass or of the model answered with an error (a key to renew, a balance to pay, an outage),
 *   or a pass failed without saying why. Going on spends nothing that was already paid: finished steps stay, and a pass
 *   asks only what has no answer.
 * A failure of the study's own (its rules were not met, its market does not match, its base is missing) is a result, and
 * a cancelled study was stopped by a person: neither goes on.
 */
export function signalStudyContinuableV1(status: string, error_code: string | null | undefined): "ceiling" | "retry" | null {
  if (status !== "failed" || !error_code) return null;
  if (error_code === SIGNAL_STUDY_PAUSED_ERROR_V1 || error_code === "study_run_cap_reached") return "ceiling";
  return /^study_(?:run_(?:failed|database_unavailable|statement_timeout|jev_http_\d{3})|database_unavailable|statement_timeout|review_http_\d{3}|review_unreachable|agent_answer_(?:invalid|truncated)|agent_refused)$/u.test(error_code) ? "retry" : null;
}
/**
 * Goes on with a study that stopped for a reason it can go on from (`signalStudyContinuableV1`). The study returns to
 * the queue with its finished steps and paid answers. Only when it stopped at its ceiling does the ceiling move, to
 * what it has spent plus another whole ceiling. Asked twice, it is the same: a study that is no longer stopped is left
 * as it is.
 *
 * `cap_micro_usd` is the operator's, as when a study is asked for from the terminal: the ceiling the study goes on
 * under, whatever stopped it. A study has a budget somebody approved, and neither of the two rules above keeps to it: a
 * study stopped from outside comes back with the room it had left, which may not pay for the pass it was in, and one
 * stopped at its ceiling comes back with a whole ceiling more. It is never set below what the study has spent. No
 * screen sends it.
 */
export async function continueSignalStudyV1(args: { database: Database; workspace_id: string; actor_user_id: string; study_id: string; cap_micro_usd?: number; step_estimate?: number }) {
  if (!uuid.test(args.study_id)) fail("study_request_invalid", 422);
  if (args.cap_micro_usd !== undefined && !isSignalSpendCeilingV1(args.cap_micro_usd)) fail("study_cap_invalid", 422);
  const goes = await shared.transaction(args.database, async client => {
    await shared.authorize(client, args, "process");
    const study = (await client.query<{ status: string; error_code: string | null }>(
      "SELECT status,error_code FROM signal_studies WHERE id=$1 AND workspace_id=$2 FOR UPDATE", [args.study_id, args.workspace_id])).rows[0];
    if (!study) fail("study_unavailable", 404);
    const reason = signalStudyContinuableV1(study.status, study.error_code);
    if (reason !== null && args.cap_micro_usd !== undefined) {
      await client.query("UPDATE signal_studies SET cap_micro_usd=GREATEST(spent_micro_usd,$2::bigint),updated_at=now() WHERE id=$1", [args.study_id, args.cap_micro_usd]);
    } else if (reason === "ceiling") {
      await client.query("UPDATE signal_studies SET cap_micro_usd=LEAST($2::bigint,spent_micro_usd+$3::bigint),updated_at=now() WHERE id=$1",
        [args.study_id, SIGNAL_SPEND_CEILING_MAX_MICRO_USD_V1, SIGNAL_STUDY_CEILING_MICRO_USD_V1]);
    }
    if (reason !== null) await client.query(
      "UPDATE signal_studies SET receipt=receipt||jsonb_build_object('step_estimate',$2::bigint,'step_baseline',spent_micro_usd) WHERE id=$1",
      [args.study_id, args.step_estimate ?? null]);
    return reason !== null;
  });
  return { study_id: args.study_id, continued: goes ? await requeueSignalStudyV1(args.database, args.study_id) : false };
}
/** What a study a person stopped is kept with. */
export const SIGNAL_STUDY_CANCELED_ERROR_V1 = "study_canceled";
/**
 * Stops a study that is waiting or running, for good. Its lease is taken away, so whatever the worker is doing for it
 * writes nothing more: its next step finds the study is no longer its own. A pass of the classifier in flight is
 * stopped too, and stops at its next page. What its passes spent up to here is charged to the study, once, so the study
 * says what it cost. Everything paid stays where it is: answers are kept by question and are there for another study.
 * Asked of a study that already ended, it changes nothing.
 */
export async function cancelSignalStudyV1(args: { database: Database; workspace_id: string; actor_user_id: string; study_id: string }) {
  if (!uuid.test(args.study_id)) fail("study_request_invalid", 422);
  return shared.transaction(args.database, async client => {
    await shared.authorize(client, args, "process");
    const study = (await client.query<{ status: string; runs: Record<string, string> | null; charged: Record<string, boolean> | null }>(
      "SELECT status,state->'runs' runs,state->'charged_runs' charged FROM signal_studies WHERE id=$1 AND workspace_id=$2 FOR UPDATE", [args.study_id, args.workspace_id])).rows[0];
    if (!study) fail("study_unavailable", 404);
    if (study.status !== "queued" && study.status !== "running") return { study_id: args.study_id, canceled: false };
    const runs = [...new Set(Object.values(study.runs ?? {}))].filter(id => uuid.test(id));
    if (runs.length) {
      await client.query(`UPDATE signal_listening_runs SET status='canceled',error_code=$3,lease_token=NULL,lease_until=NULL,completed_at=now(),updated_at=now()
        WHERE id=ANY($1::uuid[]) AND workspace_id=$2 AND kind='study' AND status IN('queued','running')`, [runs, args.workspace_id, SIGNAL_STUDY_CANCELED_ERROR_V1]);
    }
    const owed = runs.filter(id => !study.charged?.[id]);
    const spent = owed.length ? (await client.query<{ id: string; spent: number }>(`SELECT id::text,spent_micro_usd::float8 spent FROM signal_listening_runs
      WHERE id=ANY($1::uuid[]) AND workspace_id=$2 AND status NOT IN('queued','running')`, [owed, args.workspace_id])).rows : [];
    await client.query(`UPDATE signal_studies SET status='canceled',error_code=$2,lease_token=NULL,lease_until=NULL,completed_at=now(),updated_at=now(),
      spent_micro_usd=spent_micro_usd+$3,state=jsonb_set(state,'{charged_runs}',COALESCE(state->'charged_runs','{}'::jsonb)||$4::jsonb,true) WHERE id=$1`,
      [args.study_id, SIGNAL_STUDY_CANCELED_ERROR_V1, spent.reduce((sum, run) => sum + Math.ceil(run.spent), 0), JSON.stringify(Object.fromEntries(spent.map(run => [run.id, true])))]);
    return { study_id: args.study_id, canceled: true };
  });
}
/**
 * Sets a study that failed or was stopped aside, so it no longer stands in the list offering to be tried again. Nothing
 * is deleted and nothing of the study changes: what it spent, its passes, its answers and its result stay as they are.
 * The study only keeps who set it aside and when. A study that is waiting, at work or finished is not set aside: the
 * first two are stopped first, and a finished one is a result. Asked twice, it is the same.
 */
export async function discardSignalStudyV1(args: { database: Database; workspace_id: string; actor_user_id: string; study_id: string }) {
  if (!uuid.test(args.study_id)) fail("study_request_invalid", 422);
  return shared.transaction(args.database, async client => {
    await shared.authorize(client, args, "process");
    const study = (await client.query<{ status: string; discarded: boolean }>(
      "SELECT status,receipt ? 'discarded' discarded FROM signal_studies WHERE id=$1 AND workspace_id=$2 FOR UPDATE", [args.study_id, args.workspace_id])).rows[0];
    if (!study) fail("study_unavailable", 404);
    if (study.status !== "failed" && study.status !== "canceled") return { study_id: args.study_id, discarded: false };
    if (!study.discarded) {
      await client.query(`UPDATE signal_studies SET receipt=receipt||jsonb_build_object('discarded',jsonb_build_object('at',clock_timestamp()::text,'by',$2::text)),updated_at=now()
        WHERE id=$1`, [args.study_id, args.actor_user_id]);
    }
    return { study_id: args.study_id, discarded: true };
  });
}
export async function getSignalStudyV1(database: Queryable, study_id: string): Promise<SignalStudyV1 | null> {
  return (await database.query<SignalStudyV1>(`SELECT ${STUDY} FROM signal_studies WHERE id=$1`, [study_id])).rows[0] ?? null;
}
export async function listSignalStudyMotivesV1(database: Queryable, study_id: string): Promise<SignalStudyMotiveRowV1[]> {
  return (await database.query<SignalStudyMotiveRowV1>(`SELECT study_id,motive_key,wording,layer,permission,layer_record,group_keys,question_id::float8 question_id
    FROM signal_study_motives WHERE study_id=$1 ORDER BY motive_key`, [study_id])).rows;
}
/** Moves the study to its next step and merges working data, only while this worker owns it. */
export async function advanceSignalStudyV1(database: Database, study: Pick<SignalStudyV1, "id" | "lease_token">, step: SignalStudyStepV1, state: Record<string, unknown> = {}) {
  const updated = await database.query(`UPDATE signal_studies SET step=$3,state=state||$4::jsonb,lease_until=now()+${LEASE},updated_at=now()
    WHERE id=$1 AND lease_token=$2 AND status='running'`, [study.id, study.lease_token, step, json(state)]);
  if (updated.rowCount !== 1) throw new Error("study_lease_lost");
}
/** Counts an attempt of an agent step before the provider is called. */
export async function beginSignalStudyAgentStepV1(database: Database, study: Pick<SignalStudyV1, "id" | "lease_token">, key: string): Promise<number> {
  const row = (await database.query<{ attempts: number }>(`UPDATE signal_studies SET state=jsonb_set(jsonb_set(state,'{attempts}',COALESCE(state->'attempts','{}'::jsonb),true),
    ARRAY['attempts',$3::text],to_jsonb(COALESCE((state#>>ARRAY['attempts',$3::text])::int,0)+1),true),updated_at=now() WHERE id=$1 AND lease_token=$2
    RETURNING (state#>>ARRAY['attempts',$3::text])::int attempts`, [study.id, study.lease_token, key])).rows[0];
  if (!row) throw new Error("study_lease_lost");
  return row.attempts;
}
/** Stores the answer of an agent step and charges it, in one transaction, before anything is built on it. */
export async function recordSignalStudyAgentAnswerV1(database: Database, study: Pick<SignalStudyV1, "id" | "lease_token">, key: string,
  answer: Record<string, unknown>, cost_micro_usd: number) {
  const stored = await database.query(`UPDATE signal_studies SET state=jsonb_set(jsonb_set(state,'{answers}',COALESCE(state->'answers','{}'::jsonb),true),ARRAY['answers',$3::text],$4::jsonb,true),
    spent_micro_usd=spent_micro_usd+$5,updated_at=now() WHERE id=$1 AND lease_token=$2 AND NOT COALESCE(state->'answers','{}'::jsonb) ? $3::text`,
    [study.id, study.lease_token, key, json(answer), Math.ceil(cost_micro_usd)]);
  if (stored.rowCount !== 1) throw new Error("study_lease_lost");
}
export async function chargeSignalStudyV1(database: Database, study: Pick<SignalStudyV1, "id">, micro_usd: number) {
  await database.query("UPDATE signal_studies SET spent_micro_usd=spent_micro_usd+$2,updated_at=now() WHERE id=$1", [study.id, Math.ceil(micro_usd)]);
}

async function studyConfiguration(database: Queryable, study: Pick<SignalStudyV1, "configuration_id" | "workspace_id">): Promise<SignalListeningConfigurationV1> {
  const row = (await database.query<{ configuration: SignalListeningConfigurationV1 }>(
    "SELECT configuration FROM signal_listening_configurations WHERE id=$1 AND workspace_id=$2", [study.configuration_id, study.workspace_id])).rows[0];
  if (!row) throw new Error("study_configuration_unavailable");
  return validateSignalListeningConfigurationV1(row.configuration);
}
/** A study made before its template counted a market counts no market again: the market rule is left out of the comparison. */
function cutRulesLike(cut: SignalStudyTemplateV1["rules"]["cut"], source: SignalStudyTemplateV1["rules"]["cut"]) {
  if (source.market) return cut;
  const { market: _market, ...rest } = cut;
  return rest;
}
/** With a market, the cut also returns `ask_market`: true where neither the provider nor the page places the post. */
type Cut = { sql: string; params: unknown[]; market: SignalStudyCutMarketV1 | null };
/** The brand's market question in a statement: the numbers of the parameters that hold its id and the country of each option. */
type BrandPlace = { question: number; countries: number };
/**
 * The country the brand's own market question gives a mention (`place.brand`), over a joined `mention`: the option its
 * answer chose, when that option names a country. Only an answer given for the text the mention has today. Nothing
 * when the study does not read that question: the statement is then the one it always was.
 */
const brandSql = (brand?: BrandPlace) => !brand ? ""
  : `${signalMentionBrandCountrySqlV1({ workspace: "$1", map: "$2", question: `$${brand.question}`, countries: `$${brand.countries}` })} brand,`;
/** The country a mention is placed in: the brand's question first when the study reads it, then the provider, then the
 * page. The rule is the one every reader of a mention's country shares (`signalMentionCountrySqlV1`). */
const countrySql = (brand: unknown) => signalMentionCountrySqlV1({ brand: brand ? "place.brand" : null, provider: "place.provider", page: "place.page_country" });
/**
 * The brand's market question as a study reads it: its id among the workspace's questions and the country of each
 * option. Null when the template does not read it, when the configuration the study was made with has no such question,
 * or when the listening never asked it: the study then places its mentions as it did before.
 */
export async function readSignalStudyBrandMarketV1(database: Queryable, study: Pick<SignalStudyV1, "cut" | "configuration_id" | "workspace_id">):
  Promise<{ key: string; question_id: number; countries: Record<string, string> } | null> {
  if (study.cut.market?.brand_question !== "first") return null;
  const configuration = await studyConfiguration(database, study), market = signalListeningMarketQuestionV1(configuration);
  if (!market || !Object.keys(market.countries).length) return null;
  const asked = compileSignalListeningConfigurationV1(configuration).choices.find(choice => choice.label === `question:${market.key}`);
  const id = asked ? (await shared.questionIds(database, study.workspace_id, [asked.question_digest])).get(asked.question_digest) : undefined;
  return id === undefined ? null : { key: market.key, question_id: Number(id), countries: market.countries };
}
const brandParams = (brand: { question_id: number; countries: Record<string, string> } | null) => brand ? [brand.question_id, JSON.stringify(brand.countries)] : [];
/**
 * Where each post of the cut is placed, over a joined `mention`: the country the provider gives (`place.provider`), the
 * country its page or account took when the study started (`place.page_country`), and the answer to where its speaker
 * is (`market`). Its parameters follow the cut's own, from `n + 1`: countries, page pattern, pages, market question, and
 * the line an answer that the speaker is elsewhere must reach to leave a post out.
 */
const placeSql = (n: number, root: string, brand?: BrandPlace) => `CROSS JOIN LATERAL (SELECT ${brandSql(brand)}${SIGNAL_MENTION_PROVIDER_COUNTRY_SQL_V1} provider,
    ${signalMentionPageCountrySqlV1({ pattern: `$${n + 2}`, pages: `$${n + 3}` })} page_country) place
  JOIN signal_mass_labeling_items placed ON placed.workspace_id=$1 AND placed.map_id=$2 AND placed.root_id=${root}
  LEFT JOIN signal_listening_answers market ON market.question_id=$${n + 4} AND market.root_id=${root} AND market.workspace_id=$1
    AND market.input_sha=decode(substr(placed.input_digest,8),'hex')`;
const marketParams = (study: SignalStudyV1, market: SignalStudyCutMarketV1, question_id: number | undefined) =>
  [market.countries, SIGNAL_STUDY_PAGE_PATTERN_V1, JSON.stringify(study.state.market_pages ?? {}), question_id ?? -1, market.elsewhere_min];
/** The cut as SQL: consumer voice that talks about the category, inside the period. Its first two parameters are the workspace and the map. */
/** The same placing for a cut whose market only labels: the provider's country and the page's. `pattern` and `pages` are
 * the numbers of their parameters. */
const placedSql = (pattern: number, pages: number, brand?: BrandPlace) => `CROSS JOIN LATERAL (SELECT ${brandSql(brand)}${SIGNAL_MENTION_PROVIDER_COUNTRY_SQL_V1} provider,
    ${signalMentionPageCountrySqlV1({ pattern: `$${pattern}`, pages: `$${pages}` })} page_country) place`;
/** What speaks for the market among the posts nobody places, kept with a study whose request named its countries. */
export type SignalStudyMarketLocalV1 = { pages: string[]; terms: string[]; known: { pages: number; terms: number } };
const marketLocal = (study: SignalStudyV1): SignalStudyMarketLocalV1 | null => {
  const local = study.state.market_local as Partial<SignalStudyMarketLocalV1> | undefined;
  return local && Array.isArray(local.pages) && Array.isArray(local.terms) ? local as SignalStudyMarketLocalV1 : null;
};
/** The parameters of the local pages and terms, after the market's own: `n + 6` and `n + 7`. */
const localParams = (local: SignalStudyMarketLocalV1) => [JSON.stringify(Object.fromEntries(local.pages.map(page => [page, true]))), local.terms];
const localPageSql = (n: number) => `COALESCE($${n + 6}::jsonb ? ${signalStudyPageSqlV1("mention.url", `$${n + 2}`)},false)`;
const localTermSql = (n: number) => `(cardinality($${n + 7}::text[])>0 AND signal_mass_labeling_category_matches_v1(mention.text_clean,$${n + 7}::text[]))`;
/** The population a study's base was resolved on: the study's own, not the one of a loop. Named in its receipt. */
export type SignalStudyBaseScopeV1 = Partial<typeof studyFocus> & { map_id: string; configuration_id: string; lexicon_revision: number };
/** The base as a study keeps it, in its working state, which no screen reads: the list of mentions that left never
 * leaves the workers. What the study publishes of it is the universe, with the digest of that list. */
type KeptBase = SignalCategoryBaseV1 & { scope: SignalStudyBaseScopeV1 };
const keptBase = (study: Pick<SignalStudyV1, "state">): KeptBase | null => {
  const kept = study.state.category_base as KeptBase | undefined;
  return kept?.contract_version === "signal-category-base-v1" ? kept : null;
};
/**
 * The base a study counts on, fixed when the study starts and the same until it ends: the mentions that left the
 * category for the lines the brand had on at that moment. It is resolved on the study's own map, configuration and
 * lexicon. A study made with a template that does not count on the base has none and nothing is read.
 */
export async function fixSignalStudyBaseV1(database: Database, study: SignalStudyV1): Promise<SignalCategoryUniverseV1 | null> {
  if (study.cut.base !== "category_not_passing") return null;
  const kept = keptBase(study);
  if (kept) return kept.universe;
  if (study.cut.studio_focus && study.cut.studio_focus !== studyFocus.studio_focus) throw new Error("study_base_invalid");
  const scope = { map_id: study.base_map_id, configuration_id: study.configuration_id, lexicon_revision: study.lexicon_revision,
    ...(study.cut.studio_focus ? studyFocus : {}) };
  const resolved = study.cut.studio_focus
    ? await studioStudyBase(database, study.workspace_id, study.base_map_id)
    : await resolveSignalCategoryBaseV1(database, { workspace_id: study.workspace_id, ...scope });
  // Whoever writes first fixes it, and what is stored is what counts: a retry, or a step that read the study before the
  // base was there, resolves its own and then takes the stored one. A fixed base is never written over.
  const fixed = (await database.query<{ base: KeptBase | null }>(`UPDATE signal_studies SET state=state||jsonb_build_object('category_base',$3::jsonb),lease_until=now()+${LEASE},updated_at=now()
    WHERE id=$1 AND lease_token=$2 AND status='running' AND NOT state ? 'category_base' RETURNING state->'category_base' base`,
    [study.id, study.lease_token, json({ ...resolved, scope })])).rows[0]?.base
    ?? (await database.query<{ base: KeptBase | null }>("SELECT state->'category_base' base FROM signal_studies WHERE id=$1", [study.id])).rows[0]?.base;
  // Nothing written and nothing stored: this worker no longer owns the study.
  if (!fixed) throw new Error("study_lease_lost");
  study.state = { ...study.state, category_base: fixed };
  return fixed.universe;
}
/** What a study publishes of its base: the universe, with the digest of the list, and what it was resolved on. */
export function signalStudyBaseReceiptV1(study: Pick<SignalStudyV1, "state" | "cut">): { universe: SignalCategoryUniverseV1; resolved_on: SignalStudyBaseScopeV1 } | null {
  const kept = study.cut.base === "category_not_passing" ? keptBase(study) : null;
  return kept ? { universe: kept.universe, resolved_on: kept.scope } : null;
}
/**
 * The cut of a study. `read` matters only from r16b-v3.8, where the market no longer cuts by itself: `ask` is every
 * post of the cut before its market, to ask those nobody places where their writer is; `count` is the cut the study
 * counts, which in a study whose request named its countries needs what that pass found.
 *
 * From r16b-v3.9 the cut is taken on the base of the category: the mentions that left it are taken out here, in the one
 * place every reader of the cut passes through. `whole` asks for the cut before that, only to say both figures.
 */
async function cutOf(database: Queryable, study: SignalStudyV1, read: "count" | "ask" = "count", whole = false): Promise<Cut> {
  const cut = await wholeCutOf(database, study, read);
  if (study.cut.base !== "category_not_passing" || whole) return cut;
  const kept = keptBase(study);
  // A study that counts on the base and has none fixed does not count on the whole category instead.
  if (!kept) throw new Error("study_base_not_fixed");
  if (kept.universe.leaving_digest !== signalCategoryLeavingDigestV1(kept.leaving_roots)) throw new Error("study_base_invalid");
  return { ...cut, params: [...cut.params, [...kept.leaving_roots]],
    sql: `SELECT on_whole.* FROM (${cut.sql}) on_whole WHERE NOT on_whole.root_id=ANY($${cut.params.length + 1}::uuid[])` };
}
async function wholeCutOf(database: Queryable, study: SignalStudyV1, read: "count" | "ask" = "count"): Promise<Cut> {
  const compiled = compileSignalListeningConfigurationV1(await studyConfiguration(database, study));
  const market = signalStudyCutMarketV1(study.cut), asked = market ? compileSignalStudyAxesV1(study.methodology, study.subject, market).market : undefined;
  const ids = await shared.questionIds(database, study.workspace_id, [compiled.base.voice.question_digest, compiled.base.promotion.question_digest,
    ...(asked ? [asked.question_digest] : [])]);
  // A scoped cut was worked out when its study started and is kept with it: its own lexicon, or the brand's widened with
  // the topics of the category. The brand's lexicon over private people is read where the listening keeps it.
  const own = signalStudyCutIsScopedV1(study.cut);
  const voices = Object.entries(study.cut.also_voices ?? {}).filter((entry): entry is [string, number] => typeof entry[1] === "number");
  const base = [study.workspace_id, study.base_map_id, ids.get(compiled.base.voice.question_digest) ?? -1, ids.get(compiled.base.promotion.question_digest) ?? -1,
    SIGNAL_LISTENING_CONSUMER_CUT_V1.voice, study.cut.promotion_max, own ? study.id : study.lexicon_revision, study.cut.start_at, study.cut.end_at,
    ...(voices.length ? [JSON.stringify(Object.fromEntries(voices))] : [])];
  // Other voices count with their own ceiling of promotion; private people keep the cut's. Without them the SQL is the one
  // studies made before r16b-v3.6 ran with, word for word.
  const speaks = voices.length ? "(voice.choice=$5 OR $10::jsonb ? voice.choice)" : "voice.choice=$5";
  const ceiling = voices.length ? "COALESCE(($10::jsonb->>voice.choice)::real,$6)" : "$6";
  // Same consumer rule either way; only the lexicon that says what the posts are about changes.
  const consumer = own ? `SELECT item.root_id FROM signal_mass_labeling_items item
    JOIN signal_study_lexicon_matches lexical ON lexical.study_id=$7::uuid AND lexical.root_id=item.root_id
    JOIN signal_mass_labeling_root_segments segment ON segment.map_id=item.map_id AND segment.root_id=item.root_id
    JOIN signal_listening_answers voice ON voice.question_id=$3 AND voice.root_id=item.root_id AND voice.workspace_id=item.workspace_id
      AND ${speaks} AND voice.input_sha=decode(substr(item.input_digest,8),'hex')
    JOIN signal_listening_answers promotion ON promotion.question_id=$4 AND promotion.root_id=item.root_id
      AND promotion.workspace_id=item.workspace_id AND promotion.probability<=${ceiling} AND promotion.input_sha=decode(substr(item.input_digest,8),'hex')
    WHERE item.workspace_id=$1 AND item.map_id=$2 AND NOT segment.hashtag_only` : shared.consumerRootsSql(3);
  const period = "($8::timestamptz IS NULL OR mention.published_at>=$8::timestamptz) AND ($9::timestamptz IS NULL OR mention.published_at<$9::timestamptz)";
  if (!market) return { market, params: base, sql: `SELECT consumer.root_id FROM (${consumer}) consumer
    JOIN mentions mention ON mention.workspace_id=$1 AND mention.id=consumer.root_id
    WHERE ${period}` };
  const n = base.length, mode = signalStudyMarketModeV1(market);
  const brand = await readSignalStudyBrandMarketV1(database, study), country = countrySql(brand);
  // The country is a label: nothing leaves for it, and the posts nobody places are asked where they are with the three
  // questions. For a market the request chose, this is whom its own pass asks.
  if (mode === "label" || (mode === "chosen" && read === "ask")) return { market, params: [...base, SIGNAL_STUDY_PAGE_PATTERN_V1, JSON.stringify(study.state.market_pages ?? {}), ...brandParams(brand)],
    sql: `SELECT consumer.root_id,${country} IS NULL ask_market FROM (${consumer}) consumer
    JOIN mentions mention ON mention.workspace_id=$1 AND mention.id=consumer.root_id
    ${placedSql(n + 1, n + 2, brand ? { question: n + 3, countries: n + 4 } : undefined)}
    WHERE ${period}` };
  // The request named the countries. A post placed in the market stays and one placed elsewhere leaves. One nobody
  // places stays when its writer says they are in the market, or when it names a local term of the lexicon or sits on a
  // local page; never when its writer is surely elsewhere. Nobody is left to ask.
  if (mode === "chosen") {
    const local = marketLocal(study);
    if (!local) throw new Error("study_market_not_placed");
    return { market, params: [...base, ...marketParams(study, market, asked && ids.get(asked.question_digest)), ...localParams(local), ...brandParams(brand)],
      sql: `SELECT consumer.root_id,false ask_market FROM (${consumer}) consumer
    JOIN mentions mention ON mention.workspace_id=$1 AND mention.id=consumer.root_id
    ${placeSql(n, "consumer.root_id", brand ? { question: n + 8, countries: n + 9 } : undefined)}
    WHERE ${period} AND (${country}=ANY($${n + 1}::text[]) OR (${country} IS NULL
      AND (market.choice IS DISTINCT FROM 'elsewhere' OR market.probability<$${n + 5}::real)
      AND (market.choice IS NOT DISTINCT FROM 'in_market' OR ${localPageSql(n)} OR ${localTermSql(n)})))` };
  }
  // Studies made before r16b-v3.8. A post placed in the market stays; one placed elsewhere leaves; one nobody places stays
  // unless its speaker is surely elsewhere.
  return { market, params: [...base, ...marketParams(study, market, asked && ids.get(asked.question_digest))],
    sql: `SELECT consumer.root_id,${country} IS NULL ask_market FROM (${consumer}) consumer
    JOIN mentions mention ON mention.workspace_id=$1 AND mention.id=consumer.root_id
    ${placeSql(n, "consumer.root_id")}
    WHERE ${period} AND (${country}=ANY($${n + 1}::text[]) OR (${country} IS NULL
      AND (market.choice IS DISTINCT FROM 'elsewhere' OR market.probability<$${n + 5}::real)))` };
}
/**
 * Places the pages and accounts of the workspace once, when a study with a market starts: a page takes the country most
 * of its posts carry, when at least `page_min_known` carry one and `page_min_share` of them agree. Only pages that also
 * hold posts without a country are kept: those are the posts it places. Kept with the study, so its cut does not move
 * when posts are imported later.
 */
export async function placeSignalStudyMarketPagesV1(database: Queryable, study: SignalStudyV1): Promise<{ pages: Record<string, string>;
  placement: { known_pages: number; placed_pages: number; in_market_pages: number } } | null> {
  const market = signalStudyCutMarketV1(study.cut);
  if (!market) return null;
  const rows = (await database.query<{ page: string; country: string | null; known: number }>(`WITH known AS MATERIALIZED (
      SELECT page,(array_agg(country ORDER BY n DESC,country))[1] country,sum(n)::int known,max(n)::float8/sum(n) share FROM (
        SELECT ${signalStudyPageSqlV1("url", "$2")} page,upper(btrim(country)) country,count(*)::int n FROM mentions
        WHERE workspace_id=$1 AND NULLIF(btrim(country),'') IS NOT NULL AND url ~* $2 GROUP BY 1,2) counted GROUP BY page),
    wanted AS MATERIALIZED (SELECT DISTINCT ${signalStudyPageSqlV1("url", "$2")} page FROM mentions
      WHERE workspace_id=$1 AND NULLIF(btrim(country),'') IS NULL AND url ~* $2)
    SELECT known.page,CASE WHEN known.known>=$3 AND known.share>=$4 THEN known.country END country,known.known FROM known JOIN wanted ON wanted.page=known.page ORDER BY known.page`,
    [study.workspace_id, SIGNAL_STUDY_PAGE_PATTERN_V1, market.page_min_known, market.page_min_share])).rows;
  const pages = Object.fromEntries(rows.flatMap(row => row.country ? [[row.page, row.country]] : []));
  return { pages, placement: { known_pages: rows.length, placed_pages: Object.keys(pages).length,
    in_market_pages: Object.values(pages).filter(country => market.countries.includes(country)).length } };
}
/**
 * What speaks for the market among the posts nobody places, for a study whose request named its countries. Worked out
 * once, after those posts were asked where their writer is, and kept with the study.
 * - Pages: a page or account that holds posts without a country is local when, of its posts that are known to be
 *   somewhere (the provider says where, or the writer does), enough are known and enough of them are in the market.
 * - Terms: a term of the study's lexicon is local when enough of the posts the provider places name it and enough of
 *   those are in the market. Read in pages: one statement over every post does not fit in the timeout of a real brand.
 */
export async function placeSignalStudyMarketLocalV1(database: Database, study: SignalStudyV1, heartbeat: () => Promise<unknown> = async () => undefined, page = 4000): Promise<SignalStudyMarketLocalV1 | null> {
  const market = signalStudyCutMarketV1(study.cut);
  if (!market || signalStudyMarketModeV1(market) !== "chosen") return null;
  const asked = compileSignalStudyAxesV1(study.methodology, study.subject, market).market!;
  const question = (await shared.questionIds(database, study.workspace_id, [asked.question_digest])).get(asked.question_digest) ?? -1;
  const pageOf = signalStudyPageSqlV1("mention.url", "$3");
  const pages = (await database.query<{ page: string; local: boolean }>(`WITH wanted AS MATERIALIZED (SELECT DISTINCT ${pageOf} page FROM mentions mention
      WHERE mention.workspace_id=$1 AND NULLIF(btrim(mention.country),'') IS NULL AND mention.url ~* $3),
    known AS MATERIALIZED (
      SELECT ${pageOf} page,upper(btrim(mention.country))=ANY($4::text[]) home FROM mentions mention
      WHERE mention.workspace_id=$1 AND NULLIF(btrim(mention.country),'') IS NOT NULL AND mention.url ~* $3
      UNION ALL
      SELECT ${pageOf},answer.choice='in_market' FROM signal_mass_labeling_items item
      JOIN mentions mention ON mention.workspace_id=item.workspace_id AND mention.id=item.root_id AND NULLIF(btrim(mention.country),'') IS NULL AND mention.url ~* $3
      JOIN signal_listening_answers answer ON answer.question_id=$5 AND answer.root_id=item.root_id AND answer.workspace_id=item.workspace_id
        AND answer.input_sha=decode(substr(item.input_digest,8),'hex') AND (answer.choice='in_market' OR (answer.choice='elsewhere' AND answer.probability>=$8::real))
      WHERE item.workspace_id=$1 AND item.map_id=$2)
    SELECT known.page,(count(*)>=$6 AND (count(*) FILTER (WHERE known.home))::float8/count(*)>=$7) local FROM known JOIN wanted ON wanted.page=known.page
    GROUP BY known.page ORDER BY known.page`,
    [study.workspace_id, study.base_map_id, SIGNAL_STUDY_PAGE_PATTERN_V1, market.countries, question, market.page_min_known, market.page_min_share, market.elsewhere_min])).rows;
  await heartbeat();
  const terms = [...new Set(study.cut.lexicon_terms?.length ? study.cut.lexicon_terms : (await studyConfiguration(database, study)).lexicon_terms)];
  const counts = new Map(terms.map(term => [term, { term, placed: 0, in_market: 0 }]));
  const last = terms.length ? await lastOrdinal(database, study) : 0, scoped = signalStudyCutIsScopedV1(study.cut);
  for (let from = 0; from < last; from += page) {
    // The text is made comparable once per post; each term is then one pattern over it.
    for (const row of (await database.query<{ term: string; placed: number; in_market: number }>(`WITH body AS MATERIALIZED (
        SELECT signal_mass_labeling_lexical_text_v1(mention.text_clean) body,upper(btrim(mention.country))=ANY($5::text[]) home FROM signal_mass_labeling_items item
        JOIN mentions mention ON mention.workspace_id=item.workspace_id AND mention.id=item.root_id AND NULLIF(btrim(mention.country),'') IS NOT NULL
        ${scoped ? "JOIN signal_study_lexicon_matches lexical ON lexical.study_id=$7::uuid AND lexical.root_id=item.root_id" : ""}
        WHERE item.workspace_id=$1 AND item.map_id=$2 AND item.ordinal>$3 AND item.ordinal<=$4),
      term AS MATERIALIZED (SELECT value term,signal_mass_labeling_category_pattern_v1(ARRAY[value]) pattern FROM unnest($6::text[]) value)
      SELECT term.term,count(*)::int placed,(count(*) FILTER (WHERE body.home))::int in_market FROM term JOIN body ON body.body ~ term.pattern GROUP BY term.term`,
      [study.workspace_id, study.base_map_id, from, from + page, market.countries, terms, ...(scoped ? [study.id] : [])])).rows) {
      const total = counts.get(row.term);
      if (total) { total.placed += row.placed; total.in_market += row.in_market; }
    }
    await heartbeat();
  }
  return { pages: pages.flatMap(row => row.local ? [row.page] : []), terms: signalStudyLocalTermsV1([...counts.values()], market),
    known: { pages: pages.length, terms: [...counts.values()].filter(item => item.placed > 0).length } };
}
/**
 * Matches the study's own lexicon against the corpus, once, in pages: one statement over every post
 * does not fit in the statement timeout of a real brand. Nothing to do for a study that uses the brand's lexicon.
 */
export async function matchSignalStudyLexiconV1(database: Database, study: SignalStudyV1, heartbeat: () => Promise<unknown> = async () => undefined, page = 4000): Promise<number | null> {
  const terms = study.cut.lexicon_terms;
  if (!terms?.length) return null;
  const last = (await database.query<{ last: number | null }>("SELECT max(ordinal)::int last FROM signal_mass_labeling_items WHERE workspace_id=$1 AND map_id=$2",
    [study.workspace_id, study.base_map_id])).rows[0]!.last ?? 0;
  for (let from = 0; from < last; from += page) {
    await database.query(`INSERT INTO signal_study_lexicon_matches(study_id,root_id)
      SELECT $1,item.root_id FROM signal_mass_labeling_items item JOIN mentions mention ON mention.workspace_id=item.workspace_id AND mention.id=item.root_id
      WHERE item.workspace_id=$2 AND item.map_id=$3 AND item.ordinal>$4 AND item.ordinal<=$5 AND signal_mass_labeling_category_matches_v1(mention.text_clean,$6::text[])
      ON CONFLICT DO NOTHING`, [study.id, study.workspace_id, study.base_map_id, from, from + page, terms]);
    await heartbeat();
  }
  return (await database.query<{ matched: number }>("SELECT count(*)::int matched FROM signal_study_lexicon_matches WHERE study_id=$1", [study.id])).rows[0]!.matched;
}
/** Where the topics of the category were read: the last round of the last finished listening loop on the study's map. */
export type SignalStudyCategoryTopicsV1 = { cycle_id: string; round_id: string; topics: number };
const studyMatches = async (database: Queryable, study_id: string) =>
  (await database.query<{ matched: number }>("SELECT count(*)::int matched FROM signal_study_lexicon_matches WHERE study_id=$1", [study_id])).rows[0]!.matched;
const lastOrdinal = async (database: Queryable, study: SignalStudyV1) => (await database.query<{ last: number | null }>(
  "SELECT max(ordinal)::int last FROM signal_mass_labeling_items WHERE workspace_id=$1 AND map_id=$2", [study.workspace_id, study.base_map_id])).rows[0]!.last ?? 0;
/**
 * First part of a scoped cut: the posts its lexicon names, kept with the study. Its own lexicon when it has one, the
 * brand's otherwise. In pages, for the same reason as the study's own lexicon. Returns how many posts the study holds.
 */
export async function matchSignalStudyScopeLexiconV1(database: Database, study: SignalStudyV1, heartbeat: () => Promise<unknown> = async () => undefined, page = 4000): Promise<number> {
  if (study.cut.lexicon_terms?.length) return (await matchSignalStudyLexiconV1(database, study, heartbeat, page))!;
  const last = await lastOrdinal(database, study);
  for (let from = 0; from < last; from += page) {
    await database.query(`INSERT INTO signal_study_lexicon_matches(study_id,root_id)
      SELECT $1,item.root_id FROM signal_mass_labeling_items item
      JOIN signal_mass_labeling_category_matches lexical ON lexical.workspace_id=item.workspace_id AND lexical.policy_revision=$4::int AND lexical.root_id=item.root_id AND lexical.matched
      WHERE item.workspace_id=$2 AND item.map_id=$3 AND item.ordinal>$5 AND item.ordinal<=$6 ON CONFLICT DO NOTHING`,
      [study.id, study.workspace_id, study.base_map_id, study.lexicon_revision, from, from + page]);
    await heartbeat();
  }
  return studyMatches(database, study.id);
}
/**
 * Another part, when the cut asks for it (r16b-v3.10 on): the comments under a publication that names the category,
 * added to the study's. The lexicon is the study's own when it has one, the brand's otherwise, and it is read against
 * the publication the way it is read against a post, once for each different publication. Returns how many posts the
 * study holds.
 */
export async function matchSignalStudyParentV1(database: Database, study: SignalStudyV1, heartbeat: () => Promise<unknown> = async () => undefined): Promise<number> {
  if (!study.cut.or_parent_names_category) return studyMatches(database, study.id);
  const terms = [...new Set(study.cut.lexicon_terms?.length ? study.cut.lexicon_terms : (await studyConfiguration(database, study)).lexicon_terms)];
  if (!terms.length) return studyMatches(database, study.id);
  await heartbeat();
  await database.query(SIGNAL_STUDY_PARENT_MATCH_SQL_V1, [study.id, study.workspace_id, study.base_map_id, terms]);
  await heartbeat();
  return studyMatches(database, study.id);
}
/**
 * Second part, when the cut asks for it: the posts the reviewed map places in a topic of the category, added to the
 * study's. The map is read as people see it on the Topics page: the last round of the last finished listening loop,
 * members over its approval line or as the loop decided, with every correction and merge people made after it, which
 * prevail. Only when that loop is on the study's map; otherwise nothing is added and `source` is null, so the study can
 * say so. One statement, as the page reads it, with nested loops off.
 */
export async function matchSignalStudyCategoryTopicsV1(database: Database, study: SignalStudyV1, heartbeat: () => Promise<unknown> = async () => undefined):
  Promise<{ matched: number; source: SignalStudyCategoryTopicsV1 | null }> {
  // A study with its own lexicon is not about the brand's category: its topics never widen that cut.
  if (study.cut.lexicon_terms?.length || !study.cut.or_category_topic) return { matched: await studyMatches(database, study.id), source: null };
  const source = await shared.transaction(database, async client => {
    await client.query(SIGNAL_LISTENING_VALID_JOIN_SETTING_V1);
    // The reviewed map of the family, read over the map this study was made on.
    const map = await edits.finalMap(client, study.workspace_id, study.base_map_id);
    if (!map || map.base_map_id !== study.base_map_id) return null;
    // A topic of the category a person marked as outside the brand's subject widens nothing.
    const marked = study.cut.without_outside_topics ? await edits.outOfSubject(client, study.workspace_id, map) : new Map<string, unknown>();
    const category = signalStudyCategoryTopicKeysV1(map.catalog).filter(key => !marked.has(key));
    if (category.length) await client.query(`WITH ${edits.EFFECTIVE} INSERT INTO signal_study_lexicon_matches(study_id,root_id)
      SELECT DISTINCT $7::uuid,effective.root_id FROM effective WHERE effective.topic_key=ANY($8::text[]) ON CONFLICT DO NOTHING`,
      [study.workspace_id, map.base_map_id, map.round_id, map.policy.approval, ...edits.pairs(map.merged), study.id, category]);
    return { cycle_id: map.cycle_id, round_id: map.round_id, topics: category.length };
  });
  await heartbeat();
  return { matched: await studyMatches(database, study.id), source };
}
/** Writes the layer each motive took from its posts. Wording, questions and centres are left as they are. */
export async function setSignalStudyMotiveLayersV1(database: Database, study: Pick<SignalStudyV1, "id" | "lease_token">,
  layers: Array<{ motive_key: string; layer: SignalStudyLayerV1; permission: SignalStudyPermissionV1; layer_record: Record<string, unknown> }>) {
  await shared.transaction(database, async client => {
    if (!(await client.query("SELECT 1 FROM signal_studies WHERE id=$1 AND lease_token=$2 FOR UPDATE", [study.id, study.lease_token])).rows.length) throw new Error("study_lease_lost");
    await client.query(`UPDATE signal_study_motives motive SET layer=coded.layer,permission=coded.permission,layer_record=coded.layer_record
      FROM jsonb_to_recordset($2::jsonb) coded(motive_key text,layer text,permission text,layer_record jsonb)
      WHERE motive.study_id=$1 AND motive.motive_key=coded.motive_key`, [study.id, json(layers)]);
  });
}
/** Registers the questions of the study (three, four in a study of position, and where the speaker is when it counts a
 * market) and remembers their ids. In a study of position `direction` is the question of support. */
export async function ensureSignalStudyAxesV1(database: Database, study: SignalStudyV1) {
  const axes = compileSignalStudyAxesV1(study.methodology, study.subject, signalStudyCutMarketV1(study.cut), study.cut.stance);
  const ids = await ensureSignalListeningQuestionsV1(database, study.workspace_id, study.methodology.model, Object.values(axes));
  return { axes, ids: { direction: ids.get(axes.direction.question_digest)!, target: ids.get(axes.target.question_digest)!, use: ids.get(axes.use.question_digest)!,
    ...(axes.market ? { market: ids.get(axes.market.question_digest)! } : {}), ...(axes.opposition ? { opposition: ids.get(axes.opposition.question_digest)! } : {}) } };
}

export type SignalStudyRunPlanV1 = { planner: "study_market_v1" | "study_axes_v1" | "study_motives_v1"; study_id: string; input_usd_per_mtok: number; pass: number };
/** Queues a JEV pass of the study. Each pass is requested once; its id is kept in the study. */
export async function requestSignalStudyRunV1(database: Database, study: SignalStudyV1, planner: SignalStudyRunPlanV1["planner"], pass: number, cap_micro_usd: number) {
  return shared.transaction(database, async client => {
    const current = (await client.query<{ run_id: string | null }>(`SELECT state#>>ARRAY['runs',$2::text] run_id FROM signal_studies WHERE id=$1 AND lease_token=$3 FOR UPDATE`,
      [study.id, `${planner}:${pass}`, study.lease_token])).rows[0];
    if (!current) throw new Error("study_lease_lost");
    if (current.run_id) return { run_id: current.run_id };
    const plan: SignalStudyRunPlanV1 = { planner, study_id: study.id, input_usd_per_mtok: SIGNAL_LISTENING_DEFAULT_PRICE_V1, pass };
    const run_id = randomUUID();
    await client.query("INSERT INTO signal_listening_runs(id,workspace_id,kind,plan,cap_micro_usd) VALUES($1,$2,'study',$3::jsonb,$4)",
      [run_id, study.workspace_id, JSON.stringify(plan), Math.max(1, Math.floor(cap_micro_usd))]);
    await client.query(`UPDATE signal_studies SET state=jsonb_set(jsonb_set(state,'{runs}',COALESCE(state->'runs','{}'::jsonb),true),ARRAY['runs',$2::text],to_jsonb($3::text),true),
      updated_at=now() WHERE id=$1`, [study.id, `${planner}:${pass}`, run_id]);
    return { run_id };
  });
}
/** Looks at a JEV pass of the study. When it stops, what it spent is charged to the study, once. */
export async function settleSignalStudyRunV1(database: Database, study: Pick<SignalStudyV1, "id" | "lease_token">, run_id: string) {
  return shared.transaction(database, async client => {
    const run = (await client.query<{ status: SignalListeningRunV1["status"]; spent_micro_usd: number; roots_done: number; roots_failed: number; error_code: string | null }>(
      "SELECT status,spent_micro_usd::float8 spent_micro_usd,roots_done,roots_failed,error_code FROM signal_listening_runs WHERE id=$1", [run_id])).rows[0];
    if (!run) throw new Error("study_run_unavailable");
    if (run.status === "queued" || run.status === "running") return run;
    const charged = await client.query(`UPDATE signal_studies SET spent_micro_usd=spent_micro_usd+$3,
      state=jsonb_set(jsonb_set(state,'{charged_runs}',COALESCE(state->'charged_runs','{}'::jsonb),true),ARRAY['charged_runs',$4::text],'true'::jsonb,true),updated_at=now()
      WHERE id=$1 AND lease_token=$2 AND NOT COALESCE(state->'charged_runs','{}'::jsonb) ? $4::text`, [study.id, study.lease_token, Math.ceil(run.spent_micro_usd), run_id]);
    if (charged.rowCount !== 1 && !(await client.query("SELECT 1 FROM signal_studies WHERE id=$1 AND lease_token=$2", [study.id, study.lease_token])).rows.length) {
      throw new Error("study_lease_lost");
    }
    return run;
  });
}

type SourceRow = { root_id: string; input_digest: string; text: string; parent?: string | null; candidates?: string[] | null; ask_market?: boolean };
/**
 * The publication a comment replies to, over a mention aliased `mention`. It is read from the row the provider gave,
 * where the importer keeps it: no column of the mention holds it yet. Only a comment has one: on a post the same field
 * repeats the post itself. A comment is any of the names the importer keeps for one, the ones the monitoring reads.
 */
export { SIGNAL_STUDY_PARENT_TEXT_SQL_V1 };
/**
 * The statement of that part. Many comments reply to the same publication, and the lexicon was read against the
 * publication again for each of them, page after page: on a real brand, 50,127 comments under 10,998 publications, and
 * the part took 147 s. Here the lexicon is read once for each different publication and every comment under one that
 * names the category is added: the same mentions, each one, in 59 s. Most of what is left is reading the publication
 * from the row the provider gave, where it is kept.
 */
export const SIGNAL_STUDY_PARENT_MATCH_SQL_V1 = `WITH comment AS MATERIALIZED (
      SELECT item.root_id,${SIGNAL_STUDY_PARENT_TEXT_SQL_V1} parent FROM signal_mass_labeling_items item
      JOIN mentions mention ON mention.workspace_id=item.workspace_id AND mention.id=item.root_id
      WHERE item.workspace_id=$2 AND item.map_id=$3),
    named AS MATERIALIZED (SELECT publication.parent FROM (SELECT DISTINCT parent FROM comment WHERE parent IS NOT NULL) publication
      WHERE signal_mass_labeling_category_matches_v1(publication.parent,$4::text[]))
    INSERT INTO signal_study_lexicon_matches(study_id,root_id)
    SELECT $1,comment.root_id FROM comment JOIN named ON named.parent=comment.parent ON CONFLICT DO NOTHING`;
/**
 * Source of the JEV passes of a study. `study_market_v1` (a study whose request named
 * its countries, from r16b-v3.8) asks the posts nobody places where their writer
 * is, before anything else. `study_axes_v1` asks the three questions
 * of the methodology on every root of the cut. `study_motives_v1` asks each
 * root that shows a direction its closest motives. Answers already in the cache
 * for the same text are never asked again.
 */
export async function createSignalStudySourceV1(database: Database, run: Pick<SignalListeningRunV1, "id" | "workspace_id" | "plan">) {
  const plan = run.plan as unknown as SignalStudyRunPlanV1;
  if (!["study_market_v1", "study_axes_v1", "study_motives_v1"].includes(plan.planner) || !uuid.test(plan.study_id) || !Number.isFinite(plan.input_usd_per_mtok) || plan.input_usd_per_mtok <= 0) {
    throw new Error("listening_plan_invalid");
  }
  const study = await getSignalStudyV1(database, plan.study_id);
  if (!study || study.workspace_id !== run.workspace_id) throw new Error("listening_plan_unavailable");
  const template = validateSignalStudyTemplateV1(study.methodology), cut = await cutOf(database, study, plan.planner === "study_market_v1" ? "ask" : "count");
  const cut_rules = study.cut;
  const { axes, ids: axisIds } = await ensureSignalStudyAxesV1(database, study);
  const mode = cut.market ? signalStudyMarketModeV1(cut.market) : null;
  if (plan.planner === "study_market_v1" && (mode !== "chosen" || !axes.market || axisIds.market === undefined)) throw new Error("listening_plan_invalid");
  // The question of the market rides with the three of the study, so the text of a post is sent once. Only a market the
  // request chose has a pass of its own: there the answer decides who is asked the three questions.
  const marketRides = Boolean(cut.market && mode !== "chosen");
  const motives = plan.planner === "study_motives_v1" ? await listSignalStudyMotivesV1(database, study.id) : [];
  const language = (await studyConfiguration(database, study)).candidate_language;
  const motiveQuestions = new Map(motives.map(motive => [motive.motive_key, signalStudyMotiveQuestionV1(template, study.subject, { key: motive.motive_key,
    ...(language === "en" ? motive.wording.en : motive.wording.original) })]));
  const motiveIds = new Map(motives.flatMap(motive => motive.question_id === null ? [] : [[motive.motive_key, motive.question_id] as const]));
  const fixed: SignalListeningAskedQuestionV1[] = [axes.direction, ...(axes.opposition ? [axes.opposition] : []), axes.target, axes.use];
  const counted = signalStudyRulesOfV1(study), directionAnswers = directionAnswersSql(study, axisIds);
  // In a study that counts the thread every question is asked with the publication in front of the comment. Its
  // questions say so, and so they are not the ones an earlier template asked: no answer of theirs is taken for these.
  const parentSql = cut_rules.or_parent_names_category ? `,${SIGNAL_STUDY_PARENT_TEXT_SQL_V1} parent` : "";
  const parentJoin = cut_rules.or_parent_names_category ? " JOIN mentions mention ON mention.workspace_id=item.workspace_id AND mention.id=item.root_id" : "";
  const fixedIds = new Map([[axes.direction.question_digest, axisIds.direction], [axes.target.question_digest, axisIds.target], [axes.use.question_digest, axisIds.use],
    ...(axes.opposition && axisIds.opposition !== undefined ? [[axes.opposition.question_digest, axisIds.opposition] as const] : []),
    ...(axes.market && axisIds.market !== undefined ? [[axes.market.question_digest, axisIds.market] as const] : [])]);
  const wanted = plan.planner === "study_market_v1" ? [axisIds.market!] : plan.planner === "study_axes_v1" ? [...fixedIds.values()] : [...motiveIds.values()];
  // A probe uses the dispatcher's exact eligibility, top-K and market rules,
  // but neither sorts nor brings the cut's text, vectors or pages to the worker.
  function selection(cursor:string|null,limit:number|null) {
    const order=limit===null?"":"ORDER BY item.root_id";
    const statement=(sql:string,params:unknown[])=>({sql,params});
    const page = cut.params.length;
    return plan.planner === "study_market_v1"
      ? statement(`SELECT item.root_id,item.input_digest,item.text${parentSql},true ask_market FROM (${cut.sql}) included
              JOIN signal_mass_labeling_items item ON item.workspace_id=$1 AND item.map_id=$2 AND item.root_id=included.root_id${parentJoin}
              WHERE included.ask_market AND ($${page + 1}::uuid IS NULL OR item.root_id>$${page + 1}) ${order} LIMIT $${page + 2}`, [...cut.params, cursor, limit])
      : plan.planner === "study_axes_v1"
      ? statement(`SELECT item.root_id,item.input_digest,item.text${parentSql}${cut.market ? ",included.ask_market" : ""} FROM (${cut.sql}) included
              JOIN signal_mass_labeling_items item ON item.workspace_id=$1 AND item.map_id=$2 AND item.root_id=included.root_id${parentJoin}
              WHERE ($${page + 1}::uuid IS NULL OR item.root_id>$${page + 1}) ${order} LIMIT $${page + 2}`, [...cut.params, cursor, limit])
      // A guided plan measures all approved questions on eligible roots,
      // even on roots without an embedding. Cached questions are skipped below.
      : template.author
      ? statement(`SELECT item.root_id,item.input_digest,item.text${parentSql},
              $${page + 3}::text[] candidates FROM (${cut.sql}) included
              JOIN signal_mass_labeling_items item ON item.workspace_id=$1 AND item.map_id=$2 AND item.root_id=included.root_id${parentJoin}
            JOIN ${directionAnswers} direction ON direction.question_id=$${page + 4} AND direction.root_id=item.root_id AND direction.workspace_id=$1
              AND direction.choice<>'none' AND ${signalStudyDirectionProbabilitySqlV1(counted)}>=COALESCE(($${page + 8}::jsonb->>direction.choice)::real,$${page + 7}::real) AND direction.input_sha=decode(substr(item.input_digest,8),'hex')
            JOIN signal_listening_answers use_ ON use_.question_id=$${page + 5} AND use_.root_id=item.root_id AND use_.workspace_id=$1
              AND use_.choice=ANY($${page + 6}::text[]) AND use_.input_sha=decode(substr(item.input_digest,8),'hex')
              WHERE ($${page + 1}::uuid IS NULL OR item.root_id>$${page + 1}) ${order} LIMIT $${page + 2}`,
          [...cut.params,cursor,limit,[...motiveIds.keys()],axisIds.direction,axisIds.use,signalStudyGroupUsesV1(template.rules),
            counted.direction_min_probability ?? 0, JSON.stringify(counted.direction_min_probability_by ?? {})])
      // Motives are only asked where the first question found a direction.
      : statement(`SELECT item.root_id,item.input_digest,item.text${parentSql},
              (SELECT array_agg(closest.motive_key ORDER BY closest.distance,closest.motive_key) FROM (
                SELECT motive.motive_key,motive.centroid <=> embedding.embedding distance FROM signal_study_motives motive
                WHERE motive.study_id=$${page + 3} AND motive.centroid IS NOT NULL AND motive.question_id IS NOT NULL AND embedding.embedding IS NOT NULL
                ORDER BY 2,1 LIMIT $${page + 4}) closest) candidates
            FROM (${cut.sql}) included
            JOIN signal_mass_labeling_items item ON item.workspace_id=$1 AND item.map_id=$2 AND item.root_id=included.root_id${parentJoin}
            JOIN ${directionAnswers} direction ON direction.question_id=$${page + 5} AND direction.root_id=item.root_id AND direction.workspace_id=$1
              AND direction.choice<>'none' AND ${signalStudyDirectionProbabilitySqlV1(counted)}>=COALESCE(($${page + 9}::jsonb->>direction.choice)::real,$${page + 8}::real) AND direction.input_sha=decode(substr(item.input_digest,8),'hex')
            JOIN signal_listening_answers use_ ON use_.question_id=$${page + 6} AND use_.root_id=item.root_id AND use_.workspace_id=$1
              AND use_.choice=ANY($${page + 7}::text[]) AND use_.input_sha=decode(substr(item.input_digest,8),'hex')
            JOIN signal_mass_labeling_maps map ON map.id=item.map_id AND map.workspace_id=item.workspace_id
            LEFT JOIN signal_workspace_chunk_embeddings embedding ON embedding.workspace_id=item.workspace_id AND embedding.config_digest=map.embedding_config_digest
              AND embedding.chunk_sha256=item.chunk_sha256
            WHERE ($${page + 1}::uuid IS NULL OR item.root_id>$${page + 1}) ${order} LIMIT $${page + 2}`,
        [...cut.params, cursor, limit, plan.study_id, template.rules.motive_candidates, axisIds.direction, axisIds.use, signalStudyGroupUsesV1(template.rules),
          counted.direction_min_probability ?? 0, JSON.stringify(counted.direction_min_probability_by ?? {})]);
  }
  async function needsAnswers() {
    const {sql,params}=selection(null,null);
    const bind=(value:unknown)=>"$"+params.push(value);
    const market=plan.planner==="study_market_v1";
    const motives=plan.planner==="study_motives_v1";
    const fixedQuestions=fixed.map(q=>fixedIds.get(q.question_digest)!);
    const questions=motives
      ? `SELECT (${bind(JSON.stringify(Object.fromEntries(motiveIds)))}::jsonb->>candidate)::bigint id
           FROM unnest(eligible.candidates) candidate`
      : `SELECT unnest(${bind(market?[axisIds.market]:fixedQuestions)}::bigint[]) id`+
        (!market && marketRides && axes.market ? ` UNION ALL SELECT ${bind(axisIds.market)}::bigint WHERE eligible.ask_market`:"");
    const result=await database.query<{missing:boolean}>(`SELECT EXISTS(
      SELECT FROM (${sql}) eligible CROSS JOIN LATERAL (${questions}) q
      WHERE q.id IS NOT NULL AND NOT EXISTS(
        SELECT FROM signal_listening_answers a WHERE a.workspace_id=$1 AND a.root_id=eligible.root_id
        AND a.question_id=q.id AND a.input_sha=decode(substr(eligible.input_digest,8),'hex')
      )) missing`,params);
    return result.rows[0]!.missing;
  }
  let cursor: string | null = null;
  return {
    model: template.model, input_usd_per_mtok: plan.input_usd_per_mtok,
    needsAnswers,
    rewind() { cursor = null; },
    async next(limit: number): Promise<SignalListeningItemV1[]> {
      for (;;) {
        const {sql,params}=selection(cursor,limit);
        const rows:SourceRow[]=(await database.query<SourceRow>(sql,params)).rows;
        if (!rows.length) return [];
        cursor = rows.at(-1)!.root_id;
        const digests = new Map(rows.map(row => [row.root_id, row.input_digest])), answered = new Map<string, Set<number>>();
        for (const answer of (await database.query<{ root_id: string; question_id: string; input_sha: string }>(
          `SELECT root_id,question_id::text,encode(input_sha,'hex') input_sha FROM signal_listening_answers
           WHERE workspace_id=$1 AND root_id=ANY($2::uuid[]) AND question_id=ANY($3::bigint[])`, [run.workspace_id, rows.map(row => row.root_id), wanted])).rows) {
          if (`sha256:${answer.input_sha}` !== digests.get(answer.root_id)) continue;
          const set = answered.get(answer.root_id); if (set) set.add(Number(answer.question_id)); else answered.set(answer.root_id, new Set([Number(answer.question_id)]));
        }
        const items: SignalListeningItemV1[] = [];
        for (const row of rows) {
          const done = answered.get(row.root_id);
          // Where the speaker is, only for a post neither the provider nor its page places.
          const pending = plan.planner === "study_market_v1" ? (done?.has(axisIds.market!) ? [] : [axes.market!])
            : plan.planner === "study_axes_v1" ? [...fixed, ...(row.ask_market && axes.market && marketRides ? [axes.market] : [])]
            .filter(question => !done?.has(fixedIds.get(question.question_digest)!))
            : (row.candidates ?? []).flatMap(motive_key => motiveQuestions.has(motive_key) && !done?.has(motiveIds.get(motive_key)!) ? [motiveQuestions.get(motive_key)!] : []);
          if (!pending.length) continue;
          const questions = pending.map((question, index) => ({ ...question, request_key: `q${index}` }));
          items.push({ root_id: row.root_id, input_digest: row.input_digest, questions,
            request: { model: template.model, state: template.author
              ? redactSignalStudyTextV1(signalStudyAskedTextV1(row.text, row.parent), study.subject)
              : signalStudyAskedTextV1(row.text, row.parent), questions: Object.fromEntries(questions.map(question => [question.request_key, question.wire])) } });
        }
        if (items.length) return items;
      }
    },
  };
}

/**
 * What a study says of its first pass before it asks anything: the mentions of its cut, as it is once worked out, the
 * questions each one is asked, how many of those already have an answer (and are not paid again), and what asking the
 * rest is estimated to cost. The estimate is the listening's: the text of each mention that is asked something and the
 * wording of each question still to ask, at about 3.2 characters a token and the price of the classifier's input.
 *
 * It covers the pass of the study's questions, which is where the size of the cut is paid. What comes after depends on
 * what that pass finds (how many mentions show a direction) and cannot be told beforehand: the study says what it
 * holds back for it under its ceiling, and no figure for it.
 */
export type SignalStudyQuoteV1 = { contract_version: "signal-study-quote-v1"; covers: "questions_pass"; cut_mentions: number; questions_per_mention: number;
  mentions_to_ask: number; questions_to_ask: number; answers_already_paid: number; estimated_micro_usd: number; ceiling_micro_usd: number; quoted_at: string };
export async function quoteSignalStudyAxesV1(database: Database, study: SignalStudyV1): Promise<SignalStudyQuoteV1> {
  const cut = await cutOf(database, study), { axes, ids } = await ensureSignalStudyAxesV1(database, study), n = cut.params.length;
  // The questions every mention of the cut is asked. Where the writer is, when it rides with them, is asked of few.
  const asked = [axes.direction, ...(axes.opposition ? [axes.opposition] : []), axes.target, axes.use];
  const questionIds = [ids.direction, ...(ids.opposition === undefined ? [] : [ids.opposition]), ids.target, ids.use];
  const thread = Boolean(study.cut.or_parent_names_category);
  const shown = thread ? `length(item.text)+LEAST(COALESCE(length(${SIGNAL_STUDY_PARENT_TEXT_SQL_V1}),0),${SIGNAL_STUDY_PARENT_CHARS_V1})` : "length(item.text)";
  const parentJoin = thread ? " JOIN mentions mention ON mention.workspace_id=item.workspace_id AND mention.id=item.root_id" : "";
  const sizes = (await database.query<{ mentions: number; to_ask: number; questions: number; chars: number }>(`SELECT count(*)::int mentions,
      count(*) FILTER (WHERE answered.n<$${n + 2})::int to_ask,COALESCE(sum($${n + 2}-answered.n),0)::int questions,
      COALESCE(sum(${shown}) FILTER (WHERE answered.n<$${n + 2}),0)::float8 chars
    FROM (${cut.sql}) included JOIN signal_mass_labeling_items item ON item.workspace_id=$1 AND item.map_id=$2 AND item.root_id=included.root_id${parentJoin}
    CROSS JOIN LATERAL (SELECT count(*)::int n FROM signal_listening_answers answer WHERE answer.workspace_id=$1 AND answer.root_id=item.root_id
      AND answer.question_id=ANY($${n + 1}::bigint[]) AND answer.input_sha=decode(substr(item.input_digest,8),'hex')) answered`,
    [...cut.params, questionIds, questionIds.length])).rows[0]!;
  const tokens = (value: unknown) => Math.ceil(JSON.stringify(value).length / 3.2);
  const wording = asked.reduce((sum, question) => sum + tokens(question.wire), 0) / asked.length;
  const input = sizes.chars / 3.2 + sizes.to_ask * 30 + sizes.questions * wording;
  return { contract_version: "signal-study-quote-v1", covers: "questions_pass", cut_mentions: sizes.mentions, questions_per_mention: asked.length,
    mentions_to_ask: sizes.to_ask, questions_to_ask: sizes.questions, answers_already_paid: sizes.mentions * asked.length - sizes.questions,
    estimated_micro_usd: Math.ceil(input * SIGNAL_LISTENING_DEFAULT_PRICE_V1), ceiling_micro_usd: study.cap_micro_usd, quoted_at: new Date().toISOString() };
}

/** Check the live cut, never the estimate stored before a restart. For optional
 * market questions and per-root motives use the same pending set as dispatch. */
export async function studyNeedsAnswers(database: Database, study: SignalStudyV1, planner: SignalStudyRunPlanV1["planner"], pass: number) {
  if (!await renewSignalStudyV1(database,study)) throw Error("study_lease_lost");
  let lost=false, heartbeat:Promise<void>|undefined;
  const timer=setInterval(()=>{
    heartbeat??=renewSignalStudyV1(database,study).then(ok=>{lost||=!ok;},()=>{lost=true;})
      .finally(()=>{heartbeat=undefined;});
  },30_000);
  timer.unref?.();
  try {
    const plan = { planner, study_id: study.id, pass, input_usd_per_mtok: SIGNAL_LISTENING_DEFAULT_PRICE_V1 };
    const source = await createSignalStudySourceV1(database, {
      id: study.id, workspace_id: study.workspace_id, plan: plan as unknown as SignalListeningRunV1["plan"],
    });
    const missing=await source.needsAnswers();
    clearInterval(timer);
    await heartbeat;
    if(lost || !await renewSignalStudyV1(database,study))throw Error("study_lease_lost");
    return missing;
  } finally {clearInterval(timer);}
}

export type SignalStudyPoolRowV1 = { root_id: string; subject_key?: string; direction: string; target: string; use: string; direction_probability: number | null };
/** Every root of the cut with its three answers. One read: identifiers and choices only. */
export async function readSignalStudyAxesV1(database: Database, study: SignalStudyV1): Promise<SignalStudyPoolRowV1[]> {
  const cut = await cutOf(database, study), { ids } = await ensureSignalStudyAxesV1(database, study), n = cut.params.length;
  const rows = (await database.query<SignalStudyPoolRowV1>(`SELECT item.root_id,direction.choice direction,target.choice target,use_.choice use,${signalStudyDirectionProbabilitySqlV1(signalStudyRulesOfV1(study))}::float8 direction_probability
    FROM (${cut.sql}) included JOIN signal_mass_labeling_items item ON item.workspace_id=$1 AND item.map_id=$2 AND item.root_id=included.root_id
    JOIN ${directionAnswersSql(study, ids)} direction ON direction.question_id=$${n + 1} AND direction.root_id=item.root_id AND direction.workspace_id=item.workspace_id AND direction.input_sha=decode(substr(item.input_digest,8),'hex')
    JOIN signal_listening_answers target ON target.question_id=$${n + 2} AND target.root_id=item.root_id AND target.workspace_id=item.workspace_id AND target.input_sha=decode(substr(item.input_digest,8),'hex')
    JOIN signal_listening_answers use_ ON use_.question_id=$${n + 3} AND use_.root_id=item.root_id AND use_.workspace_id=item.workspace_id AND use_.input_sha=decode(substr(item.input_digest,8),'hex')
    ORDER BY item.root_id`, [...cut.params, ids.direction, ids.target, ids.use])).rows;
  return study.methodology.named_targets ? rows.map(row => ({ ...row, ...studyTarget(row.target, study.subject) })) : rows;
}
/**
 * The brand's own questions with options, as the configuration the study was made with has them, and the answer each
 * post gave: the posts of the cut, or every post of the study's map. Read from what the listening already answered,
 * for the same text; nothing is asked. A question the listening never asked gives no rows.
 */
export async function readSignalStudyBrandAnswersV1(database: Database, study: SignalStudyV1, options: { whole_map?: boolean } = {}):
  Promise<{ questions: SignalStudyBrandQuestionV1[]; rows: Array<{ root_id: string; question_key: string; choice: string }> }> {
  const choices = compileSignalListeningConfigurationV1(await studyConfiguration(database, study)).choices.map(question => ({
    key: question.label.replace(/^question:/u, ""), digest: question.question_digest, options: Object.keys((question.wire as { criteria: Record<string, unknown> }).criteria) }));
  const questions = choices.map(({ key, options: own }) => ({ key, options: own }));
  if (!choices.length) return { questions, rows: [] };
  const ids = await shared.questionIds(database, study.workspace_id, choices.map(choice => choice.digest));
  const keyOf = new Map(choices.flatMap(choice => ids.has(choice.digest) ? [[Number(ids.get(choice.digest)), choice.key] as const] : []));
  if (!keyOf.size) return { questions, rows: [] };
  const cut = options.whole_map ? { sql: "SELECT root_id FROM signal_mass_labeling_items WHERE workspace_id=$1 AND map_id=$2", params: [study.workspace_id, study.base_map_id] as unknown[] }
    : await cutOf(database, study);
  const rows = (await database.query<{ root_id: string; question_id: number; choice: string }>(`SELECT item.root_id,answer.question_id::float8 question_id,answer.choice
    FROM (${cut.sql}) included JOIN signal_mass_labeling_items item ON item.workspace_id=$1 AND item.map_id=$2 AND item.root_id=included.root_id
    JOIN signal_listening_answers answer ON answer.workspace_id=$1 AND answer.root_id=item.root_id AND answer.question_id=ANY($${cut.params.length + 1}::bigint[])
      AND answer.input_sha=decode(substr(item.input_digest,8),'hex')
    ORDER BY item.root_id,answer.question_id`, [...cut.params, [...keyOf.keys()]])).rows;
  return { questions, rows: rows.flatMap(row => keyOf.has(Number(row.question_id)) ? [{ root_id: row.root_id, question_key: keyOf.get(Number(row.question_id))!, choice: row.choice }] : []) };
}
/** How many mentions the cut holds. For a study that counts on the base, also how many it would hold on the whole
 * category (`whole_cut_roots`): the two figures go side by side in its receipt. */
export async function countSignalStudyCutV1(database: Database, study: SignalStudyV1): Promise<{ cut_roots: number; corpus_roots: number; whole_cut_roots?: number }> {
  const cut = await cutOf(database, study);
  const cut_roots = (await database.query<{ roots: number }>(`SELECT count(*)::int roots FROM (${cut.sql}) included`, cut.params)).rows[0]!.roots;
  const corpus_roots = (await database.query<{ roots: number }>("SELECT count(*)::int roots FROM signal_mass_labeling_items WHERE workspace_id=$1 AND map_id=$2",
    [study.workspace_id, study.base_map_id])).rows[0]!.roots;
  if (study.cut.base !== "category_not_passing") return { cut_roots, corpus_roots };
  const whole = await cutOf(database, study, "count", true);
  const whole_cut_roots = (await database.query<{ roots: number }>(`SELECT count(*)::int roots FROM (${whole.sql}) included`, whole.params)).rows[0]!.roots;
  return { cut_roots, corpus_roots, whole_cut_roots };
}
/** The posts of the cut, before its market, that the provider places in a country, and how many of those are in another
 * country than the study's. Read once when the study starts, before anything is asked. */
export async function countSignalStudyMarketProviderV1(database: Database, study: SignalStudyV1): Promise<{ placed: number; elsewhere: number } | null> {
  const market = signalStudyCutMarketV1(study.cut);
  if (!market) return null;
  const { market: _market, ...without } = study.cut, before = await cutOf(database, { ...study, cut: without }), n = before.params.length;
  const row = (await database.query<{ placed: number; elsewhere: number }>(`SELECT count(*)::int placed,count(*) FILTER (WHERE NOT provider=ANY($${n + 1}::text[]))::int elsewhere
    FROM (SELECT ${SIGNAL_MENTION_PROVIDER_COUNTRY_SQL_V1} provider FROM (${before.sql}) included
      JOIN mentions mention ON mention.workspace_id=$1 AND mention.id=included.root_id) placed WHERE provider IS NOT NULL`,
    [...before.params, market.countries])).rows[0];
  return { placed: row?.placed ?? 0, elsewhere: row?.elsewhere ?? 0 };
}
/** What the market did to the cut: every post of the cut without it, by where it was placed and why it stayed or left. */
export type SignalStudyMarketReceiptV1 = { countries: string[]; names: string[]; page_min_known: number; page_min_share: number; elsewhere_min: number;
  /** From r16b-v3.8: `label` when the country is only a label and nothing left for it, `chosen` when the request named
   * the countries and the market cut. A study made before has neither this nor `distribution`. */
  mode?: "label" | "chosen";
  /** From r16b-v3.8, whatever the mode: where every post of the cut before its market is, and who says so. `answer` is
   * the writer's own text; `elsewhere_unsure` an answer of elsewhere below the line; `not_asked` a post nobody places
   * that has no answer. */
  distribution?: { in_market: { provider: number; page: number; answer: number }; elsewhere: { provider: number; page: number; answer: number };
    no_signal: { answer: number; elsewhere_unsure: number; not_asked: number } };
  /** `elsewhere_unsure`: answered elsewhere below the line, so it stays. In `label` everything stays, and
   * `placed_elsewhere` counts the posts that are known to be in another country. In `chosen`, `no_signal`,
   * `elsewhere_unsure` and `not_asked` are zero: an unplaced post only stays for its writer's word (`in_market`), its
   * page (`local_page`) or a term of the lexicon (`local_term`). */
  stayed: { provider: number; page: number; in_market: number; no_signal: number; elsewhere_unsure: number; not_asked: number;
    placed_elsewhere?: number; local_page?: number; local_term?: number };
  /** `no_signal` (only `chosen`): nobody places the post and nothing local speaks for it. */
  left: { provider: number; page: number; elsewhere: number; no_signal?: number };
  /** The countries the provider or the page gave to the posts placed elsewhere, most first, at most ten. They left,
   * except in `label`, where they are only counted. */
  left_countries: Record<string, number>; pages: unknown;
  /** The posts the provider places, and how many of them are in other countries, read when the study started. */
  provider: unknown;
  /** Who named the countries, and whether the study went on because the request named them although most of the posts
   * the provider places are elsewhere. */
  source: "request" | "brand"; confirmed: boolean;
  /** `chosen`: how many pages and terms of the lexicon are local, of how many could be told. */
  local?: { pages: number; terms: number; known: { pages: number; terms: number } };
  /** From r16b-v3.11, when the brand's listening has a market question: the posts its answer placed. They are counted
   * under `provider` in what stayed and what left: this says how many of those came from the brand's question. */
  brand_question?: { key: string; in_market: number; elsewhere: number };
  /** `chosen`: the pass that asked where the writers are, apart from the pass of the three questions. Where the
   * country is only a label that question rides with the three, so there is no pass to tell apart. */
  pass?: { posts: number; spent_micro_usd: number } };
export async function countSignalStudyMarketV1(database: Database, study: SignalStudyV1): Promise<SignalStudyMarketReceiptV1 | null> {
  const market = signalStudyCutMarketV1(study.cut);
  if (!market) return null;
  const { market: _market, ...without } = study.cut, before = await cutOf(database, { ...study, cut: without }), n = before.params.length;
  const asked = compileSignalStudyAxesV1(study.methodology, study.subject, market).market!;
  const id = (await shared.questionIds(database, study.workspace_id, [asked.question_digest])).get(asked.question_digest);
  const mode = signalStudyMarketModeV1(market), local = mode === "chosen" ? marketLocal(study) : null;
  if (mode === "chosen" && !local) throw new Error("study_market_not_placed");
  const brand = await readSignalStudyBrandMarketV1(database, study), brandAt = n + 5 + (local ? 2 : 0);
  // With the brand's question the same read carries one more column in front, the country that question gives.
  const rows = (await database.query<{ brand?: string | null; provider: string | null; page_country: string | null; home: boolean | null; choice: string | null; sure: boolean | null;
    local_page?: boolean; local_term?: boolean; roots: number }>(
    `SELECT ${brand ? "place.brand," : ""}place.provider,place.page_country,${countrySql(brand)}=ANY($${n + 1}::text[]) home,market.choice,
       market.probability>=$${n + 5}::real sure,${local ? `${localPageSql(n)} local_page,${localTermSql(n)} local_term,` : ""}count(*)::int roots
     FROM (${before.sql}) included
     JOIN mentions mention ON mention.workspace_id=$1 AND mention.id=included.root_id
     ${placeSql(n, "included.root_id", brand ? { question: brandAt + 1, countries: brandAt + 2 } : undefined)}
     GROUP BY ${(local ? "1,2,3,4,5,6,7" : "1,2,3,4,5") + (brand ? (local ? ",8" : ",6") : "")}`,
    [...before.params, ...marketParams(study, market, id), ...(local ? localParams(local) : []), ...brandParams(brand)])).rows;
  const receipt: SignalStudyMarketReceiptV1 = { countries: market.countries, names: market.names, page_min_known: market.page_min_known, page_min_share: market.page_min_share,
    elsewhere_min: market.elsewhere_min, stayed: { provider: 0, page: 0, in_market: 0, no_signal: 0, elsewhere_unsure: 0, not_asked: 0 },
    left: { provider: 0, page: 0, elsewhere: 0 }, left_countries: {},
    pages: study.state.market_placement ?? null, provider: study.state.market_provider ?? null,
    source: market.source === "request" ? "request" : "brand", confirmed: study.state.market_confirmed === true };
  // How many posts the brand's own question placed, in the market and elsewhere: they are counted with the provider's
  // in what stayed and what left, and told apart here.
  if (brand) receipt.brand_question = { key: brand.key, in_market: 0, elsewhere: 0 };
  for (const row of rows) if (brand && row.brand) receipt.brand_question![row.home === true ? "in_market" : "elsewhere"] += row.roots;
  const away = new Map<string, number>();
  if (mode === "placed") {
    for (const row of rows) {
      const country = row.brand ?? row.provider ?? row.page_country, home = row.home === true;
      if (country !== null) {
        receipt[home ? "stayed" : "left"][(row.brand ?? row.provider) !== null ? "provider" : "page"] += row.roots;
        if (!home) away.set(country, (away.get(country) ?? 0) + row.roots);
      } else if (row.choice === "elsewhere" && row.sure) receipt.left.elsewhere += row.roots;
      else if (row.choice === "elsewhere") receipt.stayed.elsewhere_unsure += row.roots;
      else if (row.choice === "in_market" || row.choice === "no_signal") receipt.stayed[row.choice] += row.roots;
      else receipt.stayed.not_asked += row.roots;
    }
  } else {
    const spread = { in_market: { provider: 0, page: 0, answer: 0 }, elsewhere: { provider: 0, page: 0, answer: 0 }, no_signal: { answer: 0, elsewhere_unsure: 0, not_asked: 0 } };
    const stayed = receipt.stayed, left = receipt.left;
    receipt.mode = mode; receipt.distribution = spread;
    if (mode === "label") stayed.placed_elsewhere = 0; else { stayed.local_page = 0; stayed.local_term = 0; left.no_signal = 0; }
    for (const row of rows) {
      const country = row.brand ?? row.provider ?? row.page_country, home = row.home === true, by = (row.brand ?? row.provider) !== null ? "provider" : "page";
      // Where the post is, as far as it is known: the same in both modes.
      const unsure = row.choice === "elsewhere" ? "elsewhere_unsure" : row.choice === "no_signal" ? "answer" : "not_asked";
      if (country !== null) { spread[home ? "in_market" : "elsewhere"][by] += row.roots; if (!home) away.set(country, (away.get(country) ?? 0) + row.roots); }
      else if (row.choice === "in_market") spread.in_market.answer += row.roots;
      else if (row.choice === "elsewhere" && row.sure) spread.elsewhere.answer += row.roots;
      else spread.no_signal[unsure] += row.roots;
      // What the market did with it.
      if (mode === "label") {
        if (country !== null ? !home : row.choice === "elsewhere" && row.sure === true) stayed.placed_elsewhere! += row.roots;
        else if (country !== null) stayed[by] += row.roots;
        else if (row.choice === "in_market") stayed.in_market += row.roots;
        else stayed[unsure === "answer" ? "no_signal" : unsure] += row.roots;
      } else if (country !== null) (home ? stayed : left)[by] += row.roots;
      else if (row.choice === "elsewhere" && row.sure) left.elsewhere += row.roots;
      else if (row.choice === "in_market") stayed.in_market += row.roots;
      else if (row.local_page) stayed.local_page! += row.roots;
      else if (row.local_term) stayed.local_term! += row.roots;
      else left.no_signal! += row.roots;
    }
    if (local) receipt.local = { pages: local.pages.length, terms: local.terms.length, known: local.known };
    const run_id = (study.state.runs as Record<string, string> | undefined)?.["study_market_v1:1"];
    const pass = run_id ? (await database.query<{ posts: number; spent_micro_usd: number }>(
      "SELECT roots_done posts,spent_micro_usd::float8 spent_micro_usd FROM signal_listening_runs WHERE id=$1 AND workspace_id=$2", [run_id, study.workspace_id])).rows[0] : undefined;
    if (pass) receipt.pass = { posts: Number(pass.posts), spent_micro_usd: Number(pass.spent_micro_usd) };
  }
  receipt.left_countries = Object.fromEntries([...away].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 10));
  return receipt;
}
/** What the last part of a scoped cut did: how many topics of the reviewed map are outside the brand's subject, by the
 * loop and by a person, and how many posts left the study for sitting only in them. */
export type SignalStudyOutsideTopicsV1 = { cycle_id: string; round_id: string; topics: number; by_person: number; left: number };
/**
 * Last part of a scoped cut, when it asks for it (r16b-v3.12 on): the posts the reviewed map places only in topics that
 * are outside the brand's subject are not kept with the study. The map is read as the Topics page shows it, with every
 * correction and merge; a post with at least one confirmed topic of the subject stays, and so does one the map places
 * nowhere. Only when the loop is on the study's map; otherwise nothing leaves and `source` is null, so the study can
 * say so. What leaves is the study's own list of posts, worked out moments before: nothing of the map or the corpus.
 * How many left is written to the study together with their leaving, so the part is done once whatever stops after it.
 */
export async function leaveSignalStudyOutsideTopicsV1(database: Database, study: SignalStudyV1, heartbeat: () => Promise<unknown> = async () => undefined):
  Promise<{ matched: number; source: SignalStudyOutsideTopicsV1 | null }> {
  if (!study.cut.without_outside_topics || study.cut.lexicon_terms?.length) return { matched: await studyMatches(database, study.id), source: null };
  const source = await shared.transaction(database, async client => {
    await client.query(SIGNAL_LISTENING_VALID_JOIN_SETTING_V1);
    // The reviewed map of the family, read over the map this study was made on.
    const map = await edits.finalMap(client, study.workspace_id, study.base_map_id);
    if (!map || map.base_map_id !== study.base_map_id) return null;
    const outside = await edits.outOfSubject(client, study.workspace_id, map), keys = [...outside.keys()].sort();
    const left = keys.length ? (await client.query(`WITH ${edits.EFFECTIVE} DELETE FROM signal_study_lexicon_matches kept USING (
        SELECT effective.root_id FROM effective GROUP BY effective.root_id HAVING bool_and(effective.topic_key=ANY($8::text[]))) gone
      WHERE kept.study_id=$7::uuid AND kept.root_id=gone.root_id`,
      [study.workspace_id, map.base_map_id, map.round_id, map.policy.approval, ...edits.pairs(map.merged), study.id, keys])).rowCount ?? 0 : 0;
    const result = { cycle_id: map.cycle_id, round_id: map.round_id, topics: keys.length, by_person: [...outside.values()].filter(item => item.by === "person").length, left };
    // What left is kept with the study in the transaction that takes it out. Kept a moment later, a worker that stopped
    // in between would come back, find the list already cut, take nothing out and say that nothing had left.
    const matched = (await client.query<{ matched: number }>("SELECT count(*)::int matched FROM signal_study_lexicon_matches WHERE study_id=$1", [study.id])).rows[0]!.matched;
    const kept = await client.query("UPDATE signal_studies SET state=state||$3::jsonb,updated_at=now() WHERE id=$1 AND lease_token=$2 AND status='running'",
      [study.id, study.lease_token, json({ scope_outside: result, lexicon_matched: matched })]);
    if (kept.rowCount !== 1) throw new Error("study_lease_lost");
    return result;
  });
  await heartbeat();
  return { matched: await studyMatches(database, study.id), source };
}
/** The classifier passes a study asked for, each with the posts it asked and what it cost: the pass of the market apart
 * from the pass of the three questions and from those of the motives. */
export async function readSignalStudyPassesV1(database: Database, study: Pick<SignalStudyV1, "workspace_id" | "state">): Promise<Record<string, { posts: number; spent_micro_usd: number }>> {
  const runs = Object.entries((study.state.runs ?? {}) as Record<string, string>).filter(([, id]) => uuid.test(id));
  if (!runs.length) return {};
  const rows = (await database.query<{ id: string; posts: number; spent_micro_usd: number }>(
    "SELECT id::text,roots_done posts,spent_micro_usd::float8 spent_micro_usd FROM signal_listening_runs WHERE workspace_id=$1 AND id=ANY($2::uuid[])", [study.workspace_id, runs.map(([, id]) => id)])).rows;
  const byId = new Map(rows.map(row => [row.id, row]));
  return Object.fromEntries(runs.flatMap(([key, id]) => byId.has(id) ? [[key, { posts: Number(byId.get(id)!.posts), spent_micro_usd: Number(byId.get(id)!.spent_micro_usd) }]] : []).sort(([a], [b]) => String(a).localeCompare(String(b))));
}
export type SignalStudyMarketLabelV1 = { root_id: string;
  /** The country the brand's own market question gives, in a study that reads it. */
  brand?: string | null; provider: string | null; page: string | null;
  /** Whether the provider or the page places the post in the market; null when neither places it. */
  placed_in_market: boolean | null; answer: string | null; probability: number | null;
  /** Whether an answer of elsewhere is sure enough to count. */
  elsewhere_sure: boolean | null };
/** The label of the market on every post of the cut before its market: the country the provider gives, the country of
 * its page, and what its writer says where it was asked. Identifiers and choices only. */
export async function readSignalStudyMarketLabelsV1(database: Database, study: SignalStudyV1, inCut = false): Promise<SignalStudyMarketLabelV1[]> {
  const market = signalStudyCutMarketV1(study.cut);
  if (!market) return [];
  const { market: _market, ...without } = study.cut, before = await cutOf(database, inCut ? study : { ...study, cut: without }), n = before.params.length;
  const asked = compileSignalStudyAxesV1(study.methodology, study.subject, market).market!;
  const id = (await shared.questionIds(database, study.workspace_id, [asked.question_digest])).get(asked.question_digest);
  const brand = await readSignalStudyBrandMarketV1(database, study);
  return (await database.query<SignalStudyMarketLabelV1>(`SELECT included.root_id,${brand ? "place.brand," : ""}place.provider,place.page_country page,
      ${countrySql(brand)}=ANY($${n + 1}::text[]) placed_in_market,market.choice answer,market.probability::float8 probability,
      (market.choice='elsewhere' AND market.probability>=$${n + 5}::real) elsewhere_sure
    FROM (${before.sql}) included
    JOIN mentions mention ON mention.workspace_id=$1 AND mention.id=included.root_id
    ${placeSql(n, "included.root_id", brand ? { question: n + 6, countries: n + 7 } : undefined)}`, [...before.params, ...marketParams(study, market, id), ...brandParams(brand)])).rows;
}
// Rank countries on the whole cut, including roots without a direction or a
// usable quote. Without a market only the map and provider place the roots.
export async function studyCountryTotals(database: Database, study: SignalStudyV1) {
  const cut = await cutOf(database, study);
  return (await database.query<{ country: string; mentions: number }>(
    `SELECT coalesce(a.country,upper(trim(m.country))) AS country,count(*)::int AS mentions
     FROM (${cut.sql}) included
     JOIN mentions m ON m.workspace_id=$1 AND m.id=included.root_id
     LEFT JOIN signal_mass_labeling_root_attributes a ON a.workspace_id=$1 AND a.map_id=$2 AND a.root_id=included.root_id
     WHERE a.country IS NOT NULL OR m.country IS NOT NULL GROUP BY 1`, cut.params)).rows;
}

export type SignalStudyEvidenceV1 = {
    root_id: string; text: string | null; url: string | null; platform: string | null; published_at: string | null;
    author: string | null; language: string | null; engagement: number | null; voice: string | null;
    country: string | null; country_source: "brand" | "page" | "provider" | null; category_focus: string | null;
  };

/** Private evidence only. Keep the period and network for aggregates even if
 * a root no longer permits an excerpt. Never substitute a different source. */
export async function signalStudyEvidenceReaderV1(database: Database, study: SignalStudyV1) {
  const voice = compileSignalListeningConfigurationV1(await studyConfiguration(database, study)).base.voice.question_digest;
  const voiceId = (await shared.questionIds(database, study.workspace_id, [voice])).get(voice);
  return async (ids: string[]) => (await database.query<SignalStudyEvidenceV1>(`SELECT i.root_id,m.platform,m.published_at::text,trim(m.language) AS language,
      CASE WHEN allowed.ok THEN i.text END AS text,CASE WHEN allowed.ok THEN m.url END AS url,
      CASE WHEN allowed.ok THEN m.source_author_label END AS author,voice.choice AS voice,
      COALESCE(a.country,upper(trim(m.country))) AS country,
      COALESCE(a.country_source,CASE WHEN m.country IS NOT NULL THEN 'provider' END) AS country_source,
      ${study.cut.studio_focus ? "r.category_focus" : "a.category_focus"} AS category_focus,CASE WHEN totals.amount ~ '^[0-9]+([.][0-9]+)?$' THEN totals.amount::float8 END AS engagement
    FROM signal_mass_labeling_items i
    JOIN mentions m ON m.workspace_id=i.workspace_id AND m.id=i.root_id
    LEFT JOIN signal_studio_roots r ON r.workspace_id=i.workspace_id AND r.root_id=i.root_id
    LEFT JOIN signal_mass_labeling_root_attributes a ON a.workspace_id=i.workspace_id AND a.map_id=i.map_id AND a.root_id=i.root_id
    LEFT JOIN signal_listening_answers voice ON voice.workspace_id=i.workspace_id AND voice.root_id=i.root_id
      AND voice.question_id=$4 AND voice.input_sha=decode(substr(i.input_digest,8),'hex')
    CROSS JOIN LATERAL (SELECT r.metrics AND r.evidence AND r.llm AND r.text_valid AND m.canonical_mention_id=m.id
      AND i.text=m.text_clean AS ok) allowed
    CROSS JOIN LATERAL (SELECT coalesce(r.interactions::text,m.engagement->>'engagement_total',m.engagement->>'interactions',m.engagement->>'engagement') amount) totals
    WHERE i.workspace_id=$1 AND i.map_id=$2 AND i.root_id=ANY($3::uuid[])`,
    [study.workspace_id, study.base_map_id, ids, voiceId ?? -1])).rows;
}

/** The classified text of the given roots, their vector and what is needed to show a verbatim. */
export async function readSignalStudyRootsV1(database: Database, study: Pick<SignalStudyV1, "workspace_id" | "base_map_id">, root_ids: string[], options: { vectors: boolean }) {
  return (await database.query<{ root_id: string; text: string; vector: number[] | null; url: string | null; platform: string | null; published_at: string | null }>(
    `SELECT item.root_id,item.text,${options.vectors ? "embedding.embedding::real[]" : "NULL::real[]"} vector,mention.url,mention.platform,mention.published_at::text
     FROM signal_mass_labeling_items item
     JOIN mentions mention ON mention.workspace_id=item.workspace_id AND mention.id=item.root_id
     JOIN signal_mass_labeling_maps map ON map.id=item.map_id AND map.workspace_id=item.workspace_id
     LEFT JOIN signal_workspace_chunk_embeddings embedding ON embedding.workspace_id=item.workspace_id AND embedding.config_digest=map.embedding_config_digest
       AND embedding.chunk_sha256=item.chunk_sha256
     WHERE item.workspace_id=$1 AND item.map_id=$2 AND item.root_id=ANY($3::uuid[]) ORDER BY item.root_id`, [study.workspace_id, study.base_map_id, root_ids])).rows;
}

/** Writes the motives of the study with their question and centroid. Replaces any earlier draft of the same study. */
export async function saveSignalStudyMotivesV1(database: Database, study: SignalStudyV1, motives: Array<{ motive_key: string; wording: SignalStudyWordingV1;
  layer: SignalStudyLayerV1; permission: SignalStudyPermissionV1; layer_record: Record<string, unknown>; group_keys: string[]; centroid: ArrayLike<number> | null }>) {
  const language = (await studyConfiguration(database, study)).candidate_language;
  const questions = motives.map(motive => signalStudyMotiveQuestionV1(study.methodology, study.subject, { key: motive.motive_key,
    ...(language === "en" ? motive.wording.en : motive.wording.original) }));
  await shared.transaction(database, async client => {
    if (!(await client.query("SELECT 1 FROM signal_studies WHERE id=$1 AND lease_token=$2 FOR UPDATE", [study.id, study.lease_token])).rows.length) throw new Error("study_lease_lost");
    const ids = await ensureSignalListeningQuestionsV1(client, study.workspace_id, study.methodology.model, questions);
    await client.query("DELETE FROM signal_study_motives WHERE study_id=$1", [study.id]);
    await client.query(`INSERT INTO signal_study_motives(study_id,motive_key,wording,layer,permission,layer_record,group_keys,centroid,question_id)
      SELECT $1,motive.motive_key,motive.wording,motive.layer,motive.permission,motive.layer_record,motive.group_keys,motive.centroid::vector,motive.question_id
      FROM jsonb_to_recordset($2::jsonb) motive(motive_key text,wording jsonb,layer text,permission text,layer_record jsonb,group_keys text[],centroid text,question_id bigint)`,
      [study.id, json(motives.map((motive, index) => ({ ...motive, centroid: motive.centroid ? vectorText(motive.centroid) : null,
        question_id: ids.get(questions[index]!.question_digest) })))]);
  });
}

/**
 * Rewrites the wording of some motives. Their question changes with it, so they
 * are asked again where needed. The note that it was done is written in the
 * same transaction: a crash in between can never publish reworded motives that
 * nobody asked about.
 */
export async function rewordSignalStudyMotivesV1(database: Database, study: SignalStudyV1, wording: Map<string, SignalStudyWordingV1>, state: Record<string, unknown>) {
  const language = (await studyConfiguration(database, study)).candidate_language, entries = [...wording];
  const questions = entries.map(([motive_key, value]) => signalStudyMotiveQuestionV1(study.methodology, study.subject, { key: motive_key,
    ...(language === "en" ? value.en : value.original) }));
  await shared.transaction(database, async client => {
    if (!(await client.query("SELECT 1 FROM signal_studies WHERE id=$1 AND lease_token=$2 FOR UPDATE", [study.id, study.lease_token])).rows.length) throw new Error("study_lease_lost");
    const ids = entries.length ? await ensureSignalListeningQuestionsV1(client, study.workspace_id, study.methodology.model, questions) : new Map<string, number>();
    await client.query(`UPDATE signal_study_motives motive SET wording=changed.wording,question_id=changed.question_id,
        layer_record=motive.layer_record||jsonb_build_object('reworded_by_contrast',true)
      FROM jsonb_to_recordset($2::jsonb) changed(motive_key text,wording jsonb,question_id bigint)
      WHERE motive.study_id=$1 AND motive.motive_key=changed.motive_key`,
      [study.id, json(entries.map(([motive_key, value], index) => ({ motive_key, wording: value, question_id: ids.get(questions[index]!.question_digest) })))]);
    await client.query("UPDATE signal_studies SET state=state||$2::jsonb,updated_at=now() WHERE id=$1", [study.id, json(state)]);
  });
}

/**
 * Sets motives of a study aside before it is finished: they leave its motives, so nothing counts, reads or carries them
 * further, and the note of why, with the step the study goes on from, is written in the same transaction.
 */
export async function setAsideSignalStudyMotivesV1(database: Database, study: Pick<SignalStudyV1, "id" | "lease_token">, motive_keys: string[],
  step: SignalStudyStepV1, state: Record<string, unknown>) {
  await shared.transaction(database, async client => {
    const updated = await client.query(`UPDATE signal_studies SET step=$3,state=state||$4::jsonb,lease_until=now()+${LEASE},updated_at=now()
      WHERE id=$1 AND lease_token=$2 AND status='running'`, [study.id, study.lease_token, step, json(state)]);
    if (updated.rowCount !== 1) throw new Error("study_lease_lost");
    if (motive_keys.length) await client.query("DELETE FROM signal_study_motives WHERE study_id=$1 AND motive_key=ANY($2::text[])", [study.id, motive_keys]);
  });
}
export type SignalStudyMembershipV1 = { root_id: string; motive_key: string };
/** Roots confirmed for each motive: the classifier said yes at or above the approval threshold. */
export async function readSignalStudyMembershipsV1(database: Database, study: SignalStudyV1): Promise<SignalStudyMembershipV1[]> {
  const cut = await cutOf(database, study), { ids } = await ensureSignalStudyAxesV1(database, study), n = cut.params.length, rules = signalStudyRulesOfV1(study);
  // A member of a motive is a post whose direction counts under the rules of this study: a study counted again under
  // a higher line keeps the answers of the one it comes from, and they include posts that no longer count.
  return (await database.query<SignalStudyMembershipV1>(`SELECT item.root_id,motive.motive_key FROM (${cut.sql}) included
    JOIN signal_mass_labeling_items item ON item.workspace_id=$1 AND item.map_id=$2 AND item.root_id=included.root_id
    JOIN ${directionAnswersSql(study, ids)} direction ON direction.question_id=$${n + 3} AND direction.root_id=item.root_id AND direction.workspace_id=$1
      AND direction.input_sha=decode(substr(item.input_digest,8),'hex') AND direction.choice<>'none'
      AND ${signalStudyDirectionProbabilitySqlV1(rules)}>=COALESCE(($${n + 5}::jsonb->>direction.choice)::real,$${n + 4}::real)
    ${study.methodology.author ? `JOIN signal_listening_answers use_ ON use_.question_id=$${n+6}
      AND use_.root_id=item.root_id AND use_.workspace_id=$1 AND use_.choice=ANY($${n+7}::text[])
      AND use_.input_sha=decode(substr(item.input_digest,8),'hex')
    ` : ""}JOIN signal_study_motives motive ON motive.study_id=$${n + 1}
    JOIN signal_listening_answers answer ON answer.question_id=motive.question_id AND answer.root_id=item.root_id AND answer.workspace_id=$1
      AND answer.probability>=$${n + 2}::real AND answer.input_sha=decode(substr(item.input_digest,8),'hex')`,
    [...cut.params, study.id, rules.motive_approval_min, ids.direction, rules.direction_min_probability ?? 0, JSON.stringify(rules.direction_min_probability_by ?? {}),
      ...(study.methodology.author ? [ids.use,signalStudyGroupUsesV1(study.methodology.rules)] : [])])).rows;
}
/** Listening topics each given root belongs to, from the brand's published map. Used for the cross of motives and topics. */
export async function readSignalStudyTopicMembershipsV1(database: Database, study: Pick<SignalStudyV1, "workspace_id" | "base_map_id">, root_ids: string[]) {
  return (await database.query<{ root_id: string; topic_key: string }>(`SELECT root_id,concept_key topic_key FROM signal_mass_labeling_memberships_v1
    WHERE workspace_id=$1 AND map_id=$2 AND belongs AND root_id=ANY($3::uuid[])`, [study.workspace_id, study.base_map_id, root_ids])).rows;
}

/**
 * The explicit bridge to the report: a person carries motives of a finished
 * study into the brand's defined topics, as a new revision of its study settings.
 * Nothing is asked here; the next listening pass asks them where they are pending.
 */
export async function promoteSignalStudyMotivesV1(args: { database: Database; workspace_id: string; actor_user_id: string; study_id: string; motive_keys: string[] }) {
  if (!uuid.test(args.study_id) || !Array.isArray(args.motive_keys) || !args.motive_keys.length || args.motive_keys.length > 32) fail("study_promotion_invalid", 422);
  const motives = await shared.transaction(args.database, async client => {
    await shared.authorize(client, args, "edit");
    const study = (await client.query<{ status: string }>("SELECT status FROM signal_studies WHERE id=$1 AND workspace_id=$2", [args.study_id, args.workspace_id])).rows[0];
    if (!study) fail("study_unavailable", 404);
    if (study.status !== "completed") fail("study_not_finished");
    const rows = (await client.query<{ motive_key: string; wording: SignalStudyWordingV1; promoted_as: string | null }>(
      `SELECT motive.motive_key,motive.wording,promotion.defined_topic_key promoted_as FROM signal_study_motives motive
       LEFT JOIN signal_study_promotions promotion ON promotion.study_id=motive.study_id AND promotion.motive_key=motive.motive_key
       WHERE motive.study_id=$1 AND motive.motive_key=ANY($2::text[]) ORDER BY motive.motive_key`, [args.study_id, args.motive_keys])).rows;
    if (rows.length !== new Set(args.motive_keys).size) fail("study_promotion_invalid", 422);
    return rows;
  });
  // The study settings are changed through their own door, with its checks and its revision.
  const policy = await getMassLabelingStudyPolicyV1({ database: args.database, workspace_id: args.workspace_id, actor_user_id: args.actor_user_id });
  const taken = new Set(policy.interests.map(interest => interest.key)), added: Array<{ motive_key: string; defined_topic_key: string }> = [], carried: typeof added = [];
  const interests = [...policy.interests];
  for (const motive of motives) {
    const wording = policy.candidate_language === "en" ? motive.wording.en : motive.wording.original;
    // Already carried from this study: nothing to add.
    if (motive.promoted_as && taken.has(motive.promoted_as)) { carried.push({ motive_key: motive.motive_key, defined_topic_key: motive.promoted_as }); continue; }
    // A defined topic with exactly this wording is the same topic (a retry whose record was not written).
    const same = interests.find(interest => interest.name === wording.name && interest.definition === wording.definition);
    if (same) { carried.push({ motive_key: motive.motive_key, defined_topic_key: same.key }); continue; }
    // Motive keys are unique inside a study, topic keys across the brand: a key in use by another topic is never reused.
    const stem = `motive_${motive.motive_key}`.slice(0, 60);
    let defined_topic_key = stem;
    for (let suffix = 2; taken.has(defined_topic_key); suffix++) defined_topic_key = `${stem}_${suffix}`;
    interests.push({ key: defined_topic_key, name: wording.name, definition: wording.definition, active: true });
    taken.add(defined_topic_key); added.push({ motive_key: motive.motive_key, defined_topic_key }); carried.push({ motive_key: motive.motive_key, defined_topic_key });
  }
  const record = () => args.database.query(`INSERT INTO signal_study_promotions(study_id,workspace_id,motive_key,defined_topic_key,created_by_user_id)
    SELECT $1,$2,added.motive_key,added.defined_topic_key,$4 FROM jsonb_to_recordset($3::jsonb) added(motive_key text,defined_topic_key text)
    ON CONFLICT(study_id,motive_key) DO NOTHING`, [args.study_id, args.workspace_id, JSON.stringify(carried), args.actor_user_id]);
  // A retry after a half-finished promotion finds the topics already there: it only has to leave the record.
  if (!added.length) { await record(); return { promoted: [], revision: policy.revision }; }
  if (interests.length > 32) fail("study_promotion_too_many", 422);
  const saved = await updateMassLabelingStudyPolicyV1({ database: args.database, workspace_id: args.workspace_id, actor_user_id: args.actor_user_id,
    expected_revision: policy.revision, category: policy.category, lexicon_terms: policy.lexicon_terms, candidate_language: policy.candidate_language,
    interest_threshold: policy.interest_threshold, interests, display_names: policy.display_names });
  await record();
  return { promoted: added, revision: saved.revision };
}

async function studyCountries(client:Queryable,workspace:string) {
  return (await client.query<{countries:string[]|null}>(`SELECT brand.countries::text[] countries FROM signal_workspaces workspace
    JOIN brands brand ON brand.id=workspace.brand_id WHERE workspace.id=$1`,[workspace])).rows[0]?.countries ?? [];
}

/** Studies of a workspace with their result, for the reader. */
export async function readSignalStudiesV1(access: { database: Database; workspace_id: string; actor_user_id: string; study_id?: string; include_language?:boolean }) {
  return shared.transaction(access.database, async client => {
    await client.query("SET TRANSACTION READ ONLY");
    const caps = await shared.authorize(client, access, "view");
    const studies = (await client.query<Pick<SignalStudyV1, "id" | "name" | "status" | "step" | "subject" | "cut" | "spent_micro_usd" | "cap_micro_usd" | "created_at"
      | "completed_at" | "error_code" | "output"> & { methodology_key: string; methodology_version: string; book:(StudyBook & {residual?:number})|null; quote: SignalStudyQuoteV1 | null; discarded: boolean }>(
      `SELECT id,name,status,step,subject,cut,spent_micro_usd::float8 spent_micro_usd,cap_micro_usd::float8 cap_micro_usd,created_at::text,completed_at::text,error_code,
        CASE WHEN $3 AND step='plan_ready' AND status='running' THEN jsonb_build_object(
          'residual',CASE WHEN state->>'net_done'='true' THEN 0 ELSE (state->>'residual_estimate')::bigint END,
          'proposed',state#>'{agent_plan,proposed}','revision',state#>'{agent_plan,revision}','motives',state#>'{agent_plan,motives}',
          'similarity',state#>'{agent_plan,similarity}') END book,
        state->'quote' quote,receipt ? 'discarded' discarded,
        CASE WHEN $2::uuid IS NULL THEN NULL ELSE output END output,methodology->>'key' methodology_key,methodology->>'version' methodology_version
       FROM signal_studies WHERE workspace_id=$1 AND ($2::uuid IS NULL OR id=$2)
         -- A study set aside leaves the list; asked for by its id it is still read.
         AND ($2::uuid IS NOT NULL OR NOT receipt ? 'discarded') ORDER BY created_at DESC LIMIT 50`, [access.workspace_id, access.study_id ?? null, caps.can_edit_topics && caps.can_request_processing])).rows;
    const promotions = access.study_id ? (await client.query<{ motive_key: string; defined_topic_key: string }>(
      "SELECT motive_key,defined_topic_key FROM signal_study_promotions WHERE study_id=$1 AND workspace_id=$2", [access.study_id, access.workspace_id])).rows : [];
    // What the brand's last finished study cost and how many mentions it counted, as they were kept: nothing is worked
    // out here. It is what a person can be shown before asking for another one, in place of a fixed sentence.
    const last = (await client.query<{ study_id: string; spent_micro_usd: number; cut_mentions: number | null; completed_at: string }>(
      `SELECT id study_id,spent_micro_usd::float8 spent_micro_usd,(output#>>'{cut,mentions}')::int cut_mentions,completed_at::text
       FROM signal_studies WHERE workspace_id=$1 AND status='completed' ORDER BY completed_at DESC LIMIT 1`, [access.workspace_id])).rows[0] ?? null;
    return { contract_version: "signal-studies-v1" as const, workspace_id: access.workspace_id, can_edit: caps.can_edit_topics, last_completed: last,
      default_language:access.include_language && caps.can_edit_topics && caps.can_request_processing
        ? marketLanguage(await studyCountries(client,access.workspace_id)) : undefined,
      can_run: caps.can_edit_topics && caps.can_request_processing,
      // What can be asked of each study now, said here so no screen works the rule out again: why it can go on (its
      // ceiling, or something outside it that stopped it), and whether it is still waiting or at work and can be stopped.
      studies: studies.map(study => ({ ...study, ...(study.book ? { estimate_basis:{
        mentions:study.quote?.cut_mentions??0,price:SIGNAL_LISTENING_DEFAULT_PRICE_V1,residual:study.book.residual??0
      }}:{}), can_continue: signalStudyContinuableV1(study.status, study.error_code),
        can_cancel: study.status === "queued" || study.status === "running",
        // A study that failed or was stopped can be set aside, once.
        can_discard: (study.status === "failed" || study.status === "canceled") && !study.discarded })), promotions };
  });
}

/** Serialize competing editors, including a measurement request against a stale version. */
export async function updateStudyBook(args:{database:Database;workspace_id:string;actor_user_id:string;study_id:string;
  step_estimate?:number;revision:number;motives:unknown;action:"save_plan"|"measure_plan";idempotency_key:string}) {
  if(!uuid.test(args.study_id))fail("study_request_invalid",422);
  return shared.transaction(args.database,async client=>{
    await shared.lock(client,args.workspace_id);
    await shared.authorize(client,args,"process");
    const row=(await client.query<SignalStudyV1>(`SELECT ${STUDY} FROM signal_studies
      WHERE workspace_id=$1 AND id=$2 FOR UPDATE`,[args.workspace_id,args.study_id])).rows[0];
    if(!row?.methodology.author)fail("study_unavailable",404);
    const current=row.state.agent_plan as StudyBook & {request?:string;actor?:string};
    if(current?.request===args.idempotency_key && current.actor===args.actor_user_id)return {revision:current.revision};
    if(!current || row.step!=="plan_ready" || row.status!=="running" || current.revision!==args.revision)
      fail("study_plan_conflict",409);
    let plan:StudyBook;
    try {plan=reviseStudyBook(current,args.revision,args.motives);}
    catch {return fail("study_plan_invalid",422);}
    const next={...plan,actor:args.actor_user_id,request:args.idempotency_key,action:args.action};
    await client.query(`UPDATE signal_studies SET state=state||jsonb_build_object(
       'agent_plan',$3::jsonb,'book_history',COALESCE(state->'book_history','[]'::jsonb)||jsonb_build_array(state->'agent_plan')),
       receipt=receipt||jsonb_build_object('step_estimate',$5::bigint,'step_baseline',spent_micro_usd),
       step=$4,updated_at=now(),lease_token=NULL,lease_until=NULL WHERE workspace_id=$1 AND id=$2`,
      [args.workspace_id,args.study_id,json(next),args.action==="measure_plan"?"plan_approved":"plan_ready",args.step_estimate??null]);
    return {revision:plan.revision};
  });
}
