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
const quantified = new RegExp(String.raw`\b${metric}\b[ \t]*(?:[:=][ \t]*${amount}[ \t]*%?|(?:(?:de|of|del)[ \t]+)?${amount}[ \t]*%)[ \t]*(?=$|[·\n])`,"iu");
// A post may use a line break between items. Only a whole cell separated
// by a middle dot counts as a field when it has no explicit assignment.
const numbered = new RegExp(String.raw`(?:^|·)[ \t]*(?:${metric}[ \t]+(?:(?:de|of)[ \t]+)?${amount}|${amount}[ \t]+${metric})[ \t]*(?=$|·)`,"iu");
const limit = String.raw`(?:topes?|ceilings?|caps?|kappa|embudo|funnel)`;
const qualified = new RegExp(String.raw`\b(?:(?:internal|noisia)[ \t]+${limit}|${limit}[ \t]+(?:intern[oa]s?|autom[aá]tic[oa]s?|(?:de )?noisia|de la corrida))\b`,"iu");
const currency = String.raw`(?:[$€£]|usd|mxn|eur|gbp)`;
const limitCell = new RegExp(String.raw`(?:^|·)[ \t]*${limit}[ \t]*[:=]?[ \t]*(?:(?:de|of)[ \t]+)?${currency}?[ \t]*${amount}[ \t]*(?:%|${currency})?[ \t]*(?=$|·)`,"iu");
const sampleCount = /\b(?:muestra\s+de\s+\d+(?:[.,]\d+)*\s+(?:menciones|publicaciones|comentarios)|sample\s+of\s+\d+(?:[.,]\d+)*\s+(?:mentions|posts))\b/iu;
const processedCount = /\bse\s+(?:analizaron|procesaron|clasificaron)\s+\d+(?:[.,]\d+)*\s+de\s+\d+\b/iu;
const usage = /\b(?:(?:consumo|uso|gasto|cost[oe]?) de noisia|noisia (?:cost|budget|usage|spent|spend|gasto|consumo))\b\s*[:=]?\s*(?:de |of )?(?:[$€£]|usd|mxn)?\s*\d|\b(?:usd|micro usd)\s*\d+(?:[.,]\d+)?\s*(?:de |of )?(?:consumo|usage|spent|gasto)\b/iu;
const field = /(?:^|·)[ \t]*(?:(?:discovery|checks|passes|estimate|estimaci[oó]n|estimad[oa]s?|estimaciones|presupuesto)[ \t]*[:=]?[ \t]*\d[\d.,]*|cost usd|ids?|opus)[ \t]*(?=$|·)/iu;

export function publishedCopy(text:string) {
  if(!text.trim() || secret.test(text))return false;
  const normalized=text.normalize("NFKC").replace(/([a-z])([A-Z])/g,"$1 $2").replace(/[_-]|\.(?!\d)/g," ");
  try { assertClientSafe(text); } catch { return false; }
  return ![secret,diagnostic,quantified,numbered,qualified,limitCell,sampleCount,processedCount,usage,field].some(pattern=>pattern.test(normalized));
}

export function briefReading(answers:Record<string,string>,turn:string,
  choice:{turn:string;field:string}|undefined,missing:string) {
  if(!choice || choice.turn!==turn || !Object.hasOwn(answers,choice.field))return {text:missing,steps:[]};
  return clientReading({text:answers[choice.field]!,steps:[]});
}
