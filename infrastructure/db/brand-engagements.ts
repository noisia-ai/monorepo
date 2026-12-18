import { createHash } from "node:crypto";
import {BRAND_CLIENT_ROLES_V1} from "./brand-client-access";
import type { Pool, PoolClient } from "pg";

import { isoTimestampV1, NOISIA_TEAM_ROLES_SQL_V1 } from "./brand-common";
import type { BrandOnboardingSheetV1 } from "./brand-onboarding-conversations";

/**
 * The engagement and its versioned brief (migration 0301).
 *
 * A brand has several engagements. Each has a brief that only grows: saving a
 * change adds a revision and never rewrites one. This module stores and reads;
 * which fields a brief has is decided by the caller's template, and the caller
 * checks the answers against it before saving.
 *
 * Only the Noisia team writes here in this cut. The functions check the actor
 * against the database themselves, so a route that forgets its guard still
 * cannot write.
 */

type Database = Pick<Pool, "connect">;
type Queryable = Pick<PoolClient, "query">;

export const BRAND_ENGAGEMENT_KINDS_V1 = ["brand_study", "brand_report", "political_study", "political_report"] as const;
export type BrandEngagementKindV1 = (typeof BRAND_ENGAGEMENT_KINDS_V1)[number];
export type BrandEngagementStatusV1 = "draft" | "approved" | "archived";

/** One filled field: free text, or the options that were ticked. */
export type BrandBriefAnswerV1 = string | string[];
export type BrandBriefAnswersV1 = Record<string, BrandBriefAnswerV1>;

/** Where a filled field came from. An agent's proposal carries the passage it quoted. */
export type BrandBriefFieldSourceV1 =
  | { by: "human" }
  | { by: "agent"; quote?: string; run_id?: string; transcript_id?: string; verified?: boolean };
export type BrandBriefFieldSourcesV1 = Record<string, BrandBriefFieldSourceV1>;

export type BrandEngagementBriefRevisionV1 = {
  answers: BrandBriefAnswersV1;
  created_at: string;
  created_by: { id: string; name: string } | null;
  field_sources: BrandBriefFieldSourcesV1;
  note: string | null;
  provenance: "human" | "agent";
  revision: number;
  template_key: string;
  template_version: number;
};

export type BrandEngagementV1 = {
  approved_at: string | null;
  approved_revision: number | null;
  brand_id: string;
  created_at: string;
  id: string;
  kind: BrandEngagementKindV1;
  organization_id: string;
  revision: number;
  status: BrandEngagementStatusV1;
  title: string;
  updated_at: string;
};

export class BrandEngagementError extends Error {
  constructor(readonly code: string, readonly status = 409) {
    super(code);
    this.name = "BrandEngagementError";
  }
}
function fail(code: string, status = 409): never { throw new BrandEngagementError(code, status); }

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu;
const FIELD_KEY = /^[a-z][a-z0-9_]{0,63}$/u;
const TEMPLATE_KEY = /^[a-z][a-z0-9_]{0,63}$/u;
export const BRAND_BRIEF_LIMITS_V1 = { fields: 120, text: 4000, options: 24, option: 80, quote: 240, note: 500, title: 200 } as const;

type Scope = { database: Database; brand_id: string; actor_user_id: string };

async function transaction<T>(database: Database, work: (client: PoolClient) => Promise<T>) {
  const client = await database.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL search_path=public,extensions,pg_temp");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) { await client.query("ROLLBACK").catch(() => undefined); throw error; }
  finally { client.release(); }
}

/** The team member acting, re-read from the database inside the transaction. */
async function authorizeTeam(client: Queryable, scope: Omit<Scope, "database">) {
  if (!UUID.test(scope.brand_id) || !UUID.test(scope.actor_user_id)) fail("engagement_scope_invalid", 422);
  const actor = (await client.query<{ ok: boolean }>(
    `SELECT true ok FROM users WHERE id=$1::uuid AND status='active' AND user_type='noisia_internal'
       AND primary_role IN (${NOISIA_TEAM_ROLES_SQL_V1})`, [scope.actor_user_id])).rows[0];
  if (!actor) fail("engagement_forbidden", 403);
  const brand = (await client.query("SELECT 1 FROM brands WHERE id=$1::uuid", [scope.brand_id])).rows[0];
  if (!brand) fail("engagement_brand_not_found", 404);
}

