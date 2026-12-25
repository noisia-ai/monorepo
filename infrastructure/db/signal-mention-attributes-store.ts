import {pointItems,pointAttributes} from "./signal-map-points";
import { attributeCheckpointSql, attributeDelta } from "./signal-attribute-delta";
import type { PoolClient } from "pg";
import { signalWorkspaceEmbeddingDigestV1 as digest } from "@noisia/query-engine";
import type { LabelingDatabaseV1 } from "./signal-mention-facets";
import { resolveSignalMentionAttributeSourcesV1, SIGNAL_MENTION_CATEGORY_FOCUS_V1, signalMentionAttributeParamsV1, signalMentionAttributesSqlV1, summarizeSignalMentionAttributesV1,
  type SignalMentionAttributeCountsV1, type SignalMentionAttributeSourcesV1, type SignalMentionCategoryFocusV1 } from "./signal-mention-attributes";

/**
 * The country of each mention of a map and whether it is about the category, kept (migration 0307) so that a screen
 * filters by them with one condition on the mentions it already counts.
 *
 * One function writes them, `refreshSignalMentionAttributesV1`, with the statement of the reader
 * (`signalMentionAttributesSqlV1`): what is kept is what the reader would say, by the same rule. It is run again
 * whenever what it reads from has changed. That is not left to each place that changes it: a worker looks, every
 * minute, for the maps a brand is served from whose kept attributes are behind (`SIGNAL_MENTION_ATTRIBUTES_BEHIND_SQL_V1`)
 * and refreshes them. They are behind when:
 *
 * - the map has none yet (it was just made, extended or chosen);
 * - a pass of the listening ended after they were written (the answers of the brand's market question, or of the
 *   question about the category, may be others). Only those two passes count, the ones of kind `listening`: a round of
 *   a loop or a pass of a study answers other questions, and a brand in the middle of a loop or a study would have
 *   every mention of its map read again after each of them, for nothing;
 * - the brand's listening was saved again after they were written (the countries of the market question's options);
 * - the last study that placed pages is not the one they were written with;
 * - the brand's workspace was written after them: that is where a line of the label about the category is turned on or
 *   off, and a mention is shown as «in passing» only when it leaves by one. A workspace is seldom written.
 */
type Queryable = Pick<PoolClient, "query">;
/** What a screen reads of the kept attributes of a map: what the controls offer, when they were written, and whether
 * anything they are read from has changed since. */
export type SignalMentionAttributeStateV1 = Pick<SignalMentionAttributeCountsV1, "mentions" | "countries" | "country_sources" | "category_focus" | "focus_asked">
  & { map_id: string; refreshed_at: string; current: boolean };
export type SignalMentionAttributeRefreshV1 = { map_id: string; mentions: number;
  /** The rows written: the ones that were not there or said something else. */
  written: number; sources_digest: string; refreshed_at: string;
  /** Whether what is kept is another thing after this read: a row was written, or what they are read from changed. */
  changed: boolean };

/** What the attributes are read from, as one value: it changes when any of it does. */
export const signalMentionAttributeSourcesDigestV1 = (sources: SignalMentionAttributeSourcesV1) => digest({ contract_version: "mention-attributes-sources-v1",
  market: sources.market ? { question_id: sources.market.question_id, countries: sources.market.countries } : null,
  ...(sources.focus_all_roots ? { focus_all_roots: true } : {}),
  pages_study_id: sources.pages_study_id, focus_question_id: sources.focus_question_id,
  // Named only once it was asked: a brand whose comments were never asked keeps the value it had.
  ...(sources.focus_thread_question_id == null ? {} : { focus_thread_question_id: sources.focus_thread_question_id }),
  // Whether the base was resolved or taken as kept is no part of it: the lines and the list are the same either way.
  focus_lines: sources.focus_lines ? { exclusion: sources.focus_lines.exclusion, activation_digest: sources.focus_lines.activation_digest, leaving_digest: sources.focus_lines.leaving_digest } : null });

/**
 * Whether the attributes kept for a map are behind what they are read from, over a `state` row that may not exist
 * (LEFT JOIN) and the workspace `workspace` (an expression). Read by the worker that refreshes them and by the screen
 * that says whether they are up to date: one definition.
 */
