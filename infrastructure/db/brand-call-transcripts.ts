import type { Pool, PoolClient } from "pg";

import { isoTimestampV1, NOISIA_TEAM_ROLES_SQL_V1 } from "./brand-common";
import { BRAND_INTAKE_AGENT_STALE_SECONDS_V1 } from "./brand-intake-agent-runs";

/**
 * The record of a call transcript (migration 0302).
 *
 * The file and its extracted text live in private storage; this is their row.
 * A transcript is uploaded while a brand is being created, so it starts
 * without one: until it is tied to a brand, only the person who uploaded it
 * can read it. Nothing here expires and no row is ever removed.
 */

type Database = Pick<Pool, "connect">;
type Queryable = Pick<PoolClient, "query">;

export const BRAND_CALL_TRANSCRIPT_MAX_BYTES_V1 = 20 * 1024 * 1024;

export type BrandCallTranscriptV1 = {
  brand_id: string | null;
  created_at: string;
  file_name: string;
  id: string;
  page_count: number | null;
  sha256: string;
  size_bytes: number;
  status: "uploaded" | "text_ready" | "no_text" | "deleted";
  storage_key: string;
  text_chars: number | null;
  text_storage_key: string | null;
  uploaded_by_user_id: string;
};

export class BrandCallTranscriptError extends Error {
  constructor(readonly code: string, readonly status = 409) {
    super(code);
    this.name = "BrandCallTranscriptError";
  }
}
function fail(code: string, status = 409): never { throw new BrandCallTranscriptError(code, status); }

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu;
const DIGEST = /^sha256:[0-9a-f]{64}$/u;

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

/** Only an active member of the team uploads or reads a transcript. Re-read from the database every time. */
async function authorizeTeam(client: Queryable, actor_user_id: string) {
  if (!UUID.test(actor_user_id)) fail("transcript_scope_invalid", 422);
  const actor = (await client.query(
    `SELECT 1 FROM users WHERE id=$1::uuid AND status='active' AND user_type='noisia_internal'
       AND primary_role IN (${NOISIA_TEAM_ROLES_SQL_V1})`, [actor_user_id])).rows[0];
  if (!actor) fail("transcript_forbidden", 403);
}

const COLUMNS = `id::text, uploaded_by_user_id::text, brand_id::text, file_name, storage_key, text_storage_key, sha256,
  size_bytes::float8 AS size_bytes, page_count, text_chars, status, created_at`;
type Row = Omit<BrandCallTranscriptV1, "created_at"> & { created_at: Date | string };
// Tying a transcript to its brand runs inside the transaction that creates the brand, where a moment comes as text.
const transcript = (row: Row): BrandCallTranscriptV1 => ({ ...row, created_at: isoTimestampV1(row.created_at) });

/** A file name as it is shown: no path, no control characters, at most 200 characters. */
export function brandCallTranscriptFileNameV1(value: unknown) {
  const name = typeof value === "string" ? value.replace(/[\u0000-\u001F\u007F]/gu, "").split(/[\\/]/u).at(-1)!.trim().slice(0, 200) : "";
  return name || "transcript.pdf";
}

/** Whether this person may upload at all. Asked before a file is put in storage, so a refusal leaves nothing behind. */
export async function authorizeBrandCallTranscriptUploadV1(args: { database: Database; actor_user_id: string }) {
  await transaction(args.database, client => authorizeTeam(client, args.actor_user_id));
}

/** Records a file that is already in private storage. The key is the caller's; it is never built from the file name. */
export async function registerBrandCallTranscriptV1(args: {
  database: Database; actor_user_id: string; id: string; file_name: unknown; storage_key: string; sha256: string; size_bytes: number;
}) {
  if (!UUID.test(args.id) || !DIGEST.test(args.sha256) || typeof args.storage_key !== "string" || !args.storage_key || args.storage_key.length > 500
    || !Number.isInteger(args.size_bytes) || args.size_bytes < 1 || args.size_bytes > BRAND_CALL_TRANSCRIPT_MAX_BYTES_V1) fail("transcript_invalid", 422);
  return transaction(args.database, async client => {
    await authorizeTeam(client, args.actor_user_id);
    const row = (await client.query<Row>(
      `INSERT INTO brand_call_transcripts (id, uploaded_by_user_id, file_name, storage_key, sha256, size_bytes)
       VALUES ($1::uuid,$2::uuid,$3,$4,$5,$6) RETURNING ${COLUMNS}`,
      [args.id, args.actor_user_id, brandCallTranscriptFileNameV1(args.file_name), args.storage_key, args.sha256, args.size_bytes])).rows[0]!;
    return transcript(row);
  });
}

