import { COUNTRY_CATALOG } from "../country-catalog";
import { formatStudioDate } from "../studio-date";
import { z } from "zod";

// The brief is free text. Only exact country names or codes influence quote order.
export function studyQuoteMarkets(answers?: Record<string, unknown>) {
  const markets = answers?.markets;
  if (!markets) return [];
  const spanish = new Intl.DisplayNames(["es"], { type: "region" });
  const normalize = (name: string) => name.normalize("NFD").replace(/\p{M}/gu, "").trim().toLowerCase();
  const codes = new Map<string, string>();
  for (const { code, name } of COUNTRY_CATALOG) {
    for (const value of [name, code, spanish.of(code) ?? code]) codes.set(normalize(value), code);
  }
  return [...new Set([markets].flat().flatMap(value => typeof value === "string"
    ? value.split(/[,;/\n]|\s+(?:y|and)\s+/iu).flatMap(token => codes.get(normalize(token)) ?? []) : []))];
}

export function studyBriefLanguage(answers?:Record<string,unknown>) {
  const raw=answers?.deliverable_language;
  const choice=Array.isArray(raw) ? (raw.length===1 ? raw[0] : undefined) : raw;
  if (choice==="spanish") return "es-MX" as const;
  if (choice==="english") return "en-US" as const;
  // "both" leaves the market default in place for a single edition.
  return undefined;
}

const text = (max: number) => z.string().trim().min(1).max(max);
/** What the Studio form sends to create a study. The database layer validates the subject and the methodology again. */
export const studyCreateInputSchemaV1 = z.object({
  language:z.enum(["es-MX","en-US"]).optional(),
  name: text(200), guided:z.boolean().optional(), book_estimate:z.number().int().positive().optional(),
  subject: z.object({
    kind: z.enum(["category", "own_brand", "alternative"]), name: text(240), category: text(240), own_brand: text(240),
    competitors: z.array(text(80)).max(20), alternatives: z.array(text(80)).max(20), conventional_category: text(240).optional(),
  }).strict(),
  period: z.object({ start_at: z.string().datetime({ offset: true }), end_at: z.string().datetime({ offset: true }) }).strict().nullable().optional(),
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
/** Stopping a study that is waiting or running, for good. It takes nothing else: who may do it is decided by the server. */
export const studyCancelInputSchemaV1 = z.object({ action: z.literal("cancel"), idempotency_key: z.string().min(8).max(200) }).strict();
/** What a person may ask of a study that exists: to go on with it, or to stop it. */
/** Setting a failed or stopped study aside, so it leaves the list. Nothing is deleted. */
export const studyDiscardInputSchemaV1 = z.object({ action: z.literal("discard"), idempotency_key: z.string().min(8).max(200) }).strict();
export const studyActionInputSchemaV1 = z.discriminatedUnion("action", [studyContinueInputSchemaV1, studyCancelInputSchemaV1, studyDiscardInputSchemaV1,
  z.object({action:z.enum(["save_plan","measure_plan"]),revision:z.number().int().positive(),
    motives:z.array(z.unknown()).min(1).max(32),idempotency_key:text(200)}).strict()]);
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

export type StudyFormSubjectV1 = { name: string; kind: "category" | "own_brand" | "alternative"; subject: string; category: string; own_brand: string; competitors: string; alternatives?: string };

function briefNames(value: unknown) {
  const competitors = new Set<string>(), alternatives = new Set<string>();
  let names = competitors;
  for (const part of typeof value === "string" ? value.split(/[;\n]+|\.\s+/u) : []) {
    const [label, list] = part.split(/:\s*/u, 2);
    if (list !== undefined) names = /alternativ|sustitut|substitut/iu.test(label!) ? alternatives : competitors;
    const text = (list ?? part).trim().replace(/\((?:incluid[oa]s?|incluye|including)\s+([^)]*)\)/giu, ", $1")
      .replace(/\([^)]*\)/gu, "");
    // Category commentary following a labelled list is not another brand.
    if (/^(?:no (?:hay|aplica|se |other|competitors)\b|sin (?:competidores|alternativas|marcas)\b|m[aá]s |adem[aá]s |plus |tambi[eé]n |(?:la |el |the )?(?:categor[ií]a|category|mercado|market)\b)/iu.test(text)) continue;
    for (const entry of text.split(/,|\s+(?:y|e|and)\s+/u)) {
      const name = entry.replace(/^\s*[-•]\s*|[.\s]+$/gu, "").trim();
      if (!name || name.length > 80 || !/[\p{L}\p{N}]/u.test(name) || names.size >= 20) continue;
      names.add(name);
    }
  }
  return { competitors: [...competitors].join("\n"), alternatives: [...alternatives].join("\n") };
}
/**
 * What the form of a new study takes from the brief it starts from, so nobody types again what the brief already says:
 * the name of the engagement, what the work is about, its category and the competitors it names. Only what the person
 * left empty is filled: something already written is theirs. The kind follows the brief only while nothing was written.
 * The category is the one in the brand's labeling settings, which is the one the cut of a study is made with; the brief's
 * is taken only for a brand that has none.
 */
