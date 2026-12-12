import type { BrandOnboardingSheetChangeV1, BrandOnboardingSheetSourceV1, BrandOnboardingSheetValueV1 } from "@noisia/db";

import { COUNTRY_CATALOG } from "@/lib/country-catalog";
import { onboardingField, onboardingFieldTakesProposals, type OnboardingField } from "@/lib/onboarding/field-catalog";

/**
 * What may be written on a conversation's sheet. A value is checked against its field of the catalog before it is
 * kept, whoever proposes it: a person in a form, or later the call, the research and the agent. The creation of a
 * brand checks everything again with its own schema; this is so that the sheet never shows a value the brand could
 * not take.
 */

export type OnboardingValueIssue = {
  key: string;
  /** `person_only`: a field no reading may propose. The rest say what is wrong with the value. */
  issue: "unknown_field" | "person_only" | "invalid" | "too_short" | "too_long" | "too_many" | "option_invalid";
};

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu;
const countryCodes = new Set<string>(COUNTRY_CATALOG.map(country => country.code));
const tidy = (value: string) => value.trim().replace(/\s+/gu, " ");
function timezone(value: string) {
  try { new Intl.DateTimeFormat("en-US", { timeZone: value }).format(new Date(0)); return true; } catch { return false; }
}
/** A list as it is kept: tidy items, none empty, none twice (whatever its capitals). */
function items(value: unknown[]): string[] | null {
  if (!value.every(item => typeof item === "string")) return null;
  const seen = new Set<string>();
  return (value as string[]).map(tidy).filter(item => item && !seen.has(item.toLowerCase()) && Boolean(seen.add(item.toLowerCase())));
}

/**
 * The value as the sheet keeps it, or what is wrong with it. An empty text, an empty list and `null` all mean "left
 * empty": a person may empty any field, and whether a brand can be created without it is asked when it is created.
 */
export function onboardingSheetValue(field: OnboardingField, value: unknown): { value: BrandOnboardingSheetValueV1 } | { issue: OnboardingValueIssue["issue"] } {
  if (value === null || value === undefined) return { value: null };
  switch (field.kind) {
    case "text": case "long_text": case "timezone": case "organization": case "single": {
      if (typeof value !== "string") return { issue: "invalid" };
      const text = field.kind === "long_text" ? value.trim() : tidy(value);
      if (!text) return { value: null };
      if (field.kind === "single") return field.options?.includes(text) ? { value: text } : { issue: "option_invalid" };
      if (field.kind === "organization") return UUID.test(text) ? { value: text.toLowerCase() } : { issue: "invalid" };
      if (field.max !== undefined && text.length > field.max) return { issue: "too_long" };
      if (field.kind === "timezone") return timezone(text) ? { value: text } : { issue: "invalid" };
      if (field.min !== undefined && text.length < field.min) return { issue: "too_short" };
      return { value: text };
    }
    case "list": {
      const list = Array.isArray(value) ? items(value) : null;
      if (!list) return { issue: "invalid" };
      if (!list.length) return { value: null };
      if (field.maxItems !== undefined && list.length > field.maxItems) return { issue: "too_many" };
      if (list.some(item => field.min !== undefined && item.length < field.min)) return { issue: "too_short" };
      // Subindustries are kept by the brand as one text, and its limit is for all of them together.
      if (field.max !== undefined && (list.some(item => item.length > field.max!) || (field.key === "industry_sub" && list.join(", ").length > field.max))) return { issue: "too_long" };
      return { value: list };
    }
    case "countries": {
      const list = Array.isArray(value) ? items(value)?.map(code => code.toUpperCase()) : null;
      if (!list) return { issue: "invalid" };
      const codes = [...new Set(list)];
      if (!codes.length) return { value: [] }; // Explicit Global is a human choice.
      if (codes.some(code => !countryCodes.has(code))) return { issue: "option_invalid" };
      return field.maxItems !== undefined && codes.length > field.maxItems ? { issue: "too_many" } : { value: codes };
    }
    case "multi": {
      const list = Array.isArray(value) ? items(value) : null;
      if (!list) return { issue: "invalid" };
      if (list.some(option => !field.options?.includes(option))) return { issue: "option_invalid" };
      return { value: list.length ? list : null };
    }
    case "boolean": return typeof value === "boolean" ? { value } : { issue: "invalid" };
  }
}

/**
 * The changes of the sheet a set of values asks for, or everything wrong with them. Nothing is kept when anything is
 * wrong: a form is sent whole or not at all. `allowed`, when given, is the form's own fields: a form cannot write a
 * field it did not ask for.
 */
export function onboardingSheetChanges(values: unknown, options: { source: BrandOnboardingSheetSourceV1; engagementKind?: string | null; allowed?: readonly string[] }):
  { changes: BrandOnboardingSheetChangeV1[] } | { issues: OnboardingValueIssue[] } {
  if (typeof values !== "object" || values === null || Array.isArray(values)) return { issues: [{ key: "", issue: "invalid" }] };
  const changes: BrandOnboardingSheetChangeV1[] = [], issues: OnboardingValueIssue[] = [];
  // The kind of engagement decides which brief is being answered; a request that sets it is read with the kind it sets.
  const entries = Object.entries(values as Record<string, unknown>);
  const kindValue = entries.find(([key]) => key === "engagement.kind")?.[1];
  const engagementKind = typeof kindValue === "string" && kindValue ? kindValue : options.engagementKind;
  for (const [key, raw] of entries) {
    const field = options.allowed && !options.allowed.includes(key) ? null : onboardingField(key, engagementKind);
    if (!field) { issues.push({ key, issue: "unknown_field" }); continue; }
    if (options.source !== "person" && !onboardingFieldTakesProposals(field)) { issues.push({ key, issue: "person_only" }); continue; }
    const result = onboardingSheetValue(field, raw);
    if ("issue" in result) issues.push({ key, issue: result.issue }); else changes.push({ key, value: result.value });
  }
  return issues.length ? { issues } : { changes };
}
