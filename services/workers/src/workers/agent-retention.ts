import { pruneAgentSessionEvents } from "@noisia/db/agent-platform";

export function startAgentEventRetention(db: Parameters<typeof pruneAgentSessionEvents>[0]) {
  let running: Promise<void> | undefined;
  function tick() {
    if (running) return;
    running = pruneAgentSessionEvents(db)
      .then(() => {})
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