export function studyFormFromBriefV1<T extends StudyFormSubjectV1>(form: T, brief: { title: string; answers: Record<string, unknown>; brandName?: string; kindEdited?: boolean }, brandCategory?: string | null): T {
  const said = (key: string, max: number) => { const value = brief.answers[key]; return typeof value === "string" ? value.replace(/\s+/gu, " ").trim().slice(0, max) : ""; };
  const keep = (written: string, fromBrief: string) => written.trim() ? written : fromBrief;
  const untouched = !brief.kindEdited && ![form.name, form.subject, form.category, form.own_brand, form.competitors, form.alternatives].some(value => value?.trim());
  const answer = brief.answers.study_subject;
  const scope = Array.isArray(answer) ? answer[0] : answer;
  const subject = said("brand_subject", 240);
  const own = brief.brandName?.trim().slice(0, 240) || subject.split(":", 1)[0]!.trim();
  const { competitors, alternatives } = briefNames(brief.answers.competitors);
  const comparison = scope === "brand_vs_competitors" || (!scope && subject && competitors);
  const kind = !untouched ? form.kind : scope === "whole_category" ? "category" : scope === "my_brand" || comparison ? "own_brand" : form.kind;
  return { ...form, kind, name: keep(form.name, brief.title.trim().slice(0, 200)), subject: keep(form.subject, subject),
    category: keep(form.category, studyBrandCategoryV1(brandCategory) || said("industry", 240)), own_brand: keep(form.own_brand, own),
    competitors: keep(form.competitors, competitors), ...("alternatives" in form ? { alternatives: keep(form.alternatives ?? "", alternatives) } : {}) };
}
const studyBrandCategoryV1 = (category: string | null | undefined) => typeof category === "string" ? category.replace(/\s+/gu, " ").trim().slice(0, 240) : "";
/**
 * Where the category the form was filled with came from, so the form can say it: the brand's labeling settings, the
 * brief when the brand has none, or nowhere when the person had already written one or neither has any.
 */
export function studyFormCategoryFromV1(form: { category: string }, brief: { answers: Record<string, unknown> }, brandCategory?: string | null): "brand" | "brief" | null {
  if (form.category.trim()) return null;
  if (studyBrandCategoryV1(brandCategory)) return "brand";
  return typeof brief.answers.industry === "string" && brief.answers.industry.trim() ? "brief" : null;
}

/** Why a study can go on: it reached its ceiling, or something that is not the study stopped it. */
export type StudyContinueKindV1 = "ceiling" | "retry";
/** What the server says of the first pass of a study before it spends: how many mentions it asks and what that should cost. */
export type StudyQuoteV1 = { cut_mentions: number; questions_per_mention: number; mentions_to_ask: number; answers_already_paid: number;
  estimated_micro_usd: number; ceiling_micro_usd: number; covers: "questions_pass" };
