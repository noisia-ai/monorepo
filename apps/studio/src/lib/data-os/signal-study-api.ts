import { z } from "zod";

const text = (max: number) => z.string().trim().min(1).max(max);
/** What the Studio form sends to create a study. The database layer validates the subject and the methodology again. */
export const studyCreateInputSchemaV1 = z.object({
  name: text(200),
  subject: z.object({
    kind: z.enum(["category", "own_brand", "alternative"]), name: text(240), category: text(240), own_brand: text(240),
    competitors: z.array(text(80)).max(20), alternatives: z.array(text(80)).max(20), conventional_category: text(240).optional(),
  }).strict(),
  period: z.object({ start_at: z.string().datetime({ offset: true }), end_at: z.string().datetime({ offset: true }) }).strict().nullable().optional(),
  /** Nobody types it: the server sets the ceiling. Kept for a caller that names one. */
  cap_micro_usd: z.number().int().positive().max(200_000_000).optional(),
  /** The study's own lexicon, for a study that is not about the category the brand listens to. */
  lexicon_terms: z.array(text(80)).min(1).max(400).optional(),
  /** The brief this study starts from, and the revision of it that was read. Recorded with the study; it changes nothing of how the study runs. */
  engagement: z.object({ id: z.string().uuid(), revision: z.number().int().positive() }).strict().optional(),
  /** Added by the Studio mutation hook to every POST: a retried click is the same study. */
  idempotency_key: z.string().min(8).max(200),
}).strict();
export const studyPromotionInputSchemaV1 = z.object({
  motive_keys: z.array(z.string().regex(/^[a-z][a-z0-9_]{0,119}$/u)).min(1).max(32),
  idempotency_key: z.string().min(8).max(200).optional(),
}).strict();
export type StudyCreateInputV1 = z.infer<typeof studyCreateInputSchemaV1>;
/** One name per line or separated by commas, without blanks or repeats. */
export function studyNamesFromTextV1(value: string, limit = 20): string[] {
  return [...new Set(value.split(/[\n,;]+/u).map(item => item.trim()).filter(Boolean))].slice(0, limit);
}
/** Going on with a study that reached its ceiling. The key makes a second click the same request. */
export const studyContinueInputSchemaV1 = z.object({ action: z.literal("continue"), idempotency_key: z.string().min(8).max(200) }).strict();
/**
 * The revision of a brief a new study is offered to start from: the approved one, or the latest when nobody approved
 * it yet, because the approval does not hold a study back. Nothing for an archived brief or one with no revision.
 * This only chooses what the form offers; the server decides again when the study is created.
 */
export function studyBriefChoiceV1(brief: { approved_revision: number | null; revision: number; status: string }): { approved: boolean; revision: number } | null {
  if (brief.status === "archived") return null;
  if (brief.status === "approved" && brief.approved_revision) return { approved: true, revision: brief.approved_revision };
  return Number.isInteger(brief.revision) && brief.revision >= 1 ? { approved: false, revision: brief.revision } : null;
}

