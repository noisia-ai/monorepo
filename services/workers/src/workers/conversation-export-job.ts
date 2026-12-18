import type { Pool } from "pg";
import { claimExport, finishExport } from "@noisia/db/conversation-exports";
import { visitExport } from "@noisia/db/conversation-export-reader";
import { conversationFile } from "./conversation-file";

export async function processConversationExport(pool: Pool) {
  const job = await claimExport(pool);
  if (!job) return;
  try {
    const file = conversationFile(job.audience, job.spec);
    await visitExport(pool, job, file.emit);
    await finishExport(pool, job, file.finish());
  } catch {
    await finishExport(pool, job, null);
  }
}

// The DB lease is shared across workers. Keep a single active export per process.
export function startConversationExports() {
  let running: Promise<void> | undefined;
  const timer = setInterval(() => {
    if (running) return;
    running = import("../db/client")
      .then(({ pool }) => processConversationExport(pool))
      .catch(() => {
        console.warn("conversation_export_unavailable");
      })
      .finally(() => {
        running = undefined;
      });
  }, 5000);
  timer.unref();
  return {
    async close() {
      clearInterval(timer);
      await running;
    },
  };
}
