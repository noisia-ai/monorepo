import { detectAll, toISO2 } from "tinyld";

type Fields = Record<string, unknown>;
function fields(value: unknown): Fields {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Fields : {};
}
const plain = (s: string) => s.trim().normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
function dictionary(type: "region" | "language") {
  const codes = new Map<string, string>();
  const names = ["es", "en"].map(locale => new Intl.DisplayNames(locale, { type, fallback: "none" }));
  const alphabet = "abcdefghijklmnopqrstuvwxyz";
  for (const a of alphabet) for (const b of alphabet) {
    const code = type === "region" ? (a + b).toUpperCase() : a + b;
    if (type === "region" && /^(ZZ|EU|UN|EZ|XA|XB|QO)$/u.test(code)) continue;
    if (type === "region" && new Intl.Locale("und-" + code).region !== code) continue;
    for (const name of names) {
      const label = name.of(code);
      if (label) {
        codes.set(plain(code), code);
        if (!codes.has(plain(label))) codes.set(plain(label), code);
      }
    }
  }
  return codes;
}

const languages = dictionary("language");
const countries = dictionary("region");
for (const [name, code] of Object.entries({ usa: "US", "ee. uu.": "US", eeuu: "US", uk: "GB", mex: "MX" })) {
  countries.set(name, code);
}

export function monidLanguage(row: Fields, text: string) {
  for (const value of [row.language, row.lang, row.language_code, row["language code"], row.languageCode, row.captionLanguage,
    row.desc_language, row.text_language, row.comment_language, row.defaultAudioLanguage, row.defaultLanguage]) {
    if (typeof value !== "string") continue;
    const key = plain(value);
    const code = languages.get(key) ?? languages.get(toISO2(key.split(/[-_]/u)[0]!));
    if (code) return code;
  }
  // No locale prior. A link, a handle or an emoji need not have a language.
  const sample = text.slice(0, 4096).replace(/https?:\/\/\S+|[@#]\S+/giu, " ");
  const words = sample.match(/\p{L}+/gu);
  if (!words || words.length < 4 || words.join("").length < 16) return;
  const [best, next] = detectAll(sample);
  if (!best || best.accuracy < 0.35 || best.accuracy - (next?.accuracy ?? 0) < 0.15) return;
  return languages.get(best.lang);
}

function country(value: unknown) {
  return typeof value === "string" ? countries.get(plain(value)) : undefined;
}
function explicit(row: Fields) {
  return country(row.country_code) ?? country(row["country code"]) ?? country(row.countryCode) ?? country(row.country)
    ?? country(fields(row.country).code) ?? country(row.country_name) ?? country(row.countryName);
}
function address(value: unknown) {
  if (typeof value === "string") {
    const part = value.split(",").at(-1)!.trim();
    // A state abbreviation in an address (e.g. Oakland, CA) is ambiguous.
    if (value.includes(",") && part.length === 2 && !/^(MX|US|ES|UK)$/iu.test(part)) return;
    return country(part);
  }
}

function location(value: unknown) {
  if (typeof value === "string") return address(value);
  if (!value || typeof value !== "object") return;
  const place = fields(value);
  return explicit(place) ?? explicit(fields(place.address)) ?? address(place.full_name)
    ?? address(place.location) ?? address(place.address) ?? country(place.name);
}

// Visit geographic fields only. Never infer geography from post text, language or search parameters.
export function monidCountry(row: Fields) {
  const direct = explicit(row) ?? location(row.place) ?? location(row.geo) ?? location(row.location)
    ?? location(row.address) ?? country(row["location country"]) ?? country(row.region);
  if (direct) return direct;
  for (const key of ["author", "user", "owner", "page", "publisher", "source", "channel", "media"]) {
    const entity = fields(row[key]);
    const found = explicit(entity) ?? country(entity.region) ?? country(row[key + "Country"])
      ?? country(row[key + "_country"]) ?? country(row[key + " country"])
      ?? country(row[key + "_country_code"]) ?? country(row[key + "CountryCode"])
      ?? country(row[key + "_region"]) ?? country(row[key + "Region"])
      ?? location(entity.location) ?? location(fields(entity.legacy).location)
      ?? location(row[key + " location"]) ?? location(row[key + "_location"]) ?? location(row[key + "Location"]);
    if (found) return found;
  }
}