export const signalMentionAttributesBehindSqlV1 = (workspace: string) => `(state.map_id IS NULL
  OR state.refreshed_at<(to_jsonb(state)->>'country_changed_at')::timestamptz AND to_jsonb(state)->>'country_changed_at' IS NOT NULL
  OR state.refreshed_at<COALESCE((SELECT max(run.completed_at) FROM signal_listening_runs run WHERE run.workspace_id=${workspace} AND run.kind='listening'),'-infinity')
  OR state.refreshed_at<COALESCE((SELECT max(configuration.created_at) FROM signal_listening_configurations configuration WHERE configuration.workspace_id=${workspace}),'-infinity')
  OR state.pages_study_id IS DISTINCT FROM (SELECT study.id FROM signal_studies study WHERE study.workspace_id=${workspace}
    AND jsonb_typeof(study.state->'market_pages')='object' ORDER BY study.created_at DESC,study.id DESC LIMIT 1)
  OR state.refreshed_at<COALESCE((SELECT brand.updated_at FROM signal_workspaces brand WHERE brand.id=${workspace}),'-infinity'))`;
/** The maps a brand is served from, and the extension of one that is still being classified (it will be served next),
 * whose kept attributes are behind. The one never written, or written longest ago, first. */
export const SIGNAL_MENTION_ATTRIBUTES_BEHIND_SQL_V1 = `WITH served AS (
    SELECT selection.workspace_id,selection.map_id FROM signal_mass_labeling_selections selection
    UNION
    SELECT later.workspace_id,later.id FROM signal_mass_labeling_selections selection
    JOIN signal_mass_labeling_maps chosen ON chosen.workspace_id=selection.workspace_id AND chosen.id=selection.map_id
    JOIN signal_mass_labeling_maps later ON later.workspace_id=chosen.workspace_id AND later.extends_map_id IS NOT NULL
      AND later.family_map_id=COALESCE(chosen.family_map_id,chosen.id) AND later.input_revision>chosen.input_revision)
  SELECT served.workspace_id::text workspace_id,served.map_id::text map_id FROM served
  LEFT JOIN signal_mass_labeling_attribute_states state ON state.map_id=served.map_id
  WHERE ${signalMentionAttributesBehindSqlV1("served.workspace_id")} AND NOT served.map_id=ANY($1::uuid[])
  ORDER BY state.refreshed_at NULLS FIRST,served.map_id LIMIT 1`;
export async function findSignalMentionAttributesBehindV1(database: Queryable, skip: string[] = []): Promise<{ workspace_id: string; map_id: string } | null> {
  return (await database.query<{ workspace_id: string; map_id: string }>(SIGNAL_MENTION_ATTRIBUTES_BEHIND_SQL_V1, [skip])).rows[0] ?? null;
}

