import type { AbstractIntlMessages } from "next-intl";
import keys from "./reader-keys.json";

// This is a list of complete string leaves. A new sibling (or replacing a
// string with a dictionary) is private until reviewed in both languages.
export function readerMessages(messages: AbstractIntlMessages): AbstractIntlMessages {
  const result: AbstractIntlMessages = {};
  for (const path of keys) {
    const parts = path.split(".");
    let source: AbstractIntlMessages | string | undefined = messages;
    for (const key of parts) {
      if (!source || typeof source === "string") { source = undefined; break; }
      source = source[key];
    }
    if (typeof source !== "string") continue;
    let target = result;
    for (const part of parts.slice(0,-1)) target = (target[part] ??= {}) as AbstractIntlMessages;
    target[parts.at(-1)!] = source;
  }
  return result;
}
