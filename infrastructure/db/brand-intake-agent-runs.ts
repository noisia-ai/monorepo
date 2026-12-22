import type { Pool, PoolClient } from "pg";

import { isoTimestampV1, NOISIA_TEAM_ROLES_SQL_V1 } from "./brand-common";

/**
 * Receipts for the paid calls of the brand intake agent (migration 0302).
 *
 * The order is fixed: reserve, call the provider, settle, and only then use
 * the answer. A reservation fixes the most the call may cost before it is
 * made. Settling stores the answer with its usage and cost in one write.
 * Asking again with the same key returns the stored answer and pays nothing.
 */

type Database = Pick<Pool, "connect">;
type Queryable = Pick<PoolClient, "query">;

export const BRAND_INTAKE_AGENT_KINDS_V1 = ["brief_to_brand_os", "transcript_to_intake", "brand_research"] as const;
export type BrandIntakeAgentKindV1 = (typeof BRAND_INTAKE_AGENT_KINDS_V1)[number];

/** Default for legacy intake. Managed sessions pin their own priced Sonnet version. */
export const BRAND_INTAKE_AGENT_MODEL_V1 = "claude-sonnet-4-6";

/**
 * List prices in millionths of a dollar. One token of input costs 3 and one
 * of output 15 (USD 3 and USD 15 per million tokens, Claude Sonnet 4.6,
 * checked 2026-11-29). Writing to the prompt cache costs a quarter more than
 * input and reading from it a tenth; the agent does not cache, but a response
 * that reports cache tokens is still priced.
 */
export const BRAND_INTAKE_AGENT_PRICES_V1 = {
  "claude-sonnet-5-5": { input: 2, output: 10, cache_write: 2.5, cache_read: 0.1 },
  [BRAND_INTAKE_AGENT_MODEL_V1]: { input: 3, output: 15, cache_write: 3.75, cache_read: 0.3 }
} as const;

/** One web search costs a cent (USD 10 per thousand, checked 2026-12-05). A search that fails is not charged. */
export const BRAND_INTAKE_AGENT_WEB_SEARCH_MICRO_USD_V1 = 10_000;
/**
 * What a search brings back is read as input, and nobody can count it before
 * the call. Each search a call may make is allowed this many input tokens in
 * its cap.
 */
export const BRAND_INTAKE_AGENT_WEB_SEARCH_INPUT_TOKENS_V1 = 15_000;
/** The most searches one call may be allowed. */
export const BRAND_INTAKE_AGENT_MAX_WEB_SEARCHES_V1 = 2;
/** No call may be allowed more than this, whatever is asked: USD 0.50. The table enforces it too. */
export const BRAND_INTAKE_AGENT_MAX_CAP_MICRO_USD_V1 = 500_000;
/** The most a brand's intake may cost in any 24 hours, counting what is reserved and what is unknown at its cap: USD 2. */
export const BRAND_INTAKE_AGENT_DAILY_LIMIT_MICRO_USD_V1 = 2_000_000;
/** Who may spend. The team reads the receipts; only these roles make a paid call, as with the rest of paid processing. */
export const BRAND_INTAKE_AGENT_SPENDER_ROLES_V1 = ["noisia_admin", "founder", "admin"] as const;
/** A reservation nobody settled after this long is treated as lost. */
export const BRAND_INTAKE_AGENT_STALE_SECONDS_V1 = 600;

export type BrandIntakeAgentUsageV1 = {
  cache_creation_input_tokens?: number;
  cache_read_input_tokens?: number;
  input_tokens: number;
  output_tokens: number;
  /** The web searches the provider says it made and charged. */
  web_search_requests?: number;
};

export type BrandIntakeAgentRunV1 = {
  brand_id: string | null;
  cap_micro_usd: number;
  completed_at: string | null;
  cost_micro_usd: number | null;
  created_at: string;
  engagement_id: string | null;
  error_code: string | null;
  estimated_input_tokens: number;
  /** The provider reported more than the cap allowed for. */
  exceeded_cap: boolean;
  id: string;
  input_tokens: number | null;
  kind: BrandIntakeAgentKindV1;
  max_output_tokens: number;
  model: string;
  output_tokens: number | null;
  result: Record<string, unknown> | null;
  /** `outcome_unknown`: the request went out and nobody knows how it ended. It counts at its cap. */
  status: "reserved" | "completed" | "failed" | "outcome_unknown";
  transcript_id: string | null;
  /** The web searches the call made. Empty for a call that could make none, or whose end is unknown. */
  web_searches: number | null;
};