/** Keys sorted at every level, so the same content always gives the same digest. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.entries(value as Record<string, unknown>).filter(([, item]) => item !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`).join(",")}}`;
  }
  return JSON.stringify(value ?? null);
}

export function brandBriefContentDigestV1(content: {
  template_key: string; template_version: number; answers: BrandBriefAnswersV1; field_sources: BrandBriefFieldSourcesV1;
}) {
  // Only these four make a brief: whatever else the caller's object carries is left out.
  const { template_key, template_version, answers, field_sources } = content;
  return `sha256:${createHash("sha256").update(canonical({ template_key, template_version, answers, field_sources })).digest("hex")}`;
}

/**
 * Checks the shape only: keys, types and sizes. Empty answers are dropped, and
 * a source is kept only for a field that has an answer. Which keys exist is
 * the template's business, checked by the caller.
 */
export function normalizeBrandBriefContentV1(input: { answers: unknown; field_sources?: unknown }) {
  if (!input.answers || typeof input.answers !== "object" || Array.isArray(input.answers)) fail("engagement_brief_invalid", 422);
  const answers: BrandBriefAnswersV1 = {};
  const entries = Object.entries(input.answers as Record<string, unknown>);
  if (entries.length > BRAND_BRIEF_LIMITS_V1.fields) fail("engagement_brief_invalid", 422);
  for (const [key, raw] of entries) {
    if (!FIELD_KEY.test(key)) fail("engagement_brief_invalid", 422);
    if (typeof raw === "string") {
      const text = raw.replace(/\r\n?/gu, "\n").trim();
      if (text.length > BRAND_BRIEF_LIMITS_V1.text) fail("engagement_brief_invalid", 422);
      if (text) answers[key] = text;
    } else if (Array.isArray(raw)) {
      if (raw.length > BRAND_BRIEF_LIMITS_V1.options) fail("engagement_brief_invalid", 422);
      const options: string[] = [];
      for (const option of raw) {
        if (typeof option !== "string" || !FIELD_KEY.test(option) || option.length > BRAND_BRIEF_LIMITS_V1.option) fail("engagement_brief_invalid", 422);
        if (!options.includes(option)) options.push(option);
      }
      if (options.length) answers[key] = options.sort();
    } else if (raw !== null && raw !== undefined) {
      fail("engagement_brief_invalid", 422);
    }
  }
  const field_sources: BrandBriefFieldSourcesV1 = {};
  const rawSources = input.field_sources ?? {};
  if (typeof rawSources !== "object" || Array.isArray(rawSources)) fail("engagement_brief_invalid", 422);
  for (const [key, raw] of Object.entries(rawSources as Record<string, unknown>)) {
    if (!Object.hasOwn(answers, key)) continue;
    if (!raw || typeof raw !== "object") fail("engagement_brief_invalid", 422);
    const source = raw as Record<string, unknown>;
    if (source.by === "human") { field_sources[key] = { by: "human" }; continue; }
    if (source.by !== "agent") fail("engagement_brief_invalid", 422);
    const agent: Extract<BrandBriefFieldSourceV1, { by: "agent" }> = { by: "agent" };
    if (source.quote !== undefined) {
      if (typeof source.quote !== "string" || source.quote.length > BRAND_BRIEF_LIMITS_V1.quote) fail("engagement_brief_invalid", 422);
      if (source.quote.trim()) agent.quote = source.quote.trim();
    }
    for (const id of ["run_id", "transcript_id"] as const) {
      if (source[id] === undefined) continue;
      if (typeof source[id] !== "string" || !UUID.test(source[id])) fail("engagement_brief_invalid", 422);
      agent[id] = (source[id] as string).toLowerCase();
    }
    if (source.verified !== undefined) {
      if (typeof source.verified !== "boolean") fail("engagement_brief_invalid", 422);
      agent.verified = source.verified;
    }
    field_sources[key] = agent;
  }
  return { answers, field_sources };
}

