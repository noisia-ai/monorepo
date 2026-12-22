export function startSourcePlanTimer(advance: () => Promise<void>) {
  let running: Promise<void> | undefined;
  const tick = () => {
    if (running) return;
    running = advance()
      .catch(() => console.warn("[sources] tick unavailable"))
      .finally(() => {
        running = undefined;
      });
  };
  const timer = setInterval(tick, 30_000);
  tick();
  return {
    async close() {
      clearInterval(timer);
      await running;
    },
  };
}