export class BrandIntakeAgentError extends Error {
  constructor(readonly code: string, readonly status = 409) {
    super(code);
    this.name = "BrandIntakeAgentError";
  }
}
function fail(code: string, status = 409): never { throw new BrandIntakeAgentError(code, status); }

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu;
const DIGEST = /^sha256:[0-9a-f]{64}$/u;
const ERROR_CODE = /^[a-z][a-z0-9_]{0,63}$/u;
const whole = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 0;

function prices(model: string) {
  const price = (BRAND_INTAKE_AGENT_PRICES_V1 as Record<string, { input: number; output: number; cache_write: number; cache_read: number }>)[model];
  if (!Object.hasOwn(BRAND_INTAKE_AGENT_PRICES_V1, model) || !price) fail("agent_model_not_allowed", 422);
  return price;
}

/** What a call cost, from the usage the provider reported. Rounded up to the next millionth. */
export function brandIntakeAgentCostMicroUsdV1(model: string, usage: BrandIntakeAgentUsageV1) {
  const price = prices(model);
  const counts = [usage.input_tokens, usage.output_tokens, usage.cache_creation_input_tokens ?? 0, usage.cache_read_input_tokens ?? 0,
    usage.web_search_requests ?? 0];
  if (!counts.every(whole)) fail("agent_usage_invalid", 422);
  return Math.ceil(usage.input_tokens * price.input + usage.output_tokens * price.output
    + (usage.cache_creation_input_tokens ?? 0) * price.cache_write + (usage.cache_read_input_tokens ?? 0) * price.cache_read)
    + (usage.web_search_requests ?? 0) * BRAND_INTAKE_AGENT_WEB_SEARCH_MICRO_USD_V1;
}

/**
 * The most a call can cost: every counted input token plus every output token
 * it is allowed to write. A call that may search the web adds, for each search
 * it may make, the search itself and an allowance for what it brings back.
 * This is the number shown to the person before the call, and the cap the
 * receipt is reserved with.
 */