function template(input: { template_key: unknown; template_version: unknown }) {
  if (typeof input.template_key !== "string" || !TEMPLATE_KEY.test(input.template_key)
    || !Number.isInteger(input.template_version) || (input.template_version as number) < 1) fail("engagement_template_invalid", 422);
  return { template_key: input.template_key as string, template_version: input.template_version as number };
}

function note(value: unknown) {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string" || value.length > BRAND_BRIEF_LIMITS_V1.note) fail("engagement_brief_invalid", 422);
  return value.trim() || null;
}

// The client is read through the brand: the engagement does not store it.
const ENGAGEMENT_COLUMNS = `engagement.id::text, brand.organization_id::text, engagement.brand_id::text, engagement.kind,
  engagement.title, engagement.status, engagement.approved_revision, engagement.approved_at, engagement.created_at, engagement.updated_at,
  (SELECT max(revision) FROM brand_engagement_brief_revisions revision WHERE revision.engagement_id = engagement.id) AS revision`;

type EngagementRow = Omit<BrandEngagementV1, "approved_at" | "created_at" | "updated_at" | "revision"> & {
  approved_at: Date | string | null; created_at: Date | string; updated_at: Date | string; revision: number | null;
};
// A row read inside the transaction that creates a brand comes with its moments as text, not as dates.
const engagement = (row: EngagementRow): BrandEngagementV1 => ({
  ...row, revision: row.revision ?? 0, approved_at: row.approved_at ? isoTimestampV1(row.approved_at) : null,
  created_at: isoTimestampV1(row.created_at), updated_at: isoTimestampV1(row.updated_at)
});

async function loadEngagementRow(client: Queryable, brand_id: string, engagement_id: string) {
  if (!UUID.test(engagement_id)) fail("engagement_not_found", 404);
  const row = (await client.query<EngagementRow>(
    `SELECT ${ENGAGEMENT_COLUMNS} FROM brand_engagements engagement JOIN brands brand ON brand.id = engagement.brand_id
     WHERE engagement.id=$1::uuid AND engagement.brand_id=$2::uuid`,
    [engagement_id, brand_id])).rows[0];
  // An engagement of another brand answers like one that does not exist.
  if (!row) fail("engagement_not_found", 404);
  return row;
}

/**
 * The same, holding the engagement's row until the transaction ends. Every
 * write goes through here, so two people saving at once take turns and the
 * second one sees what the first one wrote.
 */
async function lockEngagementRow(client: Queryable, brand_id: string, engagement_id: string) {
  if (!UUID.test(engagement_id)) fail("engagement_not_found", 404);
  const locked = (await client.query(
    "SELECT 1 FROM brand_engagements WHERE id=$1::uuid AND brand_id=$2::uuid FOR UPDATE", [engagement_id, brand_id])).rows[0];
  if (!locked) fail("engagement_not_found", 404);
  return loadEngagementRow(client, brand_id, engagement_id);
}

type StoredRevision = { revision: number; content_digest: string };
async function latestRevision(client: Queryable, engagement_id: string) {
  return (await client.query<StoredRevision>(
    `SELECT revision, content_digest FROM brand_engagement_brief_revisions WHERE engagement_id=$1::uuid ORDER BY revision DESC LIMIT 1`,
    [engagement_id])).rows[0] ?? null;
}

async function insertRevision(client: Queryable, args: {
  engagement_id: string; revision: number; template_key: string; template_version: number;
  answers: BrandBriefAnswersV1; field_sources: BrandBriefFieldSourcesV1; provenance: "human" | "agent";
  note: string | null; actor_user_id: string;
}) {
  await client.query(
    `INSERT INTO brand_engagement_brief_revisions
       (engagement_id, revision, template_key, template_version, answers, field_sources, content_digest, provenance, note, created_by_user_id)
     VALUES ($1::uuid,$2,$3,$4,$5::jsonb,$6::jsonb,$7,$8,$9,$10::uuid)`,
    [args.engagement_id, args.revision, args.template_key, args.template_version, JSON.stringify(args.answers),
      JSON.stringify(args.field_sources), brandBriefContentDigestV1(args), args.provenance, args.note, args.actor_user_id]);
}

