// This is a publication contract. New properties in a reader never extend it.
// fields declares scalar leaves only. Objects and arrays need their own shape.
import { BRIEF_TEMPLATES } from "../engagements/brief-templates";
import { chatTemplate, publicBrief } from "../engagements/collection";
import { fields, leaf, list, type ReaderShape } from "./reader-shape";

const publicCurrentPlan = fields("version status draft_revision draft_digest effective_from brand_os_revision acquisition_brief_status", {
  blockers: list(leaf)
});

const publicReview = fields("status reviewed_at");

const publicQueryVersions = fields("provider version source_key cadence status origin generation_state timezone", {
  fallback: fields("used reason"),
  review: publicReview,
  default_period: fields("start end timezone")
});

const publicSlots = fields("slot_key scope label desired_state plan_status plan_version", {
  query_versions: list(publicQueryVersions),
  blockers: list(leaf),
  warnings: list(leaf)
});

const publicResolved = fields("platform source_type scope entity_id country language");

const publicAcquisition = fields("slot_key plan_version query_version source_key scope");

const publicImports = fields("id source_key source_name status phase source_file_name created_at updated_at completed_at failed_at", {
  progress: fields("percent"),
  final_counts: fields("record_count"),
  resolved: publicResolved,
  acquisition: publicAcquisition,
  failure: fields("code message retryable"),
  recovery: fields("action can_retry")
});

const publicWorkspace = fields("workspace_id workspace_slug organization_id timezone status", {
  subject: fields("type id")
});

const publicPopulation = fields("id key version definition_hash acceptance_status", {
  allowed_scopes: list(leaf)
});

const publicReadScope = fields("contract_version workspace_id mode visible_source policy_key legacy_corpus_id", {
  population: publicPopulation
});

const publicCorpus = fields("id role status name");

const publicCoverage = fields("date_from date_through mentions");

const publicInterpretationFreshness = fields("state reason evaluated_at");

const publicBinding = fields("workspace_id binding_id binding_version module_key view_key");

const publicPolicy = fields("workspace_id policy_bundle_id policy_key policy_version definition_hash");

const publicPopulationRow = fields("population_id population_key population_version definition_hash membership_digest compiled_plan_hash");

const publicWatermark = fields("availability source_watermark_hash governance_digest captured_at next_policy_transition_at");

const publicFreshness = fields("state invalidation_state invalidated_at");

const publicDenominator = fields("key unit count deduplication_policy");

const publicServingScope = fields("contract_version workspace_id module_key view_key rollout_mode resolution_source visible_source visibility_class", {
  binding: publicBinding,
  policy: publicPolicy,
  population: publicPopulationRow,
  compilation: fields("compiled_plan_hash"),
  usage_purposes: list(leaf),
  watermark: publicWatermark,
  freshness: publicFreshness,
  coverage: fields(""),
  denominator: publicDenominator,
  period: fields("start end timezone")
});

const publicDimensions = fields("", {
  country: list(leaf),
  source_type: list(leaf),
  trigger: list(leaf),
  platform: list(leaf),
  language: list(leaf),
  signal: list(leaf),
  topic: list(leaf),
  narrative: list(leaf),
  entity: list(leaf),
  product: list(leaf),
  campaign: list(leaf),
  taxonomy: list(leaf),
  signal_lifecycle: list(leaf),
  audience: list(leaf),
  demographic: list(leaf),
  journey_stage: list(leaf),
  barrier: list(leaf),
  sentiment_polarity: list(leaf),
  emotion: list(leaf),
  content_format: list(leaf),
  corpus_scope: list(leaf),
  conversation_role: list(leaf),
  tb_polarity: list(leaf),
  tb_layer: list(leaf),
  observed_signal: list(leaf)
});

const publicFilter = fields("contract_version timezone granularity search_query text_search", {
  date_range: fields("start end"),
  dimensions: publicDimensions
});

const publicComparison = fields("mode", {
  date_range: fields("start end")
});

const publicData = fields("new_data_pending view_updating view_computed_at data_through_at");

const publicPoints = fields("period_start period_end value denominator sample_size state");

const publicAttention = fields("root_posts total_interactions median_interactions p90_interactions active_root_posts active_ratio total_views");

const publicSentiment = fields("positive neutral negative");

const publicPointsRow = fields("date period_start mentions conversations root_posts comments", {
  sentiment: publicSentiment
});

const publicSummary = fields("mentions conversations root_posts comments");

const publicBuckets = fields("key label value denominator sample_size state");

const publicEmotions = fields("state reason", {
  buckets: list(publicBuckets)
});

const publicContext = fields("state objectives briefs audiences");

const publicMetric = fields("current previous delta delta_ratio unit");

const publicItemsRow = fields("key value secondary_value current previous");

const publicChart = fields("type collected previousCollected", {
  current: list(fields("period_start value")),
  previous: list(fields("period_start value")),
  items: list(publicItemsRow),
  previous_items: list(fields("key value"))
});

const publicEditorial = fields("state short_title headline explanation why_it_matters confidence", {
  limitations: list(leaf)
});

const publicItems = fields("id kind tone rank", {
  metric: publicMetric,
  chart: publicChart,
  evidence: fields("evidence_count", {
    mention_ids: list(leaf)
  }),
  editorial: publicEditorial
});

const publicPositive = fields("author id occurred_at title text url platform sentiment engagement reach explanation");

const publicWatermarkRow = fields("contract_version workspace_id read_scope corpus_id corpus_revision population_id population_version population_definition_hash data_through_at accepted_at materialized_at");

const publicFreshnessRow = fields("state evaluated_at stale_after reason", {
  watermark: publicWatermarkRow
});

const publicCurrent = fields("filters_hash value", {
  date_range: fields("start end")
});

const publicEngagement = fields("likes shares comments reactions views replies retweets quotes bookmarks impressions interactions total");