export function brandIntakeAgentCapMicroUsdV1(model: string, estimate: { input_tokens: number; max_output_tokens: number; max_web_searches?: number }) {
  const searches = estimate.max_web_searches ?? 0;
  if (!whole(estimate.input_tokens) || !whole(estimate.max_output_tokens) || estimate.max_output_tokens < 1) fail("agent_estimate_invalid", 422);
  if (!whole(searches) || searches > BRAND_INTAKE_AGENT_MAX_WEB_SEARCHES_V1) fail("agent_estimate_invalid", 422);
  return brandIntakeAgentCostMicroUsdV1(model, {
    input_tokens: estimate.input_tokens + searches * BRAND_INTAKE_AGENT_WEB_SEARCH_INPUT_TOKENS_V1,
    output_tokens: estimate.max_output_tokens, web_search_requests: searches
  });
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

/** Re-read from the database every time: the team reads the receipts, and only an administrator spends. */
async function authorizeTeam(client: Queryable, actor_user_id: string, need: "read" | "spend" = "read") {
  if (!UUID.test(actor_user_id)) fail("agent_scope_invalid", 422);
  const actor = (await client.query<{ primary_role: string }>(
    `SELECT primary_role FROM users WHERE id=$1::uuid AND status='active' AND user_type='noisia_internal'
       AND primary_role IN (${NOISIA_TEAM_ROLES_SQL_V1})`, [actor_user_id])).rows[0];
  if (!actor) fail("agent_forbidden", 403);
  if (need === "spend" && !(BRAND_INTAKE_AGENT_SPENDER_ROLES_V1 as readonly string[]).includes(actor.primary_role)) fail("agent_spend_forbidden", 403);
}

/**
 * A receipt is of a brand when it names it, or when it names a call that was
 * later tied to it: the reading of a call is paid before its brand exists, and
 * that spending belongs to the brand all the same: in its list of receipts and
 * in what it may still spend today.
 */
const OF_BRAND = `(brand_id=$1::uuid OR transcript_id IN (SELECT id FROM brand_call_transcripts WHERE brand_id=$1::uuid))`;

const COLUMNS = `id::text, kind, brand_id::text, engagement_id::text, transcript_id::text, model, estimated_input_tokens,
  max_output_tokens, cap_micro_usd::float8 AS cap_micro_usd, status, input_tokens, output_tokens, web_searches,
  cost_micro_usd::float8 AS cost_micro_usd, exceeded_cap, result, error_code, created_at, completed_at`;
type Row = Omit<BrandIntakeAgentRunV1, "created_at" | "completed_at"> & { created_at: Date | string; completed_at: Date | string | null };
const run = (row: Row): BrandIntakeAgentRunV1 => ({
  ...row, created_at: isoTimestampV1(row.created_at), completed_at: row.completed_at ? isoTimestampV1(row.completed_at) : null
});

export type BrandIntakeAgentReservationV1 =
  /** A new receipt: the caller may now make the call, and must settle it. */
  | { state: "reserved"; run: BrandIntakeAgentRunV1 }
  /** This exact request was already paid for: use the stored answer. */
  | { state: "replay"; run: BrandIntakeAgentRunV1 }
  /** The same request is being answered right now by another tab or a retry. */
  | { state: "in_progress"; run: BrandIntakeAgentRunV1 }
  /** The earlier attempt with this key failed, and it is known what it cost. Asking again needs a new key. */
  | { state: "failed"; run: BrandIntakeAgentRunV1 }
  /** The earlier attempt with this key went out and nobody knows how it ended. It was counted at its cap. */
  | { state: "unknown"; run: BrandIntakeAgentRunV1 };

/**
 * Reserves the receipt of a call before it is made. The cap is checked here:
 * a call whose worst case is above the limit is refused and nothing is spent.
 */
export async function reserveBrandIntakeAgentRunV1(args: {
  database: Database; actor_user_id: string; kind: BrandIntakeAgentKindV1; idempotency_key: string;
  brand_id?: string | null; engagement_id?: string | null; transcript_id?: string | null;
  request_digest: string; model: string; estimated_input_tokens: number; max_output_tokens: number;
  /** A lower limit for this call. It can never raise the limit of the table. */
  limit_micro_usd?: number; briefChat?:boolean;
  /** The web searches the call may make. They are part of its cap. */
  max_web_searches?: number;
}): Promise<BrandIntakeAgentReservationV1> {
  if (!(BRAND_INTAKE_AGENT_KINDS_V1 as readonly string[]).includes(args.kind)) fail("agent_kind_invalid", 422);
  if (typeof args.idempotency_key !== "string" || args.idempotency_key.length < 8 || args.idempotency_key.length > 200) fail("agent_idempotency_key_required", 400);
  if (!DIGEST.test(args.request_digest)) fail("agent_request_invalid", 422);
  for (const id of [args.brand_id, args.engagement_id, args.transcript_id]) if (id != null && !UUID.test(id)) fail("agent_scope_invalid", 422);
  if (args.engagement_id && !args.brand_id) fail("agent_scope_invalid", 422);
  const cap = brandIntakeAgentCapMicroUsdV1(args.model, {
    input_tokens: args.estimated_input_tokens, max_output_tokens: args.max_output_tokens, max_web_searches: args.max_web_searches
  });
  const limit = Math.min(BRAND_INTAKE_AGENT_MAX_CAP_MICRO_USD_V1, args.limit_micro_usd ?? BRAND_INTAKE_AGENT_MAX_CAP_MICRO_USD_V1);
  if (cap > limit) fail("agent_cost_above_limit", 422);

  return transaction(args.database, async client => {
    if(args.briefChat){
      if(args.kind!=="brand_research"||!args.brand_id||!args.engagement_id||args.transcript_id)fail("agent_scope_invalid",422);
      const {briefAccess}=await import("./brief-access");
      await briefAccess(client,{actor_user_id:args.actor_user_id,brand_id:args.brand_id,engagement_id:args.engagement_id});
      const row=await client.query(`SELECT id FROM brand_engagements WHERE id=$1 AND brand_id=$2 AND status<>'archived' FOR SHARE`,[args.engagement_id,args.brand_id]);
      if(!row.rowCount)fail("agent_forbidden",403);
    }else await authorizeTeam(client, args.actor_user_id, "spend");
    // One reservation at a time per brand (or per person, before the brand exists), so the checks below see each other.
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended('brand-intake-agent:'||$1,0))", [args.brand_id ?? args.actor_user_id]);

    const existing = (await client.query<Row & { request_digest: string; stale: boolean }>(
      `SELECT ${COLUMNS}, request_digest, created_at < clock_timestamp() - make_interval(secs => $4) AS stale
       FROM brand_intake_agent_runs WHERE actor_user_id=$1::uuid AND kind=$2 AND idempotency_key=$3 FOR UPDATE`,
      [args.actor_user_id, args.kind, args.idempotency_key, BRAND_INTAKE_AGENT_STALE_SECONDS_V1])).rows[0];
    if (existing) {
      const { request_digest, stale, ...row } = existing;
      // The same key for a different request is a mistake of the caller, never a replay.
      if (request_digest !== args.request_digest || (args.briefChat && (row.brand_id!==args.brand_id || row.engagement_id!==args.engagement_id))) fail("agent_idempotency_key_conflict");
      if (row.status === "completed") return { state: "replay", run: run(row) };
      if (row.status === "failed") return { state: "failed", run: run(row) };
      if (row.status === "outcome_unknown") return { state: "unknown", run: run(row) };
      if (!stale) return { state: "in_progress", run: run(row) };
      return { state: "unknown", run: await closeAsUnknown(client, row.id, "abandoned") };
    }

    if (args.engagement_id) {
      // Another tab or another click on the same engagement. If it is still within its time, wait for it;
      // if nobody came back for it, close it as unknown so it stops holding the engagement.
      const open = (await client.query<{ id: string; stale: boolean }>(
        `SELECT id::text, created_at < clock_timestamp() - make_interval(secs => $2) AS stale
         FROM brand_intake_agent_runs WHERE engagement_id=$1::uuid AND status='reserved' FOR UPDATE`,
        [args.engagement_id, BRAND_INTAKE_AGENT_STALE_SECONDS_V1])).rows[0];
      if (open && !open.stale) fail("agent_run_in_progress");
      if (open) await closeAsUnknown(client, open.id, "abandoned");
    }

    if (args.transcript_id) {
      // One reading of a call at a time, whoever asks and from however many tabs. A second one waits here for the
      // first to be written, then finds it and is refused instead of paying for the same call again.
      await client.query("SELECT pg_advisory_xact_lock(hashtextextended('brand-intake-agent-transcript:'||$1,0))", [args.transcript_id]);
      const open = (await client.query<{ id: string; stale: boolean }>(
        `SELECT id::text, created_at < clock_timestamp() - make_interval(secs => $2) AS stale
         FROM brand_intake_agent_runs WHERE transcript_id=$1::uuid AND status='reserved' FOR UPDATE`,
        [args.transcript_id, BRAND_INTAKE_AGENT_STALE_SECONDS_V1])).rows[0];
      if (open && !open.stale) fail("agent_run_in_progress");
      if (open) await closeAsUnknown(client, open.id, "abandoned");
    }

    // What was spent, reserved or left unknown in the last day, each at the most it can have cost.
    const spent = (await client.query<{ spent: number }>(
      `SELECT COALESCE(sum(CASE WHEN status='reserved' THEN cap_micro_usd ELSE COALESCE(cost_micro_usd, 0) END), 0)::float8 AS spent
       FROM brand_intake_agent_runs
       WHERE created_at > clock_timestamp() - interval '24 hours'
         AND CASE WHEN $1::uuid IS NULL THEN brand_id IS NULL AND actor_user_id=$2::uuid ELSE ${OF_BRAND} END`,
      [args.brand_id ?? null, args.actor_user_id])).rows[0]!.spent;
    if (spent + cap > BRAND_INTAKE_AGENT_DAILY_LIMIT_MICRO_USD_V1) fail("agent_daily_limit_reached", 429);

    const inserted = (await client.query<Row>(
      `INSERT INTO brand_intake_agent_runs
         (actor_user_id, kind, idempotency_key, brand_id, engagement_id, transcript_id, request_digest, model,
          estimated_input_tokens, max_output_tokens, cap_micro_usd)
       VALUES ($1::uuid,$2,$3,$4::uuid,$5::uuid,$6::uuid,$7,$8,$9,$10,$11) RETURNING ${COLUMNS}`,
      [args.actor_user_id, args.kind, args.idempotency_key, args.brand_id ?? null, args.engagement_id ?? null,
        args.transcript_id ?? null, args.request_digest, args.model, args.estimated_input_tokens, args.max_output_tokens, cap])).rows[0]!;
    return { state: "reserved", run: run(inserted) };
  });
}