/** Creates the engagement and the first revision of its brief, which may be empty. */
export async function createBrandEngagementV1(args: Scope & {
  linkManagedOnboarding?: boolean;
  /**
   * Turns what the onboarding agent drafted on its conversation's sheet into the content of the first revision. It
   * is asked only for a brief that starts empty and that this person's conversation hands off: the brief then opens
   * with the agent's answers as proposals instead of leaving them behind on the sheet. The caller knows the
   * template; it returns `null` when nothing on the sheet belongs in this brief.
   */
  draftFromOnboarding?: (sheet: BrandOnboardingSheetV1) => { answers: unknown; field_sources?: unknown } | null;
  kind: unknown; title: unknown; template_key: unknown; template_version: unknown;
  answers?: unknown; field_sources?: unknown; provenance?: "human" | "agent"; note?: unknown;
}) {
  return transaction(args.database, async client => {
    let drafted: { answers: unknown; field_sources?: unknown } | null = null;
    const empty = !args.answers || (typeof args.answers === "object" && !Array.isArray(args.answers) && !Object.keys(args.answers).length);
    if (args.linkManagedOnboarding && args.draftFromOnboarding && empty) {
      await authorizeTeam(client, args);
      // The same conversation the hand-off below ties to this brief, and no other.
      const sheet = (await client.query<{ sheet: BrandOnboardingSheetV1 }>(`SELECT candidate.sheet
        FROM brand_onboarding_conversations candidate
        JOIN onboarding_agent_sessions j ON j.conversation_id=candidate.id
        WHERE candidate.brand_id=$1 AND candidate.opened_by_user_id=$2
          AND candidate.status='open' AND candidate.engagement_id IS NULL
          AND candidate.linked_at > statement_timestamp() - interval '24 hours'
        ORDER BY candidate.linked_at DESC, candidate.id LIMIT 1 FOR UPDATE OF candidate`,
        [args.brand_id, args.actor_user_id])).rows[0]?.sheet;
      drafted = sheet ? args.draftFromOnboarding(sheet) : null;
    }
    const created = await createBrandEngagementWithClientV1(client, drafted
      ? { ...args, answers: drafted.answers, field_sources: drafted.field_sources, provenance: "agent" } : args);
    if (args.linkManagedOnboarding) {
      // A conversational creation can finish without an intake. Only its owner
      // may attach a first brief, and no browser-supplied conversation ID is used.
      await client.query(`UPDATE brand_onboarding_conversations c SET engagement_id=$3
        WHERE c.brand_id=$1 AND c.opened_by_user_id=$2 AND c.status='open'
          AND c.engagement_id IS NULL AND c.id=(
            SELECT candidate.id FROM brand_onboarding_conversations candidate
            JOIN onboarding_agent_sessions j ON j.conversation_id=candidate.id
            WHERE candidate.brand_id=$1 AND candidate.opened_by_user_id=$2
              AND candidate.status='open' AND candidate.engagement_id IS NULL
              -- The handoff expires one day after brand creation, even if the chat stays active.
              AND candidate.linked_at > statement_timestamp() - interval '24 hours'
            ORDER BY candidate.linked_at DESC, candidate.id LIMIT 1
          )`, [args.brand_id,args.actor_user_id,created.id]);
    }
    return created;
  });
}

/** The same, inside a transaction the caller already opened (the one-step brand creation). */
export async function createBrandEngagementWithClientV1(client: Queryable, args: Omit<Scope, "database"> & {
  kind: unknown; title: unknown; template_key: unknown; template_version: unknown;
  answers?: unknown; field_sources?: unknown; provenance?: "human" | "agent"; note?: unknown;
}) {
  await authorizeTeam(client, args);
  if (typeof args.kind !== "string" || !(BRAND_ENGAGEMENT_KINDS_V1 as readonly string[]).includes(args.kind)) fail("engagement_kind_invalid", 422);
  const title = typeof args.title === "string" ? args.title.trim() : "";
  if (!title || title.length > BRAND_BRIEF_LIMITS_V1.title) fail("engagement_title_invalid", 422);
  const chosen = template(args);
  const content = normalizeBrandBriefContentV1({ answers: args.answers ?? {}, field_sources: args.field_sources });
  const id = (await client.query<{ id: string }>(
    `INSERT INTO brand_engagements (brand_id, kind, title, created_by_user_id)
     VALUES ($1::uuid,$2,$3,$4::uuid) RETURNING id::text`,
    [args.brand_id, args.kind, title, args.actor_user_id])).rows[0]!.id;
  await insertRevision(client, { engagement_id: id, revision: 1, ...chosen, ...content,
    provenance: args.provenance ?? "human", note: note(args.note), actor_user_id: args.actor_user_id });
  return engagement(await loadEngagementRow(client, args.brand_id, id));
}