/**
 * The transcript, if this person may read it: the team reads one that belongs
 * to a brand; one that is not tied to a brand yet is only its uploader's.
 * Anything else answers like a transcript that does not exist.
 */
async function loadForActor(client: Queryable, actor_user_id: string, transcript_id: string, lock = false) {
  if (!UUID.test(transcript_id)) fail("transcript_not_found", 404);
  const row = (await client.query<Row>(
    `SELECT ${COLUMNS} FROM brand_call_transcripts WHERE id=$1::uuid AND (brand_id IS NOT NULL OR uploaded_by_user_id=$2::uuid)${lock ? " FOR UPDATE" : ""}`,
    [transcript_id, actor_user_id])).rows[0];
  if (!row || row.status === "deleted") fail("transcript_not_found", 404);
  return row;
}

export async function loadBrandCallTranscriptV1(args: { database: Database; actor_user_id: string; transcript_id: string }) {
  return transaction(args.database, async client => {
    await authorizeTeam(client, args.actor_user_id);
    return transcript(await loadForActor(client, args.actor_user_id, args.transcript_id));
  });
}

/**
 * Records what reading the file gave: its text, stored beside it, or the fact
 * that it has none (a scan). It is recorded once.
 */
export async function recordBrandCallTranscriptTextV1(args: {
  database: Database; actor_user_id: string; transcript_id: string; page_count: number | null;
  text: { chars: number; storage_key: string } | null;
}) {
  if (args.page_count !== null && (!Number.isInteger(args.page_count) || args.page_count < 1)) fail("transcript_invalid", 422);
  if (args.text && (!Number.isInteger(args.text.chars) || args.text.chars < 1 || !args.text.storage_key || args.text.storage_key.length > 500)) fail("transcript_invalid", 422);
  return transaction(args.database, async client => {
    await authorizeTeam(client, args.actor_user_id);
    const row = await loadForActor(client, args.actor_user_id, args.transcript_id, true);
    if (row.status !== "uploaded") fail("transcript_text_already_recorded");
    const updated = (await client.query<Row>(
      `UPDATE brand_call_transcripts SET status=$2, text_storage_key=$3, text_chars=$4, page_count=$5 WHERE id=$1::uuid RETURNING ${COLUMNS}`,
      [row.id, args.text ? "text_ready" : "no_text", args.text?.storage_key ?? null, args.text?.chars ?? null, args.page_count])).rows[0]!;
    return transcript(updated);
  });
}

/**
 * Ties a transcript to the brand that was created from it, inside the
 * transaction that creates the brand. Only its uploader ties it, and only
 * once, and never while a paid reading of it is still open.
 */
export async function linkBrandCallTranscriptWithClientV1(client: Queryable, args: { actor_user_id: string; brand_id: string; transcript_id: string }) {
  if (!UUID.test(args.brand_id) || !UUID.test(args.transcript_id) || !UUID.test(args.actor_user_id)) fail("transcript_scope_invalid", 422);
  // The lock a reading takes when it is reserved: a reading cannot start while the call changes hands.
  await client.query("SELECT pg_advisory_xact_lock(hashtextextended('brand-intake-agent-transcript:'||$1,0))", [args.transcript_id]);
  // A reading still open names no brand. Once the call belongs to one, the receipts' guard would refuse to settle
  // it, and a paid answer would be lost. One nobody came back for is closed at its cap first; one still within
  // its time is waited for: the call is not tied until it ends.
  await client.query(
    `UPDATE brand_intake_agent_runs SET status='outcome_unknown', error_code='abandoned', cost_micro_usd=cap_micro_usd, completed_at=clock_timestamp()
     WHERE transcript_id=$1::uuid AND status='reserved' AND created_at < clock_timestamp() - make_interval(secs => $2::int)`,
    [args.transcript_id, BRAND_INTAKE_AGENT_STALE_SECONDS_V1]);
  const reading = (await client.query("SELECT 1 FROM brand_intake_agent_runs WHERE transcript_id=$1::uuid AND status='reserved' LIMIT 1", [args.transcript_id])).rows[0];
  if (reading) fail("transcript_reading_in_progress");
  const row = (await client.query<Row>(
    `UPDATE brand_call_transcripts SET brand_id=$2::uuid, linked_at=clock_timestamp()
     WHERE id=$1::uuid AND uploaded_by_user_id=$3::uuid AND brand_id IS NULL AND status <> 'deleted' RETURNING ${COLUMNS}`,
    [args.transcript_id, args.brand_id, args.actor_user_id])).rows[0];
  if (!row) fail("transcript_not_found", 404);
  return transcript(row);
}