// The original intake trigger classifies all web research as onboarding.
// Change attribution in the same settlement transaction, without creating a second receipt.
async function attributeBriefResearch(client:Queryable,row:Row){
  if(row.kind==="brand_research" && row.engagement_id && row.brand_id){
    await client.query(`UPDATE noisia_usage_events SET feature='brief' WHERE feature='alta'
      AND brand_id=$2 AND session_digest=sha256(convert_to('brand_intake_agent_runs:'||$1::text,'UTF8'))`,[row.id,row.brand_id]);
  }
}

/** Nobody can say what this call cost, so it costs its cap. */
async function closeAsUnknown(client: Queryable, run_id: string, error_code: string) {
  const row = (await client.query<Row>(
    `UPDATE brand_intake_agent_runs SET status='outcome_unknown', error_code=$2, cost_micro_usd=cap_micro_usd, completed_at=clock_timestamp()
     WHERE id=$1::uuid AND status='reserved' RETURNING ${COLUMNS}`, [run_id, error_code])).rows[0];
  if (!row) fail("agent_run_not_reserved");
  await attributeBriefResearch(client,row);
  return run(row);
}

/**
 * Settles a reserved receipt with the answer, its usage and its cost in one
 * write. Returns the stored run: the caller shows the answer from it, so what
 * is shown is always what was saved.
 */
