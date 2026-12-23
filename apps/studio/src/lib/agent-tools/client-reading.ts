import { assertClientSafe } from "../study-spec/privacy";
import type { StudyReply } from "./study-chat";

// A stored answer can be replayed after the original turn. Rebuild a small
// public response every time and never serialize the session or its error.
export function clientReading(reply: StudyReply): StudyReply {
  if (!reply) return null;
  if ("waiting" in reply || "paused" in reply) return { waiting: true };
  const { text, page } = reply;
  return publishedCopy(text) ? { text, ...(page ? { page } : {}), steps: [] } : null;
}

// Only for immutable published text and fields from a verified shared revision.
// Generated prose still passes through the stricter authoring rules.
const secret = /\b(?:system prompts?|(?:run|job|execution|corrida) ids?|id de corrida|api key|(?:spent|cost|cap) micro usd|[a-f0-9]{32,})\b|\bprompts?\s*[:=]|\bsk-[\w-]+|[\u0000-\u0008\u000b-\u001f\u007f\u200b-\u200f\u202a-\u202e\ufeff]/iu;
const diagnostic = /\b(?:sample size|tamaño de (?:la )?muestra|layer stability|internal (?:coverage|samples?|caps?|funnel)|(?:cobertura|muestra|embudo) intern[ao]|processing funnel|cut (?:answered|mentions)|share of corpus|query bias|total analizado|processed mentions|token counts?|límite de gasto|presupuesto de la corrida)\b/iu;
// Ambiguous terms require field syntax or a complete diagnostic cell. A
// number in adjacent prose (including 5G) is not a diagnostic by itself.
const metric = String.raw`(?:samples?|muestras?|coverage|cobertura|analy[sz]ed|processed|analizad[oa]s?|procesad[oa]s?|caps?)`;
const amount = String.raw`\d+(?:[.,]\d+)?`;
const quantified = new RegExp(String.raw`\b${metric}\b\s*(?:[:=]\s*\d|(?:(?:de|of|del)\s+)?${amount}\s*%)`,"iu");
const numbered = new RegExp(String.raw`(?:^|[·\n])\s*(?:${metric}\s+(?:(?:de|of)\s+)?${amount}|${amount}\s+${metric})\s*(?=$|[·\n])`,"iu");
const usage = /\b(?:(?:consumo|uso|gasto|cost[oe]?) de noisia|noisia (?:cost|budget|usage|spent|spend|gasto|consumo)|topes?|ceilings?|cap|kappa|embudo|funnel)\b\s*[:=]?\s*(?:de |of )?(?:[$€£]|usd|mxn)?\s*\d|\b(?:usd|micro usd)\s*\d+(?:[.,]\d+)?\s*(?:de |of )?(?:consumo|usage|spent|gasto)\b/iu;
const field = /(?:^|[·\n])\s*(?:(?:discovery|checks|passes|estimate|estimaci[oó]n|estimad[oa]s?|estimaciones|presupuesto)\s*[:=]?\s*\d[\d.,]*|cost usd|ids?|opus)\s*(?=$|[·\n])/iu;

export function publishedCopy(text:string) {
  if(!text.trim() || secret.test(text))return false;
  const normalized=text.normalize("NFKC").replace(/([a-z])([A-Z])/g,"$1 $2").replace(/[_-]|\.(?!\d)/g," ");
  try { assertClientSafe(text); } catch { return false; }
  return ![secret,diagnostic,quantified,numbered,usage,field].some(pattern=>pattern.test(normalized));
}

export function briefReading(answers:Record<string,string>,turn:string,
  choice:{turn:string;field:string}|undefined,missing:string) {
  if(!choice || choice.turn!==turn || !Object.hasOwn(answers,choice.field))return {text:missing,steps:[]};
  return clientReading({text:answers[choice.field]!,steps:[]});
}