/**
 * Saves the brief as a new revision. The caller says which revision it edited
 * and which name the engagement had when it was opened; if someone saved or
 * renamed in between, nothing is written and the caller is told. A rename
 * does not add a revision, so the name is checked on its own.
 * Saving content identical to the last revision adds nothing.
 */
export async function saveBrandEngagementBriefV1(args: Scope & {
  engagement_id: string; expected_revision: number; expected_title: unknown; template_key: unknown; template_version: unknown;
  answers: unknown; field_sources?: unknown; provenance?: "human" | "agent"; note?: unknown; title?: unknown;
}) {
  return transaction(args.database, async client => {
    await authorizeTeam(client, args);
    const row = await lockEngagementRow(client, args.brand_id, args.engagement_id);
    if (row.status === "archived") fail("engagement_archived");
    const before = await latestRevision(client, row.id);
    if ((before?.revision ?? 0) !== args.expected_revision) fail("engagement_revision_conflict");
    if (typeof args.expected_title !== "string") fail("engagement_title_invalid", 422);
    // A form opened before someone renamed the engagement would put the old name back.
    if (args.expected_title.trim() !== row.title) fail("engagement_revision_conflict");
    const chosen = template(args);
    const content = normalizeBrandBriefContentV1(args);
    if (args.title !== undefined) {
      const title = typeof args.title === "string" ? args.title.trim() : "";
      if (!title || title.length > BRAND_BRIEF_LIMITS_V1.title) fail("engagement_title_invalid", 422);
      if (title !== row.title) await client.query("UPDATE brand_engagements SET title=$2, updated_at=clock_timestamp() WHERE id=$1::uuid", [row.id, title]);
    }
    if (before?.content_digest !== brandBriefContentDigestV1({ ...chosen, ...content })) {
      await insertRevision(client, { engagement_id: row.id, revision: (before?.revision ?? 0) + 1, ...chosen, ...content,
        provenance: args.provenance ?? "human", note: note(args.note), actor_user_id: args.actor_user_id });
      await client.query("UPDATE brand_engagements SET updated_at=clock_timestamp() WHERE id=$1::uuid", [row.id]);
    }
    return engagement(await loadEngagementRow(client, args.brand_id, row.id));
  });
}

/** A person marks a revision as good. It must be the latest one, so nobody approves what they did not see. */
export async function approveBrandEngagementBriefV1(args: Scope & { engagement_id: string; revision: number;
}) {
  const approved = await transaction(args.database, async client => {
    await authorizeTeam(client, args);
    const row = await lockEngagementRow(client, args.brand_id, args.engagement_id);
    if (row.status === "archived") fail("engagement_archived");
    const latest = await latestRevision(client, row.id);
    if (!latest || latest.revision !== args.revision) fail("engagement_revision_conflict");
    await client.query(
      `UPDATE brand_engagements SET status='approved', approved_revision=$2, approved_by_user_id=$3::uuid,
         approved_at=clock_timestamp(), updated_at=clock_timestamp() WHERE id=$1::uuid`,
      [row.id, args.revision, args.actor_user_id]);
    return engagement(await loadEngagementRow(client, args.brand_id, row.id));
  });
  return approved;
}

