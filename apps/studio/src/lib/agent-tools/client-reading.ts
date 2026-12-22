import { assertClientSafe } from "../study-spec/privacy";
import { visibleProse } from "./conversation-prose";
import type { StudyReply } from "./study-chat";

// A stored answer can be replayed after the original turn. Rebuild a small
// public response every time and never serialize the session or its error.
export function clientReading(reply: StudyReply): StudyReply {
  if (!reply) return null;
  if ("waiting" in reply || "paused" in reply) return { waiting: true };
  const { text, page } = reply;
  try {
    assertClientSafe(text);
    if (!visibleProse(text) || internalCopy(text)) return null;
    return { text, ...(page ? { page } : {}), steps: [] };
  } catch {
    return null;
  }
}

function internalCopy(text: string) {
  const normalized = text
    .normalize("NFKC")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/[_.-]/g, " ");
  return /\b(?:sample(?:s| size)?|muestras?|funnel|embudo|kappa|layer stability|(?:internal )?coverage|cobertura interna|cut (?:answered|mentions)|share of corpus|discovery|query bias|checks|analy[sz]ed|processed|analizad[oa]s?|procesad[oa]s?|prompts?|spent|passes|cost[oes]*|budget|estimate[ds]?|estimaci(?:[oó]n|ones)|estimad[oa]s?|presupuestos?|ceilings?|l[ií]mite de gasto|token counts?|topes?|caps?|(?:run|job|execution) ids?|id de corrida)\b/iu.test(
    normalized,
  );
}
