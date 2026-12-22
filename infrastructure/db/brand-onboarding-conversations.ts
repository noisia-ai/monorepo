import { PUBLIC_BRAND_NAME } from "./public-brand-name";
import type { Pool, PoolClient } from "pg";

import { isoTimestampV1, NOISIA_TEAM_ROLES_SQL_V1 } from "./brand-common";

/**
 * The conversation in which a brand is created (migration 0311).
 *
 * A conversation is a log of events (a message, a form the agent asked for, a form a person sent, an attachment, a
 * step of the agent, a change of the sheet) and the brand's sheet as it stands. The page is drawn from the log, and
 * so is the same page when the person comes back.
 *
 * It starts before the brand exists: until it is tied to one, only the person who opened it reads it. Only that
 * person writes in it. It is tied once, inside the transaction that creates the brand, and then the team reads it
 * there. An event is written once and never changed; a closed conversation stays as it was.
 */

type Database = Pick<Pool, "connect">;
type Queryable = Pick<PoolClient, "query">;

export const BRAND_ONBOARDING_LOCALES_V1 = ["en-US", "es-MX"] as const;
export type BrandOnboardingLocaleV1 = (typeof BRAND_ONBOARDING_LOCALES_V1)[number];
export const BRAND_ONBOARDING_EVENT_KINDS_V1 = ["message", "form", "form_sent", "attachment", "step", "sheet"] as const;
export type BrandOnboardingEventKindV1 = (typeof BRAND_ONBOARDING_EVENT_KINDS_V1)[number];
export const BRAND_ONBOARDING_AUTHORS_V1 = ["person", "agent", "system"] as const;
export type BrandOnboardingAuthorV1 = (typeof BRAND_ONBOARDING_AUTHORS_V1)[number];
/** Where a value of the sheet came from. `person` is someone typing or correcting it; the rest are proposals. */
export const BRAND_ONBOARDING_SHEET_SOURCES_V1 = ["person", "call", "research", "agent"] as const;
export type BrandOnboardingSheetSourceV1 = (typeof BRAND_ONBOARDING_SHEET_SOURCES_V1)[number];
export const BRAND_ONBOARDING_STEP_STATES_V1 = ["started", "progress", "completed", "failed", "unknown", "paused"] as const;
export const BRAND_ONBOARDING_ATTACHMENT_STATES_V1 = ["uploading", "ready", "no_text", "rejected"] as const;

/** How much one request may write, and how much is read back at once. */
export const BRAND_ONBOARDING_MAX_EVENTS_PER_WRITE_V1 = 50;
export const BRAND_ONBOARDING_READ_PAGE_V1 = 500;
export const BRAND_ONBOARDING_MAX_SHEET_FIELDS_V1 = 400;
const MAX_TEXT = 100_000, MAX_LIST = 100, MAX_ITEM = 4_000, MAX_PAYLOAD_BYTES = 262_144, MAX_FORM_DRAFT_BYTES = 65_536;

export type BrandOnboardingSheetValueV1 = string | string[] | boolean | null;
export type BrandOnboardingEvidenceV1 = { quote?: string; title?: string; url?: string; run_id?: string };
export type BrandOnboardingSheetEntryV1 = {
  value: BrandOnboardingSheetValueV1; source: BrandOnboardingSheetSourceV1; evidence?: BrandOnboardingEvidenceV1;
  /** The event of the log that recorded this value. */
  seq: number;
};
export type BrandOnboardingSheetV1 = Record<string, BrandOnboardingSheetEntryV1>;
export type BrandOnboardingSheetChangeV1 = { key: string; value: BrandOnboardingSheetValueV1; evidence?: BrandOnboardingEvidenceV1 };

export type BrandOnboardingConversationV1 = {
  id: string; opened_by_user_id: string; brand_id: string | null; engagement_id: string | null;
  locale: BrandOnboardingLocaleV1; status: "open" | "completed" | "discarded";
  sheet: BrandOnboardingSheetV1; form_drafts: Record<string, Record<string, unknown>>;
  last_seq: number; created_at: string; updated_at: string; closed_at: string | null;
};
export type BrandOnboardingEventV1 = {
  seq: number; author: BrandOnboardingAuthorV1; kind: BrandOnboardingEventKindV1; payload: Record<string, unknown>; created_at: string;
};
export type BrandOnboardingEventInputV1 = { author: BrandOnboardingAuthorV1; kind: Exclude<BrandOnboardingEventKindV1, "sheet">; payload: Record<string, unknown> };

