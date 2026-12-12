import { z } from "zod";
import {
  STUDY_BUSINESS_QUESTION_MAX_CHARS,
  STUDY_CONTEXT_MAX_CHARS,
  STUDY_SOURCE_SNAPSHOT_MAX_CHARS
} from "@/lib/study-intake-context";
import { BRAND_KNOWLEDGE_NOTES_MAX_CHARS } from "@/lib/data-os/brand-automatic-knowledge";
import { COUNTRY_CATALOG } from "@/lib/country-catalog";

const countryCodes = new Set<string>(COUNTRY_CATALOG.map((country) => country.code));
const countryCodeSchema = z.string().regex(/^[a-z]{2}$/iu).transform((value) => value.toUpperCase())
  .refine((value) => countryCodes.has(value), "Selecciona un código de país ISO alpha-2 válido.");
// An empty list means Global. Missing markets on PATCH leave the existing list alone.
export const brandMarketsSchema = z.array(countryCodeSchema).max(32).transform(codes => [...new Set(codes)]);
const optionalText = (max: number, min = 0) =>
  z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
    min > 0 ? z.string().min(min).max(max).optional() : z.string().max(max).optional()
  );
const shortListItem = (max: number, min = 1) =>
  z.preprocess(
    (value) => (typeof value === "string" ? value.trim().replace(/\s+/g, " ").slice(0, max) : value),
    z.string().min(min).max(max)
  );
const timezoneSchema = z.string().min(1).max(120).refine((value) => {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value }).format(new Date(0));
    return true;
  } catch {
    return false;
  }
}, "Selecciona una zona horaria IANA válida.");

export const brandContextPreparationIntentSchema = z.object({
  idempotency_key: z.string().min(8).max(200).regex(/^[A-Za-z0-9._:-]+$/u),
  quote_digest: z.string().regex(/^sha256:[0-9a-f]{64}$/u).optional(),
  confirmation: z.literal("prepare_brand_context_within_shown_cap").optional()
}).strict().refine(
  (value) => Boolean(value.quote_digest) === Boolean(value.confirmation),
  { message: "La cotización y su confirmación deben enviarse juntas." }
);

export const createBrandSchema = z.object({
  organization_id: z.string().uuid().optional(),
  organization_name: optionalText(180, 2),
  slug: z.string().min(2).max(80).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  name: z.string().min(2).max(160),
  display_name: optionalText(160),
  industry: optionalText(80, 2),
  industry_sub: optionalText(500, 2),
  countries: brandMarketsSchema.default([]),
  description: optionalText(12000),
  brand_seed_handles: z.array(shortListItem(240)).max(100).default([]),
  competitors: z.array(shortListItem(240, 2)).max(100).default([]),
  knowledge_notes: optionalText(BRAND_KNOWLEDGE_NOTES_MAX_CHARS),
  timezone: timezoneSchema.default("UTC"),
  status: z.enum(["active", "paused", "archived"]).default("active"),
  primary_brand_manager_user_id: z.string().uuid().optional(),
  mfp_opt_in: z.boolean().optional(),
  preparation: brandContextPreparationIntentSchema.optional()
}).refine((data) => data.organization_id || data.organization_name, {
  path: ["organization_name"],
  message: "Selecciona una organización o crea una nueva."
});

export const updateBrandSchema = z.object({
  organization_id: z.string().uuid(),
  slug: z.string().min(2).max(80).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  name: z.string().min(2).max(160),
  display_name: optionalText(160),
  industry: optionalText(80, 2),
  industry_sub: optionalText(500, 2),
  countries: brandMarketsSchema.optional(),
  description: optionalText(12000),
  brand_seed_handles: z.array(shortListItem(240)).max(100).default([]),
  timezone: timezoneSchema,
  status: z.enum(["active", "paused", "archived"]).default("active"),
  preparation: brandContextPreparationIntentSchema.optional()
});

