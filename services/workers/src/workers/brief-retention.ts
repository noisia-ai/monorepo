import Anthropic from "@anthropic-ai/sdk";
import { drainOnboardingDeletions } from "@noisia/db/onboarding-agent";
import { deleteRemote } from "@noisia/db/agent-session-cleanup";
import { expireBriefSessions } from "@noisia/db/brief-chat";

// Expiry cannot depend on someone opening a chat or having a provider key.
export function startBriefRetention(
  db: Parameters<typeof expireBriefSessions>[0],
  client = process.env.ANTHROPIC_API_KEY
    ? new Anthropic({ maxRetries: 0, timeout: 45000, logLevel: "off" })
    : undefined,
) {
  let active: Promise<void> | undefined;
  function tick() {
    if (active) return;
    active = expireBriefSessions(db)
      .then(async () => {
        if (client) await drainOnboardingDeletions(db, (id) => deleteRemote(client, id));
      })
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
