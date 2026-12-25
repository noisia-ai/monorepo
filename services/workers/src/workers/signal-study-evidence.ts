import { createHash } from "node:crypto";
import type { SignalStudyEvidenceV1, SignalStudyMarketLabelV1 } from "@noisia/db";
import { pickSignalStudyVerbatimV1, safeGuidedQuote, validateSignalStudyCountriesV1 } from "@noisia/query-engine";

export type Evidence = SignalStudyEvidenceV1;
type Direction = "trigger" | "barrier" | "mixed";
type CountrySource = "provider" | "local_sign" | "label" | "unknown";
export type Verbatim = {
  quote: string; url: string; platform: string | null; published_at: string | null;
  root_ref?: string; direction?: Direction; country?: string; country_source?: CountrySource;
  category_focus?: "trata" | "de_paso"; language?: string; language_fallback?: true; author?: string; engagement?: number;
};
type LayerSource = { motive: string; layer: string; proof: string; root_id: string };
const hash = (key: string) => createHash("sha256").update(key).digest("hex");
const iso = new Map<string, string | undefined>();
function countryCode(value: string) {
  if (!iso.has(value)) {
    try { iso.set(value, validateSignalStudyCountriesV1([value]).countries[0]); }
    catch { iso.set(value, undefined); }
  }
  return iso.get(value);
}

// Follow the frozen cut first. An answer for a set of countries cannot
// identify which one. Only a single chosen market can resolve a local sign.
export function placement(row: Pick<Evidence, "country" | "country_source">, label?: SignalStudyMarketLabelV1, countries: string[] = [], chosen = false):
  { country?: string; country_source: CountrySource } {
  const code = label ? label.brand ?? label.provider ?? label.page : row.country;
  const source = label?.brand ? "brand" : label?.provider ? "provider" : label?.page ? "page" : row.country_source;
  const single = countries.length === 1 && label && (label.answer === "in_market" || (chosen && label.answer !== "elsewhere"));
  const country = countryCode(code ?? (single ? countries[0]! : ""));
  if (!country) return { country_source: "unknown" };
  return { country, country_source: code ? source === "provider" ? "provider" : source === "page" ? "local_sign" : "label"
    : label?.answer === "in_market" ? "label" : "local_sign" };
}

function link(url: string | null): url is string {
  if (!url || !/^https?:\/\//iu.test(url)) return false;
  try { const parsed = new URL(url); return !!parsed.hostname && !parsed.username && !parsed.password; }
  catch { return false; }
}
function origin(study: string, row: Evidence, url: string) {
  return { root_ref: hash(study + ":" + row.root_id), url, platform: row.platform, published_at: row.published_at };
}

export function layerProofs(study: string, motive: { motive_key: string; layer: string; layer_record: Record<string, unknown> },
  sources: LayerSource[], meta: Map<string, Evidence>) {
  const proofs = motive.layer_record.proofs;
  if (!Array.isArray(proofs)) return [];
  return sources.flatMap(item => {
    const row = meta.get(item.root_id);
    if (item.motive !== motive.motive_key || item.layer !== motive.layer || !proofs.includes(item.proof)
      || !row?.text || !link(row.url) || !item.proof.trim() || !row.text.includes(item.proof)) return [];
    return [{ proof: item.proof, ...origin(study, row, row.url) }];
  });
}

export function quoteCandidate(study: string, motive: string, row: Evidence, direction: string, place = placement(row)) {
  if (direction !== "trigger" && direction !== "barrier" && direction !== "mixed") return null;
  // Consumer voices only. An unknown voice (older templates do not ask it) is kept, as before.
  if (!row.text || row.voice === "media" || row.voice === "brand_official" || row.voice === "retail_promo"
    || row.voice === "institution" || !link(row.url)) return null;
  const quote = pickSignalStudyVerbatimV1(row.text, 280);
  if (!quote || [...quote].length < 60 || !safeGuidedQuote(quote, row.text)) return null;
  const verbatim: Verbatim = { quote, ...origin(study, row, row.url), direction, ...place,
    ...(row.category_focus === "about" ? { category_focus: "trata" } : row.category_focus === "passing" ? { category_focus: "de_paso" } : {}),
    ...(row.language ? { language: row.language } : {}), ...(row.author ? { author: row.author } : {}),
    ...(row.engagement != null && Number.isFinite(row.engagement) ? { engagement: row.engagement } : {}) };
  const normalized = quote.normalize("NFKD").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  if (!normalized) return null;
  return { verbatim, fingerprint: hash(normalized), tie: hash([study, motive, row.root_id].join(":")),
    time: Date.parse(row.published_at ?? "") || 0 };
}

export type Candidate = NonNullable<ReturnType<typeof quoteCandidate>>;
type Preference = { language: string; countries: readonly string[] };
const primary = (language?: string) => language?.trim().toLowerCase().split(/[-_]/u)[0];

export function selectQuotes(candidates: Candidate[], limit = 12, preference?: Preference): Verbatim[] {
  const fallback = (quote: Verbatim) => preference && primary(quote.language) !== primary(preference.language);
  const rank = (quote: Verbatim) => !preference ? 0 : (fallback(quote) ? 2 : 0) +
    (preference.countries.length && !preference.countries.includes(quote.country ?? "") ? 1 : 0);
  const groups: Candidate[][] = [[], [], [], []];
  for (const candidate of candidates) groups[rank(candidate.verbatim)]!.push(candidate);
  const seen = new Set<string>(), selected: Verbatim[] = [];
  const max = Math.min(12, limit);
  for (const group of groups) {
    const both = group.some(c => c.verbatim.direction === "trigger") && group.some(c => c.verbatim.direction === "barrier");
    const counts = { trigger: 0, barrier: 0, mixed: 0 }, extra: Verbatim[] = [];
    for (const { verbatim, fingerprint } of group.sort((a, b) =>
      (b.verbatim.engagement ?? 0) - (a.verbatim.engagement ?? 0) || b.time - a.time || a.tie.localeCompare(b.tie))) {
      if (selected.length >= max) return selected;
      if (seen.has(fingerprint)) continue;
      seen.add(fingerprint);
      const quote = fallback(verbatim) ? { ...verbatim, language_fallback: true as const } : verbatim;
      // Balance within a tier. Exhaust its distinct voices before switching market or language.
      if (both && counts[verbatim.direction!]++ >= 6) {
        if (preference && extra.length < max) extra.push(quote);
      } else selected.push(quote);
    }
    selected.push(...extra.slice(0, max - selected.length));
  }
  return selected;
}

export function quoteCountries(declared: readonly string[], totals: { country: string; mentions: number }[]) {
  const top = totals.filter(row => countryCode(row.country))
    .sort((a, b) => b.mentions - a.mentions || a.country.localeCompare(b.country))
    .slice(0, 5).map(row => countryCode(row.country)!);
  return [...new Set([...declared, ...top])];
}

export function countryQuotes(candidates: Candidate[], countries: string[], preference?: Preference) {
  const pools = new Map(countries.map(code => [code, [] as Candidate[]]));
  for (const candidate of candidates) {
    const country = candidate.verbatim.country;
    if (country) pools.get(country)?.push(candidate);
  }
  return [...pools].map(([country, pool]) => [country, selectQuotes(pool, 3, preference)] as const);
}
