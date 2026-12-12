import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { BRIEF_TEMPLATES } from "../engagements/brief-templates";
import { FIRST_ENGAGEMENT_KINDS } from "../engagements/first-engagement";
import { createBrandSchema } from "../validation/brand";
import {
  ONBOARDING_BRAND_FIELDS, ONBOARDING_BRIEF_TEXT_MAX, ONBOARDING_ENGAGEMENT_FIELDS, ONBOARDING_NOT_BRAND_DATA, onboardingBriefFields, onboardingField,
  onboardingFieldTakesProposals, onboardingSheetFields
} from "./field-catalog";

const messages = Object.fromEntries(["en-US", "es-MX"].map(locale =>
  [locale, JSON.parse(readFileSync(new URL(`../../../messages/${locale}.json`, import.meta.url), "utf8")) as Record<string, unknown>]));
const worded = (path: string, locale: string) => path.split(".").reduce<unknown>((node, part) =>
  node && typeof node === "object" ? (node as Record<string, unknown>)[part] : undefined, messages[locale]);
/** The keys a conversation's sheet takes (the rule of `brand_onboarding_conversations`, migration 0311). */
const SHEET_KEY = /^[a-z][a-z0-9_]{0,63}(?:\.[a-z][a-z0-9_]{0,63})?$/u;

test("the chat asks for every field the creation of a brand takes, and for none it does not", () => {
  // The schema is wrapped by its rule "an organization, chosen or new": its fields are one level in.
  const taken = Object.keys((createBrandSchema as unknown as { _def: { schema: { shape: Record<string, unknown> } } })._def.schema.shape).sort();
  const asked = [...ONBOARDING_BRAND_FIELDS.map(field => field.key), ...ONBOARDING_NOT_BRAND_DATA].sort();
  // A field added to the creation of a brand must be given a place in the chat (or be listed as not being data) before this passes.
  assert.deepEqual(asked, taken);
  assert.equal(new Set(asked).size, asked.length, "no field is listed twice");
});

test("the catalog's limits are the ones the creation of a brand enforces", () => {
  const base = { name: "Synthetic", slug: "synthetic", organization_name: "Synthetic Org", countries: ["MX"], timezone: "America/Mexico_City" };
  const takes = (change: Record<string, unknown>) => createBrandSchema.safeParse({ ...base, ...change }).success;
  assert.equal(takes({}), true, "the base brand is a valid one");
  const field = (key: string) => ONBOARDING_BRAND_FIELDS.find(candidate => candidate.key === key)!;
  // Texts: the longest the catalog allows is taken, one character more is not.
  for (const key of ["name", "display_name", "organization_name", "industry", "industry_sub", "description", "knowledge_notes", "timezone"]) {
    const max = field(key).max!;
    assert.equal(takes({ [key]: "x".repeat(max + 1) }), false, `${key} refuses ${max + 1} characters`);
    if (key !== "timezone") assert.equal(takes({ [key]: "x".repeat(max) }), true, `${key} takes ${max} characters`);
  }
  assert.equal(takes({ slug: "a".repeat(field("slug").max!) }), true);
  assert.equal(takes({ slug: "a".repeat(field("slug").max! + 1) }), false);
  // The shortest: one character less than the catalog's minimum is refused.
  for (const key of ["name", "slug"]) assert.equal(takes({ [key]: "x".repeat(field(key).min! - 1) }), false, `${key} needs ${field(key).min} characters`);
  // Lists: as many items as the catalog allows, and not one more.
  assert.equal(takes({ countries: [] }), false, "a brand has at least one country");
  for (const key of ["brand_seed_handles", "competitors"]) {
    const items = (count: number) => Array.from({ length: count }, (_, index) => `item ${index}`);
    assert.equal(takes({ [key]: items(field(key).maxItems!) }), true);
    assert.equal(takes({ [key]: items(field(key).maxItems! + 1) }), false);
  }
  assert.deepEqual(field("status").options, ["active", "paused", "archived"]);
  for (const status of field("status").options!) assert.equal(takes({ status }), true);
  // What the catalog marks as required is what a brand cannot be created without.
  for (const required of ONBOARDING_BRAND_FIELDS.filter(candidate => candidate.required && !["countries", "timezone"].includes(candidate.key)))
    assert.equal(createBrandSchema.safeParse({ ...base, [required.key]: undefined }).success, false, `${required.key} is required`);
});

