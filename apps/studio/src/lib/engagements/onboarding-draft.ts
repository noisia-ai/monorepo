import { BRAND_BRIEF_LIMITS_V1, type BrandOnboardingSheetV1 } from "@noisia/db";

import { briefAnswerIssues } from "./brief";
import type { BriefTemplate } from "./brief-template-types";

/**
 * The first revision of a brief, from what the onboarding agent drafted while the brand was being created.
 *
 * The agent writes its brief answers on the conversation's sheet (`brief.<field>`), from the notes a person gave it.
 * They were left there: the brief a person opened next was empty and nothing said the agent had drafted one. Each
 * answer that belongs to this template and is valid for its question becomes an answer of the brief marked as the
 * agent's, with the words it quoted when it has them, so a person accepts or discards it. What the person corrected
 * on the sheet is theirs. Noisia's own section is never drafted this way. Nothing to take gives `null`.
 */
export function briefDraftFromOnboardingSheet(template: BriefTemplate, sheet: BrandOnboardingSheetV1) {
  const kind = sheet["engagement.kind"]?.value;
  if ((typeof kind === "string" && kind ? kind : "brand_study") !== template.key) return null;
  const answers: Record<string, string | string[]> = {}, field_sources: Record<string, { by: "human" } | { by: "agent"; quote?: string }> = {};
  for (const field of template.sections.filter(section => !section.internal).flatMap(section => section.fields)) {
    const entry = sheet[`brief.${field.key}`], value = entry?.value;
    // The sheet keeps a single choice as its one value; a brief keeps every choice, single or not, as a list.
    const listed = Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : typeof value === "string" && value.trim() ? [value.trim()] : [];
    const answer = field.kind === "text" ? (typeof value === "string" ? value.trim() : null) : listed;
    if (!entry || !answer || !answer.length || briefAnswerIssues(template, { [field.key]: answer }).length) continue;
    answers[field.key] = answer;
    const quote = entry.evidence?.quote?.trim().slice(0, BRAND_BRIEF_LIMITS_V1.quote);
    field_sources[field.key] = entry.source === "person" ? { by: "human" } : { by: "agent", ...(quote ? { quote } : {}) };
  }
  return Object.keys(answers).length ? { answers, field_sources } : null;
}
