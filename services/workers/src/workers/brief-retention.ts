import { expireBriefSessions } from "@noisia/db/brief-chat";

// Expiry cannot depend on someone opening a chat or having a provider key.
export function startBriefRetention(db: Parameters<typeof expireBriefSessions>[0]) {
  let active: Promise<void> | undefined;
  function tick() {
    if (active) return;
    active = expireBriefSessions(db)
      .catch(() => console.warn("[brief] session expiry failed, retrying next minute"))
      .finally(() => {
        active = undefined;
      });
  }
  const timer = setInterval(tick, 60_000);
  timer.unref();
  tick();
  return {
    async close() {
      clearInterval(timer);
      await active;
    },
  };
}
