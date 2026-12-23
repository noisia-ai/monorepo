export function startSourcePlanTimer(advance: () => Promise<void>, intervalMs = 30_000) {
  let running: Promise<void> | undefined;
  const tick = () => {
    if (running) return;
    running = advance()
      .catch(() => console.warn("[sources] tick unavailable"))
      .finally(() => {
        running = undefined;
      });
  };
  const timer = setInterval(tick, intervalMs);
  tick();
  return {
    async close() {
      clearInterval(timer);
      await running;
    },
  };
}
