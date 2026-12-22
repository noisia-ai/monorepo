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
  async function drain() {
    try {
      await expireBriefSessions(db);
    } catch {
      console.warn("[brief] session expiry failed, retrying next minute");
    }
    if (!client) return;
    try {
      for (let batch = 0; batch < 20; batch++) {
        const count = await drainOnboardingDeletions(db, (id) => deleteRemote(client, id));
        if (count < 5) break;
      }
    } catch {
      console.warn("[brief] remote cleanup failed, retrying next minute");
    }
  }
  function tick() {
    if (active) return;
    active = drain().finally(() => {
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
