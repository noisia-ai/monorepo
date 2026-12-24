type State = "ok" | "error" | "unknown";
type Probe = { database(): Promise<void>; heartbeat(): Promise<(string | null)[]> };

async function bounded<T>(probe: () => Promise<T>, timeout: number) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      Promise.resolve().then(probe),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("timeout")), timeout);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

export async function checkDependencies(probes: Probe, now = Date.now, timeout = 1800) {
  const [database, redis] = await Promise.allSettled([
    bounded(probes.database, timeout),
    bounded(probes.heartbeat, timeout),
  ]);
  let worker: State = "unknown";
  if (redis.status === "fulfilled") {
    // Signal requires both Data OS consumers and both recovery loops.
    const time = now();
    worker = redis.value.length === 6 && redis.value.every(value => {
      const age = time - Number(value);
      return value !== null && /^\d{13}$/.test(value) && age >= 0 && age < 45000;
    }) ? "ok" : "error";
  }
  return {
    database: database.status === "fulfilled" ? "ok" : "error",
    redis: redis.status === "fulfilled" ? "ok" : "error",
    worker,
  } as const;
}

async function database() {
  const { pool } = await import("@/lib/db");
  const { probeDatabase } = await import("@noisia/db/studio-health");
  await probeDatabase(pool);
}

export async function heartbeatKeys() {
  const [{ queryWorkerHeartbeatKey }, { resolveDataOsQueueName, resolveSemanticResolutionQueueName },
    { resolveTbAnalysisQueueName }] = await Promise.all([
    import("@/lib/queue/query-engine"), import("@/lib/queue/data-os"), import("@noisia/query-engine"),
  ]);
  const data = resolveDataOsQueueName();
  const semantic = resolveSemanticResolutionQueueName();
  return [
    queryWorkerHeartbeatKey(),
    `noisia:worker-alive:${data}`,
    `noisia:worker-alive:${semantic}`,
    `noisia:worker-alive:${resolveTbAnalysisQueueName()}`,
    `noisia:drainer-alive:${data}:semantic-context-proposal-outbox`,
    `noisia:drainer-alive:${semantic}:child-outbox`,
  ];
}

async function heartbeat() {
  const url = process.env.REDIS_URL;
  if (!url) throw new Error("redis");
  const [{ default: Redis }, keys] = await Promise.all([import("ioredis"), heartbeatKeys()]);
  const redis = new Redis(url, {
    lazyConnect: true,
    connectTimeout: 900,
    commandTimeout: 700,
    maxRetriesPerRequest: 0,
    retryStrategy: () => null,
    enableOfflineQueue: false,
  });
  redis.on("error", () => {
    /* surfaced only as a dependency status */
  });
  try {
    await redis.connect();
    return await redis.mget(...keys);
  } finally {
    redis.disconnect();
  }
}

// Coalesce public probes, including during outages. A timed-out PG operation
// stays shared until the pool releases the socket.
let inFlight: Promise<void> | undefined;
let snapshot: ReturnType<typeof checkDependencies> | undefined;
let expires = 0;
export const healthProbes = {
  database: () =>
    (inFlight ??= database().finally(() => {
      inFlight = undefined;
    })),
  heartbeat,
};
export function readHealth() {
  if (!snapshot || Date.now() >= expires) {
    expires = Date.now() + 2500;
    snapshot = checkDependencies(healthProbes);
  }
  return snapshot;
}
