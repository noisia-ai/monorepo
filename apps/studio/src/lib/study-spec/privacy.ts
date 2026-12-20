import { forbiddenKeys } from "@noisia/db/study-book/forbidden";
import { compositionTools, dataTools, styleToolInputs, wireName } from "./tools";

const forbidden = new Set<string>(forbiddenKeys);
const internal = /[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}|[qcam]_[\da-f]{12}|(?:^|\W)m_[\w-]+/i;
const provider = /\b(?:anthropic|claude|opus|sonnet|haiku|voyage|typesafe|jev|openai|gpt|gemini|sentione|rapidapi)\b/iu;
const amount = /\p{Sc}|\b(?:micro[_ -]?)?(?:usd|mxn|eur|gbp|cad|brl|cop|ars|clp|pen)\b|\d\s*(?:dollars?|cents?|centavos?|d[oó]lares?|euros?|pesos?)\b/iu;
export function mentionsToolOrProvider(text: string) {
  const lower = text.toLowerCase();
  return provider.test(text) || [dataTools, styleToolInputs, compositionTools].some(group =>
    Object.keys(group).some(name => lower.includes(name) || lower.includes(wireName(name))));
}

export function assertClientSafe(value: unknown): void {
  function reject(): never { throw Error("Unsafe study output"); }
  function check(s: string) {
    if (internal.test(s) || amount.test(s) || mentionsToolOrProvider(s) || /κ/i.test(s)) reject();
  }
  function visit(item: unknown) {
    if (typeof item === "string") check(item);
    else if (item && typeof item === "object") {
      for (const [key, child] of Object.entries(item)) {
        check(key);
        const normalized = key.replace(/([a-z\d])([A-Z])/g, "$1_$2").toLowerCase();
        if (forbidden.has(normalized) || normalized.endsWith("_micro_usd")) reject();
        visit(child);
      }
    }
  }
  visit(value);
}