const publicFacets = fields("", {
  country: list(fields("key count")),
  source_type: list(fields("key count")),
  trigger: list(fields("key count")),
  platform: list(fields("key count")),
  language: list(fields("key count")),
  signal: list(fields("key count")),
  topic: list(fields("key count")),
  narrative: list(fields("key count")),
  entity: list(fields("key count")),
  product: list(fields("key count")),
  campaign: list(fields("key count")),
  taxonomy: list(fields("key count")),
  signal_lifecycle: list(fields("key count")),
  audience: list(fields("key count")),
  demographic: list(fields("key count")),
  journey_stage: list(fields("key count")),
  barrier: list(fields("key count")),
  sentiment_polarity: list(fields("key count")),
  emotion: list(fields("key count")),
  content_format: list(fields("key count")),
  corpus_scope: list(fields("key count")),
  conversation_role: list(fields("key count")),
  tb_polarity: list(fields("key count")),
  tb_layer: list(fields("key count")),
  observed_signal: list(fields("key count"))
});

const publicMetrics = fields("key version name unit state computed_at stale_after", {
  denominator: fields("kind description key"),
  grains: list(leaf),
  dimensions: list(leaf)
});

const publicMetricGroups = fields("key name", {
  interpretation: publicInterpretationFreshness,
  metrics: list(publicMetrics)
});

const publicInterpretations = fields("metric_group_key metric_group_version state reason review_status generated_by generated_at", {
  interpretation: fields(""),
  data_scope: fields("")
});

const publicProfiles = fields("kind version status activated_at term_count profile_id taxonomy_id context_hash");

const publicTerms = fields("term_key label mention_count engagement_total dominant_sentiment denominator share_of_included comparison_mention_count delta comparison_share_of_included share_delta state");

const publicSeries = fields("period_start period_end mention_count denominator share_of_included state");

const publicCooccurrences = fields("left_term_key right_term_key mention_count meaning");

const publicTopics = fields("kind metric_key state computed_at", {
  coverage: fields("included_mentions"),
  terms: list(publicTerms),
  series: list(publicSeries),
  cooccurrences: list(publicCooccurrences)
});

const publicArtifacts = fields("artifact_id artifact_key artifact_type artifact_revision title summary review_status");

const publicCurrentRow = fields("release_id study_corpus_id published_output_id report_key report_revision release_key title status visibility period_start period_end corpus_revision snapshot_id comparison_base_analysis_id approved_at published_at is_current artifact_count temporal_metric_count", {
  movement_counts: fields("emerging growing declining persistent mutated disappeared"),
  artifacts: list(publicArtifacts)
});

const publicSources = fields("source_key name external_ai_processing");

const publicLabelingSettings = fields("category revision can_edit", {
  lexicon_terms: list(leaf)
});

const publicDaily = fields("day mentions interactions");

const publicNetworks = fields("name value", {
  daily: list(publicDaily)
});

const publicTopicPeriod = fields("mentions interactions share", {
  daily: list(publicDaily),
  networks: list(publicNetworks)
});

const publicTopicsRow = fields("key", {
  current: publicTopicPeriod,
  previous: publicTopicPeriod,
  name: fields("en es"),
  description: fields("en es")
});

const publicMentions = fields("editKey text platform author published interactions views url");

const publicTags = fields("taxonomy_key taxonomy_name term_key label value score");

const publicEntities = fields("type name relation confidence");

const publicFeatures = fields("key value value_type confidence");

const publicRecord = fields("author subject_id occurred_at text_snippet title url platform language country content_type conversation_role sentiment sentiment_score interaction_count thread_key", {
  tb_classification: fields("", { codings: list(fields("polarity layer ambiguous", { emergent_tags: list(leaf) })) }),
  engagement: publicEngagement,
  tags: list(publicTags),
  entities: list(publicEntities),
  features: list(publicFeatures),
  attribution: list(fields("scope label"))
});

const publicPage = fields("limit offset next_cursor next_offset");

const publicSummaryRow = fields("protagonists findings channels");

const publicFindings = fields("finding_id finding_name count");

const publicLenses = fields("lens_slug signal_intent count");

const publicEntitiesRow = fields("entity_id entity_label entity_type count");

const publicTagsRow = fields("id taxonomy_key term_key label count");

const publicFacetsRow = fields("", {
  platforms: list(fields("platform count")),
  findings: list(publicFindings),
  lenses: list(publicLenses),
  entities: list(publicEntitiesRow),
  signals: list(fields("id title count")),
  tags: list(publicTagsRow),
  features: list(fields("feature_key count"))
});

const publicContract = fields("version population snapshot_id analysis_id", {
  dimensions: list(leaf)
});

const publicDatapolicy = fields("source mutable_corpora source_file_names_exposed author_identifiers_exposed");

const publicPulseOutputidCorpus = fields("total page limit", {
  rows: list(fields("mentionId corpusScope text textSnippet platform publishedAt sentimentSource url contentType language country findingId findingName lensSlug signalIntent mobility intensityScore isProtagonist evidenceRole", {
    findings: list(fields("id findingId name layer polarity mobility intensityScore")),
    tags: list(fields("taxonomyKey termId termKey label value score confidence")),
    features: list(fields("key value valueType confidence")),
    entities: list(fields("id type name relationType confidence"))
  })),
  summary: publicSummaryRow,
  facets: publicFacetsRow,
  contract: publicContract,
  dataPolicy: publicDatapolicy
});

const publicScope = fields("brand_id theme_id study_corpus_id base_corpus_id");

const publicEvidenceExamples = fields("observation_id mention_id source_id quote platform published_at evidence_role is_protagonist");

