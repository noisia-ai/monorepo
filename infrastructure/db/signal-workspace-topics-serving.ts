import { publishedTopicFacts } from "./signal-topic-delta";
import { studyReadLimits } from "./study-read-limits";
import {mapStatusAfterAccess} from "./signal-map-status";
import {orderDigest,queryMode,queryNeighbors,rankedSql,searchSql,type QueryTransport} from "./mention-search";
import { studioMonitoringAggregate, monitoringMetadata, monitoringRootsCtes, monitoringRollupCtes, nativeMonitoringCtesV1, nativeMonitoringAggregateV1, nativeMonitoringWindowsCtesV1,
  nativeMonitoringCurrentWindowAggregateV1, nativeMonitoringPreviousWindowAggregateV1 } from "./signal-workspace-monitoring-sql";
import { massLabelingLexiconDigestV1 } from "./signal-mass-labeling-lexicon-suggestions";
import { sealedTopicContextBridgeMatchesV1 } from "./signal-topic-context-identity-cut";
import {loadMassLabelingStudyPolicyWithClientV1,massLabelingStudyInterestDigestV1,type MassLabelingStudyPolicyV1} from "./signal-mass-labeling-study-policy";
import {loadMassLabelingServingContextV1, type MassLabelingMapV1} from "./signal-mass-labeling";
import { facetForcedAbstentionsSqlV1 } from "./signal-facet-normalizations";
import {signalDiscoveryProjectionContextCurrentV1} from "./signal-workspace-discovery-projection-current";
import { inspectFacetContextChangeV1 } from "./signal-mention-facets";
import { createHash } from "node:crypto";
import { SIGNAL_MENTION_CATEGORY_FOCUS_V1, type SignalMentionCategoryFocusV1 } from "./signal-mention-attributes";
import { listeningAudienceSql, loadSignalMentionAttributeStateV1, SIGNAL_MENTION_ATTRIBUTES_CHANGED_AT_SQL_V1, signalMentionKeptConditionSqlV1, signalMentionNamesCategoryJoinSqlV1, signalMentionNamesCategorySqlV1, SIGNAL_MENTION_CATEGORY_FOCUS_SHOWN_V1, SIGNAL_MENTION_FOCUS_RULE_V1 } from "./signal-mention-attributes-store";
import { compileSignalPositionListeningV1, rankSignalLexiconEvidenceV1, signalStudyPositionDirectionSqlV1, SIGNAL_POSITION_DIRECTION_V1 } from "@noisia/query-engine";
import { readSignalStudyStanceV1 } from "./signal-study-stance";
import type { Pool, PoolClient } from "pg";
import {
  signalTopicDefinitionSchemaV1,
  type SignalTopicDefinitionV1,
  type SignalTopicLocalizationV1,
  type SignalConversationSegmentV1,
  type SignalWorkspaceTopicsOverviewV1,
  type SignalWorkspaceOverviewV1,
  type SignalWorkspaceMonitoringV1,
  type SignalWorkspaceImportedIdentityV1,
  type SignalWorkspaceTopicEvidencePageV1,
  type SignalWorkspaceClassificationIdentityV1
} from "@noisia/query-engine";
import { loadSignalWorkspaceCapabilitiesStoreV1 } from "./signal-workspace-capabilities";
import { signalWorkspaceFeatureEnabledV1 } from "./signal-workspace-features";
import { loadSignalWorkspaceClassificationInputV1, SignalWorkspaceClassificationError } from "./signal-workspace-classification";
import { loadSignalTopicWorkingProfileWithQueryableV1 } from "./signal-topic-catalog";
import { readSignalTopicConsolidationServingBindingV1, type SignalTopicConsolidationServingSnapshotV1 } from "./signal-topic-consolidation-activation";

type Database = Pick<Pool, "connect">;
type AttributeFilters = { countries?: string[]; category_focus?: SignalMentionCategoryFocusV1[] };
type ListeningAudience = { networks: string[]; language: string; author: string };
type CivilFilters = { audience?: ListeningAudience; date_from: string | null; date_to: string | null; timezone: string; conversation_segment?: SignalConversationSegmentV1 } & AttributeFilters;
type Filters = { date_from?: string | null; date_to?: string | null; timezone?: string; conversation_segment?: SignalConversationSegmentV1;
  /** Keep only the mentions of these countries (codes; the empty string is «no country») and of these labels of «about
   * the category», as they are kept per mention of the map. Only a brand served from a map can be filtered by them. */
  countries?: string[]; category_focus?: SignalMentionCategoryFocusV1[] };
type Args = Filters & { audience?: ListeningAudience; database: Database; workspace_id: string; actor_user_id: string; include_unselected?: boolean; imported_fallback?: boolean };
// Same provider metadata and neutral band as the topic evidence summary.
// Only these fixed predicates can enter the query. The unfiltered path needs no extra join.
const sentimentPredicates = {
  positive: "mention.sentiment_score > 0.2",
  neutral: "mention.sentiment_score BETWEEN -0.2 AND 0.2",
  negative: "mention.sentiment_score < -0.2",
  unclassified: "mention.sentiment_score IS NULL",
};
type MentionSentiment = keyof typeof sentimentPredicates;
export type SignalWorkspaceMentionsArgsV1 = Omit<Args, "include_unselected"> & {
  known_collected?: string;
  studyLimits?: boolean;
  embed?: QueryTransport;
  topic?: string; author?: string; language?: string; sentiment?: MentionSentiment; search_query?: string | null; platforms?: string[]; sort_direction?: "asc" | "desc";
  /** Also read what is kept per mention of the map the brand is served from: each mention then says its country and its
   * label, and the answer says whether the two filters can be offered. A list that asks for neither this nor a filter
   * makes the roundtrips it always made. */
  with_attributes?: boolean;
  cursor?: string | null; expected_scope_digest?: string | null; focus_mention_id?: string | null; limit?: number;
};
export type SignalWorkspaceMentionV1 = {
  mention_id: string; occurred_at: string | null; author?:string|null; text_snippet: string; text_truncated: boolean;
  title: string | null; url: string | null; platform: string | null; language: string | null; country: string | null;
  content_type: string | null; engagement: Record<string, unknown>; thread_key: string;
  resolution_state: string; has_unresolved_topics: boolean;
  /** Set for a brand served from a map: the label of «about the category» of this mention. `country` is then the one
   * the per-mention reader gives it, and `country_source` the step that placed it. */
  category_focus?: SignalMentionCategoryFocusV1; country_source?: "brand" | "provider" | "page" | null;
};
/** What the two per-mention filters can say for a brand today: whether the pass about the category has stored an
 * answer, and whether what is kept is up to date. Null when nothing is kept for the map the brand is served from. */
export type SignalWorkspaceMentionAttributeStateV1 = { category_focus_asked: boolean; current: boolean } | null;
export type SignalWorkspaceMentionsPageV1 = {
  contract_version: "signal-workspace-mentions-v1"; workspace_id: string; generation_id: string;
  source_engine_execution_id: string; is_current: true; is_processing: boolean; scope_digest: string;
  filters: { date_from: string | null; date_to: string | null; timezone?: string; conversation_segment?: SignalConversationSegmentV1; topic?: string; author?: string; language?: string; sentiment?: MentionSentiment; search_query: string | null; platforms: string[];
    /** Present only when the filter was applied. */
    countries?: string[]; category_focus?: SignalMentionCategoryFocusV1[] };
  mention_attributes?: SignalWorkspaceMentionAttributeStateV1;
  /** True when the brand is served from a map: its mentions are classified, and Monitoring and Topics read that map. */
  served_from_map?: boolean;
  sort: { field: "published"; direction: "asc" | "desc" };
  available_dates: { date_from: string | null; date_to: string | null };
  available_topics?: Array<{key:string;name:{en:string;es:string}}>;
  available_platforms: string[]; available_languages?: string[];
  collected_total?: number;
  collected_version?: string;
  metric_denominator: number; evidence_visible_total: number; total_count: number;
  withheld_evidence_count: number; integrity_withheld_count: number;
  items: SignalWorkspaceMentionV1[]; focused_item?: SignalWorkspaceMentionV1 | null;
  search_order?: string; page_offset: number; next_cursor: string | null;
};
/** Opt-in imported results leave the existing generation contract unchanged. */
export type SignalWorkspaceImportedMentionsPageV1 = Omit<SignalWorkspaceMentionsPageV1,
  "generation_id" | "source_engine_execution_id" | "items" | "focused_item"> & SignalWorkspaceImportedIdentityV1 & {
  items: SignalWorkspaceImportedMentionV1[]; focused_item?: SignalWorkspaceImportedMentionV1 | null;
};
export type SignalWorkspaceImportedMentionV1 = Omit<SignalWorkspaceMentionV1, "resolution_state" | "has_unresolved_topics"> & {
  resolution_state: null; has_unresolved_topics: null;
};
export type SignalWorkspaceMentionsResultV1 = SignalWorkspaceMentionsPageV1 | SignalWorkspaceImportedMentionsPageV1;
type ImportedPopulation = { receipt_digest: string; input_revision: string | null };
type Selection = { revision: number; items: Record<string, { selected: boolean; definition_digest: string;
  definition_revision: number; generation_id: string | null }> };
type Generation = { id: string; taxonomy_profile_id: string | null; preparation_run_id: string;
  input_revision: string; current_revision: string; finalized_digest: string; policy_live: boolean;
  source_engine_execution_id: string; interpretation_coverage: unknown; identity: SignalWorkspaceClassificationIdentityV1 | null;
  correction_digest: string; source_valid: boolean };
type CatalogTerm = SignalTopicDefinitionV1 & { kind: "topic" | "narrative"; localization?: SignalTopicLocalizationV1 };
type DefinedInterest = { selection: SignalWorkspaceDefinedInterestOverlayV1; topic: CatalogTerm;
  generation_id: string; preparation_run_id: string; finalized_digest: string };
/** The limitation a reader carries when it serves the last valid map and newer data waits to be processed. */
export const SIGNAL_WORKSPACE_NEW_DATA_PENDING_LIMITATION_V1 = "new_data_not_processed" as const;
type MapCounts = {
  position_status?: { asked: number[]; answers: number; last: string | null } | null;
  projection: { roots: string; pairs: string; expected_pairs: string };
  interests: Array<{interest_key:string;definition_digest:string;reviewed:number;last_reviewed:string}>;
};
type Context = { studio?: MapCounts & { context_hash?: string }; generation: Generation | null; topics: CatalogTerm[]; selection: Selection;
  is_current: boolean; is_processing: boolean; filters: CivilFilters;
  /** The map being served is the last valid one and data arrived after it that is not processed yet. */
  new_data_pending?: boolean;
  native: boolean; consolidated: boolean; consolidation_revision_id?: string; imported?: ImportedPopulation;
  facet_enabled?: boolean;
  /** The brand's subject is a matter of position: the ids of its two questions (0 before they were ever asked) and their one line. */
  mass_position?: { support: number; opposition: number; line: number };
  mass_product?:boolean; mass_consumer_category_current?:boolean; mass_interest_keys?: Set<string>; mass_r13_state?: unknown; mass_study_policy?: MassLabelingStudyPolicyV1;
  /** Private proof produced only after context() in the same RR transaction. */
  checked_projection_source?: { generation_id: string; current: boolean };
  defined_interests?: DefinedInterest[]; concept_membership?: boolean; membership_concept_keys?: Set<string>; membership_run_id?: string | null; membership_state_digest?: string; mass_labeling?: MassLabelingMapV1 };

/** A defined interest has its own durable selection, separate from SQL0181's
 * consolidated concepts. Currentness and authority are rechecked at read. */
export type SignalWorkspaceDefinedInterestOverlayV1 = {
  workspace_id: string; snapshot_id: string | null; generation_id: string; taxonomy_term_id: string;
  term_key: string; definition_digest: string; definition_revision: number;
  selected: true; selection_revision: number; selection_digest: string;
};
const overlayUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;
const overlayDigest = /^sha256:[0-9a-f]{64}$/u;
/** SQL fragment for a selected, finalized interest. The ordinary path uses
 * this only after reading the SQL0212 receipt and currentness fence. */
export function prepareSignalWorkspaceDefinedInterestOverlayV1(args: {
  selection: SignalWorkspaceDefinedInterestOverlayV1; workspace_id: string; snapshot_id: string | null;
  existing_term_keys: readonly string[];
}): { visible_term: Record<string, unknown>; population_sql: string } {
  const row = args.selection;
  if (!overlayUuid.test(args.workspace_id) || args.snapshot_id !== null && !overlayUuid.test(args.snapshot_id)
    || row.workspace_id !== args.workspace_id || row.snapshot_id !== null && row.snapshot_id !== args.snapshot_id
    || !overlayUuid.test(row.generation_id) || !overlayUuid.test(row.taxonomy_term_id)
    || !/^[a-z0-9][a-z0-9._-]{0,119}$/u.test(row.term_key) || args.existing_term_keys.includes(row.term_key)
    || !overlayDigest.test(row.definition_digest) || !overlayDigest.test(row.selection_digest)
    || !Number.isSafeInteger(row.definition_revision) || row.definition_revision < 1
    || !Number.isSafeInteger(row.selection_revision) || row.selection_revision < 1 || row.selected !== true)
    return fail("workspace_defined_interest_selection_invalid", 422);
  return { visible_term: { term_key: row.term_key, definition_digest: row.definition_digest,
    definition_revision: row.definition_revision, visible: true, interest_generation_id: row.generation_id,
    interest_taxonomy_term_id: row.taxonomy_term_id }, population_sql: populationSql(args.snapshot_id === null, true, args.snapshot_id !== null) };
}

export class SignalWorkspaceTopicsServingError extends Error {
  constructor(readonly code: string, readonly status = 409) { super(code); this.name = "SignalWorkspaceTopicsServingError"; }
}
const fail = (code: string, status = 409): never => { throw new SignalWorkspaceTopicsServingError(code, status); };
const hash = (value: unknown) => `sha256:${createHash("sha256").update(JSON.stringify(value)).digest("hex")}`;
function parseTimezone(value: string | null | undefined): string {
  const timezone = value?.trim() || "UTC";
  // Invalid legacy workspaces stay readable while new inputs are validated on
  // write. UTC is the explicit compatibility fallback for native date views.
  try { new Intl.DateTimeFormat("en", { timeZone: timezone }); return timezone; }
  catch { return "UTC"; }
}
function parseDate(value: string | null | undefined): string | null {
  if (value == null) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(value) || Number(value.slice(0, 4)) < 1 || !Number.isFinite(Date.parse(value))
    || new Date(value).toISOString().slice(0, 10) !== value) return fail("workspace_topics_date_invalid", 422);
  return value;
}
export function workspaceTopicsInterpretationCoverageV1(value: unknown): SignalWorkspaceTopicsOverviewV1["interpretation_coverage"] {
  if (value == null) return null;
  if (typeof value !== "object" || Array.isArray(value)) return fail("workspace_topics_interpretation_coverage_invalid", 503);
  const item = value as Record<string, unknown>;
  const done = item.interpreted_unit_count, total = item.expected_unit_count;
  if (typeof done !== "number" || typeof total !== "number" || !Number.isSafeInteger(done) || !Number.isSafeInteger(total)
    || done < 0 || total < done || typeof item.complete !== "boolean" || item.complete !== (done === total))
    return fail("workspace_topics_interpretation_coverage_invalid", 503);
  return { interpreted_unit_count: done, expected_unit_count: total, complete: item.complete };
}
async function transaction<T>(database: Database, work: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await database.connect();
  let discard = false;
  try {
    // The population joins have highly skewed workspace estimates. The default
    // nested-loop/JIT plan took 21-40s for Alexa+ Topics, detail and evidence;
    // the same read-only queries took 2-4s with these transaction-local settings.
    await client.query(`BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
      SET LOCAL TIME ZONE 'UTC'; SET LOCAL search_path=public,extensions,pg_temp;
      SET LOCAL enable_nestloop=off; SET LOCAL jit=off`);
    const value = await work(client); await client.query("COMMIT"); return value;
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch { discard = true; }
    throw error;
  } finally { client.release(discard); }
}
function consolidatedContext(snapshot: SignalTopicConsolidationServingSnapshotV1, filters: Context["filters"]): Context {
  const topics = snapshot.catalog.map(item => ({ ...signalTopicDefinitionSchemaV1.parse({ term_key: item.term_key,
    label: item.label, definition: item.definition, scope: "all_conversations", inclusion: [], exclusion: [],
    positive_examples: [], negative_examples: [], lifecycle: "draft", origin: "workspace_discovery", discovery_guidance: false,
    source: { run_key: `consolidation:${snapshot.revision_id}`, candidate_key: item.concept_key, candidate_digest: item.semantic_identity_digest },
    definition_revision: item.definition_revision, definition_digest: item.definition_digest, created_at: item.created_at, updated_at: item.updated_at }),
    kind: item.kind }));
  return { generation: { id: snapshot.id, taxonomy_profile_id: null, preparation_run_id: snapshot.preparation_run_id,
    input_revision: snapshot.input_revision, current_revision: snapshot.current_revision, finalized_digest: snapshot.snapshot_digest,
    policy_live: snapshot.source_valid, source_engine_execution_id: snapshot.source_engine_execution_id,
    interpretation_coverage: { interpreted_unit_count: snapshot.expected_group_count, expected_unit_count: snapshot.expected_group_count, complete: true },
    identity: null, correction_digest: snapshot.revision_digest, source_valid: snapshot.source_valid }, topics,
    selection: { revision: snapshot.binding.selection_revision, items: snapshot.binding.selection },
    is_current: snapshot.source_valid && snapshot.input_revision === snapshot.current_revision,
    is_processing: false, filters, native: true, consolidated: true, consolidation_revision_id:snapshot.revision_id };
}
/** Only absence of publication permits an imported fallback. A stale or otherwise
 * unavailable prior publication must keep its original failure semantics. The
 * caller resolves legacy serving before opting in; this is not a legacy resolver. */
async function importedPopulation(client: PoolClient, args: Args): Promise<ImportedPopulation | undefined> {
  if (!args.imported_fallback) return undefined;
  const row = (await client.query<ImportedPopulation>(`SELECT
    'sha256:'||encode(sha256(convert_to(string_agg(batch.id::text||':'||batch.data_source_id::text||':'||source.status,
      ',' ORDER BY batch.id),'UTF8')),'hex') receipt_digest,
    (SELECT input_revision::text FROM signal_corpus_preparation_input_state WHERE workspace_id=$1::uuid) input_revision
    FROM import_batches batch JOIN data_sources source ON source.id=batch.data_source_id
      AND source.workspace_id=$1::uuid
    WHERE batch.workspace_id=$1::uuid AND batch.status='completed'
      AND NOT EXISTS(SELECT 1 FROM signal_classification_generations prior WHERE prior.workspace_id=$1::uuid
        AND prior.status='ready' AND prior.input_snapshot->'source_projection' IS NOT NULL)
      AND NOT EXISTS(SELECT 1 FROM signal_topic_consolidation_bindings prior WHERE prior.workspace_id=$1::uuid)
    HAVING count(*)>0`, [args.workspace_id])).rows[0];
  return row ?? undefined;
}
type SelectedInterestRow = SignalWorkspaceDefinedInterestOverlayV1 & {
  current: boolean; topic_definition: unknown; preparation_run_id: string; finalized_digest: string;
  taxonomy_profile_id: string; identity: SignalWorkspaceClassificationIdentityV1 | null; correction_digest: string | null;
};
/** The selected receipt is historical; only a current approval with present
 * display rights and an unchanged semantic input may enter Signal. The SQL
 * predicate also fences revoked provenance, policy and current corpus roots. */