test("the chat asks every question of every brief, in the template's order, and none is lost", () => {
  assert.deepEqual(BRIEF_TEMPLATES.map(template => template.key), [...FIRST_ENGAGEMENT_KINDS], "one brief per kind of engagement");
  assert.deepEqual(ONBOARDING_ENGAGEMENT_FIELDS.find(field => field.key === "engagement.kind")!.options, FIRST_ENGAGEMENT_KINDS);
  let questions = 0;
  for (const template of BRIEF_TEMPLATES) {
    const asked = onboardingBriefFields(template.key);
    const written = template.sections.flatMap(section => section.fields.map(field => ({ section, field })));
    assert.deepEqual(asked.map(field => field.key), written.map(({ field }) => `brief.${field.key}`), `${template.key}: every question, in order`);
    assert.equal(new Set(asked.map(field => field.key)).size, asked.length, `${template.key}: no question twice`);
    for (const [index, { section, field }] of written.entries()) {
      const item = asked[index]!;
      assert.deepEqual([item.template, item.section, item.internal ?? false, item.gap ?? null], [template.key, section.key, section.internal ?? false, field.gap ?? null]);
      if (field.kind === "text") assert.deepEqual([["text", "long_text"].includes(item.kind), item.max], [true, ONBOARDING_BRIEF_TEXT_MAX]);
      else assert.deepEqual([item.kind, item.options], [field.kind, field.options]);
    }
    // The five definitions a brief almost always arrives without are all there, to be asked one by one.
    assert.deepEqual([...new Set(asked.flatMap(field => field.gap ?? []))].sort(), ["closed_date", "exclusions", "low_volume", "paid_or_free", "universe"], template.key);
    questions += asked.length;
  }
  assert.ok(questions >= 100, "and it found the questions the four briefs ask");
  assert.deepEqual(onboardingBriefFields("unknown_kind"), []);
});

test("permissions and acknowledgements are a person's: no reading of a call or of the web proposes them", () => {
  assert.deepEqual(ONBOARDING_BRAND_FIELDS.filter(field => !onboardingFieldTakesProposals(field)).map(field => field.key),
    ["organization_id", "status", "mfp_opt_in", "primary_brand_manager_user_id"]);
  for (const kind of ["political_study", "political_report"]) {
    const acknowledged = onboardingBriefFields(kind).filter(field => field.section === "limits");
    assert.equal(acknowledged.length, 4, `${kind}: the four limits of a political reading`);
    for (const field of acknowledged) assert.equal(onboardingFieldTakesProposals(field), false, field.key);
  }
  // Everything else a brief asks may be proposed and then corrected.
  for (const kind of FIRST_ENGAGEMENT_KINDS)
    for (const field of onboardingBriefFields(kind)) if (field.section !== "limits") assert.equal(onboardingFieldTakesProposals(field), true, `${kind} ${field.key}`);
});

test("a key names one field, a brief answer only under its kind of engagement, and anything else is refused", () => {
  assert.equal(onboardingField("name")?.label, "BrandOs.form.brand");
  assert.equal(onboardingField("engagement.title")?.max, 200);
  assert.equal(onboardingField("brief.business_question", "brand_study")?.step, "brief");
  // A question of one brief is not a question of another, nor of a conversation that has no engagement yet.
  assert.equal(onboardingField("brief.business_question", "political_study"), null);
  assert.equal(onboardingField("brief.business_question"), null);
  for (const key of ["preparation", "brief.", "brief.nope", "Name", "<script>", "", "engagement.nope"]) assert.equal(onboardingField(key, "brand_study"), null, key);
  assert.equal(onboardingSheetFields().length, ONBOARDING_BRAND_FIELDS.length + ONBOARDING_ENGAGEMENT_FIELDS.length);
  assert.equal(onboardingSheetFields("brand_report").length, ONBOARDING_BRAND_FIELDS.length + ONBOARDING_ENGAGEMENT_FIELDS.length + onboardingBriefFields("brand_report").length);
});

test("every field can be written on a conversation's sheet and has its wording in both languages", () => {
  for (const kind of [null, ...FIRST_ENGAGEMENT_KINDS]) {
    for (const field of onboardingSheetFields(kind)) {
      assert.match(field.key, SHEET_KEY, field.key);
      for (const locale of ["en-US", "es-MX"]) {
        const label = worded(field.label, locale);
        assert.ok(typeof label === "string" && label.trim(), `${locale}: ${field.label} is worded`);
      }
    }
  }
});
