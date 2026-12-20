// Shared by the server projection tests and Studio's final client boundary.
export const forbiddenKeys = [
  "sample", "sample_size", "muestra", "analyzed", "answered", "processed", "kappa", "layer_stability",
  "discovery", "funnel", "query_bias", "checks", "share_of_corpus", "denominator", "spent_micro_usd",
  "passes", "cap_micro_usd", "estimate", "prompt", "run_id", "pricing", "receipt",
  "posts", "votes", "share", "author", "notes", "model", "coverage", "internal_coverage", "job_id",
  "root_id", "execution_id", "budget", "cost", "direction_lines", "recount_of", "recount", "cut",
  "category_base", "mentions_on_whole_category", "mentions_on_base", "scope", "from_lexicon", "kept",
  "category_topics", "from_parent_publication", "outside_topics", "market", "axes", "direction_probable",
  "counted_as", "brand_questions", "grouped_mentions", "of_them_counted", "of_them_only_for_discovery",
  "grouping", "directed", "about_the_subject", "about_the_subject_by_use", "about_the_subject_by_target",
  "competitor_as_category", "with_a_motive", "without_a_motive", "cut_share_of_corpus",
  "directed_share_of_cut", "barrier_share_of_directed", "direction_share_of_cut", "directions_over_the_share_allowed",
  "direction_balance", "at_the_common_line", "counted_below_the_common_line", "naming", "motive_support",
  "motive_support_before_contrast", "motive_support_of_source", "literal_use", "priorities", "by_target",
  "competitor_mentions", "mentions_competitor_as_category", "competitor", "motive_key",
] as const;

function invalid(): never { throw new Error("Invalid study output"); }
function record(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) invalid();
  return value as Record<string, unknown>;
}
const list = (value: unknown): unknown[] => Array.isArray(value) ? value : invalid();
const text = (value: unknown) => typeof value === "string" ? value : invalid();
const count = (value: unknown) => typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : invalid();
function words(value: unknown) {
  const w = record(value);
  return { name: text(w.name), definition: text(w.definition) };
}
function breakdown(value: unknown) {
  return list(value).map(item => {
    const row = record(item);
    return { key: text(row.key), mentions: count(row.mentions) };
  });
}

// Rebuild every level, including wording and breakdowns. New worker fields stay private.
export function projectStudyOutput(output: unknown) {
  const study = record(output);
  if (study.contract_version !== "signal-study-output-v1") invalid();
  return {
    corpus_mentions: count(record(study.cut).corpus_mentions),
    motives: list(study.motives).map(value => {
      const m = record(value), w = record(m.wording), layer = record(m.layer_record);
      const ratio = m.share_of_directed;
      if (typeof ratio !== "number" || !(ratio >= 0 && ratio <= 1)) invalid();
      return {
        key: text(m.motive_key),
        wording: { original_language: text(w.original_language), original: words(w.original), en: words(w.en), es: words(w.es) },
        layer: text(m.layer), permission: text(m.permission), mentions: count(m.mentions), share_of_directed: ratio,
        trigger: count(m.mentions_with_trigger_signal), barrier: count(m.mentions_with_barrier_signal),
        tension: count(m.mentions_with_tension), by_month: breakdown(m.by_month),
        by_channel: breakdown(m.by_channel), listening_topics: breakdown(m.listening_topics),
        layer_record: { proofs: list(layer.proofs ?? []).map(text) },
        verbatims: list(m.verbatims).map(item => {
          const v = record(item);
          return { quote: text(v.quote), platform: v.platform === null ? null : text(v.platform),
            published_at: v.published_at === null ? null : text(v.published_at), url: text(v.url) };
        }),
      };
    }),
  };
}
