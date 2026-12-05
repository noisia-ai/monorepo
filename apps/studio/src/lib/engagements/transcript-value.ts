/**
 * Whether a value the agent proposed says more than its passage does.
 *
 * A passage that is in the call says the words were spoken, not that the value
 * next to it follows from them. Two things a value can add are caught here,
 * because they can be checked without judging: a name nobody said, and an
 * option the passage does not mention. Anything else is for the person to
 * read: the value and its passage are shown together before anything is
 * accepted.
 */

const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const wordsOf = (text: string) => plain(text).split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/** Every word of the call, names of who speaks included: a name in the list of participants was said. */
export function callWords(transcript: string) {
  return new Set(wordsOf(transcript));
}

/** A word is on the call as it is, or in its singular or plural. */
function said(word: string, call: Set<string>) {
  return [word, `${word}s`, `${word}es`, word.replace(/s$/u, ""), word.replace(/es$/u, "")].some((form) => form.length > 0 && call.has(form));
}

/** Marks that can come right before the first word of a sentence. */
const OPENING = /[\s¿¡"'“‘«]/u;
/** What a sentence, a line or an item of a list ends with. */
const ENDING = /[.!?…\n/•]/u;

/**
 * The names in a value that are nowhere in the call. A name is a word with a
 * capital letter that does not start a sentence, or a run of such words even
 * when it does: "Ana Torres" at the start is a name, "Entregar" is not. Words
 * of one or two letters are not looked at ("EE. UU.", "Co").
 *
 * With `everyWord`, for the items of a list, the first word counts too: a
 * competitor is a name wherever it stands.
 */
export function unsaidNames(value: string, call: Set<string>, options: { everyWord?: boolean } = {}) {
  const found = [...value.matchAll(/\p{L}[\p{L}\p{M}\p{N}'’-]*/gu)].map((match) => {
    let before = match.index - 1;
    while (before >= 0 && OPENING.test(value[before] ?? "")) before -= 1;
    return {
      capital: /^\p{Lu}/u.test(match[0]), start: before < 0 || ENDING.test(value[before] ?? ""),
      text: match[0], at: match.index, end: match.index + match[0].length
    };
  });
  const names = found.filter((word, index) => {
    if (!word.capital) return false;
    if (options.everyWord || !word.start) return true;
    // The first word of a sentence has a capital anyway. It is part of a name only when the next word has one too.
    const next = found[index + 1];
    return Boolean(next?.capital && /^\s+$/u.test(value.slice(word.end, next.at)));
  });
  return [...new Set(names.filter((word) => wordsOf(word.text).some((part) => part.length >= 3 && !said(part, call))).map((word) => word.text))];
}

/**
 * For the options that name a thing people say by its name, the words that
 * say it. A word ending in `*` is the start of a word ("present*": presentar,
 * presentación, presentation). An option that is not here is a judgement
 * ("the whole category", "paid", "to enter a market") or is settled by the
 * call itself (its language): no word in the passage could settle it, so it
 * is left to the person.
 */
const OPTION_WORDS: Record<string, Record<string, readonly string[]>> = {
  study_formats: {
    live_presentation: ["present*", "apresent*", "en vivo", "ao vivo", "live", "sesion", "session", "reunion", "junta", "meeting", "workshop"],
    pdf: ["pdf"],
    pptx: ["pptx", "ppt", "powerpoint", "power point", "diapositiva*", "lamina*", "slide*", "deck"]
  },
  period: {
    last_3_months: ["3", "tres", "three", "trimestr*", "quarter*"],
    last_6_months: ["6", "seis", "six", "semestr*", "medio ano", "meio ano", "half"],
    last_12_months: ["12", "doce", "twelve", "doze", "ano", "anual*", "year*", "annual*"]
  },
  conversation_places: {
    social: ["redes", "social*", "facebook", "instagram", "tiktok", "twitter", "youtube", "linkedin", "whatsapp", "threads"],
    reviews: ["resena*", "review*", "calificacion*", "rating*", "opinion*", "avaliac*"],
    search_ai: ["buscador*", "busqueda*", "search*", "google", "seo", "chatgpt", "gemini", "inteligencia artificial", "respuestas de ia", "busca*"],
    forums: ["foro*", "forum*", "reddit", "comunidad*", "communit*", "comunidade*"],
    media: ["medios", "media", "midia", "prensa", "press", "imprensa", "noticia*", "news", "periodic*", "blog*", "diario*"]
  }
};

/** The proposed options of a field that its passage does not mention. Options that carry no words are not looked at. */
export function optionsNotInQuote(field: string, options: string[], quote: string) {
  const tokens = wordsOf(quote), text = ` ${tokens.join(" ")} `;
  const mentions = (word: string) => (word.endsWith("*") ? tokens.some((token) => token.startsWith(word.slice(0, -1))) : text.includes(` ${word} `));
  return options.filter((option) => {
    const words = OPTION_WORDS[field]?.[option];
    return words ? !words.some(mentions) : false;
  });
}