async function withDefinedInterests(client: PoolClient, args: Args, base: Context): Promise<Context> {
  if (!base.is_current || !base.generation && !base.imported) return base;
  const rows = (await client.query<SelectedInterestRow>(`SELECT selected.workspace_id,selected.snapshot_id,
    selected.generation_id,selected.taxonomy_term_id,selected.term_key,selected.definition_digest,
    selected.definition_revision,selected.selected,selected.selection_revision,selected.selection_digest,
    signal_defined_interest_selection_current_v1(selected.workspace_id,selected.term_key) current,
    term.metadata->'topic' topic_definition,generation.preparation_run_id,generation.finalized_digest,
    generation.taxonomy_profile_id,generation.input_snapshot->'identity' identity,
    generation.input_snapshot->>'correction_digest' correction_digest
    FROM signal_defined_interest_selections selected
    JOIN signal_classification_generations generation ON generation.id=selected.generation_id
      AND generation.workspace_id=selected.workspace_id
    JOIN taxonomy_terms term ON term.id=selected.taxonomy_term_id
    WHERE selected.workspace_id=$1::uuid AND selected.selected
    ORDER BY selected.term_key`, [args.workspace_id])).rows;
  if (!rows.length) return base;
  const snapshotId = base.consolidated ? base.generation?.id ?? null : null;
  const existing = new Set(base.topics.map(topic => topic.term_key));
  const interests: DefinedInterest[] = [];
  for (const row of rows) {
    if (!row.current || row.snapshot_id !== null && row.snapshot_id !== snapshotId || existing.has(row.term_key)
      || !row.identity || !row.correction_digest) continue;
    const parsed = signalTopicDefinitionSchemaV1.safeParse(row.topic_definition);
    if (!parsed.success || parsed.data.term_key !== row.term_key || parsed.data.definition_digest !== row.definition_digest
      || parsed.data.definition_revision !== row.definition_revision || parsed.data.lifecycle === "archived") continue;
    const input = await loadSignalWorkspaceClassificationInputV1({ queryable: client,
      workspace_id: args.workspace_id, actor_user_id: args.actor_user_id, interest_term_key: row.term_key }).catch(error => {
      if (error instanceof SignalWorkspaceClassificationError && ["workspace_classification_catalog_unavailable",
        "workspace_classification_interest_unavailable"].includes(error.code)) return null;
      throw error;
    });
    if (!input || input.taxonomy_profile_id !== row.taxonomy_profile_id
      || input.correction_digest !== row.correction_digest
      || input.catalog_digest !== row.identity.catalog_digest || input.context_digest !== row.identity.context_digest
      || input.compiler_digest !== row.identity.compiler_digest
      || input.embedding_config_digest !== row.identity.embedding_config_digest) continue;
    const selection: SignalWorkspaceDefinedInterestOverlayV1 = { workspace_id: row.workspace_id,
      snapshot_id: row.snapshot_id, generation_id: row.generation_id, taxonomy_term_id: row.taxonomy_term_id,
      term_key: row.term_key, definition_digest: row.definition_digest, definition_revision: row.definition_revision,
      selected: true, selection_revision: row.selection_revision, selection_digest: row.selection_digest };
    prepareSignalWorkspaceDefinedInterestOverlayV1({ selection, workspace_id: args.workspace_id,
      snapshot_id: snapshotId, existing_term_keys: [...existing] });
    interests.push({ selection, topic: { ...parsed.data, kind: "topic" }, generation_id: row.generation_id,
      preparation_run_id: row.preparation_run_id, finalized_digest: row.finalized_digest });
    existing.add(row.term_key);
  }
  if (!interests.length) return base;
  const interestSelection = Object.fromEntries(interests.map(({ selection }) => [selection.term_key,
    { selected: true, definition_digest: selection.definition_digest,
      definition_revision: selection.definition_revision, generation_id: selection.generation_id }]));
  return { ...base, topics: [...base.topics, ...interests.map(item => item.topic)],
    selection: { ...base.selection, items: { ...base.selection.items, ...interestSelection } },
    defined_interests: interests, native: true };
}
/** MFP consumes current per-root decisions independently of frozen V2 generations. */
export async function adoptedConsolidationConceptKeysV1(queryable:Pick<PoolClient,"query">,workspaceId:string,
  revisionId:string,definitions:readonly SignalTopicDefinitionV1[]):Promise<Set<string>>{
  const adopted=definitions.filter(definition=>definition.origin==="workspace_discovery"
    && definition.source?.run_key.startsWith("workspace-discovery:"));
  if(!adopted.length)return new Set();
  const sameRunRevisions=new Set((await queryable.query<{id:string}>(`SELECT id::text FROM signal_topic_consolidation_revisions WHERE consolidation_run_id=(
    SELECT consolidation_run_id FROM signal_topic_consolidation_revisions WHERE id=$1::uuid AND workspace_id=$2::uuid)
    AND workspace_id=$2::uuid`,[revisionId,workspaceId])).rows.map(row=>row.id));
  return new Set(adopted.filter(definition=>sameRunRevisions.has(definition.source!.run_key.slice("workspace-discovery:".length)))
    .map(definition=>definition.source!.candidate_key));
}
/** Current selections belong to the definition, independently of the discovery catalog. */
export async function loadMembershipServingConceptsV1(client: Pick<PoolClient,"query">, workspaceId: string,
  sourceExecutionId: string | null) {
  const rows = (await client.query<{topic:unknown; selected:boolean; selection_revision:number; selection_digest:string|null; mfp_discovery:boolean}>(`
    SELECT c.topic,COALESCE(s.selected AND s.definition_digest=c.definition_digest,false) selected,
      COALESCE(s.selection_revision,0)::int selection_revision,s.selection_digest,
      EXISTS(SELECT 1 FROM signal_topic_catalog_executions e WHERE e.id=$2::uuid AND e.workspace_id=c.workspace_id
        AND jsonb_typeof(e.input_snapshot->'discovery_population')='object') mfp_discovery
    FROM signal_membership_concepts_v1 c LEFT JOIN signal_defined_interest_selections s ON s.workspace_id=c.workspace_id
      AND s.term_key=c.concept_key AND s.generation_id IS NULL WHERE c.workspace_id=$1 ORDER BY c.concept_key`,[workspaceId,sourceExecutionId])).rows;
  return rows.map(row=>({...row,definition:signalTopicDefinitionSchemaV1.parse(row.topic)}));
}
async function membershipContext(client: PoolClient, args: Args, filters: CivilFilters): Promise<Context> {
  const base = await publishedContext(client, { ...args, imported_fallback: true }, filters);
  const concepts=await loadMembershipServingConceptsV1(client,args.workspace_id,base.generation?.source_engine_execution_id??null);
  const adoptedCandidates=base.consolidated
    ? await adoptedConsolidationConceptKeysV1(client,args.workspace_id,base.consolidation_revision_id!,concepts.map(row=>row.definition))
    : new Set<string>();
  const editorial=base.consolidated ? base.topics.filter(topic=>topic.source?.run_key.startsWith("consolidation:")
    ? !adoptedCandidates.has(topic.source.candidate_key) : true) : base.topics;
  // A discovery MFP generation carries the manual/adopted catalog as context,
  // not as its membership authority. Keep frozen generations and V2 overlays.
  const legacyInterests=new Set(base.defined_interests?.map(item=>item.topic.term_key)??[]);
  const replacements=new Set(concepts.filter(row=>row.mfp_discovery&&!base.consolidated
    &&!legacyInterests.has(row.definition.term_key)).map(row=>row.definition.term_key));
  const published=editorial.filter(topic=>!replacements.has(topic.term_key));
  const protectedKeys=new Set(published.map(topic => topic.term_key));
  const conceptRows=concepts.filter(row=>!protectedKeys.has(row.definition.term_key));
  const topics=conceptRows.map(r=>({...r.definition,kind:"topic" as const}));
  const keys=new Set(topics.map(t=>t.term_key));
  const change=await inspectFacetContextChangeV1(client,args.workspace_id);
  const membershipState=(await client.query<{digest:string}>(`SELECT 'sha256:'||encode(sha256(convert_to(COALESCE(string_agg(jsonb_build_array(root_id,concept_key,root_fingerprint,definition_digest,labeler_digest,entity_context_digest,effective_entities_digest,verdict,source,call_id,updated_at)::text,'' ORDER BY root_id,concept_key),''),'UTF8')),'hex') digest FROM signal_workspace_concept_memberships_read_v1($1::uuid) WHERE workspace_id=$1`,[args.workspace_id])).rows[0]!.digest;
  const state=(await client.query<{input_revision:string; run_id:string|null; processing:boolean}>(`
    SELECT s.input_revision::text,(SELECT id FROM signal_labeling_runs WHERE workspace_id=s.workspace_id AND kind='membership'
      AND NOT COALESCE((membership_snapshot->>'preview')::boolean,false) ORDER BY created_at DESC LIMIT 1) run_id,
    EXISTS(SELECT 1 FROM signal_labeling_runs WHERE workspace_id=s.workspace_id AND kind='membership' AND status IN('queued','running')) processing
    FROM signal_corpus_preparation_input_state s WHERE s.workspace_id=$1`,[args.workspace_id])).rows[0];
  const selected=Object.fromEntries(topics.map((t,i)=>[t.term_key,{selected:conceptRows[i]!.selected,definition_digest:t.definition_digest,definition_revision:t.definition_revision,generation_id:null}]));
  return {...base,topics:[...published,...topics],
    selection:{revision:Math.max(base.selection.revision,...conceptRows.map(r=>r.selection_revision)),items:{...base.selection.items,...selected}},
    is_current:(!base.generation || base.is_current) && (!change.changed || change.affected.length===0),
    is_processing:base.is_processing || (state?.processing??false),filters,native:true,consolidated:base.consolidated,
    ...(base.generation || base.imported ? {} : {imported:{receipt_digest:hash({revision:state?.input_revision,selections:concepts.map(r=>r.selection_digest)}),input_revision:state?.input_revision??null}}),
    concept_membership:true,membership_concept_keys:keys,membership_run_id:state?.run_id??null,membership_state_digest:hash({membershipState,context:change.digest})};
}
async function context(client: PoolClient, args: Args, reader: "checked_here" | "none_the_server_itself" = "checked_here"): Promise<Context> {
  // The server keeping the default view of Monitoring has no reader: what it writes is only ever served through this
  // same function, to a reader checked here.
  if (reader === "checked_here") {
    const capabilities = await loadSignalWorkspaceCapabilitiesStoreV1({ queryable: client, ...args });
    if (!capabilities.can_view || args.include_unselected && !capabilities.can_edit_topics) return fail("workspace_topics_forbidden", 403);
  }
  const filters: CivilFilters = { date_from: parseDate(args.date_from), date_to: parseDate(args.date_to), timezone: parseTimezone(args.timezone) };
  if (filters.date_from && filters.date_to && filters.date_from > filters.date_to) return fail("workspace_topics_date_invalid", 422);
  const mass = await signalWorkspaceFeatureEnabledV1({queryable:client,workspace_id:args.workspace_id,feature:"mass_labeling"})
    ? await loadMassLabelingServingContextV1(client,args.workspace_id) : null;
  if (mass) {
    const segment = args.conversation_segment ?? "all";
    if (!["all","conversation","advertising","hashtags"].includes(segment)) return fail("workspace_topics_segment_invalid",422);
    filters.conversation_segment = segment;
    const attributes = signalMentionAttributeFilterValuesV1(args);
    if (!attributes) return fail("workspace_topics_filter_invalid", 422);
    Object.assign(filters, attributes);
    const kept = await studioMap(client,args.workspace_id,mass.map.id);
    const projection=kept?.projection ?? (await client.query<MapCounts["projection"]>(`SELECT
      count(*) roots,COALESCE(sum(candidate_count),0) expected_pairs,
      (SELECT count(*) FROM signal_mass_labeling_topic_probabilities WHERE workspace_id=$1 AND map_id=$2) pairs
      FROM signal_mass_labeling_root_segments WHERE workspace_id=$1 AND map_id=$2`,
      [args.workspace_id,mass.map.id])).rows[0]!;
    if(Number(projection.roots)!==mass.map.root_count || projection.pairs!==projection.expected_pairs)
      return fail("workspace_topics_materialization_incomplete",503);
    const studyPolicy=await loadMassLabelingStudyPolicyWithClientV1(client,args.workspace_id);
    const defaultLexicon=studyPolicy.revision===0 ? (await client.query<{lexicon_terms:string[]}>(
      "SELECT lexicon_terms FROM signal_mass_labeling_default_lexicons WHERE workspace_id=$1",[args.workspace_id])).rows[0] : null;
    // A scheduled competitor boundary can change inherited terms without a write.
    // The old materialization remains historical until a seed edit or map refresh.
    const lexicalCurrent=studyPolicy.revision>0 || Boolean(defaultLexicon &&
      hash([...defaultLexicon.lexicon_terms].sort())===hash([...studyPolicy.lexicon_terms].sort()));
    const localizations = new Map<string,SignalTopicLocalizationV1>(mass.map.catalog.flatMap(topic =>
      topic.localization ? [[topic.topic_key,topic.localization] as const] : []));
    const importedLocalizations = (await client.query<{topic_key:string;localization:SignalTopicLocalizationV1}>(
      "SELECT topic_key,localization FROM signal_mass_labeling_localizations WHERE workspace_id=$1 AND map_id=$2",
      [args.workspace_id,mass.map.id])).rows;
    for (const row of importedLocalizations) if (!localizations.has(row.topic_key)) localizations.set(row.topic_key,row.localization);
    const priorInterests = studyPolicy.revision>0 ? [] : (await client.query<{interest_key:string;name:string;definition:string;localization:SignalTopicLocalizationV1|null}>(
      `SELECT interest.interest_key,interest.name,interest.definition,interest.localization FROM signal_mass_labeling_r13_interests interest
       JOIN signal_mass_labeling_r13_interest_results result ON result.workspace_id=interest.workspace_id
         AND result.map_id=interest.map_id AND result.interest_key=interest.interest_key
       WHERE interest.workspace_id=$1 AND interest.map_id=$2 GROUP BY interest.interest_key,interest.name,interest.definition,interest.localization
       HAVING count(*)=$3`,[args.workspace_id,mass.map.id,mass.map.root_count])).rows;
    const studyInterestState=kept?.interests ?? (await client.query<{interest_key:string;definition_digest:string;reviewed:number;last_reviewed:string}>(
      `SELECT interest_key,definition_digest,count(*)::int reviewed,max(created_at)::text last_reviewed
       FROM signal_mass_labeling_study_interest_results WHERE workspace_id=$1 AND map_id=$2
       GROUP BY interest_key,definition_digest ORDER BY interest_key,definition_digest`,[args.workspace_id,mass.map.id])).rows;
    const interests=studyPolicy.revision>0 ? studyPolicy.interests.filter(i=>i.active&&studyInterestState.some(
      r=>r.interest_key===i.key&&r.definition_digest===massLabelingStudyInterestDigestV1(i)&&r.reviewed===mass.map.root_count)).map(i=>({
      interest_key:i.key,name:i.name,definition:i.definition,localization:null as SignalTopicLocalizationV1|null})) : priorInterests;
    for (const [topicKey,names] of Object.entries(studyPolicy.display_names)) {
      const localized=localizations.get(topicKey);
      if(localized)localizations.set(topicKey,{...localized,en:{...localized.en,name:names.en},es:{...localized.es,name:names.es}});
    }
    for (const interest of interests) if (interest.localization) localizations.set(interest.interest_key,interest.localization);
    const productRun=(await client.query<{product:boolean;category:string|null}>(`SELECT
      COALESCE(labeler.identity#>>'{params,request_version}'='mass-labeling-jev-v2',false) product,
      labeler.identity#>>'{params,category}' category FROM signal_mass_labeling_runs mass
      JOIN signal_labeling_runs run ON run.id=mass.run_id JOIN signal_labeler_versions labeler ON labeler.id=run.labeler_version_id
      WHERE mass.workspace_id=$1 AND mass.map_id=$2`,[args.workspace_id,mass.map.id])).rows[0];
    const firstPolicy=(await client.query<{category:string}>("SELECT category FROM signal_mass_labeling_study_policies WHERE workspace_id=$1 ORDER BY revision LIMIT 1",[args.workspace_id])).rows[0];
    const sourceCategory=productRun?.product?productRun.category:firstPolicy?.category??studyPolicy.category;
    const massPosition = await positionRead(client, args.workspace_id, studyPolicy.category);
    const r13State = (await client.query(`SELECT count(*)::int reviewed,max(created_at)::text last_reviewed
      FROM signal_mass_labeling_r13_results WHERE workspace_id=$1 AND map_id=$2`,[args.workspace_id,mass.map.id])).rows[0];
    const catalog = [...mass.map.catalog,...interests.map(i => ({topic_key:i.interest_key,name:i.name,definition:i.definition,
      definition_digest:massLabelingStudyInterestDigestV1(i)}))];
    const topics = catalog.map(topic => ({...signalTopicDefinitionSchemaV1.parse({
      term_key:topic.topic_key,label:topic.name,definition:topic.definition,scope:"all_conversations",
      inclusion:[],exclusion:[],positive_examples:[],negative_examples:[],lifecycle:"draft",
      origin:"workspace_discovery",discovery_guidance:false,definition_revision:1,definition_digest:topic.definition_digest,
      source:{run_key:`workspace-mass:${mass.map.id}`,candidate_key:topic.topic_key,candidate_digest:mass.map.map_digest},
      created_at:new Date(mass.map.created_at).toISOString(),updated_at:new Date(mass.map.created_at).toISOString()
    }),kind:"topic" as const,...(localizations.has(topic.topic_key)?{localization:localizations.get(topic.topic_key)}:{})}));
    return {studio:kept ?? {projection,interests:studyInterestState},generation:null,topics,selection:{revision:mass.revision,items:Object.fromEntries(topics.map(topic =>
      [topic.term_key,{selected:mass.selected_topic_keys.includes(topic.term_key)||interests.some(i=>i.interest_key===topic.term_key),definition_digest:topic.definition_digest,
        definition_revision:1,generation_id:null}]))},is_current:mass.is_current&&lexicalCurrent,new_data_pending:mass.new_data_pending,is_processing:false,filters,
      native:true,consolidated:false,concept_membership:true,membership_concept_keys:new Set(topics.map(topic=>topic.term_key)),
      membership_run_id:mass.run_id,membership_state_digest:mass.state_digest,mass_labeling:mass.map,
      mass_interest_keys:new Set(interests.map(i=>i.interest_key)),mass_r13_state:{...r13State,study_interests:studyInterestState},mass_study_policy:studyPolicy,mass_product:productRun?.product??false,mass_consumer_category_current:sourceCategory===studyPolicy.category,
      ...(massPosition?{mass_position:massPosition}:{}),
      imported:{receipt_digest:mass.map.map_digest,input_revision:mass.map.input_revision},facet_enabled:false};
  }
  const base = await signalWorkspaceFeatureEnabledV1({queryable:client,workspace_id:args.workspace_id,feature:"concept_membership"})
    ? await membershipContext(client,args,filters) : await publishedContext(client, args, filters);
  return {...base,facet_enabled:await signalWorkspaceFeatureEnabledV1({queryable:client,workspace_id:args.workspace_id,feature:"mention_facets"})};
}
/** Resolve the existing serving contract before adding MFP memberships. */
async function publishedContext(client: PoolClient, args: Args, filters: CivilFilters): Promise<Context> {
  const binding = await readSignalTopicConsolidationServingBindingV1(client, args.workspace_id);
  if (binding?.snapshot) return withDefinedInterests(client, args, consolidatedContext(binding.snapshot, filters));
  const workspace = (await client.query<{ selection: Selection | null; native: boolean; is_processing: boolean }>(`SELECT topic_signal_selection selection,
    EXISTS(SELECT 1 FROM signal_topic_catalog_executions run WHERE run.workspace_id=workspace.id
      AND run.input_contract='workspace-topic-classification-v1' AND run.input_snapshot->'source_projection' IS NOT NULL
      AND run.status IN('queued','running')) is_processing,
    EXISTS(SELECT 1 FROM signal_topic_catalog_executions run WHERE run.workspace_id=workspace.id
      AND run.input_contract IN('workspace-topic-engine-v1','workspace-topic-classification-v1')) native
    FROM signal_workspaces workspace WHERE id=$1::uuid`, [args.workspace_id])).rows[0]!;
  const selection = workspace.selection ?? { revision: 0, items: {} };
  const generation = (await client.query<Generation>(`SELECT generation.id,generation.taxonomy_profile_id,generation.preparation_run_id,
    generation.input_revision::text,state.input_revision::text current_revision,generation.finalized_digest,
    (generation.policy_valid_until IS NULL OR generation.policy_valid_until>now()) policy_live,
    generation.input_snapshot->'source_projection'->>'engine_execution_id' source_engine_execution_id,
    generation.input_snapshot->'source_projection'->'interpretation_coverage' interpretation_coverage,
    generation.input_snapshot->'identity' identity,generation.input_snapshot->>'correction_digest' correction_digest,
    signal_workspace_projection_source_current_v1(generation) source_valid
    FROM signal_classification_generations generation JOIN signal_corpus_preparation_input_state state USING(workspace_id)
    JOIN signal_topic_catalog_executions execution ON execution.generation_id=generation.id AND execution.status='ready'
    WHERE generation.workspace_id=$1::uuid AND generation.input_contract='workspace-topic-classification-v1'
      AND generation.status='ready' AND generation.input_snapshot->'source_projection'->>'contract_version' IN('workspace-topic-projection-v1','workspace-topic-incremental-projection-v1')
      AND NOT EXISTS(SELECT 1 FROM signal_classification_generation_items item WHERE item.generation_id=generation.id AND item.resolution_state='error')
      AND (NOT $3::boolean OR generation.id=$2::uuid)
    ORDER BY generation.generation_version DESC LIMIT 1`, [args.workspace_id, binding?.binding.legacy_generation_id ?? null, binding !== null])).rows[0] ?? null;
  const topicRows = (await client.query<{ definition: unknown }>(`SELECT term.metadata->'topic' definition
    FROM (SELECT taxonomy_id FROM signal_taxonomy_profiles WHERE workspace_id=$1::uuid AND kind='topic'
      AND metadata->>'contract_version'='signal-topic-catalog-v1'
      AND (($2::uuid IS NOT NULL AND id=$2::uuid) OR ($2::uuid IS NULL AND status IN('draft','activating','active')))
      ORDER BY version DESC LIMIT 1) profile JOIN taxonomy_terms term ON term.taxonomy_id=profile.taxonomy_id
    ORDER BY term.term_key`, [args.workspace_id, generation?.taxonomy_profile_id ?? null])).rows;
  const workingProfile = generation
    ? await loadSignalTopicWorkingProfileWithQueryableV1({ queryable: client, workspace_id: args.workspace_id })
    : null;
  const workingTopicRows = workingProfile ? (await client.query<{ definition: unknown }>(`SELECT term.metadata->'topic' definition
    FROM signal_taxonomy_profiles profile JOIN taxonomy_terms term ON term.taxonomy_id=profile.taxonomy_id
    WHERE profile.workspace_id=$1::uuid AND profile.id=$2::uuid AND profile.kind='topic'
      AND profile.metadata->>'contract_version'='signal-topic-catalog-v1'
    ORDER BY term.term_key`, [args.workspace_id, workingProfile.id])).rows : [];
  const workingTopics = new Map(workingTopicRows.map(row => {
    const topic = signalTopicDefinitionSchemaV1.parse(row.definition); return [topic.term_key, topic] as const;
  }));
  // A label is editorial presentation, excluded from the semantic digest. Let a
  // user rename a served Topic without discarding the computed memberships or
  // pretending that a semantic edit was classified. Keep the generation's
  // revision/digest as the membership identity.
  const topics = topicRows.map(row => signalTopicDefinitionSchemaV1.parse(row.definition)).map(topic => {
    const working = workingTopics.get(topic.term_key);
    return { ...(working && working.definition_digest === topic.definition_digest && working.lifecycle === topic.lifecycle
      ? { ...topic, label: working.label, updated_at: working.updated_at }
      : topic), kind: "topic" as const };
  }).filter(topic => topic.lifecycle !== "archived");
  let isCurrent = false;
  if (generation?.taxonomy_profile_id && generation.identity) {
    let input = await loadSignalWorkspaceClassificationInputV1({ queryable: client, ...args,
      taxonomy_profile_id: generation.taxonomy_profile_id, source_engine_execution_id: generation.source_engine_execution_id }).catch(error => {
      if (error instanceof SignalWorkspaceClassificationError && error.code === "workspace_classification_catalog_unavailable") return null;
      throw error;
    });
    // Entity-context metadata was added after legacy projections were sealed.
    // Reconstruct v1 only through the immutable transition sealed at migration.
    // Later metadata or temporal-validity edits cannot reuse that transition.
    if (input && generation.identity.catalog_digest === input.catalog_digest
      && generation.identity.embedding_config_digest === input.embedding_config_digest
      && generation.correction_digest === input.correction_digest
      && (generation.identity.context_digest !== input.context_digest
        || generation.identity.compiler_digest !== input.compiler_digest)
      && await sealedTopicContextBridgeMatchesV1(client, { workspace_id: args.workspace_id,
        generation_id: generation.id, source_engine_execution_id: generation.source_engine_execution_id,
        legacy: { ...generation.identity, correction_digest: generation.correction_digest }, modern: input })) {
      const historical = await loadSignalWorkspaceClassificationInputV1({ queryable: client, ...args,
        taxonomy_profile_id: generation.taxonomy_profile_id, legacy_context_identity: true });
      if (generation.identity.context_digest === historical.context_digest
        && generation.identity.compiler_digest === historical.compiler_digest) input = historical;
    }
    isCurrent = input !== null && generation.source_valid && generation.policy_live
      && await signalDiscoveryProjectionContextCurrentV1(client,args.workspace_id,generation.source_engine_execution_id)
      && generation.input_revision === generation.current_revision
      && generation.correction_digest === input.correction_digest
      && generation.identity.catalog_digest === input.catalog_digest && generation.identity.compiler_digest === input.compiler_digest
      && generation.identity.context_digest === input.context_digest && generation.identity.embedding_config_digest === input.embedding_config_digest;
  }
  const imported = !generation && !binding ? await importedPopulation(client, args) : undefined;
  return withDefinedInterests(client, args, { generation, topics: imported ? [] : topics, selection: imported ? { revision: 0, items: {} } : selection,
    is_current: imported ? true : isCurrent, is_processing: workspace.is_processing, filters, imported,
    native: Boolean(imported) || workspace.native || topics.some(topic => topic.origin === "workspace_discovery"), consolidated: false });
}

/** Mentions are a generation-wide corpus view and do not consume Topic labels,
 * working drafts, compiled guides or live Brand Context. Its currentness fence
 * is the sealed projection plus the corpus revision and policy already used by
 * the population query. Keeping this path separate avoids rebuilding unrelated
 * editorial input on every page while retaining workspace authorization. */
async function mentionsContext(client: PoolClient, args: Args): Promise<Pick<Context,
  "generation" | "is_current" | "is_processing" | "filters" | "native" | "imported" | "mass_labeling" | "studio">> {
  const capabilities = await loadSignalWorkspaceCapabilitiesStoreV1({ queryable: client, ...args });
  if (!capabilities.can_view) return fail("workspace_topics_forbidden", 403);
  const filters: CivilFilters = { date_from: parseDate(args.date_from), date_to: parseDate(args.date_to), timezone: parseTimezone(args.timezone) };
  if (filters.date_from && filters.date_to && filters.date_from > filters.date_to) return fail("workspace_topics_date_invalid", 422);
  // An explicit semantic cohort requires the current sealed mass-labeling map.
  // The global corpus path remains independent of editorial state by default.
  if (args.conversation_segment !== undefined) {
    const mass = await signalWorkspaceFeatureEnabledV1({queryable:client,workspace_id:args.workspace_id,feature:"mass_labeling"})
      ? await loadMassLabelingServingContextV1(client,args.workspace_id) : null;
    if (!mass) return fail("workspace_mentions_segment_unsupported",422);
    const studio = await studioMap(client,args.workspace_id,mass.map.id);
    const projection = studio ? {count:studio.projection.roots} : (await client.query<{ count: string }>(`SELECT count(*) FROM signal_mass_labeling_root_segments
      WHERE workspace_id=$1 AND map_id=$2`, [args.workspace_id,mass.map.id])).rows[0]!;
    if (Number(projection.count)!==mass.map.root_count) return fail("workspace_topics_materialization_incomplete",503);
    filters.conversation_segment = args.conversation_segment;
    return { studio, generation:null, imported:{receipt_digest:mass.map.map_digest,input_revision:mass.map.input_revision},
      mass_labeling:mass.map, is_current:mass.is_current,is_processing:false,native:true,filters };
  }
  const binding = await readSignalTopicConsolidationServingBindingV1(client, args.workspace_id);
  if (binding?.snapshot) return consolidatedContext(binding.snapshot, filters);
  const row = (await client.query<Generation & { native: boolean; is_processing: boolean }>(`SELECT
    EXISTS(SELECT 1 FROM signal_topic_catalog_executions run WHERE run.workspace_id=workspace.id
      AND run.input_contract IN('workspace-topic-engine-v1','workspace-topic-classification-v1')) native,
    EXISTS(SELECT 1 FROM signal_topic_catalog_executions run WHERE run.workspace_id=workspace.id
      AND run.input_contract='workspace-topic-classification-v1' AND run.input_snapshot->'source_projection' IS NOT NULL
      AND run.status IN('queued','running')) is_processing,
    generation.id,generation.taxonomy_profile_id,generation.preparation_run_id,
    generation.input_revision::text,state.input_revision::text current_revision,generation.finalized_digest,
    (generation.policy_valid_until IS NULL OR generation.policy_valid_until>now()) policy_live,
    generation.input_snapshot->'source_projection'->>'engine_execution_id' source_engine_execution_id,
    generation.input_snapshot->'source_projection'->'interpretation_coverage' interpretation_coverage,
    generation.input_snapshot->'identity' identity,generation.input_snapshot->>'correction_digest' correction_digest,
    signal_workspace_projection_source_current_v1(generation) source_valid
    FROM signal_workspaces workspace
    LEFT JOIN LATERAL (
      SELECT candidate.* FROM signal_classification_generations candidate
      JOIN signal_topic_catalog_executions execution ON execution.generation_id=candidate.id AND execution.status='ready'
      WHERE candidate.workspace_id=workspace.id AND candidate.input_contract='workspace-topic-classification-v1'
        AND candidate.status='ready'
        AND candidate.input_snapshot->'source_projection'->>'contract_version' IN('workspace-topic-projection-v1','workspace-topic-incremental-projection-v1')
        AND NOT EXISTS(SELECT 1 FROM signal_classification_generation_items item
          WHERE item.generation_id=candidate.id AND item.resolution_state='error')
        AND (NOT $3::boolean OR candidate.id=$2::uuid)
      ORDER BY candidate.generation_version DESC LIMIT 1
    ) generation ON true
    LEFT JOIN signal_corpus_preparation_input_state state ON state.workspace_id=workspace.id
    WHERE workspace.id=$1::uuid`, [args.workspace_id, binding?.binding.legacy_generation_id ?? null, binding !== null])).rows[0];
  const generation = row?.id ? row : null;
  if(generation?.source_valid && !await signalDiscoveryProjectionContextCurrentV1(client,args.workspace_id,generation.source_engine_execution_id))generation.source_valid=false;
  const imported = !generation && !binding ? await importedPopulation(client, args) : undefined;
  return { generation, imported, is_processing: row?.is_processing ?? false, native: Boolean(imported) || (row?.native ?? false), filters,
    is_current: Boolean(imported) || Boolean(generation?.source_valid && generation.policy_live
      && generation.input_revision === generation.current_revision) };
}

/** Current rights use one complete provenance path, including import precedence.
 * Authorization to compute never substitutes for rights to display metrics/text. */
/** Legacy consolidation projection is selected by the server kill switch as well as
 * the workspace opt-in. SQL views cannot read NOISIA_MENTION_FACETS_ENABLED. */
export const signalConsolidationRootsSourceV1 = (facetEnabled: boolean) => facetEnabled
  ? 'signal_topic_consolidation_snapshot_roots_v1'
  : `(SELECT s.id snapshot_id,s.workspace_id,p.root_id,
    CASE WHEN bool_or(d.disposition IN('topic','narrative')) THEN 'resolved'
      WHEN bool_or(d.disposition='unresolved') THEN 'unresolved'
      WHEN bool_or(d.disposition='noise') THEN 'noise' ELSE 'abstained' END resolution_state,
    COALESCE(bool_or(d.disposition='unresolved'),false) has_unresolved_topics
    FROM signal_topic_consolidation_snapshots s
    JOIN signal_corpus_preparation_items p ON p.workspace_id=s.workspace_id AND p.run_id=s.preparation_run_id AND p.disposition='eligible'
    LEFT JOIN signal_topic_atomic_group_roots root ON root.consolidation_run_id=s.consolidation_run_id AND root.canonical_root_id=p.root_id
    LEFT JOIN signal_topic_consolidation_decisions d ON d.revision_id=s.revision_id AND d.atomic_group_id=root.atomic_group_id
    WHERE s.workspace_id=$1::uuid
    GROUP BY s.id,s.workspace_id,p.root_id)`;
/** Evaluate the frozen map, including human overrides, once per statement. */
const massMembershipsSql = `mass_memberships AS MATERIALIZED (
  SELECT root_id,concept_key,definition_digest,'[]'::jsonb citations,probability
    FROM signal_mass_labeling_memberships_v1
    WHERE workspace_id=$1::uuid AND map_id=$2::uuid AND belongs
  UNION ALL
  SELECT result.root_id,result.interest_key,visible.definition_digest,'[]'::jsonb,result.probability
    FROM signal_mass_labeling_study_interest_results result
    JOIN jsonb_to_recordset($6::jsonb) visible(term_key text,definition_digest text)
      ON visible.term_key=result.interest_key AND visible.definition_digest=result.definition_digest
    WHERE result.workspace_id=$1::uuid AND result.map_id=$2::uuid
      AND result.probability>=COALESCE((SELECT interest_threshold FROM signal_mass_labeling_study_policies
        WHERE workspace_id=$1::uuid ORDER BY revision DESC LIMIT 1),0.85)
  UNION ALL
  SELECT result.root_id,result.interest_key,visible.definition_digest,'[]'::jsonb,result.probability
    FROM signal_mass_labeling_r13_interest_results result
    JOIN jsonb_to_recordset($6::jsonb) visible(term_key text,definition_digest text)
      ON visible.term_key=result.interest_key
    WHERE result.workspace_id=$1::uuid AND result.map_id=$2::uuid AND result.probability>=0.85
      AND NOT EXISTS(SELECT 1 FROM signal_mass_labeling_study_policies WHERE workspace_id=$1::uuid)
), mass_roots_with_concept AS MATERIALIZED (
  SELECT DISTINCT root_id FROM mass_memberships
), `;
/**
 * The two per-mention filters as they were asked, or null when they are not well formed: at most sixty countries, each
 * a code of two or three letters or the empty string («no country»), and labels from the closed set. Codes are read in
 * upper case. A filter that was not asked for is absent, so a reading without it keeps the scope it always had.
 */