async function transaction<T>(database: LabelingDatabaseV1, work: (client: PoolClient) => Promise<T>) {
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

/** Writes only what changed: a mention whose kept row already says the same is left alone. */
const attributeInputs = `${pointItems("$9")}, ${pointAttributes("$9",true)},
  signal_listening_answers AS MATERIALIZED (
    SELECT a.* FROM signal_map_items_v1 item
    CROSS JOIN (SELECT DISTINCT unnest(array_prepend($3::bigint,$7::bigint[])) question_id) wanted
    CROSS JOIN LATERAL (
      SELECT workspace_id,root_id,question_id,choice,probabilities,input_sha FROM signal_listening_answers
      WHERE workspace_id=$1 AND root_id=item.root_id AND question_id=wanted.question_id OFFSET 0
    ) a
  ), `;

const attributesWrite = (subset:boolean) => `WITH ${subset?attributeInputs:""}fresh AS MATERIALIZED (${signalMentionAttributesSqlV1()}${subset?" AND item.root_id=ANY($9::uuid[])":""}), preserved AS (
    -- The parent lock also serializes creation of new direct children.
    -- Freeze only the value that would otherwise change under a child.
    INSERT INTO signal_mass_labeling_root_attributes(workspace_id,map_id,root_id,country,country_source,category_focus,category_focus_probability)
    SELECT l.workspace_id,l.map_id,v.root_id,v.country,v.country_source,v.category_focus,v.category_focus_probability
    FROM signal_attribute_layers l JOIN signal_map_attributes_v1 v ON v.workspace_id=l.workspace_id AND v.map_id=l.sources[1]
    JOIN fresh f ON f.root_id=v.root_id
    WHERE l.workspace_id=$1 AND l.sources[1]=$2
      AND (v.country,v.country_source,v.category_focus,v.category_focus_probability)
        IS DISTINCT FROM (f.country,f.country_source,f.category_focus,f.category_focus_probability)
    ON CONFLICT (map_id,root_id) DO NOTHING
  ), written AS (
    INSERT INTO signal_mass_labeling_root_attributes AS stored (workspace_id,map_id,root_id,country,country_source,category_focus,category_focus_probability)
    SELECT $1::uuid,$2::uuid,root_id,country,country_source,category_focus,category_focus_probability FROM fresh
    ON CONFLICT (map_id,root_id) DO UPDATE SET country=EXCLUDED.country,country_source=EXCLUDED.country_source,
      category_focus=EXCLUDED.category_focus,category_focus_probability=EXCLUDED.category_focus_probability
    WHERE (stored.country,stored.country_source,stored.category_focus,stored.category_focus_probability)
      IS DISTINCT FROM (EXCLUDED.country,EXCLUDED.country_source,EXCLUDED.category_focus,EXCLUDED.category_focus_probability)
    RETURNING 1)
  SELECT (SELECT count(*)::int FROM fresh) mentions,(SELECT count(*)::int FROM written) written`;
export const SIGNAL_MENTION_ATTRIBUTES_WRITE_SQL_V1 = attributesWrite(false);

/**
 * Reads the country and the label of every mention of the map, as the reader would say them now, and keeps them.
 * All of it or none: one transaction, and only one at a time per map. For code that has already checked who asks, or
 * that asks for nobody (the worker).
 */
export async function refreshSignalMentionAttributesV1(args: { database: LabelingDatabaseV1; workspace_id: string; map_id: string;
  parts?: { sources?: typeof resolveSignalMentionAttributeSourcesV1 } }): Promise<SignalMentionAttributeRefreshV1> {
  return transaction(args.database, async client => {
    // A map of a real brand is read whole, with the answer of each of its mentions: it gets the room that needs.
    await client.query("SET LOCAL statement_timeout='5min'");
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended('mfp-mention-attributes:'||$1,0))", [args.map_id]);
    if (!(await client.query("SELECT 1 FROM signal_mass_labeling_maps WHERE workspace_id=$1 AND id=$2", [args.workspace_id, args.map_id])).rows.length) throw new Error("mention_attributes_map_unavailable");
    // The moment the read began (the transaction's own): whatever changes after it leaves these behind again.
    const checkpoint=(await client.query<{ready:boolean;snapshot:string}>(attributeCheckpointSql)).rows[0];
    const sources = await (args.parts?.sources ?? resolveSignalMentionAttributeSourcesV1)(client, { workspace_id: args.workspace_id, map_id: args.map_id });
    const sources_digest = signalMentionAttributeSourcesDigestV1(sources);
    const delta=checkpoint?.ready ? await attributeDelta(client,args.workspace_id,args.map_id,sources_digest) : undefined;
    const params=signalMentionAttributeParamsV1(sources);
    if(delta)params.push(delta.roots);
    const done = (await client.query<{mentions:number;written:number}>(attributesWrite(!!delta),params)).rows[0]!;
    if(delta && done.mentions!==delta.roots.length)throw new Error("mention_attributes_incomplete");
    const counts = delta ? await delta.counts() : summarizeSignalMentionAttributesV1((await client.query<Parameters<typeof summarizeSignalMentionAttributesV1>[0][number]>(
      `SELECT country,country_source,category_focus,count(*)::int mentions FROM signal_map_attributes_v1 WHERE map_id=$1 GROUP BY 1,2,3`, [args.map_id])).rows);

    const before = (await client.query<{ sources_digest: string; refreshed_at: string }>(
      "SELECT sources_digest,refreshed_at::text refreshed_at FROM signal_mass_labeling_attribute_states WHERE map_id=$1", [args.map_id])).rows[0] ?? null;
    const changed = done.written > 0 || before?.sources_digest !== sources_digest;
    const refreshed_at = (await client.query<{ refreshed_at: string }>(`INSERT INTO signal_mass_labeling_attribute_states AS state
        (map_id,workspace_id,sources_digest,pages_study_id,mentions,countries,country_sources,category_focus,focus_asked,refreshed_at)
      VALUES($1,$2,$3,$4,$5,$6::jsonb,$7::jsonb,$8::jsonb,$9,now())
      ON CONFLICT (map_id) DO UPDATE SET sources_digest=EXCLUDED.sources_digest,pages_study_id=EXCLUDED.pages_study_id,mentions=EXCLUDED.mentions,
        countries=EXCLUDED.countries,country_sources=EXCLUDED.country_sources,category_focus=EXCLUDED.category_focus,focus_asked=EXCLUDED.focus_asked,
        refreshed_at=EXCLUDED.refreshed_at
      RETURNING refreshed_at::text`, [args.map_id, args.workspace_id, sources_digest, sources.pages_study_id, counts.mentions, JSON.stringify(counts.countries),
      JSON.stringify(counts.country_sources), JSON.stringify(counts.category_focus), counts.focus_asked])).rows[0]!.refreshed_at;
    // When what is kept last changed, where the table can say it (migration 0310): this read's moment when it changed
    // something, and otherwise what was said before, or, the first time, when it was last read.
    if ((await client.query<{ there: boolean }>(SIGNAL_MENTION_ATTRIBUTES_CHANGED_COLUMN_SQL_V1)).rows[0]?.there) {
      await client.query(SIGNAL_MENTION_ATTRIBUTES_CHANGED_SQL_V1, [args.map_id, changed, before?.refreshed_at ?? null]);
      // The base of the category, when it was resolved in this read: what it came to and what it was resolved from,
      // so the next read can take it when nothing of that has changed. One that was taken is left as it is, with the
      // moment it was really resolved.
      if (sources.focus_base && !sources.focus_base.reused && sources.focus_lines) {
        await client.query(SIGNAL_MENTION_FOCUS_BASE_WRITE_SQL_V1, [args.map_id, JSON.stringify({ contract_version: "signal-mention-focus-base-v1",
          inputs_digest: sources.focus_base.inputs_digest, lines: sources.focus_lines })]);
      }
    }
    if(checkpoint?.ready)await client.query(`UPDATE signal_mass_labeling_attribute_states SET attribute_snapshot=$3::pg_snapshot
      WHERE workspace_id=$1 AND map_id=$2`,[args.workspace_id,args.map_id,checkpoint.snapshot]);
    return { map_id: args.map_id, mentions: counts.mentions, written: done.written, sources_digest, refreshed_at, changed };
  });
}
export const SIGNAL_MENTION_FOCUS_BASE_WRITE_SQL_V1 = `UPDATE signal_mass_labeling_attribute_states
  SET focus_base=jsonb_set($2::jsonb,'{resolved_at}',to_jsonb(refreshed_at)) WHERE map_id=$1`;
