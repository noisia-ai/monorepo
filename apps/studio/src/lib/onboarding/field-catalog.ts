import { listeningSection } from "../engagements/collection";
import { BRIEF_TEMPLATES } from "@/lib/engagements/brief-templates";
import type { BriefField, BriefGap, BriefTemplate } from "@/lib/engagements/brief-template-types";
import { FIRST_ENGAGEMENT_KINDS } from "@/lib/engagements/first-engagement";

/**
 * Every piece of data a brand is created with, as the onboarding conversation knows it.
 *
 * The agent never draws an interface: it asks for fields by the keys listed here, and a key that is not here is
 * refused. The same list is the brand's sheet beside the conversation, so nothing the creation form or a brief asks
 * for today can go missing from the chat: a test compares this catalog with the form's schema and with the four brief
 * templates, and fails when one of them has a field this catalog does not.
 *
 * Three families of keys:
 * - a field of the brand, by the name the creation of a brand takes (`name`, `countries`);
 * - `engagement.kind` and `engagement.title`, the first engagement;
 * - `brief.<field>`, an answer of the brief, for the template of the engagement's kind.
 */

/** The step of the journey that first asks for a field. Any field can be changed on the sheet at any time. */
export type OnboardingStep = "identity" | "research" | "engagement" | "brief" | "sheet";
/** How a field is filled. `list` is a list of short texts; `single` and `multi` choose among `options`. */
export type OnboardingFieldKind = "text" | "long_text" | "list" | "countries" | "timezone" | "organization" | "single" | "multi" | "boolean";

export type OnboardingField = {
  key: string;
  kind: OnboardingFieldKind;
  step: OnboardingStep;
  /** Where its wording lives in the message files. */
  label: string;
  required?: true;
  min?: number;
  /** Characters of a text; of each item in a list. */
  max?: number;
  maxItems?: number;
  options?: readonly string[];
  /**
   * Only a person fills it: it is a permission, an acknowledgement or a choice about people, and no reading of a call
   * or of the web may propose it.
   */
  personOnly?: true;
};

export type OnboardingBriefField = OnboardingField & {
  template: BriefTemplate["key"];
  section: string;
  /** Filled in by the Noisia team, not by the client. */
  internal?: true;
  /** One of the five definitions a brief almost always arrives without; the agent asks for these one by one. */
  gap?: BriefGap;
};

/**
 * The fields of the brand, in the order the sheet shows them. Limits are the ones the creation of a brand enforces
 * (`createBrandSchema`); it stays the authority when a brand is written.
 */
export const ONBOARDING_BRAND_FIELDS: readonly OnboardingField[] = [
  { key: "name", kind: "text", step: "identity", label: "BrandOs.form.brand", required: true, min: 2, max: 160 },
  { key: "display_name", kind: "text", step: "identity", label: "BrandOs.form.displayName", max: 160 },
  { key: "organization_name", kind: "text", step: "identity", label: "BrandOs.form.organization", min: 2, max: 180 },
  // An organization that already exists. The form only lets one be typed; the chat also offers the ones there are.
  { key: "organization_id", kind: "organization", step: "identity", label: "Onboarding.fields.organization_id", personOnly: true },
  { key: "slug", kind: "text", step: "identity", label: "BrandOs.form.slug", required: true, min: 2, max: 80 },
  { key: "countries", kind: "countries", step: "identity", label: "BrandOs.form.countries", maxItems: 32 },
  { key: "industry", kind: "text", step: "identity", label: "BrandOs.form.industry", min: 2, max: 80 },
  { key: "industry_sub", kind: "list", step: "identity", label: "BrandOs.form.subindustry", min: 2, max: 500 },
  { key: "timezone", kind: "timezone", step: "identity", label: "BrandOs.form.timezone", required: true, max: 120 },
  { key: "brand_seed_handles", kind: "list", step: "research", label: "BrandOs.form.aliases", max: 240, maxItems: 100 },
  { key: "competitors", kind: "list", step: "research", label: "BrandOs.form.competitors", min: 2, max: 240, maxItems: 100 },
  { key: "description", kind: "long_text", step: "research", label: "BrandOs.form.description", max: 12_000 },
  { key: "knowledge_notes", kind: "long_text", step: "research", label: "BrandOs.form.notes", max: 100_000 },
  { key: "status", kind: "single", step: "sheet", label: "Onboarding.fields.status", options: ["active", "paused", "archived"], personOnly: true },
  { key: "mfp_opt_in", kind: "boolean", step: "sheet", label: "BrandOs.form.mfpOptIn", personOnly: true },
  { key: "primary_brand_manager_user_id", kind: "text", step: "sheet", label: "Onboarding.fields.primary_brand_manager_user_id", personOnly: true }
];

