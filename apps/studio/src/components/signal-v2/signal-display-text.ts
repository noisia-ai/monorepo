/** The named entities a provider leaves in a mention's text. Any other name is shown as it came. */
const NAMED: Record<string, string> = { quot: "\"", amp: "&", lt: "<", gt: ">", apos: "'", nbsp: " " };

/**
 * A mention's text as a person reads it: the HTML entities a provider left in it become their characters, once.
 * What comes out is still shown as text, never as markup.
 */
export function signalDisplayTextV1(text: string): string {
  return text.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,6});/giu, (whole: string, body: string) => {
    if (body[0] !== "#") return NAMED[body.toLowerCase()] ?? whole;
    const code = body[1]?.toLowerCase() === "x" ? Number.parseInt(body.slice(2), 16) : Number.parseInt(body.slice(1), 10);
    return Number.isInteger(code) && code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : whole;
  });
}

/**
 * A stored key read as words: «gobierno_o_autoridad» becomes «Gobierno o autoridad». Only the first letter is raised,
 * so an accented word and a name keep the case they were written in.
 */
export function signalKeyAsWordsV1(key: string, locale = "es"): string {
  const words = key.replace(/[_-]+/gu, " ").trim();
  return words ? words.charAt(0).toLocaleUpperCase(locale) + words.slice(1) : key;
}