const publicTopSignals = fields("canonical_signal_id methodology_slug signal_type semantic_key title status frequency share_pct intensity sentiment composite_score confidence delta_vs_previous evidence_count supporting_signal_count supporting_evidence_count", {
  dimensions: fields(""),
  supporting_methodologies: list(leaf),
  supporting_signal_types: list(leaf),
  supporting_signal_ids: list(leaf),
  supporting_observation_ids: list(leaf),
  evidence_examples: list(publicEvidenceExamples)
});

const publicCorpusRow = fields("total_mentions", {
  window: fields("start end")
});

const publicFindingTimeSeries = fields("finding_id nombre polarity layer movilidad month mentions intensidad score");

const publicFindingsRow = fields("finding_id finding_name polarity layer mobility confidence frequency_mentions intensity_score predictive_capacity composite_score evidence_count period_start period_end public_quote");

const publicActionStudio = fields("action_id target_team kind title primary_finding_id action_text rationale suggested_channel suggested_format success_signal estimated_effort estimated_impact confidence priority_rank", {
  finding_ids: list(leaf)
});

const publicWording = fields("", {
  en: fields("name definition"),
  es: fields("name definition")
});

const publicMotives = fields("motive_key layer permission lean", {
  wording: publicWording,
  verbatims: list(leaf)
});

const publicOutput = fields("", {
  motives: list(publicMotives)
});

const publicStudiesRow = fields("status completed_at method name id", {
  output: publicOutput,
  period: fields("start_at end_at")
});

const publicStudies = fields("", {
  studies: list(publicStudiesRow)
});

const publicLocalization = fields("original_language", {
  en: fields("name definition"),
  original: fields("name definition"),
  es: fields("name definition")
});

const publicReadiness = fields("state canonical_mentions operational_corpus_id next_action reason_code");

const publicPageRow = fields("limit total_count next_cursor");

const publicEvidenceFragment = fields("chunk_index start end chunk_sha256");

const publicDecisionCitation = fields("role output_digest decision_digest chunk_index quote_start quote_end chunk_sha256");

const publicTopicEvidenceItem = fields("mention_id text quote platform occurred_at url evidence_origin", {
  evidence_fragment: publicEvidenceFragment,
  forced_abstentions: list(leaf),
  decision_citation: publicDecisionCitation
});

const publicFilters = fields("date_from date_to timezone conversation_segment", {
  countries: list(leaf),
  category_focus: list(leaf)
});

const publicMonitoringPopulation = fields("map_id map_digest input_revision policy_revision");

const publicMonitoringVolume = fields("mentions conversations root_posts comments");

const publicDrivers = fields("author id title text url platform mention_count root_post_count comment_count interaction_count view_count");

const publicPositiveRow = fields("author id occurred_at title text url platform sentiment engagement reach");

const publicHighlights = fields("", {
  positive: list(publicPositiveRow),
  negative: list(publicPositiveRow)
});

const publicMonitoring = fields("contract_version denominator scope_digest", {
  availability: fields("roles threads sentiment emotions interactions views"),
  population: publicMonitoringPopulation,
  summary: publicMonitoringVolume,
  series: list(publicPointsRow),
  sentiment: publicSentiment,
  platforms: list(fields("key count")),
  emotions: list(fields("key count")),
  attention: publicAttention,
  drivers: list(publicDrivers),
  highlights: publicHighlights,
  limitations: list(leaf)
});

const publicPopulationSegments = fields("all conversation advertising hashtags");

const publicTermsRow = fields("term_key kind label definition definition_revision definition_digest selected mention_count share_of_corpus basis interest_generation_id evidence_available", {
  localization: publicLocalization
});

const publicOverview = fields("contract_version source workspace_id corpus_id scope generation_id is_current is_processing selection_revision scope_digest observed_at denominator quality interest_selection_digest", {
  filters: publicFilters,
  available_dates: fields("date_from date_to"),
  monitoring: publicMonitoring,
  coverage: fields(""),
  available_languages: list(leaf),
  population_segments: publicPopulationSegments,
  reader_cut: fields("membership consolidated"),
  kept_view: fields("updating computed_at"),
  terms: list(publicTermsRow),
  series: list(fields("date mention_count")),
  limitations: list(leaf),
  interest_generation_ids: list(leaf)
});

const publicSentimentRow = fields("positive neutral negative meaning");

const publicRelatedTopics = fields("term_key label shared_mentions");

const publicDetail = fields("contract_version workspace_id generation_id scope_digest kind term_key mention_count undated_mentions relationship_meaning", {
  series: list(fields("date mention_count")),
  sentiment: publicSentimentRow,
  related_topics: list(publicRelatedTopics)
});

const publicEvidence = fields("contract_version workspace_id generation_id kind term_key scope_digest next_cursor", {
  items: list(publicTopicEvidenceItem)
});

const publicTopicsNarrativesKindTermkeyInspection = fields("contract_version", {
  overview: publicOverview,
  detail: publicDetail,
  evidence: publicEvidence
});

const publicSelection = fields("workspace_id snapshot_id generation_id taxonomy_term_id term_key definition_digest definition_revision selected selection_revision selection_digest operation_id");

const publicRequestReceipt = fields("replayed", {
  selection: publicSelection
});

const publicBindingRow = fields("snapshot_id operation_id selection_revision legacy_generation_id binding_revision", {
  selection: fields("")
});

const publicReading = fields("title description mobility_reason channel_insight format_insight period_insight competitor_insight limitation");

const publicInitialFinding = fields("contract_version finding_id finding_name polarity layer mobility confidence frequency_mentions intensity_score predictive_capacity composite_score evidence_count public_quote", {
  platforms: list(leaf),
  actions: list(publicActionStudio),
  reading: publicReading
});

const publicRecords = fields("mention_id text title platform content_type occurred_at source_url is_protagonist");

const publicProfile = fields("id taxonomy_id version status context_hash created_at updated_at");

