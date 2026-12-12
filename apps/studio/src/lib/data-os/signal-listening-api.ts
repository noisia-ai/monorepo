import type { SignalListeningStateV1 } from "@noisia/db";
import { z } from "zod";

import { appSessionAudience } from "@/lib/navigation/app-navigation";

const key = z.string().regex(/^[a-z][a-z0-9_]{0,63}$/u);
/** A question with options, as the Brand OS form sends it. The database layer validates the composed configuration again. */
export const listeningQuestionInputSchemaV1 = z.object({
  key, text: z.string().trim().min(1).max(600),
  // `country` and `role` mark the brand's question of where a mention is from. The screen does not edit them: it sends
  // back what it read, so saving any question keeps them. Their rules are the configuration's, checked when it is stored.
  options: z.array(z.object({ key, definition: z.string().trim().min(1).max(600), country: z.string().regex(/^[A-Z]{2}$/u).optional() }).strict()).min(2).max(12),
  scope: z.enum(["all", "consumer_category"]), active: z.boolean(), role: z.literal("market").optional(),
  origin: z.enum(["brand_os", "agent", "methodology"]).default("brand_os"), human_locked: z.boolean().default(false),
}).strict();
export const listeningSaveInputSchemaV1 = z.object({
  expected_revision: z.number().int().min(0), questions: z.array(listeningQuestionInputSchemaV1).max(16),
}).strict();
/** The Studio mutation hook adds `idempotency_key` to every POST, so a retried click cannot queue a second paid run. */
/** Starting a pass sends nothing but the key of the click: the server sets the ceiling. */
export const listeningRunInputSchemaV1 = z.object({ cap_micro_usd: z.number().int().positive().max(200_000_000).optional(),
  idempotency_key: z.string().min(8).max(200) }).strict();
export type ListeningQuestionInputV1 = z.infer<typeof listeningQuestionInputSchemaV1>;
const topic = z.string().regex(/^[a-z][a-z0-9_]{0,119}$/u), retry = z.string().min(8).max(200).optional();
/** Why a person left something outside the subject: optional, and with text when given. */
const scopeReason = z.string().trim().min(1).max(400).optional();
/** A correction a person makes on the reviewed map. Corrections are appended, so a retried click is harmless. */
export const listeningMapEditSchemaV1 = z.discriminatedUnion("operation", [
  z.object({ operation: z.literal("remove_label"), topic_key: topic, root_id: z.string().uuid(), idempotency_key: retry }).strict(),
  z.object({ operation: z.literal("move_label"), root_id: z.string().uuid(), from_topic_key: topic, to_topic_key: topic, idempotency_key: retry }).strict(),
  z.object({ operation: z.literal("merge_topics"), source_topic_key: topic, target_topic_key: topic, idempotency_key: retry }).strict(),
  // Leaves a topic, or every topic shown under a theme, outside the brand's subject, or brings it back. Nothing is
  // deleted: a study stops counting the mentions the map places only in topics that are outside.
  z.object({ operation: z.literal("set_topic_scope"), topic_key: topic, outside: z.boolean(), reason: scopeReason, idempotency_key: retry }).strict(),
  z.object({ operation: z.literal("set_theme_scope"), theme_key: topic, outside: z.boolean(), reason: scopeReason, idempotency_key: retry }).strict(),
]);

/** Starting the topic loop, or going on with one that reached its ceiling. Nobody sends a ceiling: the server sets it. */
export const listeningCycleInputSchemaV1 = z.discriminatedUnion("action", [
  z.object({ action: z.literal("start"), idempotency_key: z.string().min(8).max(200) }).strict(),
  z.object({ action: z.literal("continue"), cycle_id: z.string().uuid(), idempotency_key: z.string().min(8).max(200) }).strict(),
]);