export function signalMentionAttributeFilterValuesV1(args: { countries?: unknown; category_focus?: unknown }): AttributeFilters | null {
  const { countries, category_focus } = args;
  if (countries !== undefined && (!Array.isArray(countries) || countries.length > 60
    || countries.some(value => typeof value !== "string" || !/^(?:[A-Za-z]{2,3})?$/u.test(value.trim())))) return null;
  if (category_focus !== undefined && (!Array.isArray(category_focus) || category_focus.length > 4
    || category_focus.some(value => !SIGNAL_MENTION_CATEGORY_FOCUS_V1.includes(value as SignalMentionCategoryFocusV1)))) return null;
  return { ...((countries as string[] | undefined)?.length ? { countries: [...new Set((countries as string[]).map(value => value.trim().toUpperCase()))].sort() } : {}),
    ...((category_focus as SignalMentionCategoryFocusV1[] | undefined)?.length ? { category_focus: [...new Set(category_focus as SignalMentionCategoryFocusV1[])].sort() } : {}) };
}
/** What a population is read for: its segment of the conversation and, for a brand served from a map, the two per-mention filters. */
type PopulationScope = { segment: SignalConversationSegmentV1; attributes?: string | null };
const segmentOf = (scope: SignalConversationSegmentV1 | PopulationScope) => typeof scope === "string" ? scope : scope.segment;
const attributesOf = (scope: SignalConversationSegmentV1 | PopulationScope) => typeof scope === "string" ? null : scope.attributes ?? null;
/** The scope every statement of a page reads its population for, so the overview, a topic's detail and its evidence count the same mentions. */
const populationScope = (ctx: Pick<Context, "filters">): PopulationScope => ({ segment: ctx.filters.conversation_segment ?? "all",
  attributes: signalMentionKeptConditionSqlV1({ country: "attribute_country", category_focus: "category_focus", names_category: "names_category" }, ctx.filters) });
// Population readers can share narrow mention metadata across provenance and
// canonical eligibility. Complete text is fetched for search or the bounded page.
export const receivedImports = (monitoring=false) => `received_imports AS MATERIALIZED (
  SELECT batch.id,batch.data_source_id FROM import_batches batch
  JOIN data_sources source ON source.id=batch.data_source_id AND source.workspace_id=$1::uuid AND source.status='active'
  WHERE batch.workspace_id=$1::uuid AND batch.status='completed'
), authorized_imports AS MATERIALIZED (
  SELECT batch.id,batch.data_source_id,
    EXISTS(SELECT 1 FROM signal_licensing_policy_usages usage WHERE usage.workspace_id=$1::uuid
      AND usage.licensing_policy_id=license.id AND usage.usage_purpose='client-derived-metrics' AND usage.decision='allowed') metrics,
    (EXISTS(SELECT 1 FROM signal_licensing_policy_usages usage WHERE usage.workspace_id=$1::uuid
      AND usage.licensing_policy_id=license.id AND usage.usage_purpose='client-mention-list' AND usage.decision='allowed')
     AND EXISTS(SELECT 1 FROM signal_licensing_policy_usages usage WHERE usage.workspace_id=$1::uuid
      AND usage.licensing_policy_id=license.id AND usage.usage_purpose='client-text-or-excerpt' AND usage.decision='allowed')) evidence
    ${monitoring ? `,binding.id provenance_binding_id,binding.definition_hash rights_definition_hash,
    EXISTS(SELECT 1 FROM signal_licensing_policy_usages usage WHERE usage.workspace_id=$1::uuid
      AND usage.licensing_policy_id=license.id AND usage.usage_purpose='llm-processing' AND usage.decision='allowed') llm` : ""}
  FROM received_imports batch
  JOIN LATERAL (SELECT candidate.* FROM signal_provenance_policy_bindings candidate
    WHERE candidate.workspace_id=$1::uuid AND candidate.data_source_id=batch.data_source_id
      AND candidate.status='active' AND candidate.effective_from<=now() AND (candidate.effective_to IS NULL OR candidate.effective_to>now())
      AND (candidate.import_batch_id=batch.id OR candidate.import_batch_id IS NULL)
    ORDER BY (candidate.import_batch_id IS NOT NULL) DESC,candidate.binding_version DESC,candidate.id LIMIT 1) binding ON true
  JOIN signal_licensing_policies license ON license.id=binding.licensing_policy_id AND license.workspace_id=$1::uuid
    AND license.status='active' AND license.effective_from<=now() AND (license.effective_to IS NULL OR license.effective_to>now())
  JOIN signal_retention_policies retention ON retention.id=binding.retention_policy_id AND retention.workspace_id=$1::uuid
    AND retention.status='active' AND retention.retention_state='allowed' AND retention.effective_from<=now()
    AND (retention.effective_to IS NULL OR retention.effective_to>now())
    AND (retention.retention_mode='indefinite' OR retention.retention_mode='until' AND retention.retain_until>now())
)`;

// One receipt per canonical root. Inclusion, segment and category are list filters,
// never part of the collected total. Metric rights and retention still apply.
function collectedConversation(from:string,through:string,zone:string) {
  return `WITH ${receivedImports()}
    SELECT count(*)::int total FROM mentions root
    WHERE root.workspace_id=$1 AND root.id=root.canonical_mention_id
      AND (${from}::date IS NULL OR root.published_at >= (${from}::date::timestamp AT TIME ZONE ${zone}::text))
      AND (${through}::date IS NULL OR root.published_at < ((${through}::date+1)::timestamp AT TIME ZONE ${zone}::text))
      AND EXISTS (SELECT 1 FROM authorized_imports allowed
        JOIN signal_mention_import_memberships member ON member.import_batch_id=allowed.id
          AND member.workspace_id=$1 AND member.data_source_id=allowed.data_source_id
        WHERE allowed.metrics AND member.mention_id=root.id)`;
}

export async function brandProgress(args: {database:Database;workspace_id:string;actor_user_id:string;brand_id:string;from:string|null;through:string|null}) {
  return transaction(args.database, async client=>{
    const caps=await loadSignalWorkspaceCapabilitiesStoreV1({queryable:client,...args});
    if (!caps.can_view) return fail("workspace_topics_forbidden",403);
    const scope=(await client.query<{timezone:string}>(`SELECT w.timezone FROM signal_workspaces w
      JOIN users actor ON actor.id=$2 AND actor.status='active' AND actor.user_type='noisia_internal'
      WHERE w.id=$1 AND w.brand_id=$3`,[args.workspace_id,args.actor_user_id,args.brand_id])).rows[0];
    if(!scope)return fail("workspace_topics_forbidden",403);

    const result=await client.query<{collected:number;slots:number;received:number;waiting:number;files:number;published:number;latest:string|null}>(`
      WITH plan AS (SELECT id FROM signal_acquisition_plans WHERE workspace_id=$1 AND status IN ('current','draft')
        ORDER BY (status='current') DESC,plan_version DESC LIMIT 1),
      slots AS (SELECT s.id,s.definition_hash FROM signal_acquisition_slots s JOIN plan ON s.plan_id=plan.id
        WHERE s.workspace_id=$1 AND s.desired_state='active'),
      files AS (SELECT * FROM import_batches WHERE workspace_id=$1 AND status='completed'),
      progress AS (SELECT s.id, bool_or(b.record_count>b.duplicate_count) received,count(b.id)=0 waiting
        FROM slots s LEFT JOIN files b ON b.acquisition_slot_id=s.id AND b.acquisition_slot_digest=s.definition_hash GROUP BY s.id)
      SELECT (${collectedConversation("$2","$3","$4")}) collected, count(*)::int slots,count(*) FILTER(WHERE received)::int received,count(*) FILTER(WHERE waiting)::int waiting,
        (SELECT count(*)::int FROM files) files,
        (SELECT count(*)::int FROM signal_studies WHERE workspace_id=$1 AND status='completed' AND NOT receipt ? 'discarded') published,
        (SELECT max(completed_at)::text FROM signal_studies WHERE workspace_id=$1 AND status='completed' AND NOT receipt ? 'discarded') latest
      FROM progress`,[args.workspace_id,args.from,args.through,scope.timezone]);
    return {...result.rows[0]!,processing_status:await mapStatusAfterAccess(client,args.workspace_id)};
  });
}

// V2 retired generic relevance. Both the projection and the uncached reader
// use the category answer; retain spam and fall back to V1 where necessary.
const massRelevance = (result: "mass_outcome" | "result") => `CASE
  WHEN (${result}.probabilities#>>'{spam,noul}')::double precision>0.7 THEN 'spam'
  WHEN attributes.category_focus='about' THEN 'relevant'
  WHEN attributes.category_focus IN ('passing','other_sense') THEN 'unrelated'
  WHEN (${result}.probabilities#>>'{relevance,noul}')::double precision>0.7 THEN 'relevant'
  WHEN (${result}.probabilities#>>'{relevance,noul}')::double precision<0.3 THEN 'unrelated'
  ELSE 'unknown' END`;

const populationSql = (imported = false, definedInterest = false, consolidated = false, membership = false, facetEnabled = false,
  checkedProjectionSource?: boolean, massLabeling = false, scope: SignalConversationSegmentV1 | PopulationScope = "all", includeMemberships = true, massOverview = false, compactProvenance = false, monitoring = false, importFacts = false, building = false) => `WITH source_generation AS MATERIALIZED (
  SELECT generation.id,generation.workspace_id,generation.preparation_run_id,generation.input_snapshot
    FROM signal_classification_generations generation WHERE generation.id=$2::uuid
    AND generation.workspace_id=$1::uuid AND ${checkedProjectionSource === undefined
      ? "signal_workspace_projection_source_current_v1(generation)" : checkedProjectionSource ? "true" : "false"}
  UNION ALL
  SELECT snapshot.id,snapshot.workspace_id,snapshot.preparation_run_id,'{}'::jsonb
    FROM signal_topic_consolidation_snapshots snapshot WHERE snapshot.id=$2::uuid AND snapshot.workspace_id=$1::uuid
    AND signal_topic_consolidation_snapshot_current_v1(snapshot.id)
), ${massLabeling || compactProvenance ? `mass_mentions AS ${building ? "NOT " : ""}MATERIALIZED (
  SELECT id,workspace_id,canonical_mention_id,inclusion_status,published_at${compactProvenance ? ",resolved_platform,platform,text_clean_sha256,language" : ""}${monitoring && massLabeling && !compactProvenance ? ",language" : ""}${monitoring ? ",resolved_platform,platform,text_clean_sha256,source_file_id,content_type,sentiment_score,provider_record_id" : ""}
  FROM mentions WHERE workspace_id=$1::uuid
), ` : ""}${receivedImports(monitoring)}, root_rights AS MATERIALIZED (
  SELECT origin.canonical_mention_id root_id,bool_or(rights.metrics) metrics,bool_or(rights.metrics AND rights.evidence) evidence
  FROM authorized_imports rights JOIN signal_mention_import_memberships path ON path.import_batch_id=rights.id
    AND path.data_source_id=rights.data_source_id AND path.workspace_id=$1::uuid
  JOIN ${massLabeling || compactProvenance ? "mass_mentions" : "mentions"} origin ON origin.id=path.mention_id AND origin.workspace_id=$1::uuid
  GROUP BY origin.canonical_mention_id
), received_roots AS MATERIALIZED (
  SELECT ${massLabeling || compactProvenance ? `origin.canonical_mention_id root_id,
    bool_or(COALESCE(rights.metrics,false)) metrics,
    bool_or(COALESCE(rights.metrics AND rights.evidence,false)) evidence
    ${monitoring ? ",bool_or(COALESCE(rights.metrics AND rights.llm,false)) llm" : ""}` : "DISTINCT origin.canonical_mention_id root_id"}
  FROM received_imports batch JOIN signal_mention_import_memberships path ON path.import_batch_id=batch.id
    AND path.data_source_id=batch.data_source_id AND path.workspace_id=$1::uuid
  JOIN ${massLabeling || compactProvenance ? "mass_mentions" : "mentions"} origin ON origin.id=path.mention_id AND origin.workspace_id=$1::uuid
  ${massLabeling || compactProvenance ? `LEFT JOIN authorized_imports rights ON rights.id=batch.id AND rights.data_source_id=batch.data_source_id
  GROUP BY origin.canonical_mention_id` : ""}
), ${massLabeling && includeMemberships ? massMembershipsSql : ""}all_roots AS MATERIALIZED (
  ${importFacts ? `SELECT root_id,published_at,metrics,evidence,NULL::text resolution_state,NULL::boolean has_unresolved_topics
    ${compactProvenance ? ",lang,platform,text_valid,population_hash" : ""}
    FROM public.signal_import_root_facts WHERE workspace_id=$1::uuid`
    : imported ? `SELECT mention.id root_id,${massLabeling ? `CASE WHEN mass_outcome.status='labeled' THEN
      ${includeMemberships ? "CASE WHEN mass_concept.root_id IS NOT NULL THEN 'resolved' ELSE 'abstained' END" : "'abstained'"} ELSE 'error' END` : "NULL::text"} resolution_state,
    mention.published_at,NULL::boolean has_unresolved_topics,
    ${compactProvenance && !massLabeling ? "mention.language,mention.platform,mention.resolved_platform,mention.text_clean_sha256," : ""}
    ${monitoring && massLabeling ? "trim(mention.language::text) lang," : ""}
    ${massLabeling ? `segment.conversation_segment,attributes.country attribute_country,COALESCE(attributes.category_focus,'undetermined') category_focus,
    ${signalMentionNamesCategoryJoinSqlV1({ workspace: "$1::uuid", root: "mention.id" }).names} names_category,` : ""}
    ${massOverview ? `${massRelevance("mass_outcome")} relevance,(mass_concept.root_id IS NOT NULL) has_concept,` : ""}
    COALESCE(${massLabeling || compactProvenance ? "received.metrics" : "rights.metrics"},false) metrics,
    COALESCE(${massLabeling || compactProvenance ? "received.evidence" : "rights.evidence"},false) evidence
    ${monitoring ? ",COALESCE(received.llm,false) llm" : ""}
  FROM received_roots received JOIN ${massLabeling || compactProvenance ? "mass_mentions" : "mentions"} mention ON mention.id=received.root_id AND mention.workspace_id=$1::uuid
    AND mention.canonical_mention_id=mention.id AND mention.inclusion_status='included'
  ${massLabeling ? `JOIN signal_mass_labeling_items frozen ON frozen.map_id=$2::uuid AND frozen.workspace_id=$1::uuid AND frozen.root_id=mention.id
    LEFT JOIN signal_mass_labeling_results mass_outcome ON mass_outcome.map_id=frozen.map_id AND mass_outcome.root_id=frozen.root_id
    JOIN signal_mass_labeling_root_segments segment ON segment.map_id=frozen.map_id AND segment.root_id=frozen.root_id AND segment.workspace_id=$1::uuid
    LEFT JOIN signal_mass_labeling_root_attributes attributes ON attributes.map_id=frozen.map_id AND attributes.root_id=frozen.root_id AND attributes.workspace_id=frozen.workspace_id
    ${signalMentionNamesCategoryJoinSqlV1({ workspace: "$1::uuid", root: "frozen.root_id" }).join}
    ${includeMemberships ? "LEFT JOIN mass_roots_with_concept mass_concept ON mass_concept.root_id=mention.id" : ""}` : ""}
  ${massLabeling || compactProvenance ? "" : "LEFT JOIN root_rights rights ON rights.root_id=mention.id"}` : `SELECT item.canonical_root_id root_id,item.resolution_state,mention.published_at,
    COALESCE((item.outcome_metadata->>'has_unresolved_topics')::boolean,false) has_unresolved_topics,
    COALESCE(rights.metrics,false) AND mention.inclusion_status='included' AND mention.canonical_mention_id=mention.id metrics,
    COALESCE(rights.evidence,false) AND mention.inclusion_status='included' AND mention.canonical_mention_id=mention.id evidence
  FROM signal_classification_generation_items item JOIN mentions mention ON mention.id=item.canonical_root_id AND mention.workspace_id=$1::uuid
  LEFT JOIN root_rights rights ON rights.root_id=mention.id
  WHERE item.workspace_id=$1::uuid AND item.generation_id=$2::uuid
  UNION ALL
  SELECT item.root_id,item.resolution_state,mention.published_at,item.has_unresolved_topics,
    COALESCE(rights.metrics,false) AND mention.inclusion_status='included' AND mention.canonical_mention_id=mention.id,
    COALESCE(rights.evidence,false) AND mention.inclusion_status='included' AND mention.canonical_mention_id=mention.id
  FROM ${signalConsolidationRootsSourceV1(facetEnabled)} item
  JOIN mentions mention ON mention.id=item.root_id AND mention.workspace_id=$1::uuid
  LEFT JOIN root_rights rights ON rights.root_id=item.root_id
  WHERE item.workspace_id=$1::uuid AND item.snapshot_id=$2::uuid`}
), period_all_roots AS ${massOverview || imported && !massLabeling ? "NOT " : ""}MATERIALIZED (
  SELECT * FROM all_roots WHERE ($3::date IS NULL OR published_at>=($3::date::timestamp AT TIME ZONE $5::text))
    AND ($4::date IS NULL OR published_at<(($4::date+1)::timestamp AT TIME ZONE $5::text))${imported && massLabeling && attributesOf(scope) ? `
    AND ${attributesOf(scope)}` : ""}
), period_roots AS ${massOverview || imported && !massLabeling ? "NOT " : ""}MATERIALIZED (
  SELECT * FROM period_all_roots ${massLabeling && segmentOf(scope) !== "all" ? `WHERE conversation_segment='${segmentOf(scope)}'` : ""}
), visible_terms AS MATERIALIZED (
  SELECT * FROM jsonb_to_recordset($6::jsonb) term(term_key text,definition_digest text,definition_revision int,visible boolean${membership ? ",membership_concept boolean" : ""}${definedInterest ? ",interest_generation_id uuid,interest_taxonomy_term_id uuid" : ""})
), ${membership ? `mfp_memberships AS MATERIALIZED (
  ${massLabeling ? `SELECT * FROM mass_memberships`
    : `SELECT root_id,concept_key,definition_digest,citations,NULL::double precision probability
      FROM signal_workspace_concept_memberships_read_v1($1::uuid) WHERE workspace_id=$1::uuid AND verdict='belongs'`}
), mfp_facets AS MATERIALIZED (
  ${massLabeling ? `SELECT item.workspace_id,item.root_id,item.input_digest,NULL::text labeler_digest,NULL::text entity_context_digest,
    NULL::jsonb facets,${massRelevance("result")} relevance
    FROM signal_mass_labeling_items item LEFT JOIN signal_mass_labeling_results result
      ON result.map_id=item.map_id AND result.root_id=item.root_id AND result.status='labeled'
    LEFT JOIN signal_mass_labeling_root_attributes attributes ON attributes.workspace_id=item.workspace_id
      AND attributes.map_id=item.map_id AND attributes.root_id=item.root_id
    WHERE item.workspace_id=$1::uuid AND item.map_id=$2::uuid`
    : `SELECT f.workspace_id,f.root_id,f.input_digest,f.labeler_digest,f.entity_context_digest,f.facets,f.relevance
      FROM signal_workspace_mention_facets_read_v1($1::uuid) f WHERE f.workspace_id=$1::uuid`}
), mfp_roots_with_concept AS MATERIALIZED (
  ${massLabeling ? "SELECT root_id FROM mass_roots_with_concept" : "SELECT DISTINCT root_id FROM mfp_memberships"}
), ` : ""}legacy_memberships AS MATERIALIZED (
  ${massLabeling ? "SELECT NULL::uuid root_id,NULL::text term_key,false visible,NULL::jsonb evidence_fragment WHERE false" : `SELECT DISTINCT ON(assignment.canonical_root_id,term.term_key) assignment.canonical_root_id root_id,term.term_key,visible.visible,
    CASE WHEN assignment.membership_basis='computed_cluster' THEN assignment.membership_metadata->'evidence_fragment' ELSE NULL END evidence_fragment
  FROM signal_classification_assignments assignment JOIN taxonomy_terms term ON term.id=assignment.taxonomy_term_id
  JOIN visible_terms visible ON visible.term_key=term.term_key AND visible.definition_digest=assignment.definition_digest
    AND visible.definition_revision=assignment.definition_revision
  JOIN signal_classification_generations generation ON generation.id=assignment.generation_id
  JOIN source_generation serving_source ON serving_source.id=generation.id
  LEFT JOIN tagging_model_versions model ON model.id=assignment.model_version_id
  JOIN period_roots root ON root.root_id=assignment.canonical_root_id AND root.metrics
  WHERE assignment.workspace_id=$1::uuid AND assignment.generation_id=$2::uuid
    AND ((assignment.membership_basis='computed_cluster' AND assignment.resolution_method='model' AND assignment.disposition='pending'
        AND model.taxonomy_profile_id=generation.taxonomy_profile_id AND model.registry_contract_version='signal-tagging-model-registry-v1'
        AND model.artifact_digest=generation.input_snapshot->'identity'->>'engine_artifact_digest'
        AND model.configuration->'workspace_classification_identity'=generation.input_snapshot->'identity')
      OR (assignment.resolution_method='human' AND assignment.disposition='approved'
        AND signal_workspace_classification_assignment_current_v1(assignment,generation)))
    AND NOT EXISTS(SELECT 1 FROM signal_classification_assignments correction WHERE correction.generation_id=assignment.generation_id
      AND correction.canonical_root_id=assignment.canonical_root_id AND correction.taxonomy_term_id=assignment.taxonomy_term_id
      AND correction.resolution_method='human' AND correction.disposition='rejected'
      AND signal_workspace_classification_assignment_current_v1(correction,generation))
  ORDER BY assignment.canonical_root_id,term.term_key,(assignment.resolution_method='human') DESC,assignment.created_at DESC,assignment.id DESC
`}), ${definedInterest ? `defined_interest_memberships AS MATERIALIZED (
  SELECT DISTINCT ON(assignment.canonical_root_id,visible.term_key)
    assignment.canonical_root_id root_id,visible.term_key,visible.visible,
    NULL::jsonb evidence_fragment
  FROM visible_terms visible
  JOIN signal_classification_generations interest ON interest.id=visible.interest_generation_id
    AND interest.workspace_id=$1::uuid AND interest.input_contract='workspace-topic-classification-v1'
    AND interest.input_snapshot->>'interest_term_key'=visible.term_key
    AND interest.status='ready' AND interest.finalized_digest IS NOT NULL
    AND (interest.policy_valid_until IS NULL OR interest.policy_valid_until>now())
    AND interest.input_revision=(SELECT input_revision FROM signal_corpus_preparation_input_state WHERE workspace_id=$1::uuid)
    AND NOT EXISTS(SELECT 1 FROM signal_classification_generation_items failed
      WHERE failed.generation_id=interest.id AND failed.resolution_state='error')
  JOIN signal_topic_catalog_executions execution ON execution.generation_id=interest.id
    AND execution.workspace_id=$1::uuid AND execution.status='ready'
    AND execution.processed_roots=execution.denominator
  JOIN signal_corpus_preparation_runs preparation ON preparation.id=interest.preparation_run_id
    AND preparation.workspace_id=$1::uuid AND preparation.status='completed'
    AND (preparation.policy_valid_until IS NULL OR preparation.policy_valid_until>now())
  ${!consolidated ? "" : `JOIN signal_topic_consolidation_snapshots snapshot ON snapshot.id=$2::uuid AND snapshot.workspace_id=$1::uuid
    AND signal_topic_consolidation_snapshot_current_v1(snapshot.id)
    AND snapshot.input_revision=interest.input_revision`}
  JOIN signal_classification_assignments assignment ON assignment.generation_id=interest.id
    AND assignment.workspace_id=$1::uuid AND assignment.taxonomy_term_id=visible.interest_taxonomy_term_id
    AND assignment.definition_digest=visible.definition_digest
    AND assignment.definition_revision=visible.definition_revision AND assignment.disposition='approved'
    AND signal_workspace_classification_assignment_current_v1(assignment,interest)
  JOIN taxonomy_terms term ON term.id=assignment.taxonomy_term_id AND term.term_key=visible.term_key
  JOIN period_roots root ON root.root_id=assignment.canonical_root_id AND root.metrics
  WHERE visible.interest_generation_id IS NOT NULL AND visible.interest_taxonomy_term_id IS NOT NULL
    AND assignment.resolution_method IN('model','human')
    AND NOT EXISTS(SELECT 1 FROM signal_classification_assignments correction
      WHERE correction.generation_id=interest.id AND correction.canonical_root_id=assignment.canonical_root_id
        AND correction.taxonomy_term_id=assignment.taxonomy_term_id AND correction.resolution_method='human'
        AND correction.disposition='rejected'
        AND signal_workspace_classification_assignment_current_v1(correction,interest))
  ORDER BY assignment.canonical_root_id,visible.term_key,
    (assignment.resolution_method='human') DESC,assignment.created_at DESC,assignment.id DESC
), ` : ""}all_memberships AS MATERIALIZED (
  ${massLabeling ? (includeMemberships && membership ? `SELECT member.root_id,member.concept_key term_key,visible.visible,NULL::jsonb evidence_fragment
    FROM mass_memberships member
    JOIN visible_terms visible ON visible.term_key=member.concept_key AND visible.definition_digest=member.definition_digest AND visible.membership_concept
    JOIN period_roots root ON root.root_id=member.root_id AND root.metrics`
    : "SELECT NULL::uuid root_id,NULL::text term_key,false visible,NULL::jsonb evidence_fragment WHERE false") : `SELECT * FROM legacy_memberships
  UNION ALL
  SELECT member.root_id,member.term_key,visible.visible,NULL::jsonb evidence_fragment
  FROM signal_topic_consolidation_snapshot_memberships_v1 member
  JOIN visible_terms visible ON visible.term_key=member.term_key AND visible.definition_digest=member.definition_digest
  JOIN source_generation generation ON generation.id=member.snapshot_id
  JOIN period_roots root ON root.root_id=member.root_id AND root.metrics
  WHERE member.snapshot_id=$2::uuid AND member.workspace_id=$1::uuid
  ${membership ? `UNION ALL SELECT current.root_id,current.concept_key,visible.visible,
    CASE WHEN jsonb_array_length(current.citations)>0 THEN jsonb_build_object('chunk_index',0,'start',(current.citations->0->>'quote_start')::int,'end',(current.citations->0->>'quote_end')::int,'chunk_sha256',current.citations->0->>'chunk_sha256') ELSE NULL::jsonb END evidence_fragment
    FROM mfp_memberships current JOIN visible_terms visible ON visible.term_key=current.concept_key AND visible.definition_digest=current.definition_digest AND visible.membership_concept
    JOIN period_roots root ON root.root_id=current.root_id AND root.metrics
    ` : ""}
  ${definedInterest ? "UNION ALL SELECT root_id,term_key,visible,evidence_fragment FROM defined_interest_memberships" : ""}`}
), memberships AS MATERIALIZED (SELECT root_id,term_key,evidence_fragment FROM all_memberships WHERE visible),
root_membership AS MATERIALIZED (SELECT root_id,bool_or(visible) visible FROM all_memberships GROUP BY root_id),
population AS MATERIALIZED (
  SELECT root.*,COALESCE(member.visible,false) visible${membership && !massOverview ? ",facet.relevance,(has_concept.root_id IS NOT NULL) has_concept" : ""}
  FROM period_roots root LEFT JOIN root_membership member USING(root_id)
  ${membership && !massOverview ? "LEFT JOIN mfp_facets facet ON facet.root_id=root.root_id LEFT JOIN mfp_roots_with_concept has_concept ON has_concept.root_id=root.root_id" : ""}
)`;