const publicEditableTopic = fields("created_at updated_at definition scope label term_key definition_digest origin definition_revision lifecycle discovery_guidance taxonomy_term_id status", {
  source: fields("candidate_key candidate_digest"),
  inclusion: list(leaf),
  exclusion: list(leaf),
  positive_examples: list(leaf),
  negative_examples: list(leaf),
  localization: publicLocalization
});

const publicEmbeddingPreflight = fields("missing_inputs requires_paid_call");

const publicPreparation = fields("error_code", {
  preparation: fields("state replayed"),
  advancement: list(fields("state"))
});
const brand = fields("id slug name displayName industry industrySub description status createdAt updatedAt", {
  countries: list(leaf), brandSeedHandles: list(leaf)
});
const knowledge = fields("id brandId title sourceKind rawText status createdAt updatedAt");
const mutation = (data: ReaderShape) => fields("replayed", { data, brand_context_preparation: publicPreparation });
const retired = mutation(fields("retired_count"));
const brief = fields("approved_at approved_revision brand_id created_at id kind organization_id revision status title updated_at newlyApproved");
const messages = fields("", { data: fields("", { messages: list(fields("key text author paused")) }) });
// clientDocument first limits answers to the public sections of the specific template.
const answerFields = Object.fromEntries(BRIEF_TEMPLATES.flatMap(template =>
  publicBrief(chatTemplate(template)).sections.flatMap(section =>
    section.fields.map(field => [field.key, field.kind === "multi" ? list(leaf) : leaf] as const))));
const sources = Object.fromEntries(Object.keys(answerFields).map(key => [key, fields("by verified")]));

