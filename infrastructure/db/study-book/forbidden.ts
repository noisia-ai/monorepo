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

class InvalidStudyOutput extends Error {}
function invalid(): never { throw new InvalidStudyOutput("Invalid study output"); }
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

function directionCell(value:unknown) {
  const row=record(value);
  const mentions=count(row.mentions),up=count(row.trigger),down=count(row.barrier),tension=count(row.tension);
  if (mentions!==up+down+tension) invalid();
  return {mentions,up,down,tension,saldo:up-down};
}

// The brief is frozen with this study. The brand's current competitors may
// have changed order or membership since that date.
function roster(value:unknown,brief:unknown) {
  const subject=record(brief);
  const names=[text(subject.own_brand),...list(subject.competitors).map(text)];
  const rows=list(value);
  if (rows.length!==names.length) invalid();
  return rows.map((item,i)=>{
    const row=record(item);
    if (row.key!=="s"+String(i+1).padStart(2,"0") || row.name!==names[i] ||
        row.kind!==(i===0?"own":"competitor")) invalid();
    return {key:text(row.key),name:text(row.name)};
  });
}

// Brands are an optional feature. Validate the whole matrix before exposing
// any column, so a missing cell cannot shift a competitor onto another brand.
function brandMatrix(study:Record<string,unknown>,brief:unknown,motives:Record<string,unknown>[]) {
  try {
    const subjects=roster(study.subjects,brief);
    const rows=motives.map(m=>{
      const cells=record(m.by_subject);
      return Object.fromEntries(subjects.map(({key})=>[key,directionCell(cells[key])]));
    });
    return {subjects,rows};
  } catch (error) {
    if (error instanceof InvalidStudyOutput) return undefined;
    throw error;
  }
}

// Topic direction is optional too: a malformed or duplicated cell drops the
// feature, never the motives every other study reader depends on.
function topicDirections(study:Record<string,unknown>) {
  try {
    const rows=list(study.topic_direction).map(item=>({key:text(record(item).topic_key),...directionCell(item)}));
    if (new Set(rows.map(t=>t.key)).size!==rows.length) invalid();
    return rows;
  } catch (error) {
    if (error instanceof InvalidStudyOutput) return undefined;
    throw error;
  }
}

// Rebuild every level, including wording and breakdowns. New worker fields stay private.
export function projectStudyOutput(output: unknown, brief?: unknown) {
  const study = record(output);
  if (study.contract_version !== "signal-study-output-v1") invalid();
  const features=Array.isArray(study.features)?study.features:[];
  const motives=list(study.motives).map(record);
  const matrix=features.includes("subjects")?brandMatrix(study,brief,motives):undefined;
  const topicDirection=features.includes("topic_direction")?topicDirections(study):undefined;
  return {
    ...(matrix?{subjects:matrix.subjects}:{}),...(topicDirection?{topicDirection}:{}),
    corpus_mentions: count(record(study.cut).corpus_mentions),
    motives: motives.map((m,i) => {
      const w = record(m.wording), layer = record(m.layer_record);
      const ratio = m.share_of_directed;
      if (typeof ratio !== "number" || !(ratio >= 0 && ratio <= 1)) invalid();
      return {
        ...(matrix?{bySubject:matrix.rows[i]!}:{}),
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