/** Source validity is immutable inside the same repeatable-read snapshot.
 * Keep the default per-statement guard for standalone readers and never reuse a
 * consolidated snapshot proof as a classification-generation proof. */
function reuseProjectionSource(ctx: Context): Context {
  return !ctx.consolidated && ctx.generation
    ? { ...ctx, checked_projection_source: { generation_id: ctx.generation.id, current: ctx.generation.source_valid } }
    : ctx;
}
function checkedProjectionSource(ctx: Context): boolean | undefined {
  return ctx.generation && ctx.checked_projection_source?.generation_id === ctx.generation.id
    ? ctx.checked_projection_source.current : undefined;
}

function displayedTopics(ctx: Context, includeUnselected = false) {
  return ctx.topics.filter(topic => {
    const selected = ctx.selection.items[topic.term_key];
    return includeUnselected || selected?.selected && selected.definition_digest === topic.definition_digest;
  });
}
function populationParams(args: Args, ctx: Context) {
  const visible = new Set(displayedTopics(ctx, args.include_unselected).map(topic => topic.term_key));
  const interests = new Map(ctx.defined_interests?.map(item => [item.topic.term_key, item]) ?? []);
  return [args.workspace_id, ctx.mass_labeling?.id ?? ctx.generation?.id ?? null, ctx.filters.date_from, ctx.filters.date_to, ctx.filters.timezone,
    JSON.stringify(ctx.topics.map(topic => ({ term_key: topic.term_key, visible: visible.has(topic.term_key),
      definition_digest: topic.definition_digest, definition_revision: topic.definition_revision,
      ...(ctx.concept_membership ? { membership_concept: ctx.membership_concept_keys?.has(topic.term_key) ?? false } : {}),
      ...(interests.has(topic.term_key) ? { interest_generation_id: interests.get(topic.term_key)!.generation_id,
        interest_taxonomy_term_id: interests.get(topic.term_key)!.selection.taxonomy_term_id } : {}) })))];
}
/** Evidence uses the same immutable scope inputs without recomputing counts. */
/** The population statement as it is sent. Exported so its text and the numbering of its parameters are tested. */
export const signalWorkspacePopulationSqlV1 = populationSql;
/**
 * How a brand of position is read, or null for a brand of consumers. The two questions are the ones the pass of
 * position asks with the brand's category today: after a change of category they are other questions, with no answers
 * yet, and the screens say so instead of showing answers about another category.
 *
 * A brand of position that has no category yet is still a brand of position: its two questions cannot be written, so
 * none has an answer, and its screens show every mention as unresolved. It is never read as a brand of consumers for
 * lack of a category: the first version did, and a view kept for a brand of consumers went on being served after the
 * brand was marked (found by the test on the migrated schema, whose brand has no category at that point).
 */
async function positionRead(client: PoolClient, workspace_id: string, category: string): Promise<Context["mass_position"] | null> {
  if ((await readSignalStudyStanceV1(client, workspace_id)).stance_kind !== "position") return null;
  if (!category.trim()) return { support: 0, opposition: 0, line: SIGNAL_POSITION_DIRECTION_V1.line };
  const asked = compileSignalPositionListeningV1("jev-1.13.0", category);
  const ids = new Map((await client.query<{ id: string; question_digest: string }>(`SELECT id::text,question_digest FROM signal_listening_questions
    WHERE workspace_id=$1 AND question_digest=ANY($2::text[])`, [workspace_id, [asked.support.question_digest, asked.opposition.question_digest]])).rows
    .map(row => [row.question_digest, Number(row.id)]));
  return { support: ids.get(asked.support.question_digest) ?? 0, opposition: ids.get(asked.opposition.question_digest) ?? 0, line: SIGNAL_POSITION_DIRECTION_V1.line };
}
/**
 * The answer the screens read trigger and barrier from, for a mention under the alias `root`, with the joins it needs
 * and the two comparisons that read it.
 *
 * A brand of consumers: the mass classifier's answer, counted above 0.7, exactly as before. A brand of position: the
 * same shape worked out from its two answers of support and opposition for what the mention reads on this map. Support
 * alone is a trigger, opposition alone a barrier, both mixed, neither none; a yes counts at the line of the two
 * questions. `none` is sure from the same line (neither side above one minus it); between the two the mention is
 * intermediate. A mention without the two answers is unresolved: the classifier's answer for consumers is never shown
 * for it.
 */
export function signalConsumerAnswerSqlV1(ctx: Pick<Context, "mass_position" | "mass_product" | "mass_consumer_category_current">, root: string): { answer: string; joins: string; over: string; under: string } {
  const position = ctx.mass_position;
  if (!position) return { answer: `COALESCE(${ctx.mass_consumer_category_current?"review.trigger_barrier":"NULL::jsonb"},${ctx.mass_product&&ctx.mass_consumer_category_current?"prior.probabilities->'trigger_barrier'":"NULL::jsonb"})`, joins: "", over: ">0.7", under: "<=0.7" };
  if (![position.support, position.opposition].every(id => Number.isSafeInteger(id) && id >= 0)) throw new Error("workspace_topics_position_invalid");
  const read = signalStudyPositionDirectionSqlV1(position.line), highest = "GREATEST(support.probability,opposition.probability)";
  return { answer: `(CASE WHEN support.root_id IS NULL OR opposition.root_id IS NULL THEN NULL ELSE jsonb_build_object('choice',${read.choice},'probabilities',jsonb_build_object(`
      + `'trigger',support.probability,'barrier',opposition.probability,'mixed',LEAST(support.probability,opposition.probability),'none',1-${highest}::numeric)) END)`,
    joins: ` LEFT JOIN signal_mass_labeling_items read_item ON read_item.workspace_id=$1::uuid AND read_item.map_id=$2::uuid AND read_item.root_id=${root}.root_id`
      + ` LEFT JOIN signal_listening_answers support ON support.question_id=${position.support} AND support.root_id=${root}.root_id AND support.workspace_id=$1::uuid AND support.input_sha=decode(substr(read_item.input_digest,8),'hex')`
      + ` LEFT JOIN signal_listening_answers opposition ON opposition.question_id=${position.opposition} AND opposition.root_id=${root}.root_id AND opposition.workspace_id=$1::uuid AND opposition.input_sha=support.input_sha`,
    over: `>=${position.line}`, under: `<${position.line}` };
}
function massScopeDigest(args: Args, ctx: Context, rights: string) {
  return hash({ contract_version: "mass-labeling-evidence-sample-v1", workspace: args.workspace_id,
    actor: args.actor_user_id, current: ctx.is_current, selection: ctx.selection,
    imported: ctx.imported, mass_r13_state: ctx.mass_r13_state, mass_study_policy: ctx.mass_study_policy,
    topics: displayedTopics(ctx,args.include_unselected), filters: ctx.filters, rights,
    membership_state: ctx.membership_state_digest, membership_run: ctx.membership_run_id,
    // Only a brand of position adds to it: the scope of a brand of consumers is the one it was.
    ...(ctx.mass_position ? { mass_position: ctx.mass_position } : {}) });
}
/** Reuse the same active licenses, retention and import precedence for listening reads. */
export const SIGNAL_LISTENING_RIGHTS_SQL_V1 = (() => {
  const population = populationSql(true);
  const start = population.indexOf("received_imports AS MATERIALIZED ("), end = population.indexOf("), received_roots AS MATERIALIZED (");
  if (start < 0 || end <= start) throw new Error("workspace_rights_statement_unavailable");
  return population.slice(start, end + 1);
})();

/**
 * The digest of the sources a reader may see today, as every count of a map carries it. One parameter: the workspace.
 *
 * It is read from the sources of the brand, their licences and their retention alone: no mention is read. The two
 * parts it is made of are the ones the population of a map resolves its rights with, taken from that statement
 * itself, so there is one rule and a count and this digest cannot disagree. It is compared with the hour: the day a
 * licence or a retention ends, it is another digest from that moment on, and whatever was kept under the earlier one is
 * no longer what a reader may see.
 */
export const SIGNAL_WORKSPACE_RIGHTS_DIGEST_SQL_V1 = (() => {
  const population = populationSql(true), from = population.indexOf("received_imports AS MATERIALIZED ("), to = population.indexOf("), root_rights AS MATERIALIZED (");
  if (from < 0 || to < from) throw new Error("workspace_rights_statement_unavailable");
  return `WITH ${population.slice(from, to + 1)}
    SELECT 'sha256:'||encode(sha256(convert_to(COALESCE(string_agg(
      jsonb_build_array(id,data_source_id,metrics,evidence)::text,'' ORDER BY id),''),'UTF8')),'hex') digest
    FROM authorized_imports`;
})();
async function rightsDigest(client: PoolClient, args: Args, _ctx: Context): Promise<string> {
  return (await client.query<{digest:string}>(SIGNAL_WORKSPACE_RIGHTS_DIGEST_SQL_V1, [args.workspace_id])).rows[0]!.digest;
}
// Only a plain import may use these rows. Recheck the same effective license,
// retention and provenance digest inside the reader's repeatable-read snapshot.
async function currentImportFacts(client: PoolClient, workspace: string, ctx: Partial<Context>) {
  if (!ctx.imported || ctx.mass_labeling || ctx.generation || ctx.concept_membership ||
      ctx.defined_interests?.length || ctx.consolidated) return false;
  const result = await client.query(`SELECT 1 FROM public.signal_registry_facets
    WHERE workspace_id=$1::uuid AND built_revision=revision
      AND rights_digest=(${SIGNAL_WORKSPACE_RIGHTS_DIGEST_SQL_V1})`, [workspace]);
  return result.rows.length === 1;
}
async function massEvidenceScope(client: PoolClient, args: Args, ctx: Context) {
  return {scope_digest:massScopeDigest(args,ctx,await rightsDigest(client,args,ctx))};
}
type Aggregate = { available_languages?:string[]; monitoring?: Omit<SignalWorkspaceMonitoringV1, "scope_digest" | "population" | "limitations">; population_segments?: SignalWorkspaceTopicsOverviewV1["population_segments"];
  consumer_indicators?: SignalWorkspaceTopicsOverviewV1["consumer_indicators"]; denominator: number; processed: number; assigned_unique: number; abstained: number; noise: number; unresolved: number;
  unresolved_exclusive: number;
  membership_population?: SignalWorkspaceTopicsOverviewV1["membership_population"];
  interest_processed?: number;
  evidence_visible_total: number; withheld: number; rights_digest: string; date_from: string | null; date_to: string | null;
  counts: Array<{ term_key: string; mention_count: number }>; series: SignalWorkspaceTopicsOverviewV1["series"]; observed_at: string };
const consumerRows = (consumer: ReturnType<typeof signalConsumerAnswerSqlV1>,revision: "$3" | "$7" = "$7") => `
       SELECT eligible.root_id,COALESCE(lexical.matched,false) matched,
         ${consumer.answer} answer
       FROM period_roots eligible
       LEFT JOIN signal_mass_labeling_category_matches lexical ON lexical.workspace_id=$1::uuid AND lexical.policy_revision=${revision}::int AND lexical.root_id=eligible.root_id
       JOIN signal_mass_labeling_results prior ON prior.map_id=$2::uuid AND prior.root_id=eligible.root_id
       LEFT JOIN signal_mass_labeling_r13_results review ON review.workspace_id=$1::uuid AND review.map_id=$2::uuid AND review.root_id=eligible.root_id${consumer.joins}
       WHERE eligible.metrics AND eligible.conversation_segment='conversation'
        AND prior.probabilities#>>'{voice,choice}'='individual' AND (prior.probabilities#>>'{promotion,noul}')::double precision<=0.7`;

// The classifier's memberships (including editorial interests) differ from
// 0317's final listening round. Keep both cuts distinct. The reader rechecks
// every effective usage, including provider and LLM rights, on this snapshot.
const studioRights = (() => {
  const source = populationSql(true,false,false,true,false,undefined,true,"all",true,true,false,true);
  const start = source.indexOf("received_imports AS MATERIALIZED (");
  const end = source.indexOf("), root_rights AS MATERIALIZED (");
  if (start < 0 || end <= start) throw new Error("studio_rights_statement_unavailable");
  return source.slice(start,end+1);
})();
const studioRightsHash = `(SELECT encode(sha256(convert_to(COALESCE(
  string_agg(to_jsonb(a)::text,'' ORDER BY a.id),''),'UTF8')),'hex') FROM authorized_imports a)`;

export async function studioMap(client: PoolClient, workspace: string, map: string) {
  const row = (await client.query<MapCounts & {context_hash:string}>(`WITH ${studioRights}
    SELECT s.projection,s.interests,s.context_hash,s.position_status FROM public.signal_studio_maps s
    JOIN public.signal_registry_facets f ON f.workspace_id=s.workspace_id AND f.revision=s.registry_revision
      AND f.built_revision=f.revision
    WHERE s.workspace_id=$1 AND s.map_id=$2 AND s.rights_hash=${studioRightsHash}
      AND (s.expires_at IS NULL OR s.expires_at>now())
      AND NOT EXISTS(SELECT FROM public.signal_studio_pending d WHERE d.workspace_id=$1 AND NOT d.coverage)`,
    [workspace,map])).rows[0];
  if (!row) return;
  // JSONB sorts keys. Restore SQL field order for the existing evidence digest.
  row.interests = row.interests.map(({interest_key,definition_digest,reviewed,last_reviewed}) =>
    ({interest_key,definition_digest,reviewed,last_reviewed}));
  return row;
}

function studioContextHash(args: Args, ctx: Context) {
  return hash({scope:massScopeDigest({...args,actor_user_id:NO_READER},
    {...ctx,filters:{date_from:null,date_to:null,timezone:"UTC"}},""),
    product:ctx.mass_product,category:ctx.mass_consumer_category_current});
}

const studioPeriod = `($3::date IS NULL OR published_at>=($3::date::timestamp AT TIME ZONE $5::text))
  AND ($4::date IS NULL OR published_at<(($4::date+1)::timestamp AT TIME ZONE $5::text))`;
const studioSegment = (segment: SignalConversationSegmentV1) =>
  segment === "all" ? "" : ` AND conversation_segment='${segment}'`;

function studioMentions(segment: SignalConversationSegmentV1) {
  return `WITH ${studioRights}, all_roots AS NOT MATERIALIZED (
    SELECT root_id,metrics,evidence,published_at,lang,raw_platform platform,(evidence AND text_valid) text_valid,population_hash,
      conversation_segment,NULL::boolean has_unresolved_topics,
      CASE WHEN resolution_state='error' THEN 'error' ELSE 'abstained' END resolution_state
    FROM public.signal_studio_roots WHERE workspace_id=$1 AND $2::uuid IS NOT NULL AND $6::jsonb IS NOT NULL
  ), period_roots AS NOT MATERIALIZED (
    SELECT * FROM all_roots WHERE ${studioPeriod}${studioSegment(segment)}
  )`;
}

function studioPopulation(scope: PopulationScope, monitoring: boolean) {
  return `WITH ${studioRights}, all_roots AS NOT MATERIALIZED (
    SELECT * FROM public.signal_studio_roots WHERE workspace_id=$1
      AND $2::uuid IS NOT NULL AND $6::jsonb IS NOT NULL AND $7::int IS NOT NULL
  ), period_all_roots AS NOT MATERIALIZED (
    SELECT * FROM all_roots WHERE ${studioPeriod}${scope.attributes ? " AND "+scope.attributes : ""}
  ), period_roots AS NOT MATERIALIZED (
    SELECT * FROM period_all_roots WHERE true${studioSegment(scope.segment)}
  ), population AS MATERIALIZED (
    SELECT published_at,metrics,evidence,resolution_state,cardinality(terms)>0 visible,
      NULL::boolean has_unresolved_topics,relevance,has_concept,terms FROM period_roots
  ), memberships AS (SELECT unnest(terms) term_key FROM population)${monitoring ? `,
    monitoring_data AS MATERIALIZED (
      SELECT root_id,published_at,evidence,platform,sentiment_score,text_valid,llm,category_focus,conversation_segment,
        thread_number thread_key,thread_known,provider_observation,conversation_role,interactions,views,emotion,
        to_char((published_at AT TIME ZONE $5::text)::date,'YYYY-MM-DD') period_start
      FROM period_roots WHERE metrics
    ), monitoring_emotions AS (SELECT root_id,emotion FROM monitoring_data WHERE emotion IS NOT NULL),
    monitoring_terms AS (SELECT root_id,terms FROM period_roots WHERE metrics AND $8::boolean)
    ${monitoringRollupCtes}` : ""}`;
}

async function projectionContext(client: PoolClient, reader: Args) {
  if (reader.actor_user_id !== NO_READER || reader.include_unselected) throw new Error("studio_projection_invalid_actor");
  const ctx = await context(client, reader, "none_the_server_itself");
  return ctx;
}

// Called only by the queue, in the same repeatable-read transaction as the
// marker consumption. A concurrent append stays visible after this commits.
export async function refreshStudioMap(client: PoolClient, workspace_id: string, database: Database) {
  const before = (await client.query<{roots:number}>("SELECT count(*)::int roots FROM public.signal_studio_roots WHERE workspace_id=$1",[workspace_id])).rows[0]!.roots;
  await client.query("DELETE FROM public.signal_studio_maps WHERE workspace_id=$1",[workspace_id]);
  if (!(await client.query(`SELECT 1 FROM signal_mass_labeling_selections s
    JOIN public.signal_registry_facets f USING(workspace_id)
    WHERE s.workspace_id=$1 AND f.built_revision=f.revision`,[workspace_id])).rowCount) return;
  await client.query("SET LOCAL TIME ZONE 'UTC'; SET LOCAL jit=off");
  const timezone = (await client.query<{timezone:string}>(
    "SELECT timezone FROM signal_workspaces WHERE id=$1",[workspace_id])).rows[0]!.timezone;
  const args = {database,workspace_id,actor_user_id:NO_READER,timezone};
  const ctx = await projectionContext(client,args);
  if (!ctx.mass_labeling || !ctx.studio) return;
  await client.query(`WITH ${studioRights}
    INSERT INTO public.signal_studio_maps
      (workspace_id,map_id,registry_revision,context_hash,rights_hash,expires_at,projection,interests)
    SELECT $1,$2,f.revision,$3,${studioRightsHash},
      (SELECT min(retention_until) FROM signal_provider_mention_observations WHERE workspace_id=$1 AND retention_until>now()),
      $4::jsonb,$5::jsonb FROM public.signal_registry_facets f WHERE workspace_id=$1`,
    [workspace_id,ctx.mass_labeling.id,studioContextHash(args,ctx),JSON.stringify(ctx.studio.projection),JSON.stringify(ctx.studio.interests)]);
  const source = populationSql(true,false,false,true,false,undefined,true,"all",true,true,false,true,false,true);
  // The full map join hit the ten-minute timeout on the cold PG17
  // fixture with nested loops. The opening aggregate also spent 68s
  // when loops were restored before its read. Keep indexes available.
  // SET LOCAL ends with this single-workspace build transaction.
  await client.query("SET LOCAL enable_nestloop=off");
  const written = await client.query(`${source}${monitoringRootsCtes},
    by_root AS (SELECT root_id,array_agg(term_key) terms FROM memberships GROUP BY root_id),
    consumers AS (${consumerRows(signalConsumerAnswerSqlV1(ctx,"eligible"))}),
    metadata_rows AS (SELECT *,${monitoringMetadata} metadata FROM monitoring_data)
    INSERT INTO public.signal_studio_roots
      (workspace_id,root_id,published_at,metrics,evidence,resolution_state,conversation_segment,
       attribute_country,category_focus,names_category,relevance,has_concept,terms,matched,answer,
       lang,raw_platform,population_hash,platform,sentiment_score,text_valid,llm,thread_number,
       thread_known,provider_observation,conversation_role,interactions,views,emotion,metadata)
    SELECT $1,p.root_id,p.published_at,p.metrics,p.evidence,p.resolution_state,p.conversation_segment,
      p.attribute_country,p.category_focus,p.names_category,p.relevance,p.has_concept,
      COALESCE(t.terms,'{}'),c.matched,c.answer,trim(m.language::text),COALESCE(m.resolved_platform,m.platform),
      hashtextextended(ROW(p.root_id,p.metrics,p.evidence,p.evidence AND COALESCE(d.text_valid,false),
        m.text_clean_sha256,trim(m.language::text),extract(epoch FROM p.published_at),COALESCE(m.resolved_platform,m.platform))::text,0::bigint),
      d.platform,d.sentiment_score,COALESCE(d.text_valid,false),d.llm,dense_rank() OVER(ORDER BY d.thread_key),
      d.thread_known,d.provider_observation,d.conversation_role,d.interactions,d.views,e.emotion,d.metadata
    FROM population p JOIN mentions m ON m.workspace_id=$1 AND m.id=p.root_id
    LEFT JOIN by_root t ON t.root_id=p.root_id
    LEFT JOIN consumers c ON c.root_id=p.root_id
    LEFT JOIN metadata_rows d ON d.root_id=p.root_id
    LEFT JOIN monitoring_emotions e ON e.root_id=p.root_id
    ORDER BY p.published_at,p.root_id`,
    [...populationParams(args,ctx),ctx.mass_study_policy?.revision??0]);
  // A rebuild writes again the rows it deleted. The table is analyzed when the workspace's share of it changed by more
  // than a fifth, which a first build always does, and not for every rebuild of a map of the same size.
  const roots = written.rowCount ?? 0;
  if (roots >= 10000 && Math.abs(roots - before) * 5 > before) await client.query("ANALYZE (SKIP_LOCKED) public.signal_studio_roots");

  // Warm the existing opening aggregate in this snapshot. The public reader
  // still checks its full state key, effective rights and the caller's access.
  const started = Date.now();
  const opening: Context = {...ctx,studio:{...ctx.studio,context_hash:studioContextHash(args,ctx)},
    filters:{...ctx.filters,conversation_segment:"conversation",category_focus:[...SIGNAL_MENTION_CATEGORY_FOCUS_SHOWN_V1].sort()}};
  const state = await monitoringState(client,args,opening);
  if (state.position) await client.query(
    "UPDATE public.signal_studio_maps SET position_status=$2 WHERE workspace_id=$1",
    [workspace_id,JSON.stringify(state.position)]);
  const payload = await keptPayload(client,args,opening,state.decided);
  await client.query(SIGNAL_MONITORING_AGGREGATE_WRITE_SQL_V1,[workspace_id,state.map_id,"conversation",
    state.stance_kind,state.direction_rule,state.key,state.rights,
    JSON.stringify(payload),Date.now()-started]);
}


