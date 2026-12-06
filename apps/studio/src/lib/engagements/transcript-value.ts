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

/**
 * Words that take a capital by grammar and name nobody: the days, the months
 * and the names of languages, in Spanish, English and Portuguese. English
 * writes "Spanish" and "March" with one whether or not anybody said them. The
 * list is closed on purpose: nothing else is here until a call shows it is
 * needed.
 */
const CAPITAL_BY_GRAMMAR = new Set([
  "lunes", "martes", "miercoles", "jueves", "viernes", "sabado", "domingo",
  "monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday",
  "segunda", "terca", "quarta", "quinta", "sexta",
  "enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "setiembre", "octubre", "noviembre", "diciembre",
  "january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december",
  "janeiro", "fevereiro", "marco", "maio", "junho", "julho", "setembro", "outubro", "novembro", "dezembro",
  "espanol", "castellano", "ingles", "portugues", "spanish", "english", "portuguese", "espanhol"
]);

/** Marks that can come right before the first word of a sentence. */
const OPENING = /[\s¿¡"'“‘«]/u;
/** What a sentence, a line or an item of a list ends with. */
const ENDING = /[.!?…\n/•]/u;

/**
 * The names in a value that are nowhere in the call. A name is a word with a
 * capital letter that does not start a sentence or a line. The word that does
 * is never looked at, because it has a capital anyway: of "Ana Torres" at the
 * start, "Torres" is looked at and "Ana" is not, and so a name of one word
 * that opens a sentence gets through. Words of one or two letters are not
 * looked at either ("EE. UU.", "Co").
 *
 * With `everyWord`, for the items of a list, the first word counts too: a
 * competitor is a name wherever it stands.
 */
export function unsaidNames(value: string, call: Set<string>, options: { everyWord?: boolean } = {}) {
  // Digits right before a letter are part of the word ("7Eleven"), as they are in the words of the call: read without
  // them, a name with a number in front would be found in a call that only said the rest of it.
  const found = [...value.matchAll(/\p{N}*\p{L}[\p{L}\p{M}\p{N}'’-]*/gu)].map((match) => {
    let before = match.index - 1;
    // Spaces and opening marks are stepped over, but not the end of a line: a new line starts a sentence.
    while (before >= 0 && OPENING.test(value[before] ?? "") && !ENDING.test(value[before] ?? "")) before -= 1;
    // A dash or an asterisk that opens its line is the mark of a list, like a bullet.
    const listMark = before >= 0 && /[-–—*]/u.test(value[before] ?? "") && /(?:^|\n)[ \t]*$/u.test(value.slice(0, before));
    return { capital: /^\p{N}*\p{Lu}/u.test(match[0]), start: before < 0 || listMark || ENDING.test(value[before] ?? ""), text: match[0] };
  });
  // The first word of a sentence or of a line has a capital anyway, so it is never looked at: "Analizar" before a
  // name is a verb. The words with a capital after it are looked at one by one, like any other word of the sentence.
  const names = found.filter((word) => word.capital && (options.everyWord || !word.start));
  const missing = (part: string) => part.length >= 3 && !CAPITAL_BY_GRAMMAR.has(part) && !said(part, call);
  return [...new Set(names.filter((word) => wordsOf(word.text).some(missing)).map((word) => word.text))];
}

/**
 * For the options that name a thing people say by its name, the words that
 * say it. A word ending in `*` is the start of a word ("present*": presentar,
 * presentación, presentation).
 *
 * The other fields with options carry no words, on purpose: who the study is
 * about, the moment of decision, paid or free, who will be in the room,
 * whether a listening tool is used, and the language of the deliverable. They
 * are judgements, or are settled by the call itself (its language), so no
 * word in a passage proves them and looking for one only turns good answers
 * away: "the whole category" and "paid" are rarely said in those words. Their
 * passage still has to be in the call, and the person reads it next to the
 * option before accepting.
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
  // A word is in the passage as it is or in its plural ("PDFs", "reuniones"); two words, one after the other.
  const mentions = (word: string) => {
    if (word.endsWith("*")) return tokens.some((token) => token.startsWith(word.slice(0, -1)));
    if (word.includes(" ")) return text.includes(` ${word} `);
    return tokens.some((token) => token === word || token === `${word}s` || token === `${word}es`);
  };
  return options.filter((option) => {
    const words = OPTION_WORDS[field]?.[option];
    return words ? !words.some(mentions) : false;
  });
}