/**
 * Whether a study can go on, and why. The server says it (`can_continue`); the screen does not work it out again. A
 * server that does not say it yet is read as it always was: only a study that reached its ceiling goes on.
 */
export function studyContinueKindV1(study: { status: string; error_code: string | null; can_continue?: StudyContinueKindV1 | null }): StudyContinueKindV1 | null {
  if (study.can_continue !== undefined) return study.can_continue === "ceiling" || study.can_continue === "retry" ? study.can_continue : null;
  return study.status === "failed" && study.error_code === "study_cap_reached" ? "ceiling" : null;
}
/** The body that goes on with a study, cancels it or sets it aside. All act on the study of the row: none creates another one. */
export function studyControlBodyV1<Action extends "continue" | "cancel" | "discard">(action: Action): { action: Action } { return { action }; }
/**
 * Whether the row offers to set a study aside. Only the server knows which ones can be: the failed and the canceled.
 * A list that does not say it offers nothing.
 */
export function studyCanDiscardV1(study: { can_discard?: boolean | null }): boolean { return study.can_discard === true; }

/**
 * What a working study is doing, as a key of its messages. A study spends its first minutes building its cut of
 * mentions, and only then writes what its pass of questions will cost and starts asking. Its step is "created" all
 * that while, so until the quote exists the row says it is building the cut, not that it is already asking.
 */
export function studyStepKeyV1(study: { step: string; quote?: unknown }): string {
  return study.step === "created" && (study.quote === null || study.quote === undefined) ? "step.buildingCut" : `step.${study.step}`;
}

/** Whether a failed study has to be created again: one that cannot go on. The screen then says how to repeat it. */
export function studyNeedsNewOneV1(study: { status: string; error_code: string | null; can_continue?: StudyContinueKindV1 | null }): boolean {
  return study.status === "failed" && studyContinueKindV1(study) === null;
}

/** The instant a calendar day starts in a time zone, in UTC. Null when the day or the zone cannot be read. */
export function zonedDayStartV1(day: string, timeZone: string): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(day);
  if (!match) return null;
  const wall = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  if (new Date(wall).toISOString().slice(0, 10) !== day) return null;
  try {
    const clock = new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
    // How far the zone's clock is from UTC at an instant. Asked twice, so a day on which the clocks change is still right.
    const ahead = (instant: number) => { const part = (type: string) => Number(clock.formatToParts(new Date(instant)).find(item => item.type === type)!.value);
      return Date.UTC(part("year"), part("month") - 1, part("day"), part("hour"), part("minute"), part("second")) - instant; };
    return new Date(wall - ahead(wall - ahead(wall))).toISOString();
  } catch { return null; }
}
/**
 * The period a study is cut by, from the two days of the form. The engine counts a mention from `start_at` up to, and
 * not including, `end_at`; a person chooses a first and a last day and means both. So the period ends when the day
 * after the last one starts, in the brand's time zone. Both days or none: with none the study reads everything collected.
 */
export function studyPeriodFromDaysV1(from: string, to: string, timeZone: string):
  { period: { start_at: string; end_at: string } | null; error: "incomplete" | "order" | "invalid" | null } {
  if (!from && !to) return { period: null, error: null };
  if (!from || !to) return { period: null, error: "incomplete" };
  // The last day has to be a day of the calendar: a date such as the 31st of a month of 30 is not rolled into the next.
  const next = zonedDayStartV1(to, "UTC") ? new Date(Date.parse(`${to}T00:00:00Z`) + 86_400_000) : null;
  const start_at = zonedDayStartV1(from, timeZone), end_at = next && !Number.isNaN(next.getTime()) ? zonedDayStartV1(next.toISOString().slice(0, 10), timeZone) : null;
  if (!start_at || !end_at) return { period: null, error: "invalid" };
  return from > to ? { period: null, error: "order" } : { period: { start_at, end_at }, error: null };
}
/** When a study was asked for, for its row. Two studies of the same name are told apart by the hour as well. */
export function studyTitle(name: string) {
  const title = name.trim().replace(/\s*[·|–—-]\s*agent(?:e)?\s+v\d+$/iu, "").trim();
  return title.replace(/^\p{Ll}/u, letter => letter.toUpperCase());
}