async function overview(client: PoolClient, args: Args, ctx: Context, monitoring = false): Promise<SignalWorkspaceOverviewV1> {
  const interestOnly = Boolean(ctx.imported && ctx.defined_interests?.length && !ctx.concept_membership);
  const params: unknown[] = populationParams(args, ctx);
  if (interestOnly) params.push(ctx.defined_interests!.map(item => item.generation_id));
  if(ctx.mass_labeling)params.push(ctx.mass_study_policy?.revision??0);
  if(monitoring)params.push(ctx.is_current);
  const consumer = signalConsumerAnswerSqlV1(ctx, "eligible");
  // The mass overview reuses each root's complete provenance path and paid result
  // instead of joining the same rights, facet and concept evidence again.
  const useFacts = !args.include_unselected && ctx.studio?.context_hash !== undefined &&
    ctx.studio.context_hash === studioContextHash(args,ctx);
  const scope = populationScope(ctx);
  // Extend only explicit audience reads. The default opening still uses the kept projection.
  if (monitoring && ctx.filters.audience) {
    const {networks,language,author}=ctx.filters.audience;
    const audienceSql = listeningAudienceSql(params.length + 1, "evidence");
    params.push(networks.map(n=>n.toLowerCase()),language||null,author||null);
    scope.attributes = [scope.attributes, `root_id IN (
      SELECT a.id FROM mentions a WHERE a.workspace_id=$1
        AND ${audienceSql}
    )`].filter(Boolean).join(" AND ");
  }
  const population = useFacts ? studioPopulation(scope,monitoring)
    : populationSql(Boolean(ctx.imported),Boolean(ctx.defined_interests?.length),ctx.consolidated,ctx.concept_membership,ctx.facet_enabled,checkedProjectionSource(ctx),Boolean(ctx.mass_labeling),scope,true,Boolean(ctx.mass_labeling),false,monitoring,await currentImportFacts(client,args.workspace_id,ctx)) + (monitoring ? nativeMonitoringCtesV1 : "");
  // Keep the bounded period's narrow thread and metadata sorts in memory.
  // This is local to the read transaction and never changes the pool default.
  if (useFacts && monitoring) await client.query("SET LOCAL work_mem='16MB'");
  const aggregate = useFacts ? studioMonitoringAggregate : nativeMonitoringAggregateV1;
  const summary = (await client.query<Aggregate>(`${population}
    SELECT ${monitoring ? `${aggregate} monitoring,` : ""}count(*) FILTER(WHERE root.metrics AND root.evidence)::int evidence_visible_total,
      count(*) FILTER(WHERE root.metrics)::int denominator,count(*) FILTER(WHERE root.metrics${ctx.mass_labeling ? " AND root.resolution_state<>'error'" : ""})::int processed,
      count(*) FILTER(WHERE root.metrics AND root.visible)::int assigned_unique,
      count(*) FILTER(WHERE root.metrics AND root.resolution_state='abstained')::int abstained,
      count(*) FILTER(WHERE root.metrics AND root.resolution_state='noise')::int noise,
      count(*) FILTER(WHERE root.metrics AND root.has_unresolved_topics)::int unresolved,
      count(*) FILTER(WHERE root.metrics AND root.resolution_state='unresolved')::int unresolved_exclusive,
      count(*) FILTER(WHERE NOT root.metrics)::int withheld,
      ${monitoring && ctx.mass_labeling ? `ARRAY(SELECT DISTINCT lang FROM period_all_roots
        WHERE metrics AND evidence AND lang ~ '^[A-Za-z][A-Za-z0-9_-]{0,11}$' ORDER BY 1) available_languages,` : ""}
      ${ctx.mass_labeling ? `(SELECT jsonb_build_object('all',count(*),
      'conversation',count(*) FILTER(WHERE conversation_segment='conversation'),
      'advertising',count(*) FILTER(WHERE conversation_segment='advertising'),
      'hashtags',count(*) FILTER(WHERE conversation_segment='hashtags')) FROM period_all_roots WHERE metrics) population_segments,
      (WITH consumer_base AS MATERIALIZED (
       ${useFacts ? "SELECT root_id,matched,answer FROM period_roots WHERE matched IS NOT NULL" : consumerRows(consumer)}
      ) SELECT jsonb_build_object('eligible',count(*),
        'category_matched',count(*) FILTER(WHERE matched),'category_excluded',count(*) FILTER(WHERE NOT matched),
        'processed',count(*) FILTER(WHERE matched AND answer IS NOT NULL),
        'trigger',count(*) FILTER(WHERE matched AND answer->>'choice'='trigger' AND (answer#>>'{probabilities,trigger}')::double precision${consumer.over}),
        'barrier',count(*) FILTER(WHERE matched AND answer->>'choice'='barrier' AND (answer#>>'{probabilities,barrier}')::double precision${consumer.over}),${ctx.mass_position ? `
        'mixed',count(*) FILTER(WHERE matched AND answer->>'choice'='mixed' AND (answer#>>'{probabilities,mixed}')::double precision${consumer.over}),` : ""}
        'none',count(*) FILTER(WHERE matched AND answer->>'choice'='none' AND (answer#>>'{probabilities,none}')::double precision${consumer.over}),
        'intermediate',count(*) FILTER(WHERE matched AND answer IS NOT NULL AND (answer->'probabilities'->>(answer->>'choice'))::double precision${consumer.under}),
        'unresolved',count(*) FILTER(WHERE matched AND answer IS NULL)) FROM consumer_base) consumer_indicators,` : ""}
      ${ctx.concept_membership ? `jsonb_build_object(
        'relevant',count(*) FILTER(WHERE root.metrics AND root.relevance='relevant'),
        'unrelated',count(*) FILTER(WHERE root.metrics AND root.relevance='unrelated'),
        'spam',count(*) FILTER(WHERE root.metrics AND root.relevance='spam'),
        'unknown',count(*) FILTER(WHERE root.metrics AND (root.relevance='unknown' OR root.relevance IS NULL)),
        'without_concept',count(*) FILTER(WHERE root.metrics AND root.relevance='relevant' AND NOT root.has_concept)
      ) membership_population,` : ""}
      ${interestOnly ? `(SELECT count(DISTINCT item.canonical_root_id)::int
        FROM signal_classification_generation_items item JOIN period_roots checked ON checked.root_id=item.canonical_root_id AND checked.metrics
        WHERE item.workspace_id=$1::uuid AND item.generation_id=ANY($7::uuid[]) AND item.resolution_state<>'error') interest_processed,` : ""}
      'sha256:'||encode(sha256(convert_to(COALESCE((SELECT string_agg(jsonb_build_array(id,data_source_id,metrics,evidence)::text,
        '' ORDER BY id) FROM authorized_imports),''),'UTF8')),'hex') rights_digest,
      (SELECT to_char((min(published_at) AT TIME ZONE $5::text)::date,'YYYY-MM-DD') FROM all_roots WHERE metrics) date_from,
      (SELECT to_char((max(published_at) AT TIME ZONE $5::text)::date,'YYYY-MM-DD') FROM all_roots WHERE metrics) date_to,
      COALESCE((SELECT jsonb_agg(counts ORDER BY term_key) FROM (SELECT term_key,count(*)::int mention_count FROM memberships GROUP BY term_key) counts),'[]') counts,
      COALESCE((SELECT jsonb_agg(series ORDER BY date) FROM (SELECT to_char((published_at AT TIME ZONE $5::text)::date,'YYYY-MM-DD') date,count(*)::int mention_count,
        count(*) FILTER(WHERE visible)::int assigned_unique
        FROM population period WHERE metrics GROUP BY (published_at AT TIME ZONE $5::text)::date) series),'[]') series,
      to_char(statement_timestamp(),'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') observed_at
    FROM population root`, params)).rows[0]!;
  const counts = new Map(summary.counts.map(row => [row.term_key, row.mention_count]));
  const interestKeys = new Set([...(ctx.defined_interests?.map(item => item.topic.term_key) ?? []),...(ctx.mass_interest_keys ?? [])]);
  const terms = displayedTopics(ctx, args.include_unselected).map(topic => ({ term_key: topic.term_key, kind: topic.kind, label: topic.label,
    definition: topic.definition, ...(topic.localization?{localization:topic.localization}:{}), definition_digest: topic.definition_digest, definition_revision: topic.definition_revision,
    selected: displayedTopics(ctx).some(selected => selected.term_key === topic.term_key),
    mention_count: counts.get(topic.term_key) ?? 0,
    share_of_corpus: summary.denominator ? (counts.get(topic.term_key) ?? 0) / summary.denominator : null,
    basis: interestKeys.has(topic.term_key) ? "defined_interest" as const
      : ctx.membership_concept_keys?.has(topic.term_key) ? "concept_membership" as const : "computed_cluster" as const,
    evidence_available: true,
    ...(ctx.defined_interests?.some(item=>item.topic.term_key===topic.term_key) ? { interest_generation_id: ctx.defined_interests.find(item => item.topic.term_key === topic.term_key)!.generation_id } : {}) }));
  const computed: SignalWorkspaceTopicsOverviewV1 = { contract_version: "signal-workspace-topics-serving-v1", source: "workspace_computed", workspace_id: args.workspace_id,
    corpus_id: null, scope: "all_conversations", generation_id: ctx.generation?.id ?? null,
    source_engine_execution_id: ctx.mass_labeling?.source_engine_execution_id ?? ctx.generation?.source_engine_execution_id ?? null, is_current: ctx.is_current, is_processing: ctx.is_processing,
    selection_revision: ctx.selection.revision, filters: ctx.filters,
    ...(summary.available_languages ? {available_languages:summary.available_languages} : {}),
    ...(ctx.mass_labeling ? {population_segments:summary.population_segments,consumer_indicators:summary.consumer_indicators} : {}),
    available_dates: { date_from: summary.date_from, date_to: summary.date_to },
    scope_digest: ctx.mass_labeling ? massScopeDigest(args,ctx,summary.rights_digest) : hash({ workspace: args.workspace_id, actor: args.actor_user_id, generation: ctx.generation?.finalized_digest,
      input_revision: ctx.generation?.current_revision, current: ctx.is_current, selection: ctx.selection,
      interest_receipts: ctx.defined_interests?.map(item => [item.selection.selection_digest,item.finalized_digest]) ?? [],
      ...(ctx.imported ? { imported: ctx.imported } : {}),
      mass_r13_state:ctx.mass_r13_state,mass_study_policy:ctx.mass_study_policy,terms, filters: ctx.filters, rights: summary.rights_digest, ...(ctx.concept_membership?{membership_state:ctx.membership_state_digest,membership_run:ctx.membership_run_id}:{}) }), observed_at: summary.observed_at,
    denominator: summary.denominator, coverage: { processed: summary.processed, assigned_unique: summary.assigned_unique,
      abstained: summary.abstained, noise: ctx.consolidated ? summary.noise : null,
      unresolved: ctx.consolidated ? summary.unresolved_exclusive : summary.unresolved, withheld: summary.withheld },
    ...(ctx.concept_membership ? {membership_population: summary.membership_population} : {}),
    interpretation_coverage: workspaceTopicsInterpretationCoverageV1(ctx.generation?.interpretation_coverage),
    quality: "not_calibrated", terms, series: summary.series,
    limitations: ["computed_memberships_not_semantic_precision", "multilabel_counts_are_not_additive",
      ...(ctx.mass_labeling ? ["jev_probabilities_not_calibrated","candidate_topics_only","mass_labeling_frozen_population"] : []),
      ...(!ctx.generation && !ctx.concept_membership ? ["classification_required"] : !ctx.is_current ? ["last_complete_generation_stale"] : []),
      // The last valid map is being served, and there is data that arrived after it.
      ...(ctx.is_current && ctx.new_data_pending ? [SIGNAL_WORKSPACE_NEW_DATA_PENDING_LIMITATION_V1] : []),
      ...(summary.withheld ? ["current_rights_withhold_mentions"] : [])] };
  if (summary.monitoring && ctx.mass_labeling) {
    if (summary.monitoring.denominator !== computed.denominator) return fail("workspace_monitoring_population_mismatch", 503);
    computed.monitoring = { ...summary.monitoring, scope_digest: computed.scope_digest,
      population: { map_id: ctx.mass_labeling.id, map_digest: ctx.mass_labeling.map_digest,
        input_revision: ctx.mass_labeling.input_revision, policy_revision: ctx.mass_study_policy?.revision ?? 0 },
      limitations: ["sentiment_is_provider_metadata", "engagement_counts_observed_root_posts",
        ...(summary.monitoring.source_coverage.thread_id_known < computed.denominator ? ["unthreaded_mentions_count_as_individual_conversations"] : []),
        ...(summary.monitoring.source_coverage.emotion_classified === 0 ? ["source_emotion_classification_unavailable"] : [])] };
  }
  if (interestOnly) {
    const selections = ctx.defined_interests!.map(item => ({ term_key: item.topic.term_key,
      selection_digest: item.selection.selection_digest, finalized_digest: item.finalized_digest }));
    const interestSelectionDigest = hash(selections);
    return { ...computed, source: "workspace_defined_interest", classification_state: "ready",
      generation_id: null, source_engine_execution_id: null, selection_revision: 0,
      interest_generation_ids: [...new Set(ctx.defined_interests!.map(item => item.generation_id))].sort(),
      interest_selection_digest: interestSelectionDigest, evidence_visible_total: summary.evidence_visible_total,
      terms: terms.map(term => ({ ...term, kind: "topic" as const, basis: "defined_interest" as const,
        interest_generation_id: term.interest_generation_id!, evidence_available: true })),
      coverage: { processed: summary.interest_processed ?? 0, assigned_unique: summary.assigned_unique,
        abstained: null, noise: null, unresolved: null, withheld: summary.withheld },
      limitations: ["interest_only_not_open_discovery", "computed_memberships_not_semantic_precision",
        "multilabel_counts_are_not_additive",
        ...(summary.withheld ? ["current_rights_withhold_mentions"] : [])] };
  }
  if (!ctx.imported || ctx.concept_membership) return computed;
  return { ...computed, source: "workspace_imported", classification_state: "pending", generation_id: null,
    source_engine_execution_id: null, quality: "not_analyzed", evidence_visible_total: summary.evidence_visible_total,
    series: computed.series.map(point => ({ ...point, assigned_unique: null })),
    coverage: { processed: null, assigned_unique: null, abstained: null, noise: null, unresolved: null, withheld: null },
    limitations: ["classification_required", "current_display_rights_only"] };
}

// The Studio projection is already scoped to the authorized workspace and
// context. Read both ends of studio_roots_period, retaining the metrics filter
// and excluding missing timestamps exactly as MIN/MAX does.
export const studioListeningBoundsSql = `${studioMentions("all")}
  SELECT
    ((SELECT published_at FROM all_roots WHERE metrics AND published_at IS NOT NULL
      ORDER BY published_at ASC LIMIT 1) AT TIME ZONE $5)::date::text date_from,
    ((SELECT published_at FROM all_roots WHERE metrics AND published_at IS NOT NULL
      ORDER BY published_at DESC LIMIT 1) AT TIME ZONE $5)::date::text date_to`;

// One civil calendar per authorized brand, independent of the selected topic or segment.
export async function listeningBounds(args: Pick<Args,"database"|"workspace_id"|"actor_user_id"|"timezone"|"imported_fallback">) {
  return transaction(args.database, async client => {
    const reader = { ...args, conversation_segment:"conversation" as const,
      category_focus:[...SIGNAL_MENTION_CATEGORY_FOCUS_SHOWN_V1] };
    const ctx = await context(client,reader);
    if (!ctx.native) return null;
    // Use the very same rights, timezone, corrections and category visibility as
    // the saved opening. Never derive a newer calendar from an unrelated cut.
    const kept = await keptMonitoring(client,reader,ctx);
    if (kept) return kept.available_dates;
    if (!ctx.generation && !ctx.imported) return null;
    const facts = Boolean(ctx.studio && ctx.studio.context_hash === studioContextHash(reader,ctx));
    const boundsSql = facts ? studioListeningBoundsSql : `${populationSql(
      Boolean(ctx.imported),false,ctx.consolidated,false,ctx.facet_enabled,checkedProjectionSource(ctx),
      Boolean(ctx.mass_labeling),"all",false,false,true,false,await currentImportFacts(client,args.workspace_id,ctx))}
      SELECT (min(published_at) AT TIME ZONE $5)::date::text date_from,
        (max(published_at) AT TIME ZONE $5)::date::text date_to FROM all_roots WHERE metrics`;
    return (await client.query<{date_from:string|null;date_to:string|null}>(boundsSql,
      [args.workspace_id,ctx.mass_labeling?.id ?? ctx.generation?.id ?? null,null,null,ctx.filters.timezone,"[]"])).rows[0]!;
  });
}

export function loadSignalWorkspaceTopicsOverviewV1(args: Args & { imported_fallback: true }, options?: { surface: "monitoring" }): Promise<SignalWorkspaceOverviewV1 | null>;
export function loadSignalWorkspaceTopicsOverviewV1(args: Args & { imported_fallback?: false }, options?: { surface: "monitoring" }): Promise<SignalWorkspaceTopicsOverviewV1 | null>;
export function loadSignalWorkspaceTopicsOverviewV1(args: Args, options?: { surface: "monitoring" }): Promise<SignalWorkspaceOverviewV1 | null>;
export async function loadSignalWorkspaceTopicsOverviewV1(args: Args, options?: { surface: "monitoring" }): Promise<SignalWorkspaceOverviewV1 | null> {
  return transaction(args.database, async client => {
    const ctx = await context(client, args);
    if (!ctx.native) return null;
    if (options?.surface !== "monitoring") return topicsWithin(client, args, ctx);
    if (args.audience) {
      if (!ctx.mass_labeling) return fail("workspace_topic_filter_unsupported",422);
      ctx.filters.audience=args.audience;
      return monitoringWithin(client,args,ctx);
    }
    // The default view of the page is kept. It is served only when it was computed from exactly what the page would be
    // computed from now, for the sources this reader may see; anything else is computed as before.
    return await keptMonitoring(client, args, ctx) ?? monitoringWithin(client, args, ctx);
  });
}

export type SignalWorkspaceMonitoringWindowV1 = {
  date_from: string; date_to: string; monitoring: SignalWorkspaceMonitoringV1;
};
export type SignalWorkspaceMonitoringWindowsV1 = {
  anchor_date: string | null; available_dates: { date_from: string | null; date_to: string | null };
  timezone: string; source_not_after: string | null;
  current: SignalWorkspaceMonitoringWindowV1 | null; previous: SignalWorkspaceMonitoringWindowV1 | null;
};

/** One census and one snapshot for both monthly windows. Page dates are ignored;
 * civil dates anchor to the latest governed observation in the chosen segment. */
export async function loadSignalWorkspaceMonitoringWindowsWithClientV1(
  client: PoolClient, args: Omit<Args, "database" | "date_from" | "date_to">
): Promise<SignalWorkspaceMonitoringWindowsV1 | null> {
  const isolation = (await client.query<{ transaction_isolation: string }>("SHOW transaction_isolation")).rows[0]!.transaction_isolation;
  if (!["repeatable read", "serializable"].includes(isolation)) return fail("workspace_monitoring_snapshot_required",409);
  return monitoringWindowsWithin(client,args);
}

/** Financial admission owns policy/day and actor locks before calling this path.
 * The caller's epoch lock fences metadata/provenance mutations; the input lock
 * below fences corpus edits. This never claims to be a repeatable-read snapshot. */
export async function loadSignalWorkspaceMonitoringWindowsForDispatchWithClientV1(
  client: PoolClient, args: Omit<Args, "database" | "date_from" | "date_to">
): Promise<SignalWorkspaceMonitoringWindowsV1 | null> {
  const isolation = (await client.query<{ transaction_isolation: string }>("SHOW transaction_isolation")).rows[0]!.transaction_isolation;
  if (isolation !== "read committed") return fail("workspace_monitoring_dispatch_isolation_required",409);
  await client.query("SELECT input_revision FROM signal_corpus_preparation_input_state WHERE workspace_id=$1 FOR UPDATE",[args.workspace_id]);
  return monitoringWindowsWithin(client,args);
}

async function monitoringWindowsWithin(client: PoolClient, args: Omit<Args,"database"|"date_from"|"date_to">): Promise<SignalWorkspaceMonitoringWindowsV1|null> {
  const access: Args={...args,date_from:null,date_to:null,database:{connect:async()=>client}};
  const ctx=await context(client,access);
  if(!ctx.native||!ctx.mass_labeling)return null;
  if(!ctx.is_current)return fail("workspace_topics_evidence_stale");
  const settings=(await client.query<{indexscan:string;nestloop:string;jit:string}>(
    "SELECT current_setting('enable_indexscan') indexscan,current_setting('enable_nestloop') nestloop,current_setting('jit') jit")).rows[0]!;
  await client.query("SET LOCAL enable_indexscan=off; SET LOCAL enable_nestloop=off; SET LOCAL jit=off");
  try {
    type WindowRow={anchor_date:string|null;available_from:string|null;current_from:string|null;previous_from:string|null;previous_to:string|null;
      source_not_after:string|null;rights_digest:string;current:NonNullable<Aggregate["monitoring"]>;previous:NonNullable<Aggregate["monitoring"]>};
    const row=(await client.query<WindowRow>(`${populationSql(true,false,false,false,false,undefined,true,populationScope(ctx),false,false,false,true)}
      ${nativeMonitoringWindowsCtesV1}
      SELECT to_char(anchor.anchor_date,'YYYY-MM-DD') anchor_date,to_char(anchor.available_from,'YYYY-MM-DD') available_from,
        to_char(anchor.anchor_date-29,'YYYY-MM-DD') current_from,to_char(anchor.anchor_date-59,'YYYY-MM-DD') previous_from,
        to_char(anchor.anchor_date-30,'YYYY-MM-DD') previous_to,$7::int policy_revision,
        ${nativeMonitoringCurrentWindowAggregateV1} current,${nativeMonitoringPreviousWindowAggregateV1} previous,
        'sha256:'||encode(sha256(convert_to(COALESCE((SELECT string_agg(jsonb_build_array(id,data_source_id,metrics,evidence)::text,
          '' ORDER BY id) FROM authorized_imports),''),'UTF8')),'hex') rights_digest,
        (SELECT to_char(min(deadline) AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') FROM (
          SELECT effective_from deadline FROM signal_provenance_policy_bindings WHERE workspace_id=$1
          UNION ALL SELECT effective_to FROM signal_provenance_policy_bindings WHERE workspace_id=$1
          UNION ALL SELECT effective_from FROM signal_licensing_policies WHERE workspace_id=$1
          UNION ALL SELECT effective_to FROM signal_licensing_policies WHERE workspace_id=$1
          UNION ALL SELECT effective_from FROM signal_retention_policies WHERE workspace_id=$1
          UNION ALL SELECT effective_to FROM signal_retention_policies WHERE workspace_id=$1
          UNION ALL SELECT retain_until FROM signal_retention_policies WHERE workspace_id=$1
          UNION ALL SELECT retention_until FROM signal_provider_mention_observations WHERE workspace_id=$1
          UNION ALL SELECT policy_valid_until FROM signal_corpus_preparation_runs WHERE workspace_id=$1
        ) deadlines WHERE deadline>now()) source_not_after
      FROM monitoring_window_anchor anchor`,
      [access.workspace_id,ctx.mass_labeling.id,null,null,ctx.filters.timezone,"[]",ctx.mass_study_policy?.revision??0,false])).rows[0]!;
    const window=(data:NonNullable<Aggregate["monitoring"]>,from:string|null,to:string|null):SignalWorkspaceMonitoringWindowV1|null=>from&&to?{
      date_from:from,date_to:to,monitoring:{...data,
        scope_digest:massScopeDigest(access,{...ctx,filters:{...ctx.filters,date_from:from,date_to:to}},row.rights_digest),
        population:{map_id:ctx.mass_labeling!.id,map_digest:ctx.mass_labeling!.map_digest,input_revision:ctx.mass_labeling!.input_revision,
          policy_revision:ctx.mass_study_policy?.revision??0},limitations:["sentiment_is_provider_metadata","rolling_30_civil_days","aggregate_only_no_mention_text"]}}:null;
    return {anchor_date:row.anchor_date,available_dates:{date_from:row.available_from,date_to:row.anchor_date},timezone:ctx.filters.timezone,
      source_not_after:row.source_not_after,current:window(row.current,row.current_from,row.anchor_date),previous:window(row.previous,row.previous_from,row.previous_to)};
  } finally {await client.query("SELECT set_config('enable_indexscan',$1,true),set_config('enable_nestloop',$2,true),set_config('jit',$3,true)",
    [settings.indexscan,settings.nestloop,settings.jit]).catch(()=>undefined);}
}

/** Borrow the caller's repeatable-read snapshot for paired monthly windows.
 * Each window repeats current actor, map and complete provenance-path checks. */
export async function loadSignalWorkspaceMonitoringOverviewWithClientV1(
  client: PoolClient, args: Omit<Args, "database">
): Promise<SignalWorkspaceOverviewV1 | null> {
  const isolation = (await client.query<{ transaction_isolation: string }>("SHOW transaction_isolation")).rows[0]!.transaction_isolation;
  if (!["repeatable read", "serializable"].includes(isolation)) return fail("workspace_monitoring_snapshot_required", 409);
  const access = { ...args, database: { connect: async () => client } };
  const ctx = await context(client, access);
  return ctx.native ? monitoringWithin(client, access, ctx) : null;
}

/** The contract of what is kept of the Monitoring page. Another way of keeping it is another contract: rows of this one are then never served. */
export const SIGNAL_MONITORING_STORED_CONTRACT_V1 = "signal-workspace-monitoring-stored-v1";
export const SIGNAL_MONITORING_SEGMENTS_V1 = ["conversation", "all", "advertising", "hashtags"] as const;
export type SignalMonitoringSegmentV1 = typeof SIGNAL_MONITORING_SEGMENTS_V1[number];
/** The kind of brand and the rule its trigger and barrier counts are read with. A kept row says both, and a row of
 * another kind or another rule is never served. */
export function signalMonitoringDirectionRuleV1(position: { line: number } | null | undefined): { stance_kind: "consumption" | "position"; direction_rule: string } {
  return position ? { stance_kind: "position", direction_rule: `${SIGNAL_POSITION_DIRECTION_V1.contract_version}@${position.line}` }
    : { stance_kind: "consumption", direction_rule: "mass-trigger-barrier@0.7" };
}
/**
 * Whether a request is the default view of the Monitoring page of a brand served from a map: no period, no country,
 * the labels the page shows when nobody chose (`about` and `undetermined`) and only the selected topics. The segment and
 * the time zone are part of what a kept row was computed for, so they are compared there.
 */
function monitoringDefaultView(args: Pick<Args, "include_unselected">, ctx: Context): boolean {
  const filters = ctx.filters;
  return Boolean(ctx.mass_labeling) && !args.include_unselected && filters.date_from === null && filters.date_to === null && filters.countries === undefined
    && JSON.stringify(filters.category_focus ?? null) === JSON.stringify([...SIGNAL_MENTION_CATEGORY_FOCUS_SHOWN_V1].sort());
}
/**
 * Everything the default view is computed from, as two digests and the kind of brand. `rights` is what the reader may
 * see today (the same for every reader of the brand: it comes from the sources, their licences and their retention).
 * `key` is the rest: the map and its state, the topics shown and their selection, the brand's settings, the filters, the
 * labels kept per mention, how trigger and barrier are read and, for a brand of position, the answers there are to its
 * two questions (so a pass that is writing them, or a study that asked them, leaves a kept row behind).
 *
 * And what people decided of single mentions: a mention taken out by hand, or put back, changes what the page counts
 * and may be one of the conversations it shows with their text. It is part of the key only once the brand has such a
 * decision, so the views of a brand that has none are the ones it had.
 */
export const SIGNAL_MONITORING_MENTION_DECISIONS_SQL_V1 =
  "SELECT count(*)::int events,max(created_at)::text last FROM signal_mention_governance_events WHERE workspace_id=$1::uuid";
async function monitoringState(client: PoolClient, args: Args, ctx: Context) {
  const map = ctx.mass_labeling!, rights = await rightsDigest(client, args, ctx), rule = signalMonitoringDirectionRuleV1(ctx.mass_position);
  // What is kept per mention, by what it is read from and when it last changed: a read that wrote no row is no change.
  const attributes = (await client.query<{ sources_digest: string; changed_at: string }>(
    `SELECT state.sources_digest,${SIGNAL_MENTION_ATTRIBUTES_CHANGED_AT_SQL_V1}::text changed_at FROM signal_mass_labeling_attribute_states state WHERE state.map_id=$1::uuid`,
    [map.id])).rows[0] ?? null;
  const asked = ctx.mass_position ? [ctx.mass_position.support, ctx.mass_position.opposition].filter(id => id > 0) : [];
  const saved = ctx.studio?.position_status;
  const position_answers = saved && JSON.stringify(saved.asked) === JSON.stringify(asked)
    ? {answers:saved.answers,last:saved.last}
    : asked.length ? (await client.query<{ answers: number; last: string | null }>(
    "SELECT count(*)::int answers,max(created_at)::text last FROM signal_listening_answers WHERE workspace_id=$1::uuid AND question_id=ANY($2::bigint[])", [args.workspace_id, asked])).rows[0]! : null;
  const decided = (await client.query<{ events: number; last: string | null }>(SIGNAL_MONITORING_MENTION_DECISIONS_SQL_V1, [args.workspace_id])).rows[0]!;
  const key = hash({ highlights: "conversation-about-v3", contract_version: SIGNAL_MONITORING_STORED_CONTRACT_V1, workspace: args.workspace_id, map: [map.id, map.map_digest, map.input_revision],
    current: ctx.is_current, new_data_pending: Boolean(ctx.new_data_pending), processing: ctx.is_processing, selection: ctx.selection, imported: ctx.imported,
    mass_r13_state: ctx.mass_r13_state, mass_study_policy: ctx.mass_study_policy, topics: displayedTopics(ctx), filters: ctx.filters,
    membership_state: ctx.membership_state_digest, membership_run: ctx.membership_run_id,
    direction: { ...rule, position: ctx.mass_position ?? null, product: Boolean(ctx.mass_product), category_current: Boolean(ctx.mass_consumer_category_current) },
    attributes, position_answers,
    // What `undetermined` means in the default view: a row kept under another rule is not this one.
    focus_rule: SIGNAL_MENTION_FOCUS_RULE_V1, ...(decided.events ? { mention_decisions: decided } : {}) });
  return { map_id: map.id, key, rights, decided, position: position_answers && {asked,...position_answers}, ...rule };
}
/** What a kept view says of itself beside the page: the decisions of people about single mentions it was computed
 * with. It is kept with the view and never leaves the server. */
type KeptState = { mention_decisions: { events: number; last: string | null }; recent?: SignalWorkspaceOverviewV1 };

// Keep both cuts under the same rights and edit checks. The nested window
// is server-only and monitoringForReader drops the entire kept_state.
async function keptPayload(client: PoolClient,args: Args,ctx: Context,decided:KeptState["mention_decisions"]) {
  // Keep the measured warmup plan (including indexes) for both cuts.
  const read = (cut: Context) => cut.studio ? overview(client,args,cut,true) : monitoringWithin(client,args,cut);
  const payload = monitoringForReader(await read(ctx),"");
  const kept_state: KeptState = {mention_decisions:decided};
  const end = payload.available_dates.date_to;
  if (end && ctx.studio && ctx.filters.conversation_segment==="conversation") {
    const day = new Date(end+"T00:00:00Z");
    day.setUTCDate(day.getUTCDate()-29);
    const filters = {...ctx.filters,date_from:day.toISOString().slice(0,10),date_to:end};
    kept_state.recent = monitoringForReader(await read({...ctx,filters}),"");
  }
  return {...payload,kept_state};
}
type KeptPayload = SignalWorkspaceOverviewV1 & { kept_state?: KeptState };
/** A kept answer with what belongs to one reader put back: the digest of their scope, in the two places that carry it. */
function monitoringForReader(payload: KeptPayload, scope_digest: string): SignalWorkspaceOverviewV1 {
  const { kept_state: _kept_state, ...kept } = payload as SignalWorkspaceTopicsOverviewV1 & { kept_state?: KeptState };
  return { ...kept, scope_digest, ...(kept.monitoring ? { monitoring: { ...kept.monitoring, scope_digest } } : {}) };
}
/** How long a kept view may be served after what it was computed from moved. It is the age at which the step that
 * keeps the views computes one again whatever happened: a view older than that is one the step is not keeping up. */
export const SIGNAL_MONITORING_KEPT_WHILE_UPDATING_V1 = "6 hours";
/**
 * The kept default view, for a reader `context` already checked. Null when there is none to serve, and the page is
 * computed.
 *
 * When it was computed from exactly what the page would be computed from now, it is the page. When only that moved (a
 * label of a mention was refreshed, a topic was edited, new answers came in), computing the page takes about a minute
 * on a large brand, and the step that keeps the views is already on its way to do it: the kept view is served as it
 * is, saying that it is being updated and since when it stands. It is a view of counts, topics and days, with no text
 * of any mention.
 *
 * Never across what must not be crossed: the sources the reader may see today (`rights_digest`), the kind of brand and
 * the rule its two sides are read with are part of the read, so a view kept for other rights or for another reading
 * is not there to serve. Nor a view the step has not confirmed for longer than it takes to compute every view again.
 *
 * Nor across a decision of a person about a mention. The view shows conversations with their text; a mention somebody
 * took out since the view was computed may be one of them, so the visit computes the page, as it did before any view
 * was kept: what a person decided is seen at once. The view says which decisions it was computed with, and that is
 * compared with the ones there are: no clock is.
 */
async function keptMonitoring(client: PoolClient, args: Args, ctx: Context): Promise<SignalWorkspaceOverviewV1 | null> {
  const bounded = Boolean(ctx.filters.date_from || ctx.filters.date_to);
  const opening = bounded ? {...ctx,filters:{...ctx.filters,date_from:null,date_to:null}} : ctx;
  if (!monitoringDefaultView(args, opening)) return null;
  // Before the table exists there is nothing kept: the page is computed.
  if (!(await client.query<{ ready: boolean }>("SELECT to_regclass('signal_workspace_monitoring_aggregates') IS NOT NULL ready")).rows[0]?.ready) return null;
  const state = await monitoringState(client, args, opening);
  const row = (await client.query<{ payload: KeptPayload; state_key: string; computed_at: string; recent: boolean }>(
    `SELECT payload,state_key,to_char(computed_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') computed_at,
      computed_at>=now()-interval '${SIGNAL_MONITORING_KEPT_WHILE_UPDATING_V1}' recent FROM signal_workspace_monitoring_aggregates
    WHERE map_id=$1::uuid AND conversation_segment=$2 AND workspace_id=$3::uuid AND stance_kind=$4 AND direction_rule=$5 AND rights_digest=$6`,
    [state.map_id, ctx.filters.conversation_segment ?? "all", args.workspace_id, state.stance_kind, state.direction_rule, state.rights])).rows[0];
  if (!row) return null;
  // Even a recent row from a different civil clock has different day
  // boundaries. Do not rebind its series to the requested scope digest.
  if (row.payload.filters.timezone !== ctx.filters.timezone) return null;
  const payload = bounded ? row.payload.kept_state?.recent : row.payload;
  if (!payload || payload.filters.date_from !== ctx.filters.date_from || payload.filters.date_to !== ctx.filters.date_to) return null;
  const kept = monitoringForReader(payload, massScopeDigest(args, ctx, state.rights));
  if (row.state_key === state.key) return kept;
  // A view kept before this was said of it was computed with whatever decisions there were; it is served only when
  // there are none.
  const with_decisions = row.payload.kept_state?.mention_decisions ?? { events: 0, last: null };
  const same_decisions = with_decisions.events === state.decided.events && with_decisions.last === state.decided.last;
  return row.recent && same_decisions ? { ...kept, kept_view: { updating: true, computed_at: row.computed_at } } : null;
}
/** The reader of a kept view while it is computed: nobody. The digest of a scope is never kept, so no id of a person is. */
const NO_READER = "00000000-0000-0000-0000-000000000000";
export const SIGNAL_MONITORING_AGGREGATE_WRITE_SQL_V1 = `INSERT INTO signal_workspace_monitoring_aggregates AS kept
    (workspace_id,map_id,conversation_segment,stance_kind,direction_rule,state_key,rights_digest,payload,compute_ms)
  VALUES($1::uuid,$2::uuid,$3,$4,$5,$6,$7,$8::jsonb,$9)
  ON CONFLICT(map_id,conversation_segment) DO UPDATE SET stance_kind=EXCLUDED.stance_kind,direction_rule=EXCLUDED.direction_rule,state_key=EXCLUDED.state_key,
    rights_digest=EXCLUDED.rights_digest,payload=EXCLUDED.payload,compute_ms=EXCLUDED.compute_ms,computed_at=clock_timestamp()`;
/**
 * Computes the default view of the Monitoring page for one segment of the map a brand is served from, and keeps it.
 * It is the page's own read, in the page's own transaction settings: what is kept is what a visit would have computed.
 * When the kept row was already computed from what there is now, nothing is computed again and only its date moves.
 * `timezone` is the brand's: the page asks with it, and a row computed for another one would never be served.
 */
export async function refreshSignalWorkspaceMonitoringAggregateV1(args: { database: Database & Pick<Pool, "query">; workspace_id: string; conversation_segment: SignalMonitoringSegmentV1; timezone: string }) {
  if (!SIGNAL_MONITORING_SEGMENTS_V1.includes(args.conversation_segment)) return fail("workspace_topics_segment_invalid", 422);
  const started = Date.now();
  const reader: Args = { database: args.database, workspace_id: args.workspace_id, actor_user_id: NO_READER, timezone: args.timezone,
    conversation_segment: args.conversation_segment, category_focus: [...SIGNAL_MENTION_CATEGORY_FOCUS_SHOWN_V1] };
  const computed = await transaction(args.database, async client => {
    const ctx = await projectionContext(client,reader);
    if (!ctx.native || !ctx.mass_labeling || !monitoringDefaultView(reader, ctx)) return null;
    const state = await monitoringState(client, reader, ctx);
    const kept = (await client.query<{ state_key: string; rights_digest: string; stance_kind: string; direction_rule: string }>(
      "SELECT state_key,rights_digest,stance_kind,direction_rule FROM signal_workspace_monitoring_aggregates WHERE map_id=$1::uuid AND conversation_segment=$2 AND ($2<>'conversation' OR payload->'kept_state' ? 'recent' OR payload#>'{available_dates,date_to}'='null'::jsonb OR NOT $3::boolean)",
      [state.map_id, args.conversation_segment,Boolean(ctx.studio)])).rows[0];
    if (kept && kept.state_key === state.key && kept.rights_digest === state.rights && kept.stance_kind === state.stance_kind && kept.direction_rule === state.direction_rule) {
      return { state, payload: null };
    }
    return {state,payload:await keptPayload(client,reader,ctx,state.decided)};
  });
  if (!computed) return { workspace_id: args.workspace_id, conversation_segment: args.conversation_segment, map_id: null, computed: false, kept: false };
  const { state, payload } = computed;
  if (!payload) {
    await args.database.query("UPDATE signal_workspace_monitoring_aggregates SET computed_at=clock_timestamp() WHERE map_id=$1::uuid AND conversation_segment=$2 AND state_key=$3",
      [state.map_id, args.conversation_segment, state.key]);
    return { workspace_id: args.workspace_id, conversation_segment: args.conversation_segment, map_id: state.map_id, computed: false, kept: true };
  }
  await args.database.query(SIGNAL_MONITORING_AGGREGATE_WRITE_SQL_V1, [args.workspace_id, state.map_id, args.conversation_segment, state.stance_kind, state.direction_rule,
    state.key, state.rights, JSON.stringify(payload), Date.now() - started]);
  return { workspace_id: args.workspace_id, conversation_segment: args.conversation_segment, map_id: state.map_id, computed: true, kept: true };
}
/**
 * A brand and a segment whose kept view may be behind: there is none, or something it is computed from is newer than
 * it (a pass that ended, the labels kept per mention, the brand's settings, how its subject is talked about, the
 * topics selected, a study that ended, a mention a person took out or put back), or it is older than six hours. It is a cheap reason to look, not the rule of
 * what is served: whether a kept row is what a visit would compute is said by its key, whatever this says.
 *
 * «Newer than it» is newer than when the view began to be computed, not than when it was stored: computing takes about
 * a minute, and what moved in that minute is not in the view. And a study is one of the things that move it: a study
 * that ended left the view of its brand behind with nothing here saying so, and every visit computed the page until
 * the six hours were up.
 *
 * Nothing is looked at while a pass of the classifier, a loop or a study is waiting or at work, of this brand or of any
 * other: the read is heavy, the database is small and its sessions are few, and those jobs come first. It also keeps a
 * brand from being computed while what would leave its row behind is still being written. A job that starts while a
 * view is being computed is not held back by it; the next view waits.
 */
export const SIGNAL_MONITORING_AGGREGATES_BEHIND_SQL_V1 = `WITH served AS (
    SELECT selection.workspace_id,selection.map_id,workspace.timezone,COALESCE(stance.stance_kind,'consumption') stance_kind,GREATEST(
      selection.selected_at,workspace.updated_at,COALESCE(stance.updated_at,'-infinity'),
      COALESCE((SELECT max(run.completed_at) FROM signal_listening_runs run WHERE run.workspace_id=selection.workspace_id),'-infinity'),
      COALESCE((SELECT ${SIGNAL_MENTION_ATTRIBUTES_CHANGED_AT_SQL_V1} FROM signal_mass_labeling_attribute_states state WHERE state.map_id=selection.map_id),'-infinity'),
      COALESCE((SELECT max(study.updated_at) FROM signal_studies study WHERE study.workspace_id=selection.workspace_id),'-infinity'),
      COALESCE((SELECT max(decided.created_at) FROM signal_mention_governance_events decided WHERE decided.workspace_id=selection.workspace_id),'-infinity')) changed_at
    FROM signal_mass_labeling_selections selection JOIN signal_workspaces workspace ON workspace.id=selection.workspace_id
    LEFT JOIN signal_study_stances stance ON stance.workspace_id=selection.workspace_id
    WHERE NOT EXISTS(SELECT 1 FROM signal_listening_runs run WHERE run.status IN('queued','running'))
      AND NOT EXISTS(SELECT 1 FROM signal_listening_cycles cycle WHERE cycle.status IN('queued','running'))
      AND NOT EXISTS(SELECT 1 FROM signal_studies study WHERE study.status IN('queued','running')))
  SELECT served.workspace_id::text workspace_id,segment.name conversation_segment,served.timezone
  FROM served CROSS JOIN unnest($2::text[]) WITH ORDINALITY segment(name,place)
  LEFT JOIN signal_workspace_monitoring_aggregates kept ON kept.map_id=served.map_id AND kept.conversation_segment=segment.name
  WHERE (kept.map_id IS NULL OR kept.stance_kind<>served.stance_kind OR kept.computed_at-make_interval(secs=>kept.compute_ms/1000.0)<served.changed_at
      OR kept.computed_at<now()-interval '6 hours' OR kept.computed_at<$3::timestamptz)
    AND NOT (served.workspace_id::text||':'||segment.name)=ANY($1::text[])
  ORDER BY kept.computed_at NULLS FIRST,segment.place,served.workspace_id LIMIT 1`;
export async function findSignalWorkspaceMonitoringBehindV1(database: Pick<Pool, "query">, skip: string[] = [],
  /** Every view not looked at since then counts as behind. The step that keeps the views gives the moment it started:
   * a new version of the server may compute a view from other things than the one that kept it, and nothing in the
   * data says so. Looking at a view that is still what a visit would compute only moves its date. */
  since: Date | null = null):
  Promise<{ workspace_id: string; conversation_segment: SignalMonitoringSegmentV1; timezone: string | null } | null> {
  return (await database.query<{ workspace_id: string; conversation_segment: SignalMonitoringSegmentV1; timezone: string | null }>(
    SIGNAL_MONITORING_AGGREGATES_BEHIND_SQL_V1, [skip, [...SIGNAL_MONITORING_SEGMENTS_V1], since ? since.toISOString() : "-infinity"])).rows[0] ?? null;
}
/**
 * Runs a read of a whole map with index scans off, and leaves the setting as it found it. The statement joins every
 * mention of the map to several tables; read through their indexes, row by row, it is slower than read whole. How much
 * depends on what the instance supposes of its cache: on the instance of 4 GB the planner chose more merge joins over
 * index scans, and the Topics statement of a real brand took 11 to 12 s where it takes about 5 s read this way. It is a
 * choice of plan: no figure changes.
 */
async function withoutIndexScans<T>(client: PoolClient, read: () => Promise<T>): Promise<T> {
  const setting = (await client.query<{ enable_indexscan: string }>("SHOW enable_indexscan")).rows[0]!.enable_indexscan;
  await client.query("SET LOCAL enable_indexscan=off");
  try {
    const result = await read();
    await client.query("SELECT set_config('enable_indexscan',$1,true)", [setting]);
    return result;
  } catch (error) {
    await client.query("SELECT set_config('enable_indexscan',$1,true)", [setting]).catch(() => undefined);
    throw error;
  }
}
async function monitoringWithin(client: PoolClient, args: Args, ctx: Context): Promise<SignalWorkspaceOverviewV1> {
  if (!ctx.mass_labeling) return overview(client, args, ctx);
  return withoutIndexScans(client, () => overview(client, args, ctx, true));
}
/** The Topics statement, read as Monitoring reads its own when the brand is served from a map. */
async function topicsWithin(client: PoolClient, args: Args, ctx: Context): Promise<SignalWorkspaceOverviewV1> {
  return ctx.mass_labeling ? withoutIndexScans(client, () => overview(client, args, ctx)) : overview(client, args, ctx);
}

export type SignalWorkspaceTopicDetailV1 = {
  contract_version: "signal-workspace-topic-detail-v1";
  workspace_id: string; generation_id: string | null; scope_digest: string; kind: "topic" | "narrative"; term_key: string;
  mention_count: number; undated_mentions: number;
  series: Array<{ date: string; mention_count: number }>;
  sentiment: { positive: number; neutral: number; negative: number; unclassified: number;
    meaning: "evidence_sentiment_not_topic_polarity" };
  related_topics: Array<{ term_key: string; label: string; shared_mentions: number }>;
  relationship_meaning: "cooccurrence_not_causality";
};

/** Uses the same selected, current, rights-filtered canonical roots as overview.
 * Counts are aggregate metrics, never extrapolated from the evidence page. */
type DetailArgs = Omit<Args, "include_unselected"> & {
  term_key: string; kind?: "topic" | "narrative"; expected_scope_digest: string;
};
export async function loadSignalWorkspaceTopicDetailV1(args: DetailArgs): Promise<SignalWorkspaceTopicDetailV1> {
  const kind = args.kind ?? "topic";
  if (!args.term_key || args.term_key.length > 160 || !args.expected_scope_digest)
    return fail("workspace_topics_detail_request_invalid", 422);
  return transaction(args.database, async client => {
    const ctx = await context(client, args);
    assertTopicContext(ctx, args.term_key, kind);
    const view = await topicsWithin(client, args, ctx);
    return detailWithin(client, args, ctx, view);
  });
}

async function detailWithin(client: PoolClient, args: DetailArgs, ctx: Context, view: SignalWorkspaceOverviewV1): Promise<SignalWorkspaceTopicDetailV1> {
  const kind = args.kind ?? "topic";
  if (!args.term_key || args.term_key.length > 160 || !args.expected_scope_digest)
    return fail("workspace_topics_detail_request_invalid", 422);
  const interest = ctx.defined_interests?.find(item => item.topic.term_key === args.term_key);
  if ((!ctx.generation && !interest && !ctx.concept_membership) || !ctx.native || !displayedTopics(ctx).some(topic => topic.term_key === args.term_key && topic.kind === kind))
    return fail("workspace_topics_topic_unavailable", 404);
  if (!ctx.is_current) return fail("workspace_topics_evidence_stale");
  if (args.expected_scope_digest !== view.scope_digest) return fail("workspace_topics_scope_changed");
  const summary = (await client.query<{ mention_count: number; undated_mentions: number;
    positive: number; neutral: number; negative: number; unclassified: number;
    series: SignalWorkspaceTopicDetailV1["series"];
    related: Array<{ term_key: string; shared_mentions: number }> }>(`${populationSql(Boolean(ctx.imported),Boolean(ctx.defined_interests?.length),ctx.consolidated,ctx.concept_membership,ctx.facet_enabled,checkedProjectionSource(ctx),Boolean(ctx.mass_labeling),populationScope(ctx))},
    topic_roots AS MATERIALIZED (
      SELECT DISTINCT root.root_id,root.published_at,mention.sentiment_score
      FROM period_roots root JOIN memberships member ON member.root_id=root.root_id AND member.term_key=$7
      JOIN mentions mention ON mention.id=root.root_id AND mention.workspace_id=$1::uuid
      WHERE root.metrics
    )
    SELECT count(*)::int mention_count,count(*) FILTER(WHERE published_at IS NULL)::int undated_mentions,
      count(*) FILTER(WHERE sentiment_score > 0.2)::int positive,
      count(*) FILTER(WHERE sentiment_score BETWEEN -0.2 AND 0.2)::int neutral,
      count(*) FILTER(WHERE sentiment_score < -0.2)::int negative,
      count(*) FILTER(WHERE sentiment_score IS NULL)::int unclassified,
      COALESCE((SELECT jsonb_agg(point ORDER BY date) FROM (
        SELECT to_char((published_at AT TIME ZONE $5::text)::date,'YYYY-MM-DD') date,count(*)::int mention_count
        FROM topic_roots WHERE published_at IS NOT NULL GROUP BY (published_at AT TIME ZONE $5::text)::date
      ) point),'[]') series,
      COALESCE((SELECT jsonb_agg(relation ORDER BY shared_mentions DESC,term_key) FROM (
        SELECT member.term_key,count(DISTINCT root.root_id)::int shared_mentions
        FROM topic_roots root JOIN memberships member ON member.root_id=root.root_id
        WHERE member.term_key<>$7 GROUP BY member.term_key
        ORDER BY shared_mentions DESC,member.term_key LIMIT 20
      ) relation),'[]') related
    FROM topic_roots`, [...populationParams(args, ctx), args.term_key])).rows[0]!;
  const labels = new Map(view.terms.filter(term => term.kind === kind).map(term => [term.term_key, term.label]));
  return { contract_version: "signal-workspace-topic-detail-v1", workspace_id: args.workspace_id,
    generation_id: interest?.generation_id ?? ctx.generation?.id ?? null, scope_digest: view.scope_digest, kind, term_key: args.term_key,
    mention_count: summary.mention_count, undated_mentions: summary.undated_mentions, series: summary.series,
    sentiment: { positive: summary.positive, neutral: summary.neutral, negative: summary.negative,
      unclassified: summary.unclassified, meaning: "evidence_sentiment_not_topic_polarity" },
    related_topics: summary.related.flatMap(item => labels.has(item.term_key)
      ? [{ ...item, label: labels.get(item.term_key)! }] : []),
    relationship_meaning: "cooccurrence_not_causality" };
}

/** Stable root UUID keyset. The cursor is only a locator, never authorization. */
type EvidenceArgs = Omit<Args, "include_unselected"> & {
  term_key: string; kind?: "topic" | "narrative"; cursor?: string | null; expected_scope_digest?: string | null; limit?: number;
};
export async function loadSignalWorkspaceTopicEvidenceV1(args: EvidenceArgs): Promise<SignalWorkspaceTopicEvidencePageV1> {
  const kind = args.kind ?? "topic";
  const limit = args.limit ?? 20;
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 50 || !args.term_key || args.term_key.length > 160) return fail("workspace_topics_evidence_request_invalid", 422);
  return transaction(args.database, async client => {
    const ctx = await context(client, args);
    assertTopicContext(ctx, args.term_key, kind);
    const view = ctx.mass_labeling ? await massEvidenceScope(client,args,ctx) : await overview(client, args, ctx);
    return evidenceWithin(client, args, ctx, view);
  });
}

async function evidenceWithin(client: PoolClient, args: EvidenceArgs, ctx: Context, view: Pick<SignalWorkspaceOverviewV1,"scope_digest">): Promise<SignalWorkspaceTopicEvidencePageV1> {
  const kind = args.kind ?? "topic";
  const limit = args.limit ?? 20;
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 50 || !args.term_key || args.term_key.length > 160) return fail("workspace_topics_evidence_request_invalid", 422);
  const interest = ctx.defined_interests?.find(item => item.topic.term_key === args.term_key);
  if ((!ctx.generation && !interest && !ctx.concept_membership) || !ctx.native || !displayedTopics(ctx).some(topic => topic.term_key === args.term_key && topic.kind === kind)) return fail("workspace_topics_topic_unavailable", 404);
  if (!ctx.is_current) return fail("workspace_topics_evidence_stale");
  if (args.expected_scope_digest && args.expected_scope_digest !== view.scope_digest) return fail("workspace_topics_scope_changed");
  let after: string | null = null;
  if (args.cursor) {
    try {
      if (args.cursor.length > 1024) return fail("workspace_topics_cursor_invalid", 422);
      const decoded = JSON.parse(Buffer.from(args.cursor, "base64url").toString("utf8")) as { root_id: string; scope: string; term: string; kind?: "topic" | "narrative" };
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu.test(decoded.root_id)
        || decoded.scope !== view.scope_digest || decoded.term !== args.term_key
        || (decoded.kind !== undefined && decoded.kind !== kind) || (kind === "narrative" && decoded.kind !== "narrative")) return fail("workspace_topics_scope_changed");
      after = decoded.root_id;
    } catch (error) { if (error instanceof SignalWorkspaceTopicsServingError) throw error; return fail("workspace_topics_cursor_invalid", 422); }
  }
  if (ctx.mass_labeling) {
    let afterSample: string | null = null;
    if (args.cursor) {
      const decoded = JSON.parse(Buffer.from(args.cursor,"base64url").toString("utf8")) as {sample_key?:unknown};
      if (typeof decoded.sample_key!=="string" || !/^[a-f0-9]{32}$/u.test(decoded.sample_key))
        return fail("workspace_topics_cursor_invalid",422);
      afterSample=decoded.sample_key;
    }
    const rows=(await client.query<SignalWorkspaceTopicEvidencePageV1["items"][number]&{sample_key:string}>(
      `${populationSql(true,false,false,true,false,undefined,true,populationScope(ctx))},
       selected_topic_roots AS MATERIALIZED (
        SELECT root.root_id,md5($11::text||root.root_id::text) sample_key
        FROM period_roots root JOIN mfp_memberships member ON member.root_id=root.root_id AND member.concept_key=$7
        WHERE root.evidence AND ($8::uuid IS NULL OR (md5($11::text||root.root_id::text),root.root_id)>($9::text,$8::uuid))
        ORDER BY sample_key,root.root_id LIMIT $10
       ) SELECT selected.root_id mention_id,mention.text_clean text,NULL::text quote,'[]'::jsonb forced_abstentions,
         NULL::jsonb evidence_fragment,mention.platform,
         to_char(mention.published_at,'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') occurred_at,mention.url,selected.sample_key
       FROM selected_topic_roots selected JOIN LATERAL (
         SELECT text_clean,platform,published_at,url FROM mentions
         WHERE workspace_id=$1::uuid AND id=selected.root_id OFFSET 0
       ) mention ON true
       ORDER BY selected.sample_key,selected.root_id`,
      [...populationParams(args,ctx),args.term_key,after,afterSample,limit+1,view.scope_digest+args.term_key])).rows;
    const page=rows.slice(0,limit),last=page.at(-1);
    return {contract_version:"signal-workspace-topic-evidence-v1",workspace_id:args.workspace_id,
      generation_id:null,kind,term_key:args.term_key,scope_digest:view.scope_digest,
      items:page.map(({sample_key:_sample,...item})=>item),
      next_cursor:rows.length>limit&&last?Buffer.from(JSON.stringify({root_id:last.mention_id,sample_key:last.sample_key,
        scope:view.scope_digest,term:args.term_key,kind})).toString("base64url"):null};
  }
  if (ctx.concept_membership) {
    const rows=(await client.query<SignalWorkspaceTopicEvidencePageV1["items"][number]>(`${populationSql(Boolean(ctx.imported),false,ctx.consolidated,true,ctx.facet_enabled,checkedProjectionSource(ctx),Boolean(ctx.mass_labeling),populationScope(ctx))}
      SELECT DISTINCT ON(root.root_id) root.root_id mention_id,
        mention.text_clean text,
        CASE WHEN member.evidence_fragment IS NOT NULL THEN signal_topic_utf16_fragment_v1(mention.text_clean,(member.evidence_fragment->>'start')::int,(member.evidence_fragment->>'end')::int) ELSE NULL END quote,
        ${facetForcedAbstentionsSqlV1("facet")} forced_abstentions,
        member.evidence_fragment,mention.platform,to_char(mention.published_at,'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') occurred_at,mention.url
      FROM period_roots root JOIN memberships member ON member.root_id=root.root_id AND member.term_key=$7
      LEFT JOIN mfp_facets facet ON facet.root_id=root.root_id
      JOIN mentions mention ON mention.id=root.root_id AND mention.workspace_id=$1::uuid
      WHERE root.evidence AND ($8::uuid IS NULL OR root.root_id>$8::uuid) ORDER BY root.root_id LIMIT $9`,[...populationParams(args,ctx),args.term_key,after,limit+1])).rows;
    const items=rows.slice(0,limit);
    return {contract_version:"signal-workspace-topic-evidence-v1",workspace_id:args.workspace_id,generation_id:ctx.generation?.id??null,kind,term_key:args.term_key,scope_digest:view.scope_digest,items,
      next_cursor:rows.length>limit?Buffer.from(JSON.stringify({root_id:items.at(-1)!.mention_id,scope:view.scope_digest,term:args.term_key,kind})).toString("base64url"):null};
  }
  if (interest) {
    const rows = (await client.query<SignalWorkspaceTopicEvidencePageV1["items"][number]>(`${populationSql(Boolean(ctx.imported),true,ctx.consolidated,ctx.concept_membership,ctx.facet_enabled,checkedProjectionSource(ctx),Boolean(ctx.mass_labeling),populationScope(ctx))}
      SELECT root.root_id mention_id,
        CASE WHEN assignment.resolution_method='human' THEN left(mention.text_clean,2000)
          ELSE cited.citation->>'quote' END text,NULL::jsonb evidence_fragment,
        mention.platform,to_char(mention.published_at,'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') occurred_at,mention.url,
        CASE WHEN assignment.resolution_method='human' THEN 'human_correction' ELSE 'model_decision' END evidence_origin,
        CASE WHEN assignment.resolution_method='human' THEN NULL::jsonb ELSE jsonb_build_object(
          'role','supports','output_digest',decision.output_digest,
          'decision_digest',decision.decision_digest,'chunk_index',(cited.citation->>'chunk_index')::int,
          'quote_start',(cited.citation->>'quote_start')::int,'quote_end',(cited.citation->>'quote_end')::int,
          'chunk_sha256',cited.citation->>'chunk_sha256') END decision_citation
      FROM period_roots root
      JOIN memberships member ON member.root_id=root.root_id AND member.term_key=$7
      JOIN mentions mention ON mention.id=root.root_id AND mention.workspace_id=$1::uuid
        AND mention.canonical_mention_id=mention.id AND mention.inclusion_status='included'
      JOIN signal_classification_generations generation ON generation.id=$8::uuid
      JOIN LATERAL (SELECT assignment.* FROM signal_classification_assignments assignment
        WHERE assignment.workspace_id=$1::uuid AND assignment.generation_id=$8::uuid
          AND assignment.canonical_root_id=root.root_id AND assignment.taxonomy_term_id=$9::uuid
          AND assignment.disposition='approved' AND assignment.resolution_method IN('model','human')
          AND signal_workspace_classification_assignment_current_v1(assignment,generation)
          AND NOT EXISTS(SELECT 1 FROM signal_classification_assignments correction
            WHERE correction.generation_id=assignment.generation_id
              AND correction.canonical_root_id=assignment.canonical_root_id
              AND correction.taxonomy_term_id=assignment.taxonomy_term_id
              AND correction.resolution_method='human' AND correction.disposition='rejected'
              AND signal_workspace_classification_assignment_current_v1(correction,generation))
        ORDER BY (assignment.resolution_method='human') DESC,assignment.created_at DESC,assignment.id DESC
        LIMIT 1) assignment ON true
      LEFT JOIN signal_interest_decision_root_evidence_v1 decision ON decision.id=assignment.interest_decision_evidence_id
        AND decision.owner_id IN (SELECT id FROM signal_interest_decision_owners_v1
          WHERE workspace_id=$1::uuid AND generation_id=$8::uuid AND status='completed')
        AND decision.root_id=root.root_id AND decision.term_key=$7 AND decision.verdict='belongs'
        AND decision.asset_sha256=mention.text_clean_sha256
        AND decision.output_digest=assignment.interest_output_digest
        AND decision.decision_digest=assignment.evidence_digest
      LEFT JOIN signal_interest_decision_calls_v1 receipt ON receipt.id=decision.call_id
        AND receipt.status='settled' AND receipt.validation_status='accepted'
        AND receipt.output_digest=decision.output_digest
      LEFT JOIN LATERAL (SELECT c.value citation FROM jsonb_array_elements(decision.citations) AS c(value)
        WHERE c.value->>'role'='supports' ORDER BY (c.value->>'chunk_index')::int,
          (c.value->>'quote_start')::int LIMIT 1) cited ON true
      WHERE root.evidence AND ($10::uuid IS NULL OR root.root_id>$10::uuid)
        AND (assignment.resolution_method='human' OR (receipt.id IS NOT NULL AND cited.citation IS NOT NULL))
      ORDER BY root.root_id LIMIT $11`, [...populationParams(args, ctx), args.term_key,
        interest.generation_id, interest.selection.taxonomy_term_id, after, limit + 1])).rows;
    const items = rows.slice(0, limit);
    return { contract_version: "signal-workspace-topic-evidence-v1", workspace_id: args.workspace_id,
      generation_id: interest.generation_id, kind, term_key: args.term_key, scope_digest: view.scope_digest, items,
      next_cursor: rows.length > limit ? Buffer.from(JSON.stringify({ root_id: items.at(-1)!.mention_id,
        scope: view.scope_digest, term: args.term_key, kind })).toString("base64url") : null };
  }
  const rows = (await client.query<SignalWorkspaceTopicEvidencePageV1["items"][number]>(`${populationSql(Boolean(ctx.imported),Boolean(ctx.defined_interests?.length),ctx.consolidated,ctx.concept_membership,ctx.facet_enabled,checkedProjectionSource(ctx),Boolean(ctx.mass_labeling),populationScope(ctx))}
    SELECT root.root_id mention_id,CASE WHEN member.evidence_fragment IS NOT NULL THEN signal_topic_utf16_fragment_v1(mention.text_clean,
      (member.evidence_fragment->>'start')::int,(member.evidence_fragment->>'end')::int) ELSE left(mention.text_clean,2000) END text,
      member.evidence_fragment,mention.platform,
      to_char(mention.published_at,'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') occurred_at,mention.url
    FROM period_roots root JOIN memberships member ON member.root_id=root.root_id AND member.term_key=$7
    JOIN mentions mention ON mention.id=root.root_id AND mention.workspace_id=$1::uuid
    JOIN source_generation generation ON generation.id=$2::uuid
    JOIN signal_corpus_preparation_items prepared ON prepared.workspace_id=$1::uuid
      AND prepared.run_id=generation.preparation_run_id AND prepared.root_id=root.root_id
    WHERE root.evidence AND ($8::uuid IS NULL OR root.root_id>$8::uuid)
      AND prepared.asset_sha256=mention.text_clean_sha256
    ORDER BY root.root_id LIMIT $9`, [...populationParams(args, ctx), args.term_key, after, limit + 1])).rows;
  const items = rows.slice(0, limit);
  return { contract_version: "signal-workspace-topic-evidence-v1", workspace_id: args.workspace_id,
    generation_id: ctx.generation!.id, kind, term_key: args.term_key, scope_digest: view.scope_digest, items,
    next_cursor: rows.length > limit ? Buffer.from(JSON.stringify({ root_id: items.at(-1)!.mention_id,
      scope: view.scope_digest, term: args.term_key, kind })).toString("base64url") : null };
}

export type SignalWorkspaceTopicReadBundleV1 = {
  contract_version: "signal-workspace-topic-read-bundle-v1";
  overview: SignalWorkspaceOverviewV1;
  detail: SignalWorkspaceTopicDetailV1 | null;
  evidence: SignalWorkspaceTopicEvidencePageV1 | null;
};

export type MassLabelingConsumerEvidencePageV1={contract_version:"mass-labeling-consumer-evidence-v1";
  workspace_id:string;scope_digest:string;choice:"trigger"|"barrier";
  items:Array<{mention_id:string;text:string;platform:string|null;occurred_at:string|null;url:string|null}>;
  next_cursor:string|null};
/** Examples use the exact lexical and voice predicates of the consumer indicators. */
export async function loadMassLabelingConsumerEvidenceV1(args:Omit<Args,"include_unselected">&{
  choice:"trigger"|"barrier";limit?:number;cursor?:string|null;expected_scope_digest?:string|null;
}):Promise<MassLabelingConsumerEvidencePageV1>{
  const limit=args.limit??20;
  if(!["trigger","barrier"].includes(args.choice)||!Number.isSafeInteger(limit)||limit<1||limit>50)
    return fail("workspace_topics_evidence_request_invalid",422);
  return transaction(args.database,async client=>{
    const ctx=await context(client,args);
    if(!ctx.mass_labeling||!ctx.is_current)return fail("workspace_topics_evidence_stale");
    const view=await massEvidenceScope(client,args,ctx);
    if(args.expected_scope_digest&&args.expected_scope_digest!==view.scope_digest)return fail("workspace_topics_scope_changed");
    let after:string|null=null,sample:string|null=null;
    if(args.cursor){
      try{
        if(args.cursor.length>1024)return fail("workspace_topics_cursor_invalid",422);
        const c=JSON.parse(Buffer.from(args.cursor,"base64url").toString("utf8"));
        if(c.scope!==view.scope_digest||c.choice!==args.choice)return fail("workspace_topics_scope_changed");
        if(typeof c.root_id!=="string"||!mentionUuid.test(c.root_id)||typeof c.sample_key!=="string"
          ||!/^[a-f0-9]{32}$/u.test(c.sample_key))return fail("workspace_topics_cursor_invalid",422);
        after=c.root_id;sample=c.sample_key;
      }catch(error){if(error instanceof SignalWorkspaceTopicsServingError)throw error;return fail("workspace_topics_cursor_invalid",422);}
    }
    const consumer=signalConsumerAnswerSqlV1(ctx,"root");
    const rows=(await client.query<MassLabelingConsumerEvidencePageV1["items"][number]&{sample_key:string}>(
      `${populationSql(true,false,false,false,false,undefined,true,populationScope(ctx),false)},
       reviewed_consumers AS MATERIALIZED(
        SELECT root.root_id,
          (${consumer.answer}->'probabilities'->>$7)::double precision probability
        FROM period_roots root
        JOIN signal_mass_labeling_category_matches lexical ON lexical.workspace_id=$1::uuid AND lexical.policy_revision=$11::int AND lexical.root_id=root.root_id AND lexical.matched
        JOIN signal_mass_labeling_results prior ON prior.map_id=$2::uuid AND prior.root_id=root.root_id
        LEFT JOIN signal_mass_labeling_r13_results review ON review.workspace_id=$1::uuid AND review.map_id=$2::uuid AND review.root_id=root.root_id${consumer.joins}
        WHERE root.metrics AND root.evidence AND root.conversation_segment='conversation'
          AND prior.probabilities#>>'{voice,choice}'='individual' AND (prior.probabilities#>>'{promotion,noul}')::double precision<=0.7
          AND ${consumer.answer}->>'choice'=$7
       ), selected_consumers AS MATERIALIZED (
        SELECT root_id,md5($12::text||root_id::text) sample_key
        FROM reviewed_consumers WHERE probability${consumer.over} AND ($8::uuid IS NULL OR (md5($12::text||root_id::text),root_id)>($9::text,$8::uuid))
        ORDER BY sample_key,root_id LIMIT $10
       ) SELECT selected.root_id mention_id,mention.text_clean text,mention.platform,
         to_char(mention.published_at,'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') occurred_at,mention.url,selected.sample_key
       FROM selected_consumers selected JOIN LATERAL (
         SELECT text_clean,platform,published_at,url FROM mentions
         -- Keep the bounded lookup after LIMIT even with nested loops disabled.
         WHERE workspace_id=$1::uuid AND id=selected.root_id OFFSET 0
       ) mention ON true
       ORDER BY selected.sample_key,selected.root_id`,
      [...populationParams(args,ctx),args.choice,after,sample,limit+1,ctx.mass_study_policy?.revision??0,view.scope_digest+args.choice])).rows;
    const page=rows.slice(0,limit),last=page.at(-1);
    return {contract_version:"mass-labeling-consumer-evidence-v1",workspace_id:args.workspace_id,scope_digest:view.scope_digest,choice:args.choice,
      items:page.map(({sample_key:_sample,...row})=>row),next_cursor:rows.length>limit&&last?Buffer.from(JSON.stringify({
        scope:view.scope_digest,choice:args.choice,root_id:last.mention_id,sample_key:last.sample_key})).toString("base64url"):null};
  });
}
function assertTopicContext(ctx: Context, term: string, kind: "topic" | "narrative") {
  const interest = ctx.defined_interests?.find(item => item.topic.term_key === term);
  if ((!ctx.generation && !interest && !ctx.concept_membership) || !ctx.native
    || !displayedTopics(ctx).some(topic => topic.term_key === term && topic.kind === kind))
    return fail("workspace_topics_topic_unavailable", 404);
  if (!ctx.is_current) return fail("workspace_topics_evidence_stale");
}
/** Default callers receive a complete authorized snapshot. Studio can defer
 * the mass map's inspection while rendering its initial overview. */
export async function loadSignalWorkspaceTopicsPageV1(args: Args & { defer_mass_inspection?: boolean }): Promise<SignalWorkspaceTopicReadBundleV1 | null> {
  return transaction(args.database, async client => {
    const ctx = reuseProjectionSource(await context(client, args));
    if (!ctx.native) return null;
    const view = await topicsWithin(client, args, ctx);
    const term = view.source === "workspace_imported" ? null : view.terms.find(item => item.kind !== "narrative");
    if (!term || !view.is_current || (ctx.mass_labeling && args.defer_mass_inspection === true))
      return { contract_version: "signal-workspace-topic-read-bundle-v1", overview: view, detail: null, evidence: null };
    const selected = { ...args, term_key: term.term_key, kind: "topic" as const, expected_scope_digest: view.scope_digest, limit: 25 };
    assertTopicContext(ctx, selected.term_key, selected.kind);
    const detail = await detailWithin(client, selected, ctx, view);
    const evidence = await evidenceWithin(client, selected, ctx, view);
    return { contract_version: "signal-workspace-topic-read-bundle-v1", overview: view, detail, evidence };
  });
}
/** Topic changes retain the same digest and root-keyset checks as separate reads. */
export async function loadSignalWorkspaceTopicReadBundleV1(args: DetailArgs & EvidenceArgs): Promise<SignalWorkspaceTopicReadBundleV1> {
  const kind = args.kind ?? "topic", limit = args.limit ?? 25;
  if (!args.term_key || args.term_key.length > 160 || !args.expected_scope_digest
    || !Number.isSafeInteger(limit) || limit < 1 || limit > 50)
    return fail("workspace_topics_detail_request_invalid", 422);
  return transaction(args.database, async client => {
    const ctx = reuseProjectionSource(await context(client, args));
    assertTopicContext(ctx, args.term_key, kind);
    const view = await topicsWithin(client, args, ctx);
    const detail = await detailWithin(client, args, ctx, view);
    const evidence = await evidenceWithin(client, { ...args, limit }, ctx, view);
    return { contract_version: "signal-workspace-topic-read-bundle-v1", overview: view, detail, evidence };
  });
}

const mentionUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;
type MentionsCursor = { version: 1; order?:string; root_id: string; occurred_at: string | null; scope: string; offset: number };
function mentionsRequest(args: SignalWorkspaceMentionsArgsV1) {
  const limit = args.limit ?? 50, direction = args.sort_direction ?? "desc";
  if (!mentionUuid.test(args.workspace_id) || !mentionUuid.test(args.actor_user_id)
    || !Number.isSafeInteger(limit) || limit < 1 || limit > 100 || !["asc", "desc"].includes(direction)
    || args.topic != null && (typeof args.topic !== "string" || !/^t[a-f0-9]{32}$/u.test(args.topic))
    || args.sentiment !== undefined && (typeof args.sentiment !== "string" || !Object.hasOwn(sentimentPredicates, args.sentiment))
    || args.author != null && (typeof args.author !== "string" || !args.author.trim() || args.author.length > 120 || args.author.includes("\0"))
    || args.language != null && (typeof args.language !== "string" || !/^[A-Za-z][A-Za-z0-9_-]{0,11}$/u.test(args.language))
    || args.search_query != null && (typeof args.search_query !== "string" || args.search_query.length > 300 || args.search_query.includes("\0"))
    || args.platforms !== undefined && (!Array.isArray(args.platforms) || args.platforms.length > 32
      || args.platforms.some(value => typeof value !== "string" || !value.trim() || value.length > 100 || value.includes("\0")))
    || args.conversation_segment !== undefined && !["all","conversation","advertising","hashtags"].includes(args.conversation_segment)
    || !signalMentionAttributeFilterValuesV1(args)
    || args.focus_mention_id != null && (!mentionUuid.test(args.focus_mention_id) || args.cursor != null)
    || args.expected_scope_digest != null && !/^sha256:[a-f0-9]{64}$/u.test(args.expected_scope_digest))
    return fail("workspace_mentions_request_invalid", 422);
  const filters = { date_from: parseDate(args.date_from), date_to: parseDate(args.date_to), timezone: parseTimezone(args.timezone),
    conversation_segment: args.conversation_segment ?? "all",
    ...(args.topic ? {topic:args.topic} : {}),
    ...(args.sentiment ? {sentiment:args.sentiment} : {}),
    ...(args.author ? { author: args.author.trim() } : {}), ...(args.language ? { language: args.language } : {}),
    search_query: args.search_query?.trim() || null,
    platforms: [...new Set((args.platforms ?? []).map(value => value.trim().toLowerCase()))].sort(),
    // A filter that was not asked for is not part of the request: a list without it keeps the scope it always had.
    ...signalMentionAttributeFilterValuesV1(args)! };
  if (filters.date_from && filters.date_to && filters.date_from > filters.date_to) return fail("workspace_topics_date_invalid", 422);
  let cursor: MentionsCursor | null = null;
  if (args.cursor != null) {
    try {
      if (typeof args.cursor !== "string" || args.cursor.length > 2048 || !/^[a-zA-Z0-9_-]+$/u.test(args.cursor))
        return fail("workspace_mentions_cursor_invalid", 422);
      const decoded: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.from(args.cursor, "base64url")));
      if (!decoded || typeof decoded !== "object" || Array.isArray(decoded)) return fail("workspace_mentions_cursor_invalid", 422);
      const row = decoded as MentionsCursor;
      if (Object.keys(row).sort().join(",") !== (row.order !== undefined ? "occurred_at,offset,order,root_id,scope,version" : "occurred_at,offset,root_id,scope,version")
        || (row.order !== undefined && (typeof row.order!=="string" || !/^sha256:[a-f0-9]{64}$/u.test(row.order))) || row.version !== 1
        || typeof row.root_id !== "string" || !mentionUuid.test(row.root_id)
        || typeof row.scope !== "string" || !/^sha256:[a-f0-9]{64}$/u.test(row.scope)
        || !Number.isSafeInteger(row.offset) || row.offset < 0 || row.offset > Number.MAX_SAFE_INTEGER - limit
        || row.occurred_at !== null && (typeof row.occurred_at !== "string"
          || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/u.test(row.occurred_at)
          || !Number.isFinite(Date.parse(row.occurred_at))
          || new Date(row.occurred_at).toISOString().slice(0, 10) !== row.occurred_at.slice(0, 10))) return fail("workspace_mentions_cursor_invalid", 422);
      if (Boolean(filters.search_query) !== (row.order !== undefined)) return fail("workspace_mentions_scope_changed");
      cursor = { ...row, root_id: row.root_id.toLowerCase() };
    } catch (error) { if (error instanceof SignalWorkspaceTopicsServingError) throw error; return fail("workspace_mentions_cursor_invalid", 422); }
  }
  return { limit, direction, filters, cursor, focus: args.focus_mention_id?.toLowerCase() ?? null };
}

/** A global population, independent of selected Topics. Computed text requires
 * its prepared SHA. Imported text uses current canonical bytes protected by the
 * exact digest constraint installed in SQL0167–0169; no prepared artifact exists.
 * Text rights are checked before searching or returning canonical content.
 * Only root metadata is materialized; complete document bodies stay in Postgres. */
const mentionRootsSql = (imported = false, facetEnabled = false, segment: SignalConversationSegmentV1 = "all",
  massLabeling = false, importFacts = false, building = false) => `${massLabeling && importFacts ? studioMentions(segment) : populationSql(imported,false,false,false,facetEnabled,undefined,massLabeling,segment,false,false,true,false,importFacts,building)}, mention_roots AS MATERIALIZED (
  ${importFacts ? "SELECT * FROM period_roots" : `  SELECT checked.*,hashtextextended(ROW(checked.root_id,checked.metrics,checked.evidence,
    checked.text_valid,checked.text_digest,checked.lang,extract(epoch FROM checked.published_at),checked.platform)::text,0::bigint) population_hash
  FROM (
    ${imported && !massLabeling ? `SELECT mention.root_id,mention.metrics,mention.evidence,mention.published_at,mention.resolution_state,
      mention.has_unresolved_topics,trim(mention.language::text) lang,COALESCE(mention.resolved_platform,mention.platform) platform,
      mention.text_clean_sha256 text_digest,
      CASE WHEN mention.evidence THEN mention.text_clean_sha256 IS NOT NULL ELSE false END text_valid
    FROM period_roots mention` : `SELECT root.*,trim(mention.language::text) lang,COALESCE(mention.resolved_platform,mention.platform) platform,mention.text_clean_sha256 text_digest,
      CASE WHEN root.evidence THEN COALESCE(prepared.asset_sha256=mention.text_clean_sha256,false) ELSE false END text_valid
    FROM period_roots root JOIN mass_mentions mention ON mention.id=root.root_id AND mention.workspace_id=$1::uuid
    JOIN ${massLabeling ? "signal_mass_labeling_maps" : "source_generation"} generation ON ${massLabeling ? "generation.id=$2::uuid AND generation.workspace_id=$1::uuid" : "true"}
    LEFT JOIN signal_corpus_preparation_items prepared ON prepared.workspace_id=$1::uuid
      AND prepared.run_id=generation.preparation_run_id AND prepared.root_id=root.root_id`}
  ) checked
`}
)`;

export async function rebuildPlainImportFacts(client: Pick<PoolClient, "query">, workspace: string) {
  await client.query("DELETE FROM public.signal_import_root_facts WHERE workspace_id=$1", [workspace]);
  // On a worker, a materialized mass_mentions has no index on the
  // canonical id. An underestimated import can rescan it once per root.
  // Inline only in the builder, keeping exactly the reader's rights and hash.
  await client.query(`${mentionRootsSql(true,false,"all",false,false,true)}
    INSERT INTO public.signal_import_root_facts
      (workspace_id,root_id,published_at,lang,platform,metrics,evidence,text_valid,population_hash)
    SELECT $1,root_id,published_at,lang,platform,metrics,evidence,text_valid,population_hash FROM mention_roots`,
    [workspace,null,null,null,"UTC","[]"]);
  return (await client.query<{digest:string}>(SIGNAL_WORKSPACE_RIGHTS_DIGEST_SQL_V1,[workspace])).rows[0]!.digest;
}

const mentionsPopulationSql = (imported = false,facetEnabled = false,search: boolean|{mode:ReturnType<typeof queryMode>;parameter:number|null} = false,segment: SignalConversationSegmentV1 = "all",massLabeling=false,attributes: { map_id: string; condition: string } | null = null, author = false, topic = "", importFacts = false, sentiment?: MentionSentiment) => `${mentionRootsSql(imported,facetEnabled,segment,massLabeling,importFacts)}, visible_mentions AS MATERIALIZED (
  SELECT root.root_id,root.published_at,root.lang,root.platform,root.resolution_state,root.has_unresolved_topics
  FROM mention_roots root WHERE root.metrics AND root.evidence AND root.text_valid
), ${topic ? `selected_members AS MATERIALIZED (${topic}),` : ""} ${search ? "eligible AS NOT" : "filtered_mentions AS"} MATERIALIZED (
  SELECT root.* FROM visible_mentions root
  ${topic ? "JOIN selected_members member ON member.root_id=root.root_id" : ""} ${author || sentiment ? "JOIN mentions mention ON mention.id=root.root_id AND mention.workspace_id=$1::uuid" : ""}
  ${attributes ? `LEFT JOIN signal_mass_labeling_root_attributes kept ON kept.map_id='${attributes.map_id}'::uuid AND kept.root_id=root.root_id` : ""}
  WHERE ${search ? "true" : "$7::text IS NULL"}
    ${sentiment ? "AND " + sentimentPredicates[sentiment] : ""}
    AND ($13::text IS NULL OR root.lang=$13)
    AND ${author ? "strpos(lower(mention.source_author_label),lower($14::text))>0" : "$14::text IS NULL"}
    AND (cardinality($8::text[])=0 OR lower(btrim(root.platform))=ANY($8::text[]))${attributes ? `
    AND ${attributes.condition}` : ""}
)${search?`, ${typeof search==="object"?searchSql(search.mode,search.parameter):searchSql("hybrid",null)}${rankedSql}`:""}`;
/**
 * The list's statement for the two per-mention filters: a join on what is kept for the map the brand is served from,
 * and their condition, in the same list the page, its total and its cursor are read from. A mention the map does not
 * hold has no country and no label yet. Without a map, or without a filter, the statement is the one it always was.
 * Exported so the statement is tested as it is sent.
 */
function mentionsPopulationForCut(flags: { imported: boolean; facet_enabled: boolean; search: boolean|{mode:ReturnType<typeof queryMode>;parameter:number|null}; segment: SignalConversationSegmentV1;
  mass_labeling: boolean }, map_id: string | null, filters: AttributeFilters & {author?:string;sentiment?:MentionSentiment}, topic = "", importFacts = false) {
  const condition = map_id ? signalMentionKeptConditionSqlV1({ country: "kept.country", category_focus: "COALESCE(kept.category_focus,'undetermined')",
    names_category: signalMentionNamesCategorySqlV1({ workspace: "$1::uuid", root: "root.root_id" }) }, filters) : null;
  if (map_id && !mentionUuid.test(map_id)) throw new Error("mention_attribute_map_invalid");
  return mentionsPopulationSql(flags.imported, flags.facet_enabled, flags.search, flags.segment, flags.mass_labeling,
    map_id && condition ? { map_id: map_id.toLowerCase(), condition } : null, Boolean(filters.author), topic, importFacts, filters.sentiment);
}
export function signalMentionsPopulationSqlV1(flags: Parameters<typeof mentionsPopulationForCut>[0], map_id: string | null, filters: AttributeFilters) {
  return mentionsPopulationForCut(flags, map_id, filters);
}
type MentionsSummary = {
  metric_denominator: number; evidence_visible_total: number; total_count: number;
  withheld_evidence_count: number; integrity_withheld_count: number; rights_digest: string;
  population_fingerprint_xor: string; population_fingerprint_sum: string;
  date_from: string | null; date_to: string | null; available_platforms: string[]; available_languages?: string[]; cursor_exists: boolean; cursor_offset: number;
};

/** List or focus only roots in the same current native generation as Signal.
 * Cursor data locates a page; every request repeats scope and rights checks. */
export function loadSignalWorkspaceMentionsV1(args: SignalWorkspaceMentionsArgsV1 & { imported_fallback: true }): Promise<SignalWorkspaceMentionsResultV1 | null>;
export function loadSignalWorkspaceMentionsV1(args: SignalWorkspaceMentionsArgsV1 & { imported_fallback?: false }): Promise<SignalWorkspaceMentionsPageV1 | null>;
export function loadSignalWorkspaceMentionsV1(args: SignalWorkspaceMentionsArgsV1): Promise<SignalWorkspaceMentionsResultV1 | null>;
export async function loadSignalWorkspaceMentionsV1(args: SignalWorkspaceMentionsArgsV1): Promise<SignalWorkspaceMentionsResultV1 | null> {
  return readMentionCut(args);
}

// Internal worker entry. Never request another embedding. Replay the original
// ordering receipt and fail if the signed-in reader would see a different cut.
export type ExportSelection=(client:PoolClient,map:string|null,sql:string,params:unknown[])=>Promise<void>;
export async function readMentionCut(args: SignalWorkspaceMentionsArgsV1 & {
  rootKeysOnly?:boolean;
  // Server-only resolver. Native generation, authorization and evidence stay current.
  studyMap?:(db:PoolClient,current:string)=>Promise<string>;
}, sink?: ExportSelection, order?:string): Promise<SignalWorkspaceMentionsResultV1 | null> {
  const request = mentionsRequest(args);
  const text=request.filters.search_query;
  const neighbors=text ? (await queryNeighbors(sink?{...args,embed:undefined}:args,text,order??request.cursor?.order) ?? []) : [];
  const access = { database: args.database, workspace_id: args.workspace_id.toLowerCase(), actor_user_id: args.actor_user_id.toLowerCase(),
    date_from: request.filters.date_from, date_to: request.filters.date_to, timezone: request.filters.timezone,
    conversation_segment: args.conversation_segment,
    imported_fallback: args.imported_fallback };
  return transaction(args.database, async client => {
    if (args.studyLimits) await client.query(studyReadLimits);
    const ctx = await mentionsContext(client, access);
    if (!ctx.native) return null;
    if (!ctx.generation && !ctx.imported) return fail("workspace_mentions_generation_unavailable", 404);
    if (!ctx.is_current) return fail("workspace_mentions_stale");
    // The transaction wrapper disables nested loops and JIT before this query:
    // skewed workspace estimates otherwise choose a quadratic plan and compile it.
    // Empty visible_terms intentionally avoids every membership/selection join.
    const params = [access.workspace_id, ctx.mass_labeling?.id ?? ctx.generation?.id ?? null, ctx.filters.date_from, ctx.filters.date_to, ctx.filters.timezone, "[]",
      request.filters.search_query, request.filters.platforms];
    const direction = request.direction === "asc" ? "ASC" : "DESC", operator = request.direction === "asc" ? ">" : "<";
    const before = request.direction === "asc" ? "<" : ">";
    const facetEnabled=await signalWorkspaceFeatureEnabledV1({queryable:client,workspace_id:access.workspace_id,feature:"mention_facets"});
    // Country and «about the category» are read from what is kept per mention of the map the brand is served from.
    // The list of every mention is not tied to a map, so the map is looked up here; without one there is nothing to filter by.
    const wantsAttributes = Boolean(args.with_attributes || args.topic || request.filters.countries || request.filters.category_focus);
    const servingMapId = !wantsAttributes ? null : ctx.mass_labeling?.id ?? (await signalWorkspaceFeatureEnabledV1({queryable:client,workspace_id:access.workspace_id,feature:"mass_labeling"})
      ? (await loadMassLabelingServingContextV1(client, access.workspace_id))?.map.id ?? null : null);
    const attributeMapId = servingMapId && args.studyMap ? await args.studyMap(client,servingMapId) : servingMapId;
    if (attributeMapId && !mentionUuid.test(attributeMapId)) return fail("workspace_mentions_request_invalid",422);
    const kept = attributeMapId ? await loadSignalMentionAttributeStateV1(client, { workspace_id: access.workspace_id, map_id: attributeMapId }) : null;
    if (!attributeMapId) { const { countries: _countries, category_focus: _focus, ...plain } = request.filters; request.filters = plain; }
    // Resolve public topic handles inside the same authorized snapshot as the list.
    // Scope and text permission still come from visible_mentions, even on a cache hit.
    const available_topics: NonNullable<SignalWorkspaceMentionsPageV1["available_topics"]> = [];
    let topicSql = "";
    const topicArgs: unknown[] = [];
    if (attributeMapId && (args.with_attributes || args.topic)) {
      const { signalListeningEditsInternalsV1: edits } = await import("./signal-listening-edits");
      const { listeningWords, mapHandle } = await import("./signal-listening-public");
      const map = await edits.finalMap(client, access.workspace_id,args.studyMap ? attributeMapId : null);
      if (map && map.base_map_id === attributeMapId) {
        let selected: string | undefined;
        for (const item of map.catalog) {
          if (map.merged.has(item.topic_key)) continue;
          const key = mapHandle(access.workspace_id, "t", item.topic_key);
          if (args.topic === key) selected = item.topic_key;
          available_topics.push({key, name: listeningWords({en:item.localization.en.name,es:item.localization.es.name})});
        }
        if (selected) {
          const { topicFactStamp } = await import("./signal-topic-facts");
          if ((await topicFactStamp(client, access.workspace_id, map))?.current) {
            topicSql = `SELECT root_id FROM ${publishedTopicFacts} AS published WHERE workspace_id=$1 AND map_id=$15
              AND metrics AND evidence AND $16::text=ANY(topic_keys)`;
            topicArgs.push(map.base_map_id, selected);
          } else {
            const { SIGNAL_LISTENING_VALID_JOIN_SETTING_V1 } = await import("./signal-listening-cycle");
            await client.query(SIGNAL_LISTENING_VALID_JOIN_SETTING_V1);
            // The shared membership query reserves $1 for workspace and $2–6 for the map cut.
            const effective = edits.EFFECTIVE.replace(/\$([2-6])\b/gu, (_, n) => "$" + (Number(n) + 13));
            topicSql = `WITH ${effective} SELECT DISTINCT root_id FROM effective WHERE topic_key=$20::text`;
            topicArgs.push(map.base_map_id, map.round_id, map.policy.approval, ...edits.pairs(map.merged), selected);
          }
        }
      }
    }
    if (args.topic && !topicSql) return fail("workspace_mentions_topic_unavailable", 404);
    const search=text && {mode:queryMode(text),parameter:neighbors.length?15+topicArgs.length:null} as const;
    const population = mentionsPopulationForCut({ imported: Boolean(ctx.imported), facet_enabled: facetEnabled, search: search || false,
      segment: request.filters.conversation_segment, mass_labeling: Boolean(ctx.mass_labeling) }, attributeMapId, request.filters, topicSql, Boolean(ctx.studio) || await currentImportFacts(client,args.workspace_id,ctx));
    const keptRow = attributeMapId ? `LEFT JOIN signal_mass_labeling_root_attributes kept_row ON kept_row.map_id='${attributeMapId.toLowerCase()}'::uuid AND kept_row.root_id=root.root_id` : "";
    const result = await client.query<MentionsSummary & { item: SignalWorkspaceMentionV1 | null; focus_only: boolean | null }>(`${population},
      summary AS MATERIALIZED (
      SELECT count(*) FILTER(WHERE root.metrics)::int metric_denominator,
        count(*) FILTER(WHERE root.metrics AND root.evidence AND root.text_valid)::int evidence_visible_total,
        (SELECT count(*)::int FROM filtered_mentions) total_count,
        count(*) FILTER(WHERE root.metrics AND NOT root.evidence)::int withheld_evidence_count,
        count(*) FILTER(WHERE root.metrics AND root.evidence AND NOT root.text_valid)::int integrity_withheld_count,
        'sha256:'||encode(sha256(convert_to(COALESCE((SELECT string_agg(jsonb_build_array(id,data_source_id,metrics,evidence)::text,
          '' ORDER BY id) FROM authorized_imports),''),'UTF8')),'hex') rights_digest,
        COALESCE(bit_xor(root.population_hash),0)::text population_fingerprint_xor,
        COALESCE(sum(root.population_hash::numeric),0)::text population_fingerprint_sum,
        (SELECT to_char((min(published_at) AT TIME ZONE $5::text)::date,'YYYY-MM-DD') FROM all_roots WHERE metrics) date_from,
        (SELECT to_char((max(published_at) AT TIME ZONE $5::text)::date,'YYYY-MM-DD') FROM all_roots WHERE metrics) date_to,
        ARRAY(SELECT DISTINCT lower(btrim(platform)) FROM visible_mentions
          WHERE platform IS NOT NULL AND btrim(platform)<>'' ORDER BY 1) available_platforms,
        ARRAY(SELECT DISTINCT lang FROM visible_mentions WHERE lang ~ '^[A-Za-z][A-Za-z0-9_-]{0,11}$' ORDER BY 1) available_languages,
        ($9::uuid IS NULL OR EXISTS(SELECT 1 FROM filtered_mentions cursor_root WHERE cursor_root.root_id=$9::uuid
          AND cursor_root.published_at IS NOT DISTINCT FROM $10::timestamptz)) cursor_exists,
        ${search ? `(SELECT search_position::int FROM filtered_mentions WHERE root_id=$9::uuid)` :
        `(SELECT count(*)::int FROM filtered_mentions prior WHERE $9::uuid IS NOT NULL AND
          (($10::timestamptz IS NULL AND (prior.published_at IS NOT NULL OR prior.root_id<=$9::uuid))
           OR ($10::timestamptz IS NOT NULL AND (prior.published_at ${before} $10::timestamptz
             OR (prior.published_at=$10::timestamptz AND prior.root_id<=$9::uuid)))))`} cursor_offset
      FROM mention_roots root
    ), page AS MATERIALIZED (
      SELECT root.* FROM filtered_mentions root
      WHERE ${search ? `($9::uuid IS NULL OR root.search_position>(SELECT cursor_offset FROM summary))
      ORDER BY root.search_position` : `($9::uuid IS NULL OR ($10::timestamptz IS NULL AND root.published_at IS NULL AND root.root_id>$9::uuid)
        OR ($10::timestamptz IS NOT NULL AND (root.published_at IS NULL OR root.published_at ${operator} $10::timestamptz
          OR (root.published_at=$10::timestamptz AND root.root_id>$9::uuid))))
      ORDER BY root.published_at ${direction} NULLS LAST,root.root_id ASC`} LIMIT $12
    ), selected AS MATERIALIZED (
      SELECT root.*,false focus_only FROM page root
      UNION ALL
      SELECT root.*,true focus_only FROM filtered_mentions root
      WHERE $11::uuid IS NOT NULL AND root.root_id=$11::uuid
        AND NOT EXISTS(SELECT 1 FROM page listed WHERE listed.root_id=root.root_id)
    ) SELECT summary.*,
      CASE WHEN root.root_id IS NULL THEN NULL ELSE jsonb_build_object(
        'mention_id',root.root_id,'occurred_at',to_char(root.published_at,'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
        'author',mention.source_author_label,'text_snippet',left(mention.text_clean,2000),'text_truncated',char_length(mention.text_clean)>2000,
        'title',mention.title,'url',mention.url,'platform',root.platform,'language',mention.language,
        ${attributeMapId ? `'country',CASE WHEN kept_row.root_id IS NULL THEN mention.country ELSE kept_row.country END,
        'country_source',kept_row.country_source,'category_focus',COALESCE(kept_row.category_focus,'undetermined'),` : "'country',mention.country,"}
        'content_type',mention.content_type,'engagement',CASE WHEN jsonb_typeof(mention.engagement)='object' THEN mention.engagement ELSE '{}'::jsonb END,
        'thread_key',COALESCE(NULLIF(mention.raw_metadata->'row'->>'thread id',''),mention.id::text),
        'resolution_state',root.resolution_state,'has_unresolved_topics',root.has_unresolved_topics) END item,
      root.focus_only
      FROM summary LEFT JOIN selected root ON true
      ${keptRow}
      -- OFFSET 0 keeps the text lookup correlated to the already bounded page.
      -- A global hash/merge join would scan the full text relation for 51 rows.
      LEFT JOIN LATERAL (
        SELECT mention.* FROM mentions mention
        WHERE mention.id=root.root_id AND mention.workspace_id=$1::uuid OFFSET 0
      ) mention ON true
      ORDER BY root.focus_only NULLS LAST,${search?"root.search_position":"root.published_at "+direction+" NULLS LAST,root.root_id ASC"}`,
      [...params, request.cursor?.root_id ?? null, request.cursor?.occurred_at ?? null, request.focus, request.limit + 1, request.filters.language ?? null, request.filters.author ?? null, ...topicArgs,...(neighbors.length?[neighbors]:[])]);
    const summary = result.rows[0]!;
    const basis = { contract_version: "signal-workspace-mentions-v1", workspace: access.workspace_id, actor: access.actor_user_id,
      ...(ctx.generation ? { generation: ctx.generation.id, finalized_digest: ctx.generation.finalized_digest, input_revision: ctx.generation.current_revision }
        : { source: "workspace_imported", imported: ctx.imported }),
      rights: summary.rights_digest, population: {
        fingerprint: { xor: summary.population_fingerprint_xor, sum: summary.population_fingerprint_sum },
        metric_denominator: summary.metric_denominator, evidence_visible_total: summary.evidence_visible_total,
        withheld_evidence_count: summary.withheld_evidence_count, integrity_withheld_count: summary.integrity_withheld_count
      }, filters: request.filters };
    const scope = hash({ ...basis, direction: request.direction, ...(text ? {search:orderDigest(neighbors)} : {}) });
    if (args.expected_scope_digest && args.expected_scope_digest !== scope || request.cursor && request.cursor.scope !== scope
      || !summary.cursor_exists || request.cursor && request.cursor.offset !== summary.cursor_offset) return fail("workspace_mentions_scope_changed");
    if(sink){
      if(!args.expected_scope_digest) return fail("workspace_mentions_scope_changed");
      // Study searches join the authorized keys to text and attributes themselves.
      // Sorting every full body here would precede their own filter and order.
      const selection=args.rootKeysOnly ? "SELECT root_id,platform FROM filtered_mentions" : `
        SELECT root.root_id,root.published_at,root.platform,mention.text_clean AS body,
          ${attributeMapId ? "CASE WHEN kept_row.root_id IS NULL THEN mention.country ELSE kept_row.country END" : "mention.country"} AS country,
          ${attributeMapId ? "kept_row.category_focus" : "NULL::text"} AS focus
        FROM filtered_mentions root
        JOIN mentions mention ON mention.workspace_id=$1 AND mention.id=root.root_id
        ${keptRow}
        ORDER BY ${search?"root.search_position":"root.published_at "+direction+" NULLS LAST,root.root_id ASC"}`;
      await sink(client,attributeMapId,`${population}, reserved AS (SELECT $9::uuid,$10::timestamptz,$11::uuid,$12::int)
        ${selection}`,
        [...params,null,null,null,null,request.filters.language??null,request.filters.author??null,...topicArgs,...(neighbors.length?[neighbors]:[])]);
    }
    const rows = result.rows.flatMap(row => row.item ? [{ ...row.item, focus_only: Boolean(row.focus_only) }] : []);
    const listed = rows.filter(row => !row.focus_only);
    const focused = request.focus ? rows.find(row => row.mention_id.toLowerCase() === request.focus) : undefined;
    if (request.focus && !focused) return fail("workspace_mentions_mention_unavailable", 404);
    const clean = ({ focus_only: _focusOnly, ...row }: SignalWorkspaceMentionV1 & { focus_only: boolean }) => row;
    const items = listed.slice(0, request.limit).map(clean), focusedItem = focused ? clean(focused) : null;
    // The order and page don't change the collected population. Reuse only a
    // matching version after rechecking rights and provenance inside this snapshot.
    const collected_version = hash(basis);
    const collected = args.known_collected === collected_version ? {} : {
      collected_total: (await client.query<{total:number}>(collectedConversation("$2","$3","$4"),
        [access.workspace_id,ctx.filters.date_from,ctx.filters.date_to,ctx.filters.timezone])).rows[0]!.total,
    };
    const offset = request.cursor?.offset ?? 0, last = items.at(-1);
    const common = { contract_version: "signal-workspace-mentions-v1" as const, workspace_id: access.workspace_id,
      generation_id: ctx.generation?.id ?? null, source_engine_execution_id: ctx.generation?.source_engine_execution_id ?? null, is_current: true as const, is_processing: ctx.is_processing,
      scope_digest: scope, ...(text ? {search_order:orderDigest(neighbors)} : {}), filters: request.filters, sort: { field: "published" as const, direction: request.direction },
      mention_attributes: kept ? { category_focus_asked: kept.focus_asked, current: kept.current } : null,
      ...(wantsAttributes ? { served_from_map: Boolean(attributeMapId) } : {}),
      available_dates: { date_from: summary.date_from, date_to: summary.date_to }, available_platforms: summary.available_platforms, available_languages: summary.available_languages, available_topics,
      collected_version, ...collected,
      metric_denominator: summary.metric_denominator,
      evidence_visible_total: summary.evidence_visible_total, total_count: summary.total_count,
      withheld_evidence_count: summary.withheld_evidence_count, integrity_withheld_count: summary.integrity_withheld_count,
      page_offset: offset,
      next_cursor: listed.length > request.limit && last
        ? Buffer.from(JSON.stringify({ version: 1, root_id: last.mention_id, occurred_at: last.occurred_at,
          scope, ...(text?{order:orderDigest(neighbors)}:{}), offset: offset + items.length } satisfies MentionsCursor)).toString("base64url") : null };
    if (ctx.imported) {
      const pending = (item: SignalWorkspaceMentionV1): SignalWorkspaceImportedMentionV1 => ({ ...item, resolution_state: null, has_unresolved_topics: null });
      return { ...common, source: "workspace_imported", classification_state: "pending", generation_id: null,
        source_engine_execution_id: null, items: items.map(pending), ...(request.focus ? { focused_item: focusedItem ? pending(focusedItem) : null } : {}) };
    }
    return { ...common, items, ...(request.focus ? { focused_item: focusedItem } : {}),
      generation_id: ctx.generation!.id, source_engine_execution_id: ctx.generation!.source_engine_execution_id };
  });
}

export type SignalWorkspaceMentionAttributeOptionsV1 = { contract_version: "signal-workspace-mention-attribute-options-v1"; workspace_id: string;
  /** The countries the mentions of the map are placed in, the most frequent first. The empty string is «no country». */
  countries: string[]; category_focus: SignalMentionCategoryFocusV1[]; category_focus_asked: boolean;
  /** False while something the kept values are read from changed after they were written; a worker rewrites them shortly. */
  current: boolean;
  /** The brand's own markets, as the codes a mention is placed with and in the brand's order, so a control can offer them first. */
  brand_countries: string[] };
/** The countries a brand says it works in. Read only after the reader's right to see the workspace was checked. */
export const SIGNAL_WORKSPACE_BRAND_COUNTRIES_SQL_V1 = `SELECT brand.countries::text[] countries FROM signal_workspaces workspace
  JOIN brands brand ON brand.id=workspace.brand_id WHERE workspace.id=$1::uuid`;
/** A brand's markets as country codes: two letters, upper case, each once, in the brand's order. Anything else is left out. */
export function signalBrandCountryCodesV1(countries: readonly unknown[] | null | undefined): string[] {
  return [...new Set((countries ?? []).flatMap(value => typeof value === "string" && /^[a-z]{2}$/iu.test(value.trim()) ? [value.trim().toUpperCase()] : []))];
}
/**
 * What the two per-mention filters of a screen can offer for the map the brand is served from, read from the one row
 * kept for that map: nothing is counted here. Null when the brand is not served from a map or nothing is kept for it
 * yet. No count leaves this function: a screen has one total.
 */
export async function loadSignalWorkspaceMentionAttributeOptionsV1(args: { database: Database; workspace_id: string; actor_user_id: string;
  imported_fallback?: boolean }): Promise<SignalWorkspaceMentionAttributeOptionsV1 | null> {
  const workspace_id = args.workspace_id.toLowerCase();
  if (!mentionUuid.test(workspace_id) || !mentionUuid.test(args.actor_user_id)) return fail("workspace_mentions_request_invalid", 422);
  return transaction(args.database, async client => {
    const capabilities = await loadSignalWorkspaceCapabilitiesStoreV1({ queryable: client, workspace_id, actor_user_id: args.actor_user_id.toLowerCase() });
    if (!capabilities.can_view) return fail("workspace_topics_forbidden", 403);
    const map = await signalWorkspaceFeatureEnabledV1({queryable:client,workspace_id,feature:"mass_labeling"})
      ? (await loadMassLabelingServingContextV1(client, workspace_id))?.map ?? null : null;
    const kept = map ? await loadSignalMentionAttributeStateV1(client, { workspace_id, map_id: map.id }) : null;
    if (!kept) return null;
    const brand = (await client.query<{ countries: string[] | null }>(SIGNAL_WORKSPACE_BRAND_COUNTRIES_SQL_V1, [workspace_id])).rows[0]?.countries;
    return { contract_version: "signal-workspace-mention-attribute-options-v1", workspace_id, brand_countries: signalBrandCountryCodesV1(brand),
      countries: [...kept.countries].sort((a, b) => b.mentions - a.mentions || (a.country ?? "").localeCompare(b.country ?? "")).map(row => row.country ?? ""),
      category_focus: SIGNAL_MENTION_CATEGORY_FOCUS_V1.filter(label => kept.category_focus[label] > 0), category_focus_asked: kept.focus_asked, current: kept.current };
  });
}

/** How many eligible posts the lexicon suggestions compare against, at most. */
const LEXICON_BACKGROUND_SAMPLE = 8000;
/** A term needs this many posts that show the category once there are enough of them to choose from;
 * a brand that is just starting is shown every term of the few it has. */
const LEXICON_MIN_ROOTS = 3, LEXICON_MIN_ROOTS_FROM = 30;
export type MassLabelingLexiconSuggestionsV1 = {
  contract_version: "mass-labeling-lexicon-suggestions-v1";
  workspace_id: string; revision: number; available: boolean;
  /** `roots` show the category with high confidence; `background_roots` are all the comparable posts with the term. Ordered by `lift`. */
  items: Array<{ term: string; roots: number; trigger_roots: number; barrier_roots: number; background_roots: number; lift: number }>;
};
/**
 * Free corpus evidence. Each word or pair of words counts once per eligible
 * root. Function words are left out by the language of the posts and the rest
 * is ordered by lift, so the slang of the category comes before common words.
 */
export async function loadMassLabelingLexiconSuggestionsV1(args: Omit<Args, "include_unselected"> & {
  limit?: number;
}): Promise<MassLabelingLexiconSuggestionsV1> {
  const limit = args.limit ?? 100;
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 200)
    return fail("lexicon_suggestion_invalid", 422);
  return transaction(args.database, async client => {
    const ctx = await context(client, { ...args, conversation_segment: "conversation" });
    const policy = ctx.mass_study_policy;
    const result: MassLabelingLexiconSuggestionsV1 = {
      contract_version: "mass-labeling-lexicon-suggestions-v1", workspace_id: args.workspace_id,
      revision: policy?.revision ?? 0, available: false, items: []
    };
    if (!ctx.mass_labeling || !ctx.is_current || !ctx.mass_consumer_category_current || !policy) return result;
    type Counted = Omit<MassLabelingLexiconSuggestionsV1["items"][number], "lift"> & { foreground_size: number; background_size: number; language: string | null };
    const counted = (await client.query<Counted>(`
      ${populationSql(true, false, false, false, false, undefined, true, "conversation", false)},
      eligible_answers AS MATERIALIZED (
        SELECT root.root_id, mention.text_clean, mention.language,
          COALESCE(review.trigger_barrier, ${ctx.mass_product ? "prior.probabilities->'trigger_barrier'" : "NULL::jsonb"}) answer
        FROM period_roots root
        JOIN mentions mention ON mention.workspace_id=$1::uuid AND mention.id=root.root_id
        JOIN signal_mass_labeling_category_matches lexical ON lexical.workspace_id=$1::uuid
          AND lexical.policy_revision=$7 AND lexical.root_id=root.root_id AND NOT lexical.matched
        JOIN signal_mass_labeling_results prior ON prior.map_id=$2::uuid AND prior.root_id=root.root_id
        LEFT JOIN signal_mass_labeling_r13_results review ON review.workspace_id=$1::uuid
          AND review.map_id=$2::uuid AND review.root_id=root.root_id
        WHERE root.metrics AND root.evidence AND root.conversation_segment='conversation'
          AND prior.probabilities#>>'{voice,choice}'='individual'
          AND (prior.probabilities#>>'{promotion,noul}')::double precision<=0.7
      ), marked AS MATERIALIZED (
        -- choice is set only where the category shows with high confidence: that is the foreground.
        -- The comparison is a fixed-size, repeatable sample of the eligible posts, so the cost does not grow with the corpus.
        SELECT root_id,choice,btrim(regexp_replace(lower(text_clean),'[^[:alnum:]]+',' ','g')) clean,language FROM (
          SELECT root_id,text_clean,language,CASE WHEN answer->>'choice' IN('trigger','barrier')
            AND (answer->'probabilities'->>(answer->>'choice'))::double precision>=0.9 THEN answer->>'choice' END choice,
            row_number() OVER(ORDER BY md5(root_id::text)) sampled
          FROM eligible_answers) eligible WHERE choice IS NOT NULL OR sampled<=$9
      ), foreground_words AS MATERIALIZED (
        SELECT root_id,choice,token.word,lead(token.word) OVER(PARTITION BY root_id ORDER BY token.position) following
        FROM marked CROSS JOIN LATERAL regexp_split_to_table(clean,' +') WITH ORDINALITY token(word,position) WHERE choice IS NOT NULL
      ), foreground_terms AS MATERIALIZED (
        SELECT DISTINCT root_id,choice,candidate.term FROM foreground_words
        CROSS JOIN LATERAL (VALUES(word),(word||' '||following)) candidate(term)
        WHERE char_length(candidate.term) BETWEEN 2 AND 200 AND candidate.term ~ '[[:alpha:]]'
      ), candidates AS MATERIALIZED (
        SELECT term,count(*)::int roots,count(*) FILTER(WHERE choice='trigger')::int trigger_roots,count(*) FILTER(WHERE choice='barrier')::int barrier_roots
        FROM foreground_terms WHERE NOT EXISTS(SELECT 1 FROM signal_mass_labeling_lexicon_dismissals dismissal
          WHERE dismissal.workspace_id=$1::uuid AND dismissal.lexicon_digest=$8 AND dismissal.term=foreground_terms.term)
        GROUP BY term HAVING count(*)>=CASE WHEN (SELECT count(*) FROM marked WHERE choice IS NOT NULL)>=${LEXICON_MIN_ROOTS_FROM} THEN ${LEXICON_MIN_ROOTS} ELSE 1 END
        ORDER BY 2 DESC,term COLLATE "C" LIMIT 3000
      ), background AS MATERIALIZED (
        -- Only the candidate terms are looked for in the rest of the sample.
        SELECT candidates.term,count(*)::int roots FROM candidates
        JOIN marked ON marked.choice IS NULL AND (' '||marked.clean||' ') LIKE '% '||candidates.term||' %' GROUP BY 1
      ) SELECT candidates.term,candidates.roots,candidates.trigger_roots,candidates.barrier_roots,
          candidates.roots+COALESCE(background.roots,0) background_roots,
          (SELECT count(*) FILTER(WHERE choice IS NOT NULL)::int FROM marked) foreground_size,(SELECT count(*)::int FROM marked) background_size,
          (SELECT language FROM marked WHERE choice IS NOT NULL AND language IS NOT NULL GROUP BY 1 ORDER BY count(*) DESC,1 LIMIT 1) language
        FROM candidates LEFT JOIN background USING(term) ORDER BY candidates.roots DESC,candidates.term COLLATE "C"`,
    [...populationParams(args, ctx), policy.revision, massLabelingLexiconDigestV1(policy), LEXICON_BACKGROUND_SAMPLE])).rows;
    const first = counted[0];
    const ranked = first ? rankSignalLexiconEvidenceV1({ foreground_size: first.foreground_size, background_size: first.background_size, language: first.language,
      existing_terms: policy.lexicon_terms, limit, minimum_roots: first.foreground_size >= LEXICON_MIN_ROOTS_FROM ? LEXICON_MIN_ROOTS : 1,
      items: counted.map(item => ({ term: item.term, foreground_roots: item.roots, background_roots: item.background_roots, trigger_roots: item.trigger_roots, barrier_roots: item.barrier_roots })) }) : [];
    return { ...result, available: true, items: ranked.map(item => ({ term: item.term, roots: item.foreground_roots, trigger_roots: item.trigger_roots,
      barrier_roots: item.barrier_roots, background_roots: item.background_roots, lift: item.lift })) };
  });
}

// Internal labels only. The worker restricts these to the authorized roots.
// Read both position and consumption through the Monitoring rule.
export async function exportDirections(client:PoolClient,args:Args,map:string){
  const ctx=await context(client,args);
  if(ctx.mass_labeling?.id!==map || !ctx.is_current || !ctx.mass_study_policy)return fail("workspace_mentions_stale");
  const rule=signalConsumerAnswerSqlV1(ctx,"eligible");
  const sql=consumerRows(rule,"$3");
  const result=await client.query<{root_id:string;direction:string}>(`WITH period_roots AS (
      SELECT root_id,true metrics,conversation_segment FROM signal_mass_labeling_root_segments WHERE workspace_id=$1 AND map_id=$2
    ), answers AS (${sql})
    SELECT root_id, CASE WHEN (answer->'probabilities'->>(answer->>'choice'))::double precision${rule.over}
      THEN answer->>'choice' ELSE 'intermediate' END direction FROM answers
    WHERE matched AND answer->>'choice' IN ('trigger','barrier','mixed','none')`,
    [args.workspace_id,map,ctx.mass_study_policy.revision]);
  return new Map(result.rows.map(row=>[row.root_id,row.direction]));
}
