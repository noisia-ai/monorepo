import { chatTemplate } from "./collection";
import { BRIEF_TEMPLATES } from "@/lib/engagements/brief-templates";
import type { BriefAnswers, BriefField, BriefTemplate } from "@/lib/engagements/brief-template-types";

export type { BriefAnswers, BriefField, BriefSection, BriefTemplate } from "@/lib/engagements/brief-template-types";

/** The template a kind of engagement uses today. Its key is the kind. */
export function currentBriefTemplate(kind: string): BriefTemplate | null {
  return BRIEF_TEMPLATES.find((template) => template.key === kind) ?? null;
}

/** The template a stored revision was written with, or null if this build no longer has it. */
export function briefTemplateFor(key: string, version: number): BriefTemplate | null {
  const base = currentBriefTemplate(key);
  if (version === 2 && base) return chatTemplate(base);
  return BRIEF_TEMPLATES.find((template) => template.key === key && template.version === version) ?? null;
}

export function briefFields(template: BriefTemplate): BriefField[] {
  return template.sections.flatMap((section) => [...section.fields]);
}

export type BriefAnswerIssue = { code: "unknown_field" | "wrong_type" | "unknown_option" | "too_many"; field: string };

/**
 * Checks answers against a template: every key is a field of it, text is
 * text, and options are ones the field offers. A `single` field holds at most
 * one. An empty brief is valid; a brief is a draft until someone approves it.
 */
export function briefAnswerIssues(template: BriefTemplate, answers: unknown): BriefAnswerIssue[] {
  if (!answers || typeof answers !== "object" || Array.isArray(answers)) return [{ code: "wrong_type", field: "" }];
  const fields = new Map(briefFields(template).map((field) => [field.key, field]));
  const issues: BriefAnswerIssue[] = [];
  for (const [key, value] of Object.entries(answers as Record<string, unknown>)) {
    const field = fields.get(key);
    if (!field) { issues.push({ code: "unknown_field", field: key }); continue; }
    if (value === null || value === undefined || value === "") continue;
    if (field.kind === "text") {
      if (typeof value !== "string") issues.push({ code: "wrong_type", field: key });
      continue;
    }
    if (!Array.isArray(value) || value.some((option) => typeof option !== "string")) {
      issues.push({ code: "wrong_type", field: key });
      continue;
    }
    if (value.some((option) => !field.options?.includes(option))) issues.push({ code: "unknown_option", field: key });
    else if (field.kind === "single" && new Set(value).size > 1) issues.push({ code: "too_many", field: key });
  }
  return issues;
}

function sameAnswer(left: string | string[] | undefined, right: string | string[] | undefined) {
  const normalize = (value: string | string[] | undefined) =>
    value === undefined ? "" : Array.isArray(value) ? JSON.stringify([...value].sort()) : value;
  return normalize(left) === normalize(right);
}

export type BriefFieldChange = { after: string | string[] | null; before: string | string[] | null; field: string };

/**
 * What changed between two revisions of a brief, in the template's order.
 * This is the "who changed what" of the history: the who and the when are on
 * the later revision.
 */
export function briefChanges(template: BriefTemplate | null, before: BriefAnswers, after: BriefAnswers): BriefFieldChange[] {
  const ordered = template ? briefFields(template).map((field) => field.key) : [];
  const keys = [...ordered, ...[...new Set([...Object.keys(before), ...Object.keys(after)])].filter((key) => !ordered.includes(key)).sort()];
  return keys.filter((key) => !sameAnswer(before[key], after[key]))
    .map((field) => ({ field, before: before[field] ?? null, after: after[field] ?? null }));
}

export function briefFieldVisible(key: string, answers: BriefAnswers) {
  return answers.comments?.[0] === "yes" || !["top_posts", "comments_per_post"].includes(key);
}

/** How much of the brief is filled, counting the client's part and the team's apart. */
export function briefProgress(template: BriefTemplate, answers: BriefAnswers) {
  const count = (internal: boolean) => {
    const fields = template.sections.filter((section) => Boolean(section.internal) === internal).flatMap((section) => section.fields)
      .filter(field => briefFieldVisible(field.key, answers));
    return { filled: fields.filter((field) => answers[field.key] !== undefined && answers[field.key]!.length > 0).length, total: fields.length };
  };
  return { client: count(false), internal: count(true) };
}