type SourceProposal=(input:{locale:"es-MX"|"en-US";workspace:string;organization:string;actor:string;brand:string;engagement:string;revision:number})=>Promise<boolean>;
/** A retry cannot approve or modify the engagement. Revalidate after COMMIT. */
export async function retryApprovedSourcesV1(args: Scope & {
  engagement_id: string; revision: number;
  proposeSources?: SourceProposal;
  prepareSources: (client:PoolClient,scope:{brand:string;engagement:string;actor:string;revision:number})=>Promise<void>
}) {
  if(args.proposeSources){
    // No provider wait while a database lock is held. Recheck the exact
    // approved engagement and all capabilities inside the final transaction.
    try{
      const {approvedSourceContext}=await import("./agent-sources");
      const scope={brand:args.brand_id,engagement:args.engagement_id,actor:args.actor_user_id,revision:args.revision};
      const row=await transaction(args.database,async db=>{
        await authorizeTeam(db,args);
        return approvedSourceContext(db,scope);
      });
      if(!row || !await args.proposeSources({...scope,locale:row.locale,workspace:row.workspace,organization:row.organization}))return;
    }catch{console.warn("source_proposal_pending");return;}
  }
  for (let attempt=0;attempt<2;attempt++) {
    try {
      await transaction(args.database,async client=>{
        await client.query("SET LOCAL lock_timeout='2s'");
        await authorizeTeam(client,args);
        const row=await lockEngagementRow(client,args.brand_id,args.engagement_id);
        if(row.status!=="approved" || row.approved_revision!==args.revision) return;
        await args.prepareSources(client,{brand:args.brand_id,engagement:row.id,actor:args.actor_user_id,revision:args.revision});
      });
      return;
    } catch {
      if(attempt===1) console.warn("approved_source_preparation_pending");
    }
  }
}

/** Archiving hides an engagement from the working list. Nothing is deleted. */
export async function archiveBrandEngagementV1(args: Scope & { engagement_id: string }) {
  return transaction(args.database, async client => {
    await authorizeTeam(client, args);
    const row = await lockEngagementRow(client, args.brand_id, args.engagement_id);
    await client.query("UPDATE brand_engagements SET status='archived', updated_at=clock_timestamp() WHERE id=$1::uuid", [row.id]);
    return engagement(await loadEngagementRow(client, args.brand_id, row.id));
  });
}

export async function listBrandEngagementsV1(args: Scope) {
  return transaction(args.database, async client => {
    await authorizeTeam(client, args);
    const rows = (await client.query<EngagementRow>(
      `SELECT ${ENGAGEMENT_COLUMNS} FROM brand_engagements engagement JOIN brands brand ON brand.id = engagement.brand_id
       WHERE engagement.brand_id=$1::uuid
       ORDER BY (engagement.status='archived'), engagement.updated_at DESC, engagement.id`, [args.brand_id])).rows;
    return rows.map(engagement);
  });
}

/** The engagement with every revision of its brief, newest first, and the studies that started from it. */
export async function loadBrandEngagementV1(args: Scope & { engagement_id: string }) {
  return transaction(args.database, async client => {
    await authorizeTeam(client, args);
    const row = await loadEngagementRow(client, args.brand_id, args.engagement_id);
    const revisions = (await client.query<Omit<BrandEngagementBriefRevisionV1, "created_at" | "created_by"> & {
      created_at: Date | string; created_by_id: string | null; created_by_name: string | null;
    }>(
      `SELECT revision.revision, revision.template_key, revision.template_version, revision.answers, revision.field_sources,
         revision.provenance, revision.note, revision.created_at, author.id::text created_by_id,
         COALESCE(NULLIF(btrim(author.full_name), ''), author.email) created_by_name
       FROM brand_engagement_brief_revisions revision LEFT JOIN users author ON author.id = revision.created_by_user_id
       WHERE revision.engagement_id=$1::uuid ORDER BY revision.revision DESC`, [row.id])).rows;
    const studies = (await client.query<{ study_id: string; brief_revision: number; created_at: Date | string }>(
      `SELECT study_id::text, brief_revision, created_at FROM brand_engagement_studies WHERE engagement_id=$1::uuid ORDER BY created_at DESC`,
      [row.id])).rows;
    return {
      engagement: engagement(row),
      revisions: revisions.map(({ created_at, created_by_id, created_by_name, ...revision }): BrandEngagementBriefRevisionV1 => ({
        ...revision, created_at: isoTimestampV1(created_at),
        created_by: created_by_id ? { id: created_by_id, name: created_by_name ?? "" } : null
      })),
      studies: studies.map(study => ({ ...study, created_at: isoTimestampV1(study.created_at) }))
    };
  });
}