export function isSignalListeningEnabled(env: Record<string, string | undefined> = process.env) {
  return env.NOISIA_SIGNAL_LISTENING_ENABLED === "true";
}
/** Turns free text into a stable key: lowercase words joined by underscores. */
export function listeningKeyFromLabelV1(label: string, taken: ReadonlySet<string>): string {
  const base = label.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/gu, "_").replace(/^_+|_+$/gu, "")
    .replace(/^([^a-z])/u, "q_$1").slice(0, 48) || "question";
  let candidate = base;
  for (let suffix = 2; taken.has(candidate); suffix++) candidate = `${base}_${suffix}`;
  return candidate;
}

/**
 * Whether the listening setup is answered in full. Only the Noisia team gets
 * it whole: the category, the words, every defined topic, the options with
 * their definitions, what a run spent and its cap. A role and a kind of user
 * that do not agree are nobody's.
 */
export function readsWholeListeningSetup(user: { primaryRole: string; userType: string }) {
  return appSessionAudience(user) === "team";
}

/**
 * The listening state for a person of the client: what their screen paints
 * and nothing else. That is the active questions, each with its text, its
 * scope and the keys of its options, which are the columns of its tables.
 * The rest of the setup is the brand's working context and stays with the
 * team, whether or not the screen would have shown it.
 */
export function clientListeningStateV1(state: SignalListeningStateV1) {
  return {
    contract_version: state.contract_version,
    configuration: {
      questions: state.configuration.questions.filter((question) => question.active).map((question) => ({
        key: question.key, text: question.text, scope: question.scope, active: true as const,
        options: question.options.map((option) => ({ key: option.key }))
      }))
    }
  };
}

const LISTENING_CATEGORY_FOCUS = ["about", "passing", "other_sense", "undetermined"] as const;
/**
 * The two per-mention filters as the readers of the topic map take them, from the same `country` and `focus` a page's
 * control writes in its address. Null when either is malformed. Without `focus` nothing is passed and the readers leave
 * out what is in passing or in another sense, as every page does by default; `focus=all` names the four labels, which
 * hides nothing.
 */
export function signalListeningAttributesV1(query: URLSearchParams): { countries?: string[]; category_focus?: Array<typeof LISTENING_CATEGORY_FOCUS[number]> } | null {
  const countries = query.getAll("country"), labels = query.getAll("focus");
  if (countries.length > 1 || labels.length > 1) return null;
  const country = countries[0], focus = labels[0];
  if (country !== undefined && country !== "none" && !/^[A-Za-z]{2,3}$/u.test(country)) return null;
  if (focus !== undefined && focus !== "all" && !(LISTENING_CATEGORY_FOCUS as readonly string[]).includes(focus)) return null;
  return { ...(country === undefined ? {} : { countries: [country === "none" ? "" : country.toUpperCase()] }),
    ...(focus === undefined ? {} : { category_focus: focus === "all" ? [...LISTENING_CATEGORY_FOCUS] : [focus as typeof LISTENING_CATEGORY_FOCUS[number]] }) };
}

/**
 * The topic map as its reader may have it. The marks of the map's own quality — the mentions the classifier sees as
 * probable but does not confirm, and the topics whose members do not fit their definition — are the team's working
 * notes: for anyone else they do not leave the server.
 */
export function listeningMapForReaderV1<T extends {
  cycle_id: string | null; round: number | null; can_edit: boolean;
  themes: Array<{ topics: Array<{ probable_mentions: number; under_floor?: unknown;
    out_of_subject?: { by: string; reason: string | null; at: string | null } | null }> }>
}>(map: T, team: boolean): T & { reviewed?: boolean } {
  if (team) return map;
  return { ...map, reviewed: map.cycle_id !== null, cycle_id: null, round: null, can_edit: false,
    themes: map.themes.map(theme => ({ ...theme, topics: theme.topics.map(topic => {
      const plain = { ...topic, probable_mentions: 0 };
      delete plain.under_floor;
      if (plain.out_of_subject) plain.out_of_subject = { by: plain.out_of_subject.by, reason: null, at: null };
      return plain;
    }) })) };
}
