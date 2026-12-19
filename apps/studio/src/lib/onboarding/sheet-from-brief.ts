import type { BrandOnboardingSheetChangeV1, BrandOnboardingSheetV1 } from "@noisia/db";
import { COUNTRY_CATALOG } from "@/lib/country-catalog";
import { closestIndustry } from "@/lib/industry-catalog";
import { onboardingSheetChanges } from "./sheet-values";

const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const filled = (value: unknown) => Array.isArray(value) ? value.length > 0 : typeof value === "string" ? value.trim().length > 0 : Boolean(value);
const said = (sheet: BrandOnboardingSheetV1, key: string) => {
  const value = sheet[key]?.value;
  return Array.isArray(value) ? value.join("; ") : typeof value === "string" ? value.trim() : "";
};

// A country's name in Spanish is also the name of a town or a word in these cases. A market written as «tiendas en
// Guadalupe» must not become a country, so they are only read from their code.
const AMBIGUOUS = new Set(["GP", "GD", "RE", "LC", "GE", "JE", "MF", "SX", "DM", "MS", "SH", "IM", "TD"]);
const NAMES: Array<[string, string]> = (() => {
  const out: Array<[string, string]> = [["estados unidos", "US"], ["eeuu", "US"], ["ee uu", "US"], ["usa", "US"], ["reino unido", "GB"],
    ["united kingdom", "GB"], ["mexico", "MX"]];
  for (const locale of ["en", "es"]) {
    const names = new Intl.DisplayNames([locale], { type: "region" });
    for (const { code } of COUNTRY_CATALOG) {
      const name = names.of(code);
      if (name && name !== code && !AMBIGUOUS.has(code)) out.push([plain(name), code]);
    }
  }
  // Longer names first, so «Guinea Ecuatorial» is not read as Guinea.
  return out.filter(([name]) => name.length > 3).sort((a, b) => b[0].length - a[0].length);
})();

/** The countries a market written in words names, as codes, in the order they are named. */
export function countriesNamedIn(text: string) {
  let rest = " " + plain(text) + " ";
  const found: Array<[number, string]> = [];
  for (const [name, code] of NAMES) {
    const at = rest.indexOf(" " + name + " ");
    if (at < 0) continue;
    if (!found.some(([, known]) => known === code)) found.push([at, code]);
    rest = rest.split(" " + name + " ").join(" ".repeat(name.length + 2));
  }
  return found.sort((a, b) => a[0] - b[0]).map(([, code]) => code).slice(0, 12);
}

function competitorsNamedIn(text: string) {
  const pieces = text.split(/[;\n]+/u).map(piece => piece.trim()).filter(Boolean);
  const names = pieces.length > 1 ? pieces : text.split(/\s*,\s*|\s+(?:y|e|and)\s+/u).map(piece => piece.trim()).filter(Boolean);
  return [...new Set(names.map(name => name.replace(/[.\s]+$/u, "")))].filter(name => name.length >= 2 && name.length <= 240).slice(0, 20);
}

/**
 * What the brief already says that the brand card also asks for: the markets as countries, the industry and the
 * competitors. The agent writes the brief from a person's notes and may stop there, and the person would then type
 * the same thing again on the card. These are proposals to confirm, from the person's own words, and only for a field
 * of the card that is still empty: nothing a person or anyone else already put there is touched.
 */
export function brandSheetFromBrief(sheet: BrandOnboardingSheetV1, engagementKind?: string | null): BrandOnboardingSheetChangeV1[] {
  const empty = (key: string) => !sheet[key] || (sheet[key]!.source !== "person" && !filled(sheet[key]!.value));
  const wanted: Array<[string, unknown, string]> = [];
  const markets = said(sheet, "brief.markets"), industry = said(sheet, "brief.industry"), competitors = said(sheet, "brief.competitors");
  if (empty("countries") && markets) {
    const codes = countriesNamedIn(markets);
    if (codes.length) wanted.push(["countries", codes, markets]);
  }
  if (empty("industry") && industry) {
    const named = closestIndustry(industry) ?? industry.split(/[,;.\n]/u)[0]!.trim();
    if (named.length >= 2 && named.length <= 80) wanted.push(["industry", named, industry]);
  }
  if (empty("competitors") && competitors) {
    const names = competitorsNamedIn(competitors);
    if (names.length) wanted.push(["competitors", names, competitors]);
  }
  // Each value goes through the same check as any other proposal for the card; one that does not pass is left out.
  return wanted.flatMap(([key, value, quote]) => {
    const checked = onboardingSheetChanges({ [key]: value }, { source: "call", engagementKind, allowed: [key] });
    return "changes" in checked ? checked.changes.map(change => ({ ...change, evidence: { quote: quote.slice(0, 2000) } })) : [];
  });
}