export const SIGNAL_MENTION_ATTRIBUTES_CHANGED_COLUMN_SQL_V1 = `SELECT EXISTS(SELECT 1 FROM information_schema.columns
  WHERE table_schema='public' AND table_name='signal_mass_labeling_attribute_states' AND column_name='changed_at') there`;
export const SIGNAL_MENTION_ATTRIBUTES_CHANGED_SQL_V1 = `UPDATE signal_mass_labeling_attribute_states
  SET changed_at=CASE WHEN $2::boolean THEN refreshed_at ELSE COALESCE(changed_at,$3::timestamptz,refreshed_at) END WHERE map_id=$1`;
/**
 * When what is kept for the mentions of a map last changed, over a row of the state named `state`: what the table
 * says, and before it can say it (or before the first read that says it), when the attributes were last read. Written
 * so that it reads the same whether or not the column is there yet.
 */
export const SIGNAL_MENTION_ATTRIBUTES_CHANGED_AT_SQL_V1 = "COALESCE((to_jsonb(state)->>'changed_at')::timestamptz,state.refreshed_at)";

/** What is kept for a map, for the controls of a screen and for the line that says when it was written. Null before
 * the map's attributes were ever written. One row is read: nothing is counted. */
export async function loadSignalMentionAttributeStateV1(database: Queryable, args: { workspace_id: string; map_id: string }): Promise<SignalMentionAttributeStateV1 | null> {
  return (await database.query<SignalMentionAttributeStateV1>(`SELECT state.map_id::text map_id,state.mentions,state.countries,state.country_sources,state.category_focus,
      state.focus_asked,state.refreshed_at::text refreshed_at,NOT ${signalMentionAttributesBehindSqlV1("state.workspace_id")} current
    FROM signal_mass_labeling_attribute_states state WHERE state.workspace_id=$1 AND state.map_id=$2`, [args.workspace_id, args.map_id])).rows[0] ?? null;
}

