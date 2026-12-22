import { decodeHTMLStrict } from "entities";

// Decode character references once, as plain text. Never interpret markup.
export const quoteText = (text: string) => decodeHTMLStrict(text).trim();

export function containsQuote(source: string, excerpt: string) {
  const literal = quoteText(excerpt);
  return !!literal && decodeHTMLStrict(source).includes(literal);
}