/**
 * Which revision of a brief a study may start from. A brief is shared for the client to approve, or the work goes on
 * without the approval: a study is not held back by it. What a study does need is to say which text it read, so it
 * starts from the revision that was approved, or from the one on screen now, and not from one in between that
 * nobody is looking at. An archived brief starts nothing.
 */
export function brandBriefRevisionForStudyV1(engagement: Pick<BrandEngagementV1, "status" | "approved_revision" | "revision">, revision: number):
  "ok" | "engagement_archived" | "engagement_revision_conflict" {
  if (engagement.status === "archived") return "engagement_archived";
  return Number.isInteger(revision) && revision >= 1 && (revision === engagement.approved_revision || revision === engagement.revision)
    ? "ok" : "engagement_revision_conflict";
}
/**
 * Records that a study started from this brief, at the revision it read: the
 * approved one or the latest. The study must belong to a workspace of the same
 * brand. A study is linked once.
 */
export async function linkStudyToBrandEngagementV1(args: Scope & { engagement_id: string; study_id: string; brief_revision: number }) {
  return transaction(args.database, async client => {
    await authorizeTeam(client, args);
    const row = await loadEngagementRow(client, args.brand_id, args.engagement_id);
    if (!UUID.test(args.study_id)) fail("engagement_study_not_found", 404);
    const study = (await client.query(
      `SELECT 1 FROM signal_studies study JOIN signal_workspaces workspace ON workspace.id = study.workspace_id
       WHERE study.id=$1::uuid AND workspace.brand_id=$2::uuid`, [args.study_id, args.brand_id])).rows[0];
    if (!study) fail("engagement_study_not_found", 404);
    const revision = (await client.query(
      "SELECT 1 FROM brand_engagement_brief_revisions WHERE engagement_id=$1::uuid AND revision=$2", [row.id, args.brief_revision])).rows[0];
    if (!revision) fail("engagement_revision_conflict");
    // The approval of the brief does not hold a study back; the revision has to be the approved one or the latest.
    const allowed = brandBriefRevisionForStudyV1({ status: row.status, approved_revision: row.approved_revision, revision: row.revision ?? 0 }, args.brief_revision);
    if (allowed !== "ok") fail(allowed);
    const inserted = await client.query(
      `INSERT INTO brand_engagement_studies (study_id, engagement_id, brief_revision, created_by_user_id)
       VALUES ($1::uuid,$2::uuid,$3,$4::uuid) ON CONFLICT (study_id) DO NOTHING`,
      [args.study_id, row.id, args.brief_revision, args.actor_user_id]);
    if (!inserted.rowCount) {
      const existing = (await client.query<{ engagement_id: string; brief_revision: number }>(
        "SELECT engagement_id::text, brief_revision FROM brand_engagement_studies WHERE study_id=$1::uuid", [args.study_id])).rows[0];
      if (existing?.engagement_id !== row.id || existing.brief_revision !== args.brief_revision) fail("engagement_study_already_linked");
    }
    return { study_id: args.study_id, engagement_id: row.id, brief_revision: args.brief_revision };
  });
}

type BriefActor = { id:string; primaryRole:string; userType:string; organizationId:string|null; status:string };
export type ManagedBriefScope = {
  actor: BriefActor; brand: string; organization: string; engagement: string; owner:string;
  workspace: { id:string; name:string; slug:string; timezone:string };
  people: { id:string; email:string; role:string; editable:boolean; epoch:string }[];
  revision: number; kind:string; version:number; answers:BrandBriefAnswersV1; sources:BrandBriefFieldSourcesV1;
  pending:unknown; state:unknown;
};
export type ManagedBriefUpdate<T> = { result:T; state?:unknown; change?:{field:string;value:string|string[]|null} };

/** The engagement lock is also taken by manual edits and approval. Store only the
 * review namespace in the private onboarding journal, never in the share URL. */