/** The labels a screen shows when nobody chose: everything but what names the category in passing or in another sense.
 * A mention with no label yet is shown: before the pass about the category runs for a brand, every mention is. */
export const SIGNAL_MENTION_CATEGORY_FOCUS_SHOWN_V1: readonly SignalMentionCategoryFocusV1[] = ["about", "undetermined"];
/**
 * What `undetermined` means when it is asked for beside other labels, as the screens do when nobody chose: a mention
 * nobody judged yet AND that names the category. The question of whether a mention is about the category is only asked
 * of what names it, so a mention that does not name it (a comment that came in under a publication that does) stays
 * undetermined for ever; shown by default, two of every three mentions of a real brand's view were such comments.
 * They are still there with every label asked for. A change of this rule is another name here: what is kept of a
 * screen under one rule is not served under another.
 */
export const SIGNAL_MENTION_FOCUS_RULE_V1 = "undetermined-names-category-v1";
/**
 * Whether a mention of a map names the category: the lexicon put it there, at the brand's settings of today. Over the
 * expressions of a statement for the workspace and for the mention.
 *
 * A brand whose lexicon matched nothing at those settings (it has no lexicon yet, or it was never read against its
 * mentions) cannot say which mentions name its category. For it every mention counts as naming it, so the rule leaves
 * nothing out and its screens show what they showed: an empty page would say there is no conversation.
 */
export function signalMentionNamesCategorySqlV1(p: { workspace: string; root: string }): string {
  const today = `(SELECT max(policy.revision) FROM signal_mass_labeling_study_policies policy WHERE policy.workspace_id=${p.workspace})`;
  return `(EXISTS(SELECT 1 FROM signal_mass_labeling_category_matches named WHERE named.workspace_id=${p.workspace} AND named.root_id=${p.root} AND named.matched
    AND named.policy_revision=${today})
    OR NOT EXISTS(SELECT 1 FROM signal_mass_labeling_category_matches any_named WHERE any_named.workspace_id=${p.workspace} AND any_named.matched
      AND any_named.policy_revision=${today}))`;
}
/**
 * The same, for a statement that reads every mention of a map and must not look each one up on its own: a join to add
 * (`named` is its name; the lexicon keeps one row for a mention and a revision, so it adds no row) and the expression
 * to read over it. Nothing in either is tied to the row being read except the join itself.
 */
export function signalMentionNamesCategoryJoinSqlV1(p: { workspace: string; root: string }): { join: string; names: string } {
  const today = `(SELECT max(policy.revision) FROM signal_mass_labeling_study_policies policy WHERE policy.workspace_id=${p.workspace})`;
  return { join: `LEFT JOIN signal_mass_labeling_category_matches named ON named.workspace_id=${p.workspace} AND named.root_id=${p.root} AND named.matched
      AND named.policy_revision=${today}`,
    names: `(named.root_id IS NOT NULL OR NOT EXISTS(SELECT 1 FROM signal_mass_labeling_category_matches any_named WHERE any_named.workspace_id=${p.workspace} AND any_named.matched
      AND any_named.policy_revision=${today}))` };
}
/** The two filters over what is kept for a mention. Countries are codes in upper case; the empty string is «no country».
 * Without `category_focus` the labels shown are the default ones; the four labels together leave nothing out. */
export type SignalMentionKeptFiltersV1 = { countries?: string[]; category_focus?: SignalMentionCategoryFocusV1[] };
/**
 * The one condition the two filters put on a mention, over the expression that gives its kept country and the one that
 * gives its kept label (already read as `undetermined` when nothing is kept). Every screen and the topic map write it
 * through here. Null when nothing is left out: no country was asked and no label is missing. Only what is given is
 * filtered; what a screen shows when nobody chose is decided by who calls. The values are written into the statement,
 * as the conversation segment is: codes and labels of a closed set, and anything else stops here.
 */
