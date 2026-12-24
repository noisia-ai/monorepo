/**
 * A stored key read as words: «gobierno_o_autoridad» becomes «Gobierno o autoridad». Only the first letter is raised,
 * so an accented word and a name keep the case they were written in.
 */
export function signalKeyAsWordsV1(key: string, locale = "es"): string {
  const words = key.replace(/[_-]+/gu, " ").trim();
  return words ? words.charAt(0).toLocaleUpperCase(locale) + words.slice(1) : key;
}
