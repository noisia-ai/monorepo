/**
 * Whether a passage the agent gave as backing was said on the call.
 *
 * A passage copied character for character is backed, as it always was. A real
 * call is not that tidy: people cut each other off, repeat a word, and the
 * transcript puts a time and a name in the middle of a sentence. So a passage
 * is also backed when it can be split into parts that are all in the call, in
 * the same order and close together. What nobody said is still not backed.
 *
 * Before comparing, on both sides: the times and the names of who speaks are
 * left out, case, spaces and punctuation do not count, and a word said twice
 * in a row counts once. A short word of assent from the other person, between
 * two turns of the same speaker, is stepped over.
 */

/** In the passage, an ellipsis separates two parts that were not said one right after the other. */
const ELLIPSIS = /\s*[[(]?\s*(?:\.{3,}|…)\s*[\])]?\s*/u;
/** A part shorter than this could be put together out of loose words. */
export const QUOTE_PART_MIN = 15;
/** From where the first part starts to where the last one ends, in characters of the call as compared. */
export const QUOTE_SPAN_MAX = 1500;
/** The other person's turn is stepped over only when it is this short and says nothing of its own. */
const INTERJECTION_MAX_WORDS = 3;

const TIME = String.raw`[\[(]?\d{1,2}:\d{2}(?::\d{2})?(?:[.,]\d{1,3})?[\])]?`;
/** `12:04 Ana P.: text`, `[00:12:04] Ana: text`, `12:04 - Ana: text`. */
const TIMED_TURN = new RegExp(String.raw`^\s*${TIME}\s*(?:[-–—]\s*)?([^:\n]{1,60}):(?=\s|$)(.*)$`, "u");
/** `Ana Pérez: text`, in a transcript that carries no times. */
const NAMED_TURN = /^\s*(\p{Lu}[^:\n]{0,40}):(?=\s|$)(.*)$/u;
/** A line that is only a time, or a caption cue: `00:01:02.000 --> 00:01:05.000`. */
const TIME_ONLY = new RegExp(String.raw`^\s*${TIME}\s*(?:-->\s*${TIME})?\s*$`, "u");

/**
 * Words that only say "I am listening". A turn made of nothing else carries
 * no content of its own, so a sentence may run across it. "No" is not here:
 * it can be the answer.
 */
const ASSENT = new Set([
  "ok", "okay", "oki", "ajá", "aja", "ajam", "sí", "si", "claro", "ya", "ah", "eh", "oh", "mm", "mmm", "mhm", "hmm", "ujum",
  "va", "vale", "bueno", "exacto", "exactamente", "perfecto", "órale", "sale", "entiendo", "entendido",
  "yeah", "yes", "yep", "right", "sure", "uh", "huh", "cool", "great", "exactly",
  "sim", "tá", "ta", "certo", "isso", "aham", "uhum", "beleza", "entendi", "perfeito", "exato"
]);

/** Spaces, case and typographic quotes do not make two passages different. Words do. */
function fold(text: string) {
  return text.normalize("NFKC").replace(/[‘’‚′]/gu, "'").replace(/[“”„″«»]/gu, '"')
    .replace(/\s+/gu, " ").trim().toLowerCase();
}

/** The words of a text as they are compared: no case, no punctuation, and a word repeated in a row once. */
function words(text: string) {
  const all = text.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim().split(" ").filter(Boolean);
  return all.filter((word, index) => word !== all[index - 1]);
}

type Turn = { speaker: string | null; words: string[] };

/** The call as turns: who speaks and what they said, without the times and the names. */
function turns(transcript: string): Turn[] {
  const lines = transcript.split("\n");
  // A transcript with times marks its turns with them; a name followed by a colon is a turn only when there are none.
  const shape = lines.some((line) => TIMED_TURN.test(line)) ? TIMED_TURN : NAMED_TURN;
  const found: Array<{ speaker: string | null; text: string[] }> = [{ speaker: null, text: [] }];
  for (const line of lines) {
    if (TIME_ONLY.test(line)) {
      // A caption file numbers each cue on the line before its times.
      const text = found.at(-1)?.text;
      if (text && /^\s*\d+\s*$/u.test(text.at(-1) ?? "")) text.pop();
      continue;
    }
    const turn = shape.exec(line), name = turn?.[1] ?? "";
    if (turn && (shape === TIMED_TURN || name.trim().split(/\s+/u).length <= 4)) found.push({ speaker: words(name).join(" "), text: [turn[2] ?? ""] });
    else found.at(-1)?.text.push(line);
  }
  return found.map((turn) => ({ speaker: turn.speaker, words: words(turn.text.join(" ")) })).filter((turn) => turn.words.length > 0);
}

/** The call as one line of words, with a space at each end so a part is always found between two spaces. */
function line(all: Turn[]) {
  const joined = all.flatMap((turn) => turn.words);
  return ` ${joined.filter((word, index) => word !== joined[index - 1]).join(" ")} `;
}

/** Whether the parts are in the call, in order, and no further apart than allowed. */
function inOrder(haystack: string, parts: string[]) {
  const [first = "", ...rest] = parts;
  for (let at = haystack.indexOf(` ${first} `); at !== -1; at = haystack.indexOf(` ${first} `, at + 1)) {
    const start = at + 1;
    let end = start + first.length;
    for (const part of rest) {
      const next = haystack.indexOf(` ${part} `, end);
      // What is not found after this point is not found after any later one either.
      if (next === -1) return false;
      end = next + 1 + part.length;
    }
    if (end - start <= QUOTE_SPAN_MAX) return true;
  }
  return false;
}

/**
 * Prepares the call once and answers, for each passage, whether it is backed.
 * `minimum` is how long a passage has to be to be about something.
 */
export function quoteChecker(transcript: string, minimum: number) {
  const exact = fold(transcript);
  const all = turns(transcript);
  // The other person's "okay" in the middle of a sentence: between two turns of one speaker, short, and only assent.
  const spoken = all.filter((turn, index) => {
    const before = all[index - 1], after = all[index + 1];
    const interjection = turn.words.length <= INTERJECTION_MAX_WORDS && turn.words.every((word) => ASSENT.has(word));
    return !(interjection && before?.speaker && before.speaker === after?.speaker && before.speaker !== turn.speaker);
  });
  const haystacks = [line(all), line(spoken)];

  return (quote: string) => {
    const folded = fold(quote);
    if (folded.length < minimum) return false;
    if (exact.includes(folded)) return true;
    const parts = quote.split(ELLIPSIS).map((part) => words(part).join(" ")).filter(Boolean);
    if (parts.length === 0 || parts.some((part) => part.length < QUOTE_PART_MIN)) return false;
    if (parts.reduce((sum, part) => sum + part.length, 0) < minimum) return false;
    return haystacks.some((haystack) => inOrder(haystack, parts));
  };
}