export function signalMentionKeptConditionSqlV1(columns: { country: string; category_focus: string;
  /** Whether the mention names the category (the lexicon put it there). With it, `undetermined` asked beside other
   * labels means «not judged yet, and names the category»: see `SIGNAL_MENTION_FOCUS_RULE_V1`. */
  names_category?: string }, filters: SignalMentionKeptFiltersV1 = {}): string | null {
  const countries = filters.countries ?? [], labels = filters.category_focus;
  if (countries.length > 60 || countries.some(value => typeof value !== "string" || !/^(?:[A-Z]{2,3})?$/u.test(value))
    || labels && (!labels.length || labels.some(value => !SIGNAL_MENTION_CATEGORY_FOCUS_V1.includes(value)))) throw new Error("mention_attribute_filter_invalid");
  const conditions: string[] = [], every = !labels || SIGNAL_MENTION_CATEGORY_FOCUS_V1.every(label => labels.includes(label));
  if (countries.length) conditions.push(`COALESCE(${columns.country},'') IN (${[...new Set(countries)].sort().map(value => `'${value}'`).join(",")})`);
  if (!every) {
    const asked = SIGNAL_MENTION_CATEGORY_FOCUS_V1.filter(label => labels.includes(label)), named = columns.names_category && asked.includes("undetermined");
    const plain = (named ? asked.filter(label => label !== "undetermined") : asked).map(value => `'${value}'`).join(",");
    conditions.push(named ? `(${plain ? `${columns.category_focus} IN (${plain}) OR ` : ""}(${columns.category_focus}='undetermined' AND ${columns.names_category}))`
      : `${columns.category_focus} IN (${plain})`);
  }
  return conditions.length ? conditions.join(" AND ") : null;
}
/**
 * A join that keeps only the mentions the filters let through, for a statement that lists mentions of a map: `map` and
 * `root` are its expressions for the map and for the mention. A mention with nothing kept yet (a map not refreshed)
 * counts as having no country and no label. Without `category_focus` the labels shown are the default ones. Empty when
 * nothing is left out, so a reading that filters nothing pays nothing. It takes no parameter of the statement.
 */
export function signalMentionKeptFilterJoinSqlV1(p: { map: string; root: string }, filters: SignalMentionKeptFiltersV1 = {}): string {
  const condition = signalMentionKeptConditionSqlV1({ country: "kept.country", category_focus: "COALESCE(kept.category_focus,'undetermined')",
    names_category: signalMentionNamesCategorySqlV1({ workspace: `(SELECT named_map.workspace_id FROM signal_mass_labeling_maps named_map WHERE named_map.id=${p.map})`, root: p.root }) },
    { ...filters, category_focus: filters.category_focus ?? [...SIGNAL_MENTION_CATEGORY_FOCUS_SHOWN_V1] });
  if (!condition) return "";
  return `JOIN LATERAL (SELECT 1 FROM (SELECT 1) one LEFT JOIN signal_map_attributes_v1 kept ON kept.map_id=${p.map} AND kept.root_id=${p.root}
    WHERE ${condition}) kept_filter ON true`;
}

/** Both dashboard sources and the answer ledger use the same map cut. */
export function listeningSegmentJoin(root: string, segment = "conversation") {
  if (!["all", "conversation", "advertising", "hashtags"].includes(segment)) throw new Error("invalid_segment");
  return `JOIN signal_map_segments_v1 lens ON lens.workspace_id=$1 AND lens.map_id=$2
    AND lens.root_id=${root}${segment === "all" ? "" : ` AND lens.conversation_segment='${segment}'`}`;
}

export function listeningAudienceSql(first: number, evidence: string) {
  const networks = `$${first}`, language = `$${first+1}`, author = `$${first+2}`;
  return `(cardinality(${networks}::text[])=0 OR lower(coalesce(nullif(trim(a.resolved_platform),''),nullif(trim(a.platform),''),'Web'))=ANY(${networks}))
    AND (${language}::text IS NULL OR trim(a.language::text)=${language})
    AND (${author}::text IS NULL OR (${evidence} AND strpos(lower(a.source_author_label),lower(${author}))>0))`;
}