export async function reviewManagedBrief<T>(database: Database, actorId:string, engagementId:string,
  run:(scope:ManagedBriefScope)=>Promise<ManagedBriefUpdate<T>>):Promise<T>{
  return transaction(database, async client=>{
    const actor=(await client.query<BriefActor>(`SELECT id,primary_role AS "primaryRole",status,
      user_type AS "userType",organization_id AS "organizationId" FROM users
      WHERE id=$1 AND status='active' AND ((user_type='noisia_internal' AND primary_role IN (${NOISIA_TEAM_ROLES_SQL_V1}))
        OR (user_type='client' AND primary_role::text=ANY($2::text[]))) FOR SHARE`,[actorId,BRAND_CLIENT_ROLES_V1])).rows[0];
    if(!actor) fail("engagement_forbidden",403);
    const team=actor.userType==="noisia_internal";
    const row=(await client.query(`SELECT e.brand_id,e.kind,b.organization_id,b.name,w.id workspace,w.slug,w.timezone,
        c.id conversation,c.opened_by_user_id owner
      FROM brand_engagements e JOIN brands b ON b.id=e.brand_id
      JOIN signal_workspaces w ON w.brand_id=b.id AND w.organization_id=b.organization_id AND w.status='active'
      JOIN brand_onboarding_conversations c ON c.brand_id=e.brand_id AND c.engagement_id=e.id AND c.status<>'discarded'
      WHERE e.id=$1 AND e.status<>'archived' AND ($2::boolean OR b.organization_id=$3)
      ORDER BY c.created_at,w.id LIMIT 1 FOR UPDATE OF e,c`,[engagementId,team,actor.organizationId])).rows[0];
    if(!row) fail("engagement_not_found",404);
    const people=(await client.query<ManagedBriefScope["people"][number]>(`SELECT u.id,lower(u.email) email,u.primary_role AS role,
      (u.primary_role='client_admin' AND a.access_level::text IN ('comment','admin')) editable,
      extract(epoch from a.granted_at)::text epoch FROM user_brand_access a JOIN users u ON u.id=a.user_id
      WHERE a.brand_id=$1 AND a.revoked_at IS NULL AND u.status='active' AND u.user_type='client'
        AND u.organization_id=$2 AND u.primary_role::text=ANY($5::text[]) AND ($3::boolean OR u.id=$4)
      ORDER BY u.id FOR SHARE OF a,u`,[row.brand_id,row.organization_id,team,actor.id,BRAND_CLIENT_ROLES_V1])).rows;
    if(!team && !people.length) fail("engagement_forbidden",403);
    const current=(await client.query(`SELECT revision,template_key,template_version,
      CASE WHEN $2 THEN answers END answers, CASE WHEN $2 THEN field_sources END field_sources
      FROM brand_engagement_brief_revisions WHERE engagement_id=$1 ORDER BY revision DESC LIMIT 1`,[engagementId,team])).rows[0];
    const data=(await client.query(`SELECT journal->'sharedBrief' AS state,
      CASE WHEN $2 THEN journal#>'{tools,suggestions}' END pending
      FROM onboarding_agent_sessions WHERE conversation_id=$1 FOR UPDATE`,[row.conversation,team])).rows[0];
    if(!data || !current || current.template_key!==row.kind) fail("engagement_not_found",404);
    const update=await run({actor,brand:row.brand_id,organization:row.organization_id,engagement:engagementId,
      workspace:{id:row.workspace,name:row.name,slug:row.slug,timezone:row.timezone},owner:row.owner,people,
      kind:row.kind,version:current.template_version,revision:current.revision,answers:current.answers??{},
      sources:current.field_sources??{},pending:data.pending,state:data.state});
    if(update.change){
      if(!team) fail("engagement_forbidden",403);
      const {field,value}=update.change;
      const sources={...current.field_sources};
      if(value===null) delete sources[field]; else sources[field]={by:"human"};
      const content=normalizeBrandBriefContentV1({answers:{...current.answers,[field]:value},field_sources:sources});
      await insertRevision(client,{...content,engagement_id:engagementId,revision:current.revision+1,
        template_key:row.kind,template_version:current.template_version,provenance:"human",note:null,actor_user_id:actor.id});
      await client.query("UPDATE brand_engagements SET updated_at=clock_timestamp() WHERE id=$1",[engagementId]);
    }
    if(update.state!==undefined){
      await client.query(`UPDATE onboarding_agent_sessions SET revision=revision+1,updated_at=clock_timestamp(),
        journal=jsonb_set(journal,'{sharedBrief}',$2::jsonb) WHERE conversation_id=$1`,[row.conversation,JSON.stringify(update.state)]);
    }
    return update.result;
  });
}