export const createThemeSchema = z.object({
  organization_id: z.string().uuid().optional(),
  slug: z.string().min(2).max(100).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  name: z.string().min(2).max(180),
  description: z.string().max(3000).optional(),
  industry_focus: z.array(z.string().min(2).max(80)).default([]),
  geo_focus: z.array(countryCodeSchema).min(1).default(["MX"]),
  status: z.enum(["draft", "active", "published", "archived"]).default("draft"),
  is_public: z.boolean().default(false)
});

export const createStudySchema = z.object({
  name: z.string().min(3).max(180),
  brand_id: z.string().uuid().optional(),
  theme_id: z.string().uuid().optional(),
  base_corpus_id: z.string().uuid().optional(),
  methodology_id: z.string().uuid(),
  analysis_plan: z.object({
    version: z.literal(1).optional(),
    report_kind: z.enum(["signal", "signal_pulse"]).optional(),
    primary_methodology_slug: z.string().max(120).optional(),
    selected_lenses: z.array(z.string().max(120)).max(40).optional(),
    lens_configs: z.record(z.unknown()).optional(),
    composer_modules: z.array(z.string().max(120)).max(40).optional(),
    marketing_brief: z.record(z.unknown()).optional(),
    budget_cap_usd: z.coerce.number().positive().max(1000).optional()
  }).optional(),
  business_question: z.string().min(10).max(STUDY_BUSINESS_QUESTION_MAX_CHARS),
  study_context: optionalText(STUDY_CONTEXT_MAX_CHARS),
  source_manifest: z.array(z.object({
    name: z.string().min(1).max(180),
    kind: z.string().max(80).optional(),
    size_bytes: z.number().int().nonnegative().optional(),
    mime_type: z.string().max(160).optional(),
    summary: z.string().max(1200).optional(),
    preview_text: z.string().max(STUDY_SOURCE_SNAPSHOT_MAX_CHARS).optional(),
    dataset_inventory: z.array(z.string().max(500)).max(80).optional(),
    sheet_count: z.number().int().nonnegative().optional(),
    row_count: z.number().int().nonnegative().optional(),
    field_names: z.array(z.string().max(120)).max(120).optional(),
    source_profile: z.record(z.unknown()).optional(),
    preview_status: z.enum(["ready", "error"]).optional(),
    preview_error: z.string().max(600).optional()
  })).max(20).optional(),
  data_os_field_specs: z.record(z.unknown()).optional(),
  decision_to_inform: optionalText(12000),
  audience_segment: optionalText(12000),
  category_context: optionalText(24000),
  hypotheses: optionalText(24000),
  competitive_context: optionalText(24000),
  known_barriers: optionalText(24000),
  known_triggers: optionalText(24000),
  strategic_constraints: optionalText(12000),
  success_criteria: optionalText(12000),
  geo_focus: z.array(countryCodeSchema).min(1).max(6).default(["MX"]),
  target_window_months: z.coerce.number().int().min(1).max(36).default(12)
}).refine((data) => Number(Boolean(data.brand_id)) + Number(Boolean(data.theme_id)) === 1, {
  path: ["brand_id"],
  message: "Selecciona una marca o un theme, pero no ambos."
}).refine((data) => !data.base_corpus_id || Boolean(data.brand_id), {
  path: ["base_corpus_id"],
  message: "El corpus reusable sólo aplica para estudios de marca."
});

const corpusEntityKindSchema = z.enum(["primary_brand", "competitor", "category"]);

export const upsertCorpusEntitySchema = z.object({
  competitor_id: z.string().uuid().optional(),
  entity_kind: corpusEntityKindSchema.default("competitor"),
  name: z.string().min(2).max(180),
  aliases: z.array(shortListItem(240, 1)).default([]),
  handles: z.array(shortListItem(240, 1)).default([]),
  query_seeds: z.array(shortListItem(240, 1)).default([]),
  notes: optionalText(4000),
  is_category_baseline: z.boolean().default(false),
  priority: z.coerce.number().int().min(0).max(999).optional(),
  status: z.enum(["active", "archived"]).default("active")
}).refine((data) => !data.is_category_baseline || data.entity_kind === "category", {
  path: ["is_category_baseline"],
  message: "Category baseline debe ser una entidad de tipo category."
});