/**
 * What the creation of a brand takes that is not a piece of data of the brand: the intent to prepare its context,
 * which travels with the request and is never asked of anyone.
 */
export const ONBOARDING_NOT_BRAND_DATA = ["preparation"] as const;

export const ONBOARDING_ENGAGEMENT_FIELDS: readonly OnboardingField[] = [
  { key: "engagement.kind", kind: "single", step: "engagement", label: "Engagements.call.kind", options: FIRST_ENGAGEMENT_KINDS },
  { key: "engagement.title", kind: "text", step: "engagement", label: "Engagements.call.name", max: 200 }
];

/** An answer of a brief may be 4,000 characters long, as the brief's own screen allows. */
export const ONBOARDING_BRIEF_TEXT_MAX = 4_000;
/** The acknowledgements of what a political study cannot say. A person reads and ticks them; nobody else does. */
const isAcknowledgement = (field: BriefField) => field.kind === "multi" && field.options?.length === 1 && field.options[0] === "read_and_agreed";

function briefField(template: BriefTemplate, section: BriefTemplate["sections"][number], field: BriefField): OnboardingBriefField {
  return {
    key: `brief.${field.key}`, template: template.key, section: section.key, step: "brief", label: `Briefs.fields.${field.key}.label`,
    kind: field.kind === "text" ? (field.lines && field.lines > 1 ? "long_text" : "text") : field.kind,
    ...(field.kind === "text" ? { max: ONBOARDING_BRIEF_TEXT_MAX } : { options: field.options ?? [] }),
    ...(section.internal ? { internal: true as const } : {}),
    ...(field.gap ? { gap: field.gap } : {}),
    ...(isAcknowledgement(field) ? { personOnly: true as const } : {})
  };
}

/** The fields of the brief of one kind of engagement, in the order of its template. Unknown kind: none. */
export function onboardingBriefFields(kind: string): OnboardingBriefField[] {
  const template = BRIEF_TEMPLATES.find(candidate => candidate.key === kind);
  return template ? template.sections.flatMap(section => section.fields.map(field => briefField(template, section, field))) : [];
}

/**
 * The field a key names, or null. A brief answer is only a field of the conversation's kind of engagement: the same
 * key under another template is another question, and may not exist there at all.
 */
export function onboardingField(key: string, engagementKind?: string | null): OnboardingField | OnboardingBriefField | null {
  const extra = listeningSection.fields.find(f=>key==="brief."+f.key);
  const template=extra && BRIEF_TEMPLATES.find(t=>t.key===engagementKind);
  if(extra && template)return briefField(template,listeningSection,extra);
  if (key.startsWith("brief.")) return engagementKind ? onboardingBriefFields(engagementKind).find(field => field.key === key) ?? null : null;
  return ONBOARDING_BRAND_FIELDS.find(field => field.key === key) ?? ONBOARDING_ENGAGEMENT_FIELDS.find(field => field.key === key) ?? null;
}

/** The whole sheet of a conversation: the brand, the engagement and, once its kind is known, its brief. */
export function onboardingSheetFields(engagementKind?: string | null): Array<OnboardingField | OnboardingBriefField> {
  return [...ONBOARDING_BRAND_FIELDS, ...ONBOARDING_ENGAGEMENT_FIELDS, ...(engagementKind ? onboardingBriefFields(engagementKind) : [])];
}

/** Whether a source other than a person may propose a value for a field. */
export function onboardingFieldTakesProposals(field: OnboardingField): boolean {
  return !field.personOnly;
}
