import { forbiddenKeys } from "@noisia/db/study-book/forbidden";
import { compositionTools, dataTools, styleToolInputs, wireName } from "./tools";

const forbidden = new Set<string>(forbiddenKeys);
export const internalId = /\b(?:[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}|[qcam]_[\da-f]{12}|t[\da-f]{32})\b/i;
const internal = /(?:^|\W)m_[\w-]+/i;
// Noisia's own stack. Public assistants and brands a study analyzes (ChatGPT, Gemini, Claude as a
// product, GPT-4 in a quote) are study content, so they are not listed here; one of our model ids
// (claude-sonnet-…, voyage-…) still leaks the stack.
const stack = /\b(?:anthropic|sonnet|opus|haiku|voyage|typesafe|jev|sentione|rapidapi)\b/iu;
const modelId = /\b(?:claude-(?:opus|sonnet|haiku|fable|instant|\d)|voyage-)[\w.-]*/iu;
const urlKeys = new Set(["url", "href", "src", "image", "link"]);

export function isLinkValue(key:string,value:unknown) {
  return urlKeys.has(key) && typeof value==="string" && /^https?:\/\//i.test(value);
}

function mentionsTool(text: string) {
  const lower = text.toLowerCase();
  return [dataTools, styleToolInputs, compositionTools].some(group =>
    Object.keys(group).some(name => lower.includes(name) || lower.includes(wireName(name))));
}

/** Agent-written prose outside the method slide: no tools, model ids or Noisia's own providers. */
export function mentionsToolOrProvider(text: string) {
  return stack.test(text) || modelId.test(text) || mentionsTool(text);
}

/**
 * Deep client boundary. Keys are checked against the shared forbidden list, so costs, receipts,
 * samples and run ids never pass. String values are only checked for leaks that cannot be study
 * content (internal ids, tool names, model ids, κ). Prices, currencies and the names of public
 * assistants in quotes, labels and prose are content and must pass: a study about price or about
 * AI answers quotes them all the time.
 */
export function assertClientSafe(value: unknown): void {
  function reject(): never { throw Error("Unsafe study output"); }
  function check(s: string) {
    if (internalId.test(s) || internal.test(s) || modelId.test(s) || mentionsTool(s) || /κ/i.test(s)) reject();
  }
  function visit(item: unknown, key?: string) {
    if (typeof item === "string") {
      if (key && isLinkValue(key,item)) return;
      check(item);
    } else if (item && typeof item === "object") {
      for (const [childKey, child] of Object.entries(item)) {
        check(childKey);
        const normalized = childKey.replace(/([a-z\d])([A-Z])/g, "$1_$2").toLowerCase();
        if (forbidden.has(normalized) || normalized.endsWith("_micro_usd")) reject();
        visit(child, Array.isArray(item) ? key : normalized);
      }
    }
  }
  visit(value);
}
