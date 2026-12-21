export type StudyLanguage = "es-MX" | "en-US";

// The two supported editions. A market that includes a Spanish-speaking country
// defaults to Spanish unless the editor or the selected brief specifies one.
const spanish = new Set("AR BO CL CO CR CU DO EC ES GQ GT HN MX NI PA PE PR PY SV UY VE".split(" "));
export function marketLanguage(countries:unknown):StudyLanguage {
  return Array.isArray(countries) && countries.some(country=>spanish.has(country)) ? "es-MX" : "en-US";
}