export function studyCreatedLabelV1(study: { name: string; created_at: string }, studies: ReadonlyArray<{ name: string }>, locale: string, timeZone: string): string {
  const moment = new Date(study.created_at);
  if (Number.isNaN(moment.getTime())) return study.created_at.slice(0, 10);
  const twice = studies.filter(item => studyTitle(item.name) === studyTitle(study.name)).length > 1;
  return formatStudioDate(moment, { locale, timeZone, style: twice ? "datetime" : "date" });
}


const wordingForClient = z.object({ name: z.string(), definition: z.string() });
const clientOutput = z.object({
  motives: z.array(z.object({
    motive_key: z.string(), layer: z.string(), permission: z.string(),
    wording: z.object({ en: wordingForClient, es: wordingForClient }),
    mentions: z.number(), mentions_with_trigger_signal: z.number(), mentions_with_barrier_signal: z.number()
  }))
});

/** Deliverables only. Compute order and direction here so the underlying counts never leave the server. */
type StudySummary = {name:string;subject?:unknown;cut?:unknown;methodology_key?:string};
/** Read only the subject and civil bounds. A cut may also hold internal
 * questions, terms and cost information, so never serialize the cut itself. */
export function studyCard(row:StudySummary){
  const subject=z.object({name:text(240)}).safeParse(row.subject);
  const period=z.object({start_at:z.string().datetime({offset:true}),end_at:z.string().datetime({offset:true})}).safeParse(row.cut);
  return {
    name:studyTitle(subject.success?subject.data.name:row.name),
    ...(period.success?{period:period.data}:{}),
    ...(row.methodology_key?{method:"triggers_barriers" as const}:{})
  };
}

export function finishedStudiesForClient(rows: readonly (StudySummary & {
  id: string; status: string; completed_at: string | null; output: unknown
})[]) {
  return { studies: rows.filter(row => row.status === "completed").map(row => {
    const {id,status,completed_at,output}=row;
    const parsed = clientOutput.safeParse(output);
    const motives = parsed.success ? parsed.data.motives.sort((a, b) => b.mentions - a.mentions)
      .map(({ motive_key, layer, permission, wording, mentions_with_trigger_signal: triggers, mentions_with_barrier_signal: barriers }) => ({
        motive_key, layer, permission, wording,
        // Stored excerpts have no source IDs to recheck current display rights. Keep them internal.
        verbatims: [],
        lean: triggers > barriers ? "trigger" : barriers > triggers ? "barrier" : null
      })) : null;
    return { id, ...studyCard(row), status, completed_at, output: motives ? { motives } : null };
  }) };
}

// The editor needs the book, never its internal forecast. Keep both GETs on
// the same explicit projection so a newly added accounting field stays private.
type StudyRead = Awaited<ReturnType<typeof import("@noisia/db").readSignalStudiesV1>>;
export function teamStudies(result:StudyRead) {
  const {contract_version,workspace_id,can_edit,can_run,promotions,last_completed:last}=result;
  const studies=result.studies.map(row=>{
    const {id,name,status,step,subject,cut,created_at,completed_at,error_code,output,discarded,methodology_key,
      methodology_version,can_continue,can_cancel,can_discard,book}=row;
    return {id,name,status,step,subject,cut,created_at,completed_at,error_code,output,discarded,methodology_key,
      methodology_version,can_continue,can_cancel,can_discard,book:book?{
        revision:book.revision,proposed:book.proposed,motives:book.motives,similarity:book.similarity
      }:null};
  });
  return {contract_version,workspace_id,can_edit,can_run,promotions,studies,
    last_completed:last?{study_id:last.study_id,completed_at:last.completed_at,cut_mentions:last.cut_mentions}:null};
}
