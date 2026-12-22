import { pruneAgentSessionEvents } from "@noisia/db/agent-platform";

export function startAgentEventRetention(db: Parameters<typeof pruneAgentSessionEvents>[0]) {
  let running: Promise<void> | undefined;
  async function drain() {
    while ((await pruneAgentSessionEvents(db)) === 500) {
      // Each call commits one batch before taking locks for the next.
    }
  }
  function tick() {
    if (running) return;
    running = drain()
      .catch(() => console.warn("[agent-retention] cleanup failed, retrying next minute"))
      .finally(() => {
        running = undefined;
      });
  }
  const timer = setInterval(tick, 60_000);
  timer.unref();
  tick();
  return {
    async close() {
      clearInterval(timer);
      await running;
    },
  };
}
