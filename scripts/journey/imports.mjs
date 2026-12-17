import assert from "node:assert/strict";

export async function imports() {
  assert.equal(new URL(process.env.REDIS_URL).hostname, "127.0.0.1");
  process.env.NOISIA_QUERY_ENGINE_QUEUE_NAME = "journey-imports";
  const q = await import("../../services/workers/src/queues/query-engine.ts");
  const { startSignalWorkspaceImportOutboxDrainer } = await import(
    "../../services/workers/src/workers/signal-workspace-import-outbox.ts"
  );
  const { pool, numericPool } = await import("../../services/workers/src/db/client.ts");
  const worker = q.startQueryEngineWorker(),
    beat = q.startQueryEngineHeartbeat();
  const failures = [];
  worker.on("failed", (_, error) => failures.push(error.name));
  worker.on("error", (error) => failures.push(error.name));
  await worker.waitUntilReady();
  const outbox = startSignalWorkspaceImportOutboxDrainer();
  return async () => {
    clearInterval(beat);
    await outbox.close();
    await worker.close();
    await q.closeQueryEngineProducer();
    await q.redisConnection.quit();
    await Promise.all([pool.end(), numericPool.end()]);
    assert.deepEqual(failures, []);
  };
}
