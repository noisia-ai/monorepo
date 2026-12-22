import { pruneAgentSessionEvents } from "@noisia/db/agent-platform";

export function startAgentEventRetention(db: Parameters<typeof pruneAgentSessionEvents>[0]) {
  let running: Promise<void> | undefined;
  async function drain() {
    for (let batch = 0; batch < 20; batch++) {
      // Each call commits one batch before taking locks for the next.
      if ((await pruneAgentSessionEvents(db)) < 500) break;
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