export async function completeBrandIntakeAgentRunV1(args: {
  database: Database; actor_user_id: string; run_id: string; usage: BrandIntakeAgentUsageV1; result: Record<string, unknown>;
}) {
  if (!UUID.test(args.run_id) || !UUID.test(args.actor_user_id)) fail("agent_scope_invalid", 422);
  if (!args.result || typeof args.result !== "object" || Array.isArray(args.result)) fail("agent_result_invalid", 422);
  return transaction(args.database, async client => {
    const reserved = (await client.query<{ model: string; cap: number }>(
      "SELECT model, cap_micro_usd::float8 AS cap FROM brand_intake_agent_runs WHERE id=$1::uuid AND actor_user_id=$2::uuid AND status='reserved' FOR UPDATE",
      [args.run_id, args.actor_user_id])).rows[0];
    if (!reserved) fail("agent_run_not_reserved");
    const cost = brandIntakeAgentCostMicroUsdV1(reserved.model, args.usage);
    // What was spent is what the provider reported, even past the cap; going past it is written down.
    const row = (await client.query<Row>(
      `UPDATE brand_intake_agent_runs SET status='completed', input_tokens=$2, output_tokens=$3, cost_micro_usd=$4, exceeded_cap=$6,
         web_searches=$7, result=$5::jsonb, completed_at=clock_timestamp() WHERE id=$1::uuid RETURNING ${COLUMNS}`,
      [args.run_id, inputTokens(args.usage), args.usage.output_tokens, cost, JSON.stringify(args.result), cost > reserved.cap,
        args.usage.web_search_requests ?? null])).rows[0]!;
    await attributeBriefResearch(client,row);
    return run(row);
  });
}

/**
 * Closes a reserved receipt that did not produce a usable answer, saying what is known about its cost:
 * the usage the provider reported; `"none"` when the provider never took the request;
 * or `"unknown"` when the request went out and no readable answer came back, which counts at the cap.
 */
export async function failBrandIntakeAgentRunV1(args: {
  database: Database; actor_user_id: string; run_id: string; error_code: string; charged: BrandIntakeAgentUsageV1 | "none" | "unknown";
}) {
  if (!UUID.test(args.run_id) || !UUID.test(args.actor_user_id)) fail("agent_scope_invalid", 422);
  const error_code = ERROR_CODE.test(args.error_code) ? args.error_code : "agent_call_failed";
  return transaction(args.database, async client => {
    const reserved = (await client.query<{ model: string; cap: number }>(
      "SELECT model, cap_micro_usd::float8 AS cap FROM brand_intake_agent_runs WHERE id=$1::uuid AND actor_user_id=$2::uuid AND status='reserved' FOR UPDATE",
      [args.run_id, args.actor_user_id])).rows[0];
    if (!reserved) fail("agent_run_not_reserved");
    if (args.charged === "unknown") return closeAsUnknown(client, args.run_id, error_code);
    const usage = args.charged === "none" ? null : args.charged;
    const cost = usage ? brandIntakeAgentCostMicroUsdV1(reserved.model, usage) : null;
    const row = (await client.query<Row>(
      `UPDATE brand_intake_agent_runs SET status='failed', error_code=$2, input_tokens=$3, output_tokens=$4, cost_micro_usd=$5, exceeded_cap=$6,
         web_searches=$7, completed_at=clock_timestamp() WHERE id=$1::uuid RETURNING ${COLUMNS}`,
      [args.run_id, error_code, usage ? inputTokens(usage) : null, usage?.output_tokens ?? null, cost, cost !== null && cost > reserved.cap,
        usage?.web_search_requests ?? null])).rows[0]!;
    await attributeBriefResearch(client,row);
    return run(row);
  });
}