export const clientContracts = {
  "POST brands": fields("replayed", {
    data: brand, signal_workspace: fields("id slug"), intake: fields("engagement_id"),
    brand_context_preparation: publicPreparation
  }),
  "PATCH brands/[id]": mutation(brand),
  "POST brands/[id]/competitors": mutation(fields("created_count reactivated_count")),
  "DELETE brands/[id]/competitors": retired,
  "DELETE brands/[id]/competitors/[competitorId]": retired,
  "GET brands/[id]/knowledge": fields("", { data: list(knowledge) }),
  "POST brands/[id]/knowledge": mutation(knowledge),
  "PATCH brands/[id]/knowledge/[sourceId]": mutation(knowledge),
  "DELETE brands/[id]/knowledge/[sourceId]": mutation(knowledge),
  "POST brands/intake-suggestions": fields("status", {
    estimate: fields("allowed reference"), receipt: fields("replayed"),
    suggestions: fields("strategic_description knowledge_base_notes", {
      aliases: list(leaf), competitors: list(leaf), research_assumptions: list(leaf)
    })
  }),
  "GET brands/[id]/engagements": fields("", { data: list(brief) }),
  "POST brands/[id]/engagements": fields("", { data: brief }),
  "PUT brands/[id]/engagements/[engagementId]": fields("", { data: brief }),
  "POST brands/[id]/engagements/[engagementId]/approve": fields("", { data: brief }),
  "GET brands/[id]/engagements/[engagementId]": fields("", { data: fields("", {
    engagement: brief, studies: list(fields("")),
    revisions: list(fields("created_at provenance revision template_key template_version", {
      answers: fields("", answerFields), field_sources: fields("", sources)
    }))
  }) }),
  "GET brands/[id]/engagements/[engagementId]/chat": messages,
  "POST brands/[id]/engagements/[engagementId]/chat": messages,
  "GET acquisition-plan": fields("content_revisions_enabled contract_version live_brand_os_revision state", {
    current_plan: publicCurrentPlan,
    draft_plan: publicCurrentPlan,
    slots: list(publicSlots),
    current_slots: list(publicSlots),
    reference_candidates: list(fields("identity_key label decision")),
    readiness: fields("ready_to_promote ready_for_import query_playbook_complete", {
      blockers: list(leaf),
      warnings: list(leaf)
    })
  }),
  "GET acquisition-plan/imports": fields("contract_version acquisition_contract_version source_key slot_key next_cursor", {
    summary: fields("", {
      totals: fields("attempt_count completed_count failed_count uploading_count processing_count records last_import_at"),
      slots: list(fields("attempt_count completed_count failed_count uploading_count processing_count records last_import_at slot_key"))
    }),
    imports: list(publicImports)
  }),
  "GET acquisition-plan/imports/[importBatchId]": fields("contract_version acquisition_contract_version source_key", {
    import: publicImports
  }),
  "GET auth/me": fields("", {
    data: fields("", {
      user: fields("id email fullName userType primaryRole status"),
      organization: fields("id slug displayName legalName"),
      accessible_brands: list(fields("accessLevel id slug name organizationId"))
    })
  }),
  "GET bootstrap": fields("contract_version state", {
    workspace: publicWorkspace,
    read_scope: publicReadScope,
    corpus: publicCorpus,
    coverage: publicCoverage,
    data_freshness: fields("state data_through_at accepted_at materialized_at stale_after"),
    interpretation_freshness: publicInterpretationFreshness,
    metric_groups: list(fields("key state computed_at")),
    visibility: fields("source_type"),
    serving_scope: publicServingScope
  }),
  "GET brand-monitoring": fields("contract_version", {
    workspace: fields("id slug timezone"),
    corpus: fields("id name"),
    read_scope: fields("scope_digest mode visible_source"),
    coverage: publicCoverage,
    filter: publicFilter,
    comparison: publicComparison,
    comparison_filter: publicFilter,
    freshness: fields("state", {
      data: publicData,
      interpretation: publicInterpretationFreshness
    }),
    volume: fields("state reason current_value previous_value delta delta_ratio", {
      points: list(publicPoints),
      previous_points: list(publicPoints)
    }),
    conversation_structure: fields("reason state", {
      attention: publicAttention,
      points: list(publicPointsRow),
      summary: publicSummary,
      previous_points: list(publicPointsRow),
      previous_summary: publicSummary
    }),
    sentiment: fields("state reason", {
      buckets: list(publicBuckets),
      previous_buckets: list(publicBuckets)
    }),
    emotions: publicEmotions,
    platforms: publicEmotions,
    topics: publicEmotions,
    narratives: publicEmotions,
    attention: fields("root_posts total_interactions median_interactions p90_interactions active_root_posts active_ratio total_views state reason previous_total_interactions interactions_delta_ratio", {
      previous: publicAttention
    }),
    conversation_drivers: fields("state reason", {
      items: list(fields("id title text url platform mention_count root_post_count comment_count interaction_count view_count"))
    }),
    monthly_insights: fields("contract_version candidate_hash cadence independent_of_page_filter independent_of_page_period scope_segment editorial_locale calculated_through interpretation_state", {
      window: fields("start end days"),
      comparison_window: fields("start end days"),
      context: publicContext,
      items: list(publicItems)
    }),
    interpretations: list(publicInterpretations),
    highlights: fields("", {
      positive: list(publicPositive),
      negative: list(publicPositive)
    }),
    evidence_access: fields("state reason"),
    partial_states: list(fields("state reason metric_key")),
    serving_scope: publicServingScope,
    evidence_serving_scope: publicServingScope
  }),
  "GET breakdowns": fields("contract_version state filters_hash retry_after_seconds metric_key metric_version dimension", {
    watermark: publicWatermarkRow,
    freshness: publicFreshnessRow,
    buckets: list(publicBuckets),
    serving_scope: publicServingScope
  }),
  "GET comparison": fields("contract_version state filters_hash retry_after_seconds metric_key metric_version delta delta_ratio", {
    current: publicCurrent,
    comparison: publicCurrent,
    serving_scope: publicServingScope
  }),
  "GET conversation-exports": fields("status until signature format"),
  "GET data-os/pulse/[outputId]/corpus": fields("corpus_id", {
    mentions: list(fields("id external_id source_system text_clean text_snippet title language published_at platform resolved_platform content_type url country sentiment_source sentiment_score", {
      engagement: publicEngagement,
      tags: list(fields("taxonomy_slug term_slug label")),
      signals: list(fields("id title signal_type"))
    })),
    pagination: fields("limit offset count total")
  }),
  "GET data-os/pulse/[outputId]/live": fields("output_id corpus_id mode", {
    source_health: fields("assets passed warnings failed total_sources active_sources unhealthy_sources status section reason fallback"),
    visibility: fields("paid_organic competitive evidence corpus sources quality raw_metadata"),
    periods: list(fields("id granularity period_start period_end label comparable confidence computed_at")),
    signals: list(fields("id canonical_signal_id canonical_title signal_type period_id period_label period_start volume engagement sentiment_score polarity_bucket dominant_emotion evidence_count confidence delta_prev delta_window_avg rank lifecycle_state impact_v1 methodology_slug semantic_key description status first_seen_at last_seen_at")),
    dashboard_data_refs: list(fields("id ref_key source_type source_id created_at", {
      visibility: fields("internal paid_organic competitive evidence corpus sources quality raw_metadata"),
      filters: fields("period_id granularity signal_type platform country language")
    }))
  }),
  "GET data-os/pulse/[outputId]/metrics": fields("corpus_id", {
    metrics: list(fields("id canonical_signal_id canonical_title signal_type period_id period_label period_start volume engagement sentiment_score polarity_bucket dominant_emotion evidence_count confidence delta_prev delta_window_avg rank lifecycle_state impact_v1")),
    pagination: fields("limit offset count")
  }),
  "GET facets": fields("contract_version filters_hash", {
    facets: publicFacets,
    serving_scope: publicServingScope
  }),
  "GET home": fields("contract_version facade_version filters_hash state", {
    workspace: publicWorkspace,
    read_scope: fields("scope_digest mode visible_source"),
    corpus: publicCorpus,
    coverage: publicCoverage,
    default_filter: publicFilter,
    capabilities: list(fields("key state href")),
    facets: publicFacets,
    freshness: fields("overall_state", {
      data: publicData,
      interpretation: publicInterpretationFreshness
    }),
    metric_groups: list(publicMetricGroups),
    interpretations: list(publicInterpretations),
    topics_narratives: fields("contract_version workspace_id corpus_id filters_hash comparison_filters_hash state", {
      read_scope: publicReadScope,
      profiles: list(publicProfiles),
      topics: publicTopics,
      narratives: publicTopics,
      limitations: list(leaf),
      visibility: fields("classification_details")
    }),
    strategic: fields("", {
      current: publicCurrentRow,
      history: list(publicCurrentRow)
    }),
    visibility: fields("source_type"),
    lineage: list(fields("")),
    partial_states: list(fields("section state reason")),
    legacy_fallback: fields("identity dashboard_route_template api_route_template source_of_truth"),
    serving_scopes: fields("", {
      brand_monitoring: publicServingScope,
      topics_narratives: publicServingScope
    })
  }),
  "GET imports/setup": fields("contract_version category_name category_name_suggested plan_state needs_plan_update configured storage_ready ready_for_import external_ai_processing timezone import_url", {
    sources: list(publicSources),
    slots: list(fields("slot_key scope label")),
    plan_blockers: list(leaf)
  }),
  "GET interpretations": fields("contract_version filters_hash state", {
    interpretations: list(publicInterpretations),
    serving_scope: publicServingScope
  }),
  "GET labeling/settings": publicLabelingSettings,
  "GET lineage": fields("contract_version workspace_id corpus_id filters_hash", {
    read_scope: publicReadScope,
    materializations: list(fields("computed_at materialization_key metric_key metric_version formula_hash state")),
    serving_scope: publicServingScope
  }),
  "GET listening": fields("contract_version", {
    configuration: fields("", {
      questions: list(fields("key text scope active", {
        options: list(fields("key"))
      }))
    })
  }),
  "GET listening/map": fields("map_status reviewed can_edit", {
    themes: list(fields("theme_key", {
      name: fields("en es"),
      topics: list(fields("topic_key domain mentions", {
        name: fields("en es"),
        definition: fields("en es"),
        references: fields("", {
          en: list(leaf),
          es: list(leaf)
        })
      }))
    }))
  }),
  "GET listening/map/mentions": fields("total", {
    mentions: list(fields("root_id text url platform published_at by_person")),
    name: fields("en es")
  }),
  "GET listening/map?dashboard=1": fields("can_export map_status editable first last more", {
    current: publicTopicPeriod,
    previous: publicTopicPeriod,
    groups: list(fields("key", {
      current: publicTopicPeriod,
      previous: publicTopicPeriod,
      name: fields("en es"),
      topics: list(publicTopicsRow)
    })),
    preview: fields("more", {
      topic: publicTopicsRow,
      mentions: list(publicMentions)
    }),
    options: fields("", {
      networks: list(leaf),
      countries: list(leaf),
      languages: list(leaf)
    }),
    mentions: list(publicMentions)
  }),
  "GET listening/map?detail": fields("total shareOfMap", {
    daily: list(fields("date value")),
    platforms: list(fields("label value"))
  }),
  "GET listening/metrics": fields("question_key contract_version", {
    distribution: list(fields("option roots")),
    by_topic: list(fields("topic_key option roots")),
    trend: list(fields("period option roots"))
  }),
  "GET mentions": fields("contract_version metric_key filters_hash total_count", {
    serving_scope: publicServingScope,
    record: publicRecord,
    filter: publicFilter,
    comparison: publicComparison,
    read_scope: publicReadScope,
    records: list(publicRecord),
    page: publicPage
  }),
  "GET mentions/attributes": fields("", {
    options: fields("contract_version workspace_id category_focus_asked current", {
      countries: list(leaf),
      category_focus: list(leaf),
      brand_countries: list(leaf)
    })
  }),
  "GET mentions?view=all_conversations": fields("contract_version metric_key filters_hash total_count", {
    read_scope: publicReadScope,
    records: list(publicRecord),
    page: publicPage,
    filter: publicFilter,
    comparison: publicComparison,
    native: fields("classification_state source workspace_id generation_id scope_digest is_current is_processing observed_at can_export search_order page_cursor served_from_map sort_direction metric_denominator collected_version collected_total", {
      available_dates: fields("date_from date_to"),
      available_topics: list(fields("key", {
        name: fields("en es")
      })),
      available_languages: list(leaf),
      available_platforms: list(leaf),
      filters: fields("sentiment topic language author date_from date_to timezone search_query conversation_segment country_choice focus_choice", {
        category_focus: list(leaf),
        platforms: list(leaf)
      }),
      mention_attributes: fields("category_focus_asked current")
    }),
    record: publicRecord
  }),
  "GET metric-groups": fields("contract_version filters_hash state", {
    groups: list(publicMetricGroups),
    serving_scope: publicServingScope
  }),
  "GET monitoring/monthly-insights": fields("contract_version workspace_id request_scope observed_at", {
    monthly_insights: fields("contract_version candidate_hash editorial_locale cadence independent_of_page_filter independent_of_page_period scope_segment calculated_through interpretation_state sentiment_unavailable", {
      window: fields("start end days"),
      comparison_window: fields("start end days"),
      context: publicContext,
      items: list(publicItems)
    }),
    authorization: fields("can_request blocked_reason")
  }),
  "GET pulse/[outputId]/corpus": fields("total page limit", {
    rows: list(fields("mention_id corpus_scope text text_snippet platform published_at sentiment_source url mention_type entity_kind entity_label finding_id finding_name is_protagonist evidence_role lens_slug signal_intent query_scope source_entity_id canonical_signal_id canonical_signal_title")),
    facets: publicFacetsRow
  }),
  "GET releases": fields("contract_version strategic_release_contract_version workspace_id", {
    current: publicCurrentRow,
    history: list(publicCurrentRow)
  }),
  "GET series": fields("contract_version state filters_hash retry_after_seconds metric_key metric_version granularity", {
    watermark: publicWatermarkRow,
    freshness: publicFreshnessRow,
    points: list(publicPoints),
    serving_scope: publicServingScope
  }),
  "GET signal-v2/[outputId]/monthly-insights": fields("ok", {
    run: fields("status")
  }),
  "GET signal/[outputId]/composer": fields("ok unavailable reason editorial_applied", {
    scope: publicScope,
    available: fields("", {
      methodologies: list(leaf),
      signal_types: list(leaf),
      statuses: list(leaf)
    }),
    modules: list(fields("methodology_slug total_signals total_frequency evidence_count", {
      signal_types: fields(""),
      top_signals: list(publicTopSignals)
    })),
    opportunities: list(publicTopSignals),
    risks: list(publicTopSignals),
    selection: fields("", {
      methodologies: list(leaf),
      signalTypes: list(leaf),
      statuses: list(leaf)
    })
  }),
  "GET signal/[outputId]/corpus": publicPulseOutputidCorpus,
  "GET signal/[outputId]/history": fields("ok unavailable reason methodology", {
    scope: publicScope,
    signals: list(fields("trend_status id title signal_type status first_seen_at last_seen_at", {
      observations: list(fields("id window_start window_end frequency intensity sentiment composite_score confidence rank delta_vs_previous evidence_count evidence_quote"))
    })),
    timeline: list(fields("period triggers barriers signals evidence"))
  }),
  "GET signal/[outputId]/overview": fields("ok unavailable reason", {
    contract: fields("version source_of_truth snapshot_id analysis_id payload_role", {
      definitions: fields("", {
        finding: fields("source grain rule"),
        opportunity: fields("source grain rule"),
        action: fields("source grain rule"),
        mobility: fields("source grain rule"),
        mention: fields("source grain rule")
      })
    }),
    filters: fields("dateFrom dateTo"),
    corpus: publicCorpusRow,
    metrics: fields("findings_total triggers_total barriers_total movable_total opportunities_total citations_total tags_total features_total"),
    polarity_distribution: list(fields("polarity count")),
    layer_distribution: list(fields("layer count avg_intensity")),
    mobility_distribution: list(fields("movilidad count")),
    platform_distribution: list(fields("platform count")),
    content_type_distribution: list(fields("content_type count")),
    volume_timeline: list(fields("month mentions")),
    polarity_time_series: list(fields("month trigger barrier")),
    finding_time_series: list(publicFindingTimeSeries),
    findings_scatter: list(fields("finding_id nombre polarity layer movilidad frecuencia intensidad score confidence citation_count")),
    findings: list(publicFindingsRow),
    top_findings_by_voice: list(fields("finding_id nombre citation_count")),
    top_barriers: list(fields("finding_id nombre movilidad frecuencia intensidad score citation_count")),
    opportunities: list(fields("opportunity_id title decision why_now level evidence_summary what_to_do success_signal confidence", {
      source_mix: list(leaf),
      related_finding_ids: list(leaf)
    })),
    action_studio: list(publicActionStudio),
    tag_distribution: list(fields("taxonomy_key term_key label count avg_score")),
    feature_distribution: list(fields("feature_key feature_value value_type count")),
    evidence: fields("finding_citations tagged_mentions featured_mentions"),
    cross_source_timeline: fields("refKey overlappingMonths", {
      metrics: list(fields("key label unit family overlappingMonths")),
      points: list(fields("month mentions", {
        values: fields("")
      }))
    })
  }),
  "GET sources": fields("contract_version workspace_id", {
    sources: list(fields("source_key source_contract_version name provider source_type connection_method governance_readiness status created_at updated_at id scope entity_id scope_review_status"))
  }),
  "GET studies": publicStudies,
  "GET studies/[studyId]": publicStudies,
  "GET topics": fields("workspace_id contract_version active_profile_id requires_recompute search_is_current serving_profile_id working_profile_id embedding_reference", {
    workspace: fields("id slug name timezone"),
    topics: list(fields("origin created_at updated_at definition scope label term_key definition_digest definition_revision lifecycle discovery_guidance taxonomy_term_id status", {
      inclusion: list(leaf),
      exclusion: list(leaf),
      positive_examples: list(leaf),
      negative_examples: list(leaf),
      localization: publicLocalization
    })),
    readiness: publicReadiness,
    capabilities: fields("can_view can_edit can_execute can_adopt can_request_processing"),
    discovered: fields("available", {
      items: list(leaf)
    }),
    profile: fields("id status version"),
    embedding_preflight: fields("missing_inputs requires_paid_call")
  }),
  "GET topics-narratives": fields("contract_version workspace_id corpus_id filters_hash comparison_filters_hash state", {
    read_scope: publicReadScope,
    profiles: list(publicProfiles),
    topics: publicTopics,
    narratives: publicTopics,
    limitations: list(leaf),
    visibility: fields("classification_details"),
    serving_scope: publicServingScope
  }),
  "GET topics-narratives/[kind]/[termKey]": fields("contract_version workspace_id corpus_id filters_hash kind metric_key state", {
    read_scope: publicReadScope,
    term: fields("term_key label mention_count engagement_total dominant_sentiment denominator share_of_included comparison_mention_count delta comparison_share_of_included share_delta state definition statement"),
    series: list(publicSeries),
    related_terms: list(fields("term_key mention_count meaning")),
    sentiment: fields("positive_mentions neutral_mentions negative_mentions total_mentions dominant meaning"),
    coverage: fields("included_mentions"),
    limitations: list(leaf),
    links: fields("evidence lineage"),
    serving_scope: publicServingScope
  }),
  "GET topics-narratives/[kind]/[termKey]/evidence": fields("contract_version workspace_id corpus_id filters_hash kind term_key", {
    read_scope: publicReadScope,
    evidence_access: fields("state reason"),
    records: list(fields("mention_id occurred_at text_snippet title url platform language country", {
      evidence_quotes: list(fields("quote start end"))
    })),
    page: publicPageRow,
    serving_scope: publicServingScope,
    evidence_serving_scope: publicServingScope
  }),
  "GET topics-narratives/[kind]/[termKey]/evidence?view=all_conversations": fields("contract_version workspace_id generation_id kind term_key scope_digest next_cursor", {
    items: list(publicTopicEvidenceItem),
  }),
  "GET topics-narratives/[kind]/[termKey]/inspection": publicTopicsNarrativesKindTermkeyInspection,
  "GET topics-narratives/[kind]/[termKey]/lineage": fields("contract_version workspace_id corpus_id filters_hash kind term_key", {
    read_scope: publicReadScope,
    profile: publicProfiles,
    materializations: list(fields("materialization_key state computed_at")),
    governed_edges: list(fields("source_type source_id target_type target_id relation_type")),
    import_batch_ids: list(leaf),
    serving_scope: publicServingScope
  }),
  "GET topics-narratives/[kind]/[termKey]?view=all_conversations": publicDetail,
  "GET topics-narratives/insights": fields("contract_version state", {
    result: fields("calculated_through", {
      items: list(fields("priority kind confidence tone insight_id", {
        title: fields("en_us es_mx"),
        limitations: list(fields("en_us es_mx")),
        headline: fields("en_us es_mx"),
        chart: fields("type", {
          items: list(fields("value key"))
        }),
        explanation: fields("en_us es_mx"),
        why_it_matters: fields("en_us es_mx"),
        supporting_mention_ids: list(leaf)
      })),
      window: fields("end start days")
    })
  }),
  "GET topics-narratives/monitoring": publicOverview,
  "GET topics-narratives/page": publicTopicsNarrativesKindTermkeyInspection,
  "GET topics-narratives?view=all_conversations": publicOverview,
  "GET topics/[termKey]/commands": fields("workspace_id term_key request_scope observed_at can_select selection_revision selected definition_revision definition_digest generation_id is_current is_processing mention_count", {
    request_receipt: fields("idempotency_key selected")
  }),
  "GET topics/[termKey]/decision": fields("owner_id status phase"),
  "GET topics/[termKey]/defined-interest-selection": fields("selection_snapshot_digest ready can_select contract_version workspace_id term_key servable", {
    latest_run: fields("status complete is_current"),
    candidate: fields("generation_id taxonomy_term_id definition_digest definition_revision"),
    selection: publicSelection,
    request_receipt: publicRequestReceipt
  }),
  "GET topics/analysis": fields("can_view can_execute"),
  "GET topics/consolidation/activation": fields("workspace_id contract_version can_activate active_revision", {
    binding: publicBindingRow,
    revisions: list(fields("snapshot_id revision snapshot_digest validated_at revision_id revision_digest source_valid", {
      catalog: list(fields("created_at updated_at kind definition label term_key locale definition_digest concept_key definition_revision semantic_identity_digest concept_id"))
    }))
  }),
  "GET triggers-barriers": fields("contract_version workspace_id", {
    study: fields("id title"),
    cut: fields("corpus_revision title period_start period_end snapshot_id published_at output_id analysis_id"),
    coverage: fields("date_from date_through"),
    filter: publicFilter,
    comparison: publicComparison,
    corpus: publicCorpusRow,
    findings: list(publicFindingsRow),
    finding_time_series: list(publicFindingTimeSeries),
    initial_finding: publicInitialFinding,
    initial_evidence: fields("contract_version finding_id", {
      evidence_authority: fields("state", {
        required_usage_purposes: list(leaf)
      }),
      records: list(publicRecords),
      page: publicPageRow
    })
  }),
  "GET triggers-barriers/findings/[findingId]": publicInitialFinding,
  "GET triggers-barriers/findings/[findingId]/evidence": fields("contract_version finding_id", {
    evidence_authority: fields("state", {
      required_usage_purposes: list(leaf)
    }),
    records: list(publicRecords),
    page: publicPageRow
  }),
  "GET triggers-barriers/series": fields("contract_version finding_id", {
    records: list(publicFindingTimeSeries)
  }),
  "PATCH facets": fields("updated"),
  "PATCH memberships": fields("selected selection_revision updated"),
  "POST acquisition-plan/imports": fields("contract_version acquisition_contract_version source_key polling_url replayed", {
    import: publicImports,
    upload: fields("protocol bucket part_size_bytes expires_in_seconds", {
      parts: list(fields("part_number expected_size_bytes upload_url"))
    })
  }),
  "POST acquisition-plan/imports/[importBatchId]": fields("polling_url replayed job_id contract_version acquisition_contract_version source_key", {
    import: publicImports
  }),
  "POST conversation-exports": fields("ticket"),
  "POST facets": fields("confirmed replayed waiting_full_confirmation"),
  "POST imports/setup": fields("source_key contract_version category_name category_name_suggested plan_state needs_plan_update configured storage_ready ready_for_import external_ai_processing timezone import_url", {
    sources: list(publicSources),
    slots: list(fields("slot_key scope label")),
    plan_blockers: list(leaf)
  }),
  "POST listening/map/edits": fields("applied contract_version"),
  "POST semantic-context/reconcile": publicPreparation,
  "POST signal/[outputId]/chat": fields("answer status", {
    evidence: list(fields("source_type title platform published_at similarity text"))
  }),
  "POST studies/[studyId]/drill": fields("", {
    items: list(fields("date network text"))
  }),
  "POST topics": fields("result_profile_id term_key semantic_changed prior_profile_status prior_had_ready_search replayed contract_version workspace_id active_profile_id working_profile_id serving_profile_id requires_recompute search_is_current reused", {
    profile: publicProfile,
    topics: list(publicEditableTopic),
    embedding_preflight: publicEmbeddingPreflight,
    readiness: publicReadiness
  }),
  "POST topics/[termKey]": fields("result_profile_id term_key semantic_changed prior_profile_status prior_had_ready_search replayed contract_version workspace_id active_profile_id working_profile_id serving_profile_id requires_recompute search_is_current", {
    profile: publicProfile,
    topics: list(publicEditableTopic),
    embedding_preflight: publicEmbeddingPreflight,
    readiness: publicReadiness
  }),
  "POST topics/[termKey]/commands": fields("workspace_id term_key request_scope observed_at can_select selection_revision selected definition_revision definition_digest generation_id is_current is_processing mention_count result_profile_id semantic_changed prior_profile_status prior_had_ready_search replayed contract_version active_profile_id working_profile_id serving_profile_id requires_recompute search_is_current", {
    request_receipt: fields("idempotency_key selected"),
    profile: publicProfile,
    topics: list(publicEditableTopic),
    embedding_preflight: publicEmbeddingPreflight,
    readiness: publicReadiness
  }),
  "POST topics/[termKey]/decision": fields("owner_id replayed"),
  "POST topics/[termKey]/defined-interest-selection": publicRequestReceipt,
  "POST topics/consolidation/activation": fields("snapshot_id snapshot_digest denominator replayed activation operation_id", {
    binding: publicBindingRow
  }),
  "POST topics/consolidation/edition": fields("revision_id revision revision_digest snapshot_id snapshot_digest"),
  "PUT labeling/settings": publicLabelingSettings
};

export type ClientContract = keyof typeof clientContracts;
