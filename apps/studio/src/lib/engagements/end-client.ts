import { briefFields } from "@/lib/engagements/brief";
import type { BriefTemplate } from "@/lib/engagements/brief-template-types";

/**
 * The end client of an engagement: the company the work is ultimately for,
 * when it is not the one that hires Noisia. A consultancy asks for a study
 * for its own client; the consultancy is the organization, and its client is
 * context the team keeps to itself.
 *
 * The brief has no field of its own for it yet. Until it does, it is written
 * as a labelled line in the field of sensitive topics. Everything that knows
 * where it is kept and how it is written is in this file, so moving it to a
 * field of its own changes this file and little else.
 */
export const END_CLIENT_FIELD = "sensitive_topics";
/** The brief's answer that, like the organization, names who hires Noisia. */
export const HIRING_COMPANY_FIELD = "company";

/** `Cliente final (confidencial): Name`, as the agent is asked to write it, in Spanish, English or Portuguese. */
/** A brief read as lines has its line breaks turned into " / ", so the line may also come after a slash. */
const LINE = /(?:^|[\n/])\s*(?:cliente final|end client)\s*\(\s*(?:confidencial|confidential)\s*\)\s*:\s*([^\n,.;/]+)/iu;

/** Whether this kind of brief has where to keep the end client. */
export function keepsEndClient(template: BriefTemplate) {
  return briefFields(template).some((field) => field.key === END_CLIENT_FIELD && field.kind === "text");
}

/** What the agent is told about the end client, for a brief that has where to keep it. */
export function endClientInstruction(template: BriefTemplate) {
  return keepsEndClient(template)
    ? `When the call names an end client, start the brief's \`${END_CLIENT_FIELD}\` with a line that reads "Cliente final (confidencial): " followed by its name (write "End client (confidential): " when the call is in English), and put after it anything else the call asks to keep out of the document.`
    : null;
}

/** The end client a brief names, or `null`. */
export function endClientIn(answer: string | string[] | undefined) {
  const name = typeof answer === "string" ? LINE.exec(answer)?.[1]?.trim() : undefined;
  return name ? name : null;
}

const plainWords = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((word) => word.length >= 3);

/** Whether a value names the end client: one of the two names is made of words of the other ("Horno Azul", "Horno Azul S.A. de C.V."). */
export function namesEndClient(value: string, endClient: string) {
  const mine = plainWords(value), theirs = plainWords(endClient);
  if (mine.length === 0 || theirs.length === 0) return false;
  return mine.every((word) => theirs.includes(word)) || theirs.every((word) => mine.includes(word));
}

/** The end client named in a brief read as lines (`briefLines`), or `null`. */
export function endClientOfBrief(lines: ReadonlyArray<{ field: string; text: string }>) {
  return endClientIn(lines.find((line) => line.field === END_CLIENT_FIELD)?.text);
}

/** Whether a longer text mentions the end client: the words of its name, one after another. */
export function mentionsEndClient(text: string, endClient: string) {
  const mine = plainWords(text), theirs = plainWords(endClient);
  if (theirs.length === 0) return false;
  return mine.some((_, at) => theirs.every((word, offset) => mine[at + offset] === word));
}