/** Input as the receipt shows it: everything that was read, cached or not. */
function inputTokens(usage: BrandIntakeAgentUsageV1) {
  return usage.input_tokens + (usage.cache_creation_input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0);
}

/** One receipt of a brand. A receipt of another brand answers like one that does not exist. */
export async function loadBrandIntakeAgentRunV1(args: { database: Database; actor_user_id: string; brand_id: string; run_id: string }) {
  if (!UUID.test(args.brand_id) || !UUID.test(args.run_id)) fail("agent_run_not_found", 404);
  return transaction(args.database, async client => {
    await authorizeTeam(client, args.actor_user_id);
    const row = (await client.query<Row>(
      `SELECT ${COLUMNS} FROM brand_intake_agent_runs WHERE id=$1::uuid AND brand_id=$2::uuid`, [args.run_id, args.brand_id])).rows[0];
    if (!row) fail("agent_run_not_found", 404);
    return run(row);
  });
}

/**
 * A receipt of the person asking, whatever it was for. A call made before the
 * brand exists (reading a transcript) has no brand to be read through, so it
 * is read through who made it. Someone else's answers like one that does not exist.
 */
export async function loadOwnBrandIntakeAgentRunV1(args: { database: Database; actor_user_id: string; run_id: string }) {
  if (!UUID.test(args.run_id)) fail("agent_run_not_found", 404);
  return transaction(args.database, async client => {
    await authorizeTeam(client, args.actor_user_id);
    const row = (await client.query<Row>(
      `SELECT ${COLUMNS} FROM brand_intake_agent_runs WHERE id=$1::uuid AND actor_user_id=$2::uuid`, [args.run_id, args.actor_user_id])).rows[0];
    if (!row) fail("agent_run_not_found", 404);
    return run(row);
  });
}

/**
 * The last reading of a call that the person asking paid for and that
 * answered, for one kind of brief. It is how a screen that was reloaded shows
 * again what was already paid, instead of asking for it to be paid twice.
 * Nothing when there is none; someone else's reading is never returned.
 */
export async function loadLatestOwnTranscriptReadingV1(args: { database: Database; actor_user_id: string; transcript_id: string; brief_kind: string }) {
  if (!UUID.test(args.transcript_id)) fail("agent_run_not_found", 404);
  return transaction(args.database, async client => {
    await authorizeTeam(client, args.actor_user_id);
    const row = (await client.query<Row>(
      `SELECT ${COLUMNS} FROM brand_intake_agent_runs
       WHERE transcript_id=$1::uuid AND actor_user_id=$2::uuid AND kind='transcript_to_intake' AND status='completed' AND result->>'kind'=$3
       ORDER BY completed_at DESC, id LIMIT 1`, [args.transcript_id, args.actor_user_id, args.brief_kind])).rows[0];
    return row ? run(row) : null;
  });
}

/** The receipts of a brand, newest first, and what they add up to. Only the team reads them. */
export async function listBrandIntakeAgentRunsV1(args: { database: Database; actor_user_id: string; brand_id: string; limit?: number }) {
  if (!UUID.test(args.brand_id)) fail("agent_scope_invalid", 422);
  return transaction(args.database, async client => {
    await authorizeTeam(client, args.actor_user_id);
    const rows = (await client.query<Row>(
      `SELECT ${COLUMNS} FROM brand_intake_agent_runs WHERE ${OF_BRAND} ORDER BY created_at DESC, id LIMIT $2`,
      [args.brand_id, Math.min(Math.max(args.limit ?? 50, 1), 200)])).rows;
    const total = (await client.query<{ spent: number }>(
      `SELECT COALESCE(sum(cost_micro_usd), 0)::float8 AS spent FROM brand_intake_agent_runs WHERE ${OF_BRAND}`, [args.brand_id])).rows[0]!;
    return { runs: rows.map(run), spent_micro_usd: total.spent };
  });
}
