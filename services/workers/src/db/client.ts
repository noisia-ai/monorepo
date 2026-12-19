import pg from "pg";

declare global {
  var noisiaWorkerPgPool: pg.Pool | undefined;
  var noisiaWorkerNumericPgPool: pg.Pool | undefined;
  var noisiaWorkerObservedPgPools: WeakSet<pg.Pool> | undefined;
}

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL is required.");
}

const SSL_DISABLED_VALUES = new Set(["0", "false", "no", "off", "disable", "disabled"]);

function databaseSslConfig() {
  const value = process.env.DATABASE_SSL?.trim().toLowerCase();
  return value && SSL_DISABLED_VALUES.has(value) ? false : { rejectUnauthorized: false };
}

// TODO mejora-futura: extraer este cliente a paquete compartido con tracing,
// retry y healthcheck para Studio + workers.
//
// Heavy analysis steps (T&B step 3 hierarchy, RAG corpus_sql, step 6 synthesis)
// aggregate over large corpora and can exceed Supabase's default 2min
// statement_timeout. The worker connects via the DIRECT connection
// (db.<ref>.supabase.co, see services/workers/.env which env/load applies last),
// where node-postgres' `statement_timeout` option is honored reliably for every
// pool.query(). NOTE: this option is silently dropped by the Supabase POOLER
// (pooler.supabase.com). Where the worker goes through the pooler in session
// mode, as in the test environment, every statement ran under the pooler's own
// two minutes, and a read of a large brand that takes half a minute had little
// room left. So each new session is also told the limit itself, as its first
// statement: a session of the pooler keeps it, and on the direct host it says
// again what the option already said.
const WORKER_STATEMENT_TIMEOUT_MS = 600_000;
/**
 * Sessions of the shared lane. Two starved a long job: it held one for a slow read while a pass, a heartbeat and a
 * drainer waited for the other, and the wait ended a run that had nothing wrong. Twelve by default; the environment may
 * set another number (`NOISIA_WORKER_DB_POOL_MAX`, 2 to 16) where the pooler allows more or fewer. Anything else is twelve.
 */
export function workerPoolMaxV1(value: string | undefined = process.env.NOISIA_WORKER_DB_POOL_MAX): number {
  const asked = value === undefined || !/^\d{1,2}$/u.test(value.trim()) ? Number.NaN : Number(value.trim());
  return Number.isSafeInteger(asked) && asked >= 2 && asked <= 16 ? asked : 12;
}
function createWorkerPool(max: number, lane: "control" | "numeric") {
  return new pg.Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: databaseSslConfig(), max,
    connectionTimeoutMillis: 10_000,
    idleTimeoutMillis: 10_000,
    statement_timeout: WORKER_STATEMENT_TIMEOUT_MS,
    // The pool waits for this before it hands the new session to whoever asked for it. If the session refuses, it is
    // used with the limit it came with and the log says so: no job fails for it.
    onConnect: async (client: Pick<pg.PoolClient, "query">) => {
      try { await client.query(`SET statement_timeout=${WORKER_STATEMENT_TIMEOUT_MS}`); } catch { console.warn(`[worker-db:${lane}] statement_timeout_not_set`); }
    },
  } as pg.PoolConfig);
}

function observeWorkerPool(database: pg.Pool, lane: "control" | "numeric") {
  const observed = globalThis.noisiaWorkerObservedPgPools ??= new WeakSet<pg.Pool>();
  if (observed.has(database)) return;
  // pg removes broken idle clients itself. Handle its EventEmitter error so a
  // transient socket failure does not terminate unrelated durable jobs. Query
  // and transaction failures still reject to their callers; no retry is added.
  database.on("error", () => console.warn(`[worker-db:${lane}] idle_connection_error`));
  observed.add(database);
}

// A long numeric transaction keeps its own session, apart from the shared lane
// of the jobs, their heartbeats and the drainers.
export const pool = globalThis.noisiaWorkerPgPool ??= createWorkerPool(workerPoolMaxV1(), "control");
export const numericPool = globalThis.noisiaWorkerNumericPgPool ??= createWorkerPool(1, "numeric");
observeWorkerPool(pool, "control");
observeWorkerPool(numericPool, "numeric");

export async function closeWorkerDatabasePoolsV1() {
  await Promise.all([...new Set([pool, numericPool])].map((database) => database.end()));
}
