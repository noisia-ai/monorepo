import test from "node:test";
import assert from "node:assert/strict";
import en from "../../../messages/en-US.json";
import es from "../../../messages/es-MX.json";

// Rendered journey checks cover the active paths. Catch inactive error,
// reconciliation and retry messages in both locales as well.
const internal = /\b(?:cost(?:s|es|os|o|ó)?|charges?|charged|billing|spent|spending|paid|usd|dollars?|budget|cotiza\w*|cobr\w+|factura\w*|pagad[oa]s?|pagar|presupuesto|gast[oa]\w*|d[oó]lares?|centavos?|importe|monto)\b/iu;
for (const [lang, messages] of Object.entries({ en, es })) {
  test(`${lang} keeps billing language out of operational messages`, () => {
    const matches: string[] = [];
    function visit(node: unknown, key: string) {
      if (typeof node === "string") {
        if (internal.test(node)) matches.push(key);
      } else if (node && typeof node === "object") {
        for (const [name, child] of Object.entries(node)) visit(child, key ? `${key}.${name}` : name);
      }
    }
    visit(messages, "");
    // Consumer economics and commercial terms describe the corpus.
    assert.deepEqual(matches.filter(key => !key.startsWith("AccountFeatures.") &&
      !key.endsWith(".personal.reading") && !key.includes(".commercial_terms.")), []);
  });
}
