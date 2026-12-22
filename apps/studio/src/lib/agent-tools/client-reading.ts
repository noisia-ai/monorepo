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
const secret = /\b(?:prompts?|(?:run|job|execution|corrida) ids?|id de corrida|api key|(?:spent|cost|cap) micro usd|[a-f0-9]{32,})\b|\bsk-[\w-]+|[\u0000-\u0008\u000b-\u001f\u007f\u200b-\u200f\u202a-\u202e\ufeff]/iu;
const diagnostic = /\b(?:sample size|tamaño de (?:la )?muestra|layer stability|internal coverage|cobertura interna|(?:internal|processing) funnel|embudo interno|cut (?:answered|mentions)|share of corpus|query bias|total analizado|processed mentions|token counts?|límite de gasto)\b/iu;
const metric = String.raw`(?:samples?|muestras?|embudo|funnel|kappa|coverage|cobertura|analy[sz]ed|processed|analizad[oa]s?|procesad[oa]s?|topes?|ceilings?|caps?)`;
const numbered = new RegExp(String.raw`\b${metric}\b(?:\s+(?:de|of|es|is|del))?\s*[:=]?\s*(?:[$€£]|USD|MXN)?\s*\d|\d[%]?\s+(?:casos de )?${metric}\b`,"iu");
const usage = /\b(?:(?:consumo|uso|gasto|cost[oe]?) de noisia|noisia (?:cost|budget|usage|spent)|consumo|usage|spent|spend|gasto)\s*[:=]?\s*(?:de |of )?(?:[$€£]|usd|mxn)?\s*\d|\d\s*(?:(?:usd|dollars?)\s*)?(?:de |of )?(?:consumo|usage|spent|gasto)\b/iu;
// A bare diagnostic field in an exported row differs from a word in a sentence.
const field = /(?:^|[·\n])\s*(?:(?:discovery|checks|passes|cost|estimate|estimaci[oó]n|estimad[oa]s?|estimaciones|presupuesto|budget)\s*[:=]?\s*\d[\d.,]*|cost usd|ids?|opus)\s*(?=$|[·\n])/iu;

export function publishedCopy(text:string) {
  if(!text.trim() || secret.test(text))return false;
  const normalized=text.normalize("NFKC").replace(/([a-z])([A-Z])/g,"$1 $2").replace(/[_-]|\.(?!\d)/g," ");
  try { assertClientSafe(text); } catch { return false; }
  return ![secret,diagnostic,numbered,usage,field].some(pattern=>pattern.test(normalized));
}

export function briefReading(answers:Record<string,string>,turn:string,
  choice:{turn:string;field:string}|undefined,missing:string) {
  if(!choice || choice.turn!==turn || !Object.hasOwn(answers,choice.field))return {text:missing,steps:[]};
  return clientReading({text:answers[choice.field]!,steps:[]});
}