export class BrandOnboardingError extends Error {
  constructor(readonly code: string, readonly status = 409) {
    super(code);
    this.name = "BrandOnboardingError";
  }
}
function fail(code: string, status = 409): never { throw new BrandOnboardingError(code, status); }

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu;
/** A field of the sheet (`countries`, `brief.business_question`) and the id a form or a step has inside a conversation. */
const FIELD_KEY = /^[a-z][a-z0-9_]{0,63}(?:\.[a-z][a-z0-9_]{0,63})?$/u;
const LOCAL_ID = /^[a-z0-9][a-z0-9_.:-]{0,79}$/u;
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const bytes = (value: unknown) => Buffer.byteLength(JSON.stringify(value), "utf8");
const text = (value: unknown, max: number, min = 1): value is string => typeof value === "string" && value.length >= min && value.length <= max;

function sheetValue(value: unknown): value is BrandOnboardingSheetValueV1 {
  if (value === null || typeof value === "boolean") return true;
  if (typeof value === "string") return value.length <= MAX_TEXT;
  return Array.isArray(value) && value.length <= MAX_LIST && value.every(item => text(item, MAX_ITEM));
}
function evidence(value: unknown): BrandOnboardingEvidenceV1 | undefined {
  if (value === undefined) return undefined;
  if (!isObject(value)) fail("onboarding_sheet_invalid", 422);
  const kept: BrandOnboardingEvidenceV1 = {};
  if (value.quote !== undefined) { if (!text(value.quote, 2_000)) fail("onboarding_sheet_invalid", 422); kept.quote = value.quote; }
  if (value.url !== undefined) { if (!text(value.url, 2_000) || !/^https?:\/\//u.test(value.url)) fail("onboarding_sheet_invalid", 422); kept.url = value.url; }
  if (kept.url && text(value.title, 240)) kept.title = value.title;
  if (value.run_id !== undefined) { if (typeof value.run_id !== "string" || !UUID.test(value.run_id)) fail("onboarding_sheet_invalid", 422); kept.run_id = value.run_id; }
  return Object.keys(kept).length ? kept : undefined;
}

/**
 * The sheet after some changes, and what became of each.
 *
 * What a person wrote is theirs: a proposal (from the call, the research or the agent) never replaces it, not even
 * when the person left the field empty on purpose. A person's own change always applies. A proposal that says what the
 * sheet already says changes nothing and is not reported as applied.
 */
export function applyBrandOnboardingSheetChangesV1(sheet: BrandOnboardingSheetV1, source: BrandOnboardingSheetSourceV1,
  changes: readonly BrandOnboardingSheetChangeV1[], seq: number) {
  if (!(BRAND_ONBOARDING_SHEET_SOURCES_V1 as readonly string[]).includes(source) || !Array.isArray(changes)) fail("onboarding_sheet_invalid", 422);
  const next: BrandOnboardingSheetV1 = { ...sheet }, applied: string[] = [], skipped: Array<{ key: string; reason: "person_value_kept" | "unchanged" }> = [];
  const seen = new Set<string>();
  for (const change of changes) {
    if (!isObject(change) || typeof change.key !== "string" || !FIELD_KEY.test(change.key) || seen.has(change.key) || !sheetValue(change.value)) fail("onboarding_sheet_invalid", 422);
    seen.add(change.key);
    const proof = evidence(change.evidence), current = next[change.key];
    if (source !== "person" && current?.source === "person") { skipped.push({ key: change.key, reason: "person_value_kept" }); continue; }
    if (current && current.source === source && JSON.stringify(current.value) === JSON.stringify(change.value)
      && JSON.stringify(current.evidence ?? null) === JSON.stringify(proof ?? null)) { skipped.push({ key: change.key, reason: "unchanged" }); continue; }
    next[change.key] = { value: change.value, source, ...(proof ? { evidence: proof } : {}), seq };
    applied.push(change.key);
  }
  if (Object.keys(next).length > BRAND_ONBOARDING_MAX_SHEET_FIELDS_V1) fail("onboarding_sheet_too_large", 422);
  return { sheet: next, applied, skipped };
}

/**
 * An event as it may be written: who may author each kind, and the least each kind must say for the page to draw it.
 * Anything else a payload carries is kept as it came; what it means is the screen's to say, not the log's.
 */
export function brandOnboardingEventInputV1(value: unknown): BrandOnboardingEventInputV1 {
  if (!isObject(value) || !isObject(value.payload)) fail("onboarding_event_invalid", 422);
  const { author, kind, payload } = value as { author: unknown; kind: unknown; payload: Record<string, unknown> };
  if (!(BRAND_ONBOARDING_AUTHORS_V1 as readonly unknown[]).includes(author) || !(BRAND_ONBOARDING_EVENT_KINDS_V1 as readonly unknown[]).includes(kind)
    || kind === "sheet" || bytes(payload) > MAX_PAYLOAD_BYTES) fail("onboarding_event_invalid", 422);
  const ok = kind === "message" ? author !== "system" && text(payload.text, 20_000)
    : kind === "form" ? author !== "person" && text(payload.form_id, 80) && LOCAL_ID.test(payload.form_id)
      && Array.isArray(payload.fields) && payload.fields.length >= 1 && payload.fields.length <= 80
      && payload.fields.every(field => typeof field === "string" && FIELD_KEY.test(field)) && new Set(payload.fields).size === payload.fields.length
    : kind === "form_sent" ? author === "person" && text(payload.form_id, 80) && LOCAL_ID.test(payload.form_id)
    : kind === "attachment" ? author !== "agent" && text(payload.attachment_id, 80) && LOCAL_ID.test(payload.attachment_id)
      && (BRAND_ONBOARDING_ATTACHMENT_STATES_V1 as readonly unknown[]).includes(payload.state)
      && (payload.transcript_id === undefined || (typeof payload.transcript_id === "string" && UUID.test(payload.transcript_id)))
    : author !== "person" && text(payload.step_id, 80) && LOCAL_ID.test(payload.step_id) && text(payload.tool, 80) && LOCAL_ID.test(payload.tool)
      && (BRAND_ONBOARDING_STEP_STATES_V1 as readonly unknown[]).includes(payload.state)
      && (payload.run_id === undefined || (typeof payload.run_id === "string" && UUID.test(payload.run_id)))
      && [payload.estimated_micro_usd, payload.cost_micro_usd].every(amount => amount === undefined || (Number.isSafeInteger(amount) && (amount as number) >= 0));
  if (!ok) fail("onboarding_event_invalid", 422);
  return { author: author as BrandOnboardingAuthorV1, kind: kind as BrandOnboardingEventInputV1["kind"], payload };
}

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

/** Only an active member of the team opens, reads or writes a conversation. Re-read from the database every time. */
async function authorizeTeam(client: Queryable, actor_user_id: string) {
  if (typeof actor_user_id !== "string" || !UUID.test(actor_user_id)) fail("onboarding_scope_invalid", 422);
  const actor = (await client.query(
    `SELECT 1 FROM users WHERE id=$1::uuid AND status='active' AND user_type='noisia_internal'
       AND primary_role IN (${NOISIA_TEAM_ROLES_SQL_V1})`, [actor_user_id])).rows[0];
  if (!actor) fail("onboarding_forbidden", 403);
}

const COLUMNS = `id::text, opened_by_user_id::text, brand_id::text, engagement_id::text, locale, status, sheet, form_drafts, last_seq,
  created_at, updated_at, closed_at`;
type Moment = Date | string;
type Row = Omit<BrandOnboardingConversationV1, "created_at" | "updated_at" | "closed_at"> & { created_at: Moment; updated_at: Moment; closed_at: Moment | null };
// Tying a conversation to its brand runs inside the transaction that creates the brand, where a moment comes as text.
const conversation = (row: Row): BrandOnboardingConversationV1 => ({ ...row, created_at: isoTimestampV1(row.created_at),
  updated_at: isoTimestampV1(row.updated_at), closed_at: row.closed_at === null ? null : isoTimestampV1(row.closed_at) });
type EventRow = Omit<BrandOnboardingEventV1, "created_at"> & { created_at: Moment };
// Preserve historical receipts in the append-only log, never in the conversation transport.
const event = (row: EventRow): BrandOnboardingEventV1 => {
  const payload = { ...row.payload };
  delete payload.estimated_micro_usd;
  delete payload.cost_micro_usd;
  return { ...row, payload, created_at: isoTimestampV1(row.created_at) };
};
const EVENT_COLUMNS = "seq, author, kind, payload, created_at";

/**
 * The conversation, if this person may read it: the team reads one that belongs to a brand; one that is not tied to a
 * brand yet is only its opener's. Anything else answers like a conversation that does not exist.
 */
async function loadForReader(client: Queryable, actor_user_id: string, conversation_id: string) {
  if (typeof conversation_id !== "string" || !UUID.test(conversation_id)) fail("onboarding_not_found", 404);
  const row = (await client.query<Row>(
    `SELECT ${COLUMNS} FROM brand_onboarding_conversations WHERE id=$1::uuid AND (brand_id IS NOT NULL OR opened_by_user_id=$2::uuid)`,
    [conversation_id, actor_user_id])).rows[0];
  if (!row) fail("onboarding_not_found", 404);
  return row;
}
/** The conversation, locked, for the one person who writes in it, while it is open. */
async function loadForWriter(client: Queryable, actor_user_id: string, conversation_id: string) {
  if (typeof conversation_id !== "string" || !UUID.test(conversation_id)) fail("onboarding_not_found", 404);
  const row = (await client.query<Row>(
    `SELECT ${COLUMNS} FROM brand_onboarding_conversations WHERE id=$1::uuid AND opened_by_user_id=$2::uuid FOR UPDATE`,
    [conversation_id, actor_user_id])).rows[0];
  if (!row) fail("onboarding_not_found", 404);
  if (row.status !== "open") fail("onboarding_closed");
  return row;
}

/** Opens a conversation. It has no brand yet and nothing in it. */
export async function openBrandOnboardingConversationV1(args: { database: Database; actor_user_id: string; locale: unknown }) {
  if (!(BRAND_ONBOARDING_LOCALES_V1 as readonly unknown[]).includes(args.locale)) fail("onboarding_locale_invalid", 422);
  return transaction(args.database, async client => {
    await authorizeTeam(client, args.actor_user_id);
    return conversation((await client.query<Row>(
      `INSERT INTO brand_onboarding_conversations (opened_by_user_id, locale) VALUES ($1::uuid,$2) RETURNING ${COLUMNS}`,
      [args.actor_user_id, args.locale])).rows[0]!);
  });
}

/**
 * The conversation and its events after `after_seq`, oldest first. A page that is open asks for what is new; a page
 * that was just opened asks from the start. `more` says there is more than one answer carries.
 */
export async function readBrandOnboardingConversationV1(args: { database: Database; actor_user_id: string; conversation_id: string; after_seq?: number }) {
  const after = args.after_seq ?? 0;
  if (!Number.isSafeInteger(after) || after < 0) fail("onboarding_scope_invalid", 422);
  return transaction(args.database, async client => {
    await authorizeTeam(client, args.actor_user_id);
    const row = await loadForReader(client, args.actor_user_id, args.conversation_id);
    const events = (await client.query<EventRow>(
      `SELECT ${EVENT_COLUMNS} FROM brand_onboarding_events WHERE conversation_id=$1::uuid AND seq>$2 ORDER BY seq LIMIT $3`,
      [row.id, after, BRAND_ONBOARDING_READ_PAGE_V1 + 1])).rows.map(event);
    return { conversation: conversation(row), events: events.slice(0, BRAND_ONBOARDING_READ_PAGE_V1), more: events.length > BRAND_ONBOARDING_READ_PAGE_V1 };
  });
}

/** The conversations this person left open, the one touched last first. What is shown of each is the brand's name so far. */
export async function listOpenBrandOnboardingConversationsV1(args: { database: Database; actor_user_id: string }) {
  return transaction(args.database, async client => {
    await authorizeTeam(client, args.actor_user_id);
    const rows = (await client.query<{ id: string; brand_id: string | null; name: unknown; first_name: unknown; created_at: Moment; updated_at: Moment }>(
      `SELECT c.id::text, c.brand_id::text, coalesce(nullif(trim(b.name),''),nullif(trim(c.sheet#>>'{name,value}'),''),
         nullif(trim(c.form_drafts#>>'{identity,name}'),'')) AS name, c.created_at, c.updated_at,
         (SELECT e.payload->>'text' FROM brand_onboarding_events e
          WHERE e.conversation_id=c.id AND e.author='person' AND e.actor_user_id=$1::uuid AND e.kind='message'
          ORDER BY e.seq LIMIT 1) AS first_name
       FROM brand_onboarding_conversations c LEFT JOIN brands b ON b.id=c.brand_id
       WHERE c.opened_by_user_id=$1::uuid AND c.status='open' ORDER BY c.updated_at DESC, c.id LIMIT 20`, [args.actor_user_id])).rows;
    return rows.map(row => ({ id: row.id, brand_id: row.brand_id, name: typeof row.name === "string" && row.name.trim() ? row.name.trim().slice(0, 160)
      : typeof row.first_name === "string" && PUBLIC_BRAND_NAME.test(row.first_name.trim()) ? row.first_name.trim() : null,
      created_at: isoTimestampV1(row.created_at), updated_at: isoTimestampV1(row.updated_at) }));
  });
}

/**
 * Writes what happened in one request: its events, in order, and the changes of the sheet they bring.
 *
 * - The same request sent twice (same `idempotency_key`) is written once: the second answer says `replayed` and
 *   carries the conversation as it is now.
 * - A form already sent is not sent again: `form_already_sent` carries the conversation as it is now, and nothing is
 *   written. What a person changes after sending a form is a change of the sheet.
 * - A change of the sheet is recorded as an event of its own, which says what was applied and what was kept because a
 *   person had written it.
 * - Sending a form clears what was being typed into it.
 */
export async function appendBrandOnboardingEventsV1(args: {
  database: Database; actor_user_id: string; conversation_id: string; idempotency_key?: string;
  expected_seq?: number; events: readonly unknown[]; sheet?: { source: BrandOnboardingSheetSourceV1; changes: readonly BrandOnboardingSheetChangeV1[] };
}) {
  if (args.idempotency_key !== undefined && !text(args.idempotency_key, 200, 8)) fail("onboarding_idempotency_key_invalid", 422);
  if (!Array.isArray(args.events) || args.events.length > BRAND_ONBOARDING_MAX_EVENTS_PER_WRITE_V1 || (!args.events.length && !args.sheet?.changes.length)) fail("onboarding_event_invalid", 422);
  const inputs = args.events.map(brandOnboardingEventInputV1);
  const sent = inputs.filter(input => input.kind === "form_sent").map(input => input.payload.form_id as string);
  if (new Set(sent).size !== sent.length) fail("onboarding_event_invalid", 422);
  return transaction(args.database, async client => {
    await authorizeTeam(client, args.actor_user_id);
    const row = await loadForWriter(client, args.actor_user_id, args.conversation_id);
    const unchanged = (state: "replayed" | "form_already_sent") => ({ conversation: conversation(row), events: [] as BrandOnboardingEventV1[],
      replayed: state === "replayed", form_already_sent: state === "form_already_sent", sheet: { applied: [] as string[], skipped: [] as Array<{ key: string; reason: string }> } });
    if (args.idempotency_key && (await client.query("SELECT 1 FROM brand_onboarding_events WHERE conversation_id=$1::uuid AND idempotency_key=$2",
      [row.id, args.idempotency_key])).rows[0]) return unchanged("replayed");
    if (sent.length && (await client.query("SELECT 1 FROM brand_onboarding_events WHERE conversation_id=$1::uuid AND kind='form_sent' AND payload->>'form_id'=ANY($2::text[]) LIMIT 1",
      [row.id, sent])).rows[0]) return unchanged("form_already_sent");

    if (args.expected_seq !== undefined && row.last_seq !== args.expected_seq) fail("onboarding_changed", 409);
    let seq = row.last_seq;
    const written: BrandOnboardingEventV1[] = [];
    const write = async (input: { author: BrandOnboardingAuthorV1; kind: BrandOnboardingEventKindV1; payload: Record<string, unknown> }) => {
      seq += 1;
      written.push(event((await client.query<EventRow>(
        `INSERT INTO brand_onboarding_events (conversation_id, seq, author, kind, payload, actor_user_id, idempotency_key)
         VALUES ($1::uuid,$2,$3,$4,$5::jsonb,$6::uuid,$7) RETURNING ${EVENT_COLUMNS}`,
        [row.id, seq, input.author, input.kind, JSON.stringify(input.payload), input.author === "person" ? args.actor_user_id : null,
          written.length === 0 ? args.idempotency_key ?? null : null])).rows[0]!));
    };
    for (const input of inputs) await write(input);

    let sheet = row.sheet, outcome = { applied: [] as string[], skipped: [] as Array<{ key: string; reason: string }> };
    if (args.sheet?.changes.length) {
      const result = applyBrandOnboardingSheetChangesV1(row.sheet, args.sheet.source, args.sheet.changes, seq + 1);
      sheet = result.sheet; outcome = { applied: result.applied, skipped: result.skipped };
      // A person's change is written by the person; a proposal is written by whoever spoke last in this request, or the system.
      await write({ author: args.sheet.source === "person" ? "person" : inputs.at(-1)?.author === "agent" ? "agent" : "system", kind: "sheet",
        payload: { source: args.sheet.source, applied: result.applied, skipped: result.skipped } });
    }
    const drafts = { ...row.form_drafts };
    for (const form_id of sent) delete drafts[form_id];
    const updated = (await client.query<Row>(
      `UPDATE brand_onboarding_conversations SET sheet=$2::jsonb, form_drafts=$3::jsonb, updated_at=clock_timestamp() WHERE id=$1::uuid RETURNING ${COLUMNS}`,
      [row.id, JSON.stringify(sheet), JSON.stringify(drafts)])).rows[0]!;
    return { conversation: conversation(updated), events: written, replayed: false, form_already_sent: false, sheet: outcome };
  });
}

/**
 * Keeps what a person has typed into a form that was not sent yet, so that closing the page loses nothing. `null`
 * forgets it. It is not an event: nothing happened yet.
 */
export async function saveBrandOnboardingFormDraftV1(args: { database: Database; actor_user_id: string; conversation_id: string; form_id: string; values: Record<string, unknown> | null }) {
  if (typeof args.form_id !== "string" || !LOCAL_ID.test(args.form_id) || (args.values !== null && (!isObject(args.values) || bytes(args.values) > MAX_FORM_DRAFT_BYTES))) fail("onboarding_form_draft_invalid", 422);
  return transaction(args.database, async client => {
    await authorizeTeam(client, args.actor_user_id);
    const row = await loadForWriter(client, args.actor_user_id, args.conversation_id);
    const drafts = { ...row.form_drafts };
    if (args.values === null) delete drafts[args.form_id]; else drafts[args.form_id] = args.values;
    if (Object.keys(drafts).length > 40) fail("onboarding_form_draft_invalid", 422);
    return conversation((await client.query<Row>(
      `UPDATE brand_onboarding_conversations SET form_drafts=$2::jsonb, updated_at=clock_timestamp() WHERE id=$1::uuid RETURNING ${COLUMNS}`,
      [row.id, JSON.stringify(drafts)])).rows[0]!);
  });
}

/**
 * Ties a conversation to the brand that was created in it, inside the transaction that creates the brand. Only the
 * person who opened it ties it, once, while it is open. The engagement, when there is one, is that brand's.
 */
export async function linkBrandOnboardingConversationWithClientV1(client: Queryable, args: { actor_user_id: string; conversation_id: string; brand_id: string; engagement_id?: string | null }) {
  if (![args.actor_user_id, args.conversation_id, args.brand_id].every(id => typeof id === "string" && UUID.test(id))
    || (args.engagement_id != null && !UUID.test(args.engagement_id))) fail("onboarding_scope_invalid", 422);
  // The trigger links chat usage. A research receipt has its own operation key in
  // this conversation's tool journal. Only a successful link can claim it.
  const row = (await client.query<Row>(
    `WITH linked AS (
       UPDATE brand_onboarding_conversations SET brand_id=$2::uuid, engagement_id=$3::uuid, linked_at=clock_timestamp(), updated_at=clock_timestamp()
       WHERE id=$1::uuid AND opened_by_user_id=$4::uuid AND brand_id IS NULL AND status='open' RETURNING ${COLUMNS}
     ), attributed AS (
       UPDATE noisia_usage_events e SET organization_id=b.organization_id, brand_id=b.id
       FROM linked c JOIN brands b ON b.id=c.brand_id::uuid
       JOIN onboarding_agent_sessions s ON s.conversation_id=c.id::uuid
       CROSS JOIN LATERAL jsonb_object_keys(CASE WHEN jsonb_typeof(s.journal#>'{tools,calls}')='object'
         THEN s.journal#>'{tools,calls}' ELSE '{}'::jsonb END) AS operation(key)
       JOIN brand_intake_agent_runs r ON r.actor_user_id=c.opened_by_user_id::uuid AND r.kind='brand_research'
         AND r.idempotency_key=operation.key AND r.brand_id IS NULL
       WHERE e.actor_id=r.actor_user_id AND e.feature='alta' AND e.brand_id IS NULL AND e.workspace_id IS NULL
         AND e.session_digest=sha256(convert_to('brand_intake_agent_runs:'||r.id::text,'UTF8'))
     ) SELECT * FROM linked`,
    [args.conversation_id, args.brand_id, args.engagement_id ?? null, args.actor_user_id])).rows[0];
  if (!row) fail("onboarding_not_found", 404);
  return conversation(row);
}

/**
 * Closes a conversation. `completed` is one that ended with its brand; `discarded` is one the person left. Discarding
 * removes nothing: a brand already created stays, and the conversation is kept as it was.
 */
export async function closeBrandOnboardingConversationV1(args: { database: Database; actor_user_id: string; conversation_id: string; outcome: "completed" | "discarded" }) {
  if (args.outcome !== "completed" && args.outcome !== "discarded") fail("onboarding_scope_invalid", 422);
  return transaction(args.database, async client => {
    await authorizeTeam(client, args.actor_user_id);
    const row = await loadForWriter(client, args.actor_user_id, args.conversation_id);
    if (args.outcome === "completed" && !row.brand_id) fail("onboarding_brand_missing");
    const closed = (await client.query<Row>(
      `UPDATE brand_onboarding_conversations SET status=$2, form_drafts='{}'::jsonb, closed_at=clock_timestamp(), updated_at=clock_timestamp()
       WHERE id=$1::uuid AND status='open' RETURNING ${COLUMNS}`, [row.id, args.outcome])).rows[0];
    if (!closed) fail("onboarding_closed");
    return conversation(closed);
  });
}

/** Only the active author can follow a conflict in their open conversation.
 * An absent organization and a slug outside it both return null. */
export async function existingOnboardingBrandSlugV1(database: Queryable, args: {
  actor_user_id: string; conversation_id: string; organization_id: string | null; organization_slug: string | null; slug: string;
}): Promise<string | null> {
  if (!UUID.test(args.actor_user_id) || !UUID.test(args.conversation_id)
      || (args.organization_id !== null && !UUID.test(args.organization_id))
      || (!args.organization_id && !args.organization_slug)) fail("onboarding_scope_invalid", 422);
  const row = (await database.query<{ slug: string | null }>(
    `SELECT b.slug
       FROM brand_onboarding_conversations c
       JOIN users u ON u.id=c.opened_by_user_id AND u.status='active' AND u.user_type='noisia_internal'
         AND u.primary_role IN (${NOISIA_TEAM_ROLES_SQL_V1})
       LEFT JOIN organizations o ON o.id=$3::uuid OR ($3::uuid IS NULL AND o.slug=$4)
       LEFT JOIN brands b ON b.organization_id=o.id AND b.slug=$5
      WHERE c.opened_by_user_id=$1::uuid AND c.id=$2::uuid AND c.status='open'`,
    [args.actor_user_id, args.conversation_id, args.organization_id, args.organization_slug, args.slug])).rows[0];
  if (!row) fail("onboarding_not_found", 404);
  return row.slug;
}
