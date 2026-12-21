import assert from "node:assert/strict";
import test from "node:test";
import { baseSchema, baseText } from "./base";
import { datasetSchema } from "./dataset";
import { syntheticRefs } from "./fixtures";
import { formatRef, formatSchema, localeSchema } from "./format";
import { assertionSchema, evaluateAssertion, markers, parseAssertion, parsePointer, printPointer, resolvePointer, strayDigits, toPointer } from "./ref";

const data = syntheticRefs.q_000000000004;
const pointer = data.ref + ".mentions[marca=cliente,motivo=m01]";
test("ref, story selector and marker round trip with exactly one row", () => {
  assert.equal(printPointer(parsePointer(pointer)), pointer);
  assert.equal(toPointer({ ref: data.ref + "[marca=cliente,motivo=m01]", field: "mentions" }), pointer);
  assert.equal(toPointer({ ref: pointer, field: "mentions" }), pointer);
  assert.throws(() => toPointer({ ref: pointer, field: "up" }));
  const raw = "{{ref:" + pointer + "|decimal1}}";
  assert.deepEqual(markers("Hello " + raw), [{ pointer, raw, format: "decimal1" }]);
  assert.deepEqual(strayDigits(raw + " A1 32 B2", ["A1", "B2"]), ["32"]);
  assert.deepEqual(strayDigits("A123", ["A1"]), ["123"]);
  // A calendar month or day is a moment, not a typed figure; a count next to it still is.
  assert.deepEqual(strayDigits("el pico de 2026-09", []), []);
  assert.deepEqual(strayDigits("desde 2026-09-14 subió 77", []), ["77"]);
  assert.deepEqual(strayDigits("2026-13 y 20261", []), ["2026", "13", "20261"]);
  assert.equal(resolvePointer(pointer, data), 300);
  for (const selector of ["[marca=cliente]", "[marca=unknown]", "[mentions=300]", "[marca=x,marca=y]", "[marca=]", "[marca=12345678-1111-1111-1111-111111111111]"])
    assert.throws(() => resolvePointer(data.ref + ".mentions" + selector, data));
  assert.throws(() => resolvePointer("q_000000000001.mentions", data));
  assert.throws(() => markers(raw.replace("decimal1", "arbitrary")));
  assert.throws(() => markers("{{ref:broken"));
});
test("the assertion grammar evaluates precedence, rejects false claims and never executes input", () => {
  const assertion = { vars: { a: pointer, b: pointer }, expr: "(a + b * 2) / b >= 2.8" };
  assert.equal(evaluateAssertion(assertion, () => 10), true);
  assert.equal(evaluateAssertion({ ...assertion, expr: "-a / b > 2.8" }, () => 10), false);
  for (const expr of ["a", "a > 1 > 0", "a == 0 || b", "a > b;", "a.b >= 2", "f(a) < 2", "a >= missing", "a > 1e20"])
    assert.ok(!assertionSchema.safeParse({ ...assertion, expr }).success, expr);
  assert.throws(() => parseAssertion("a / 0 >= 2").evaluate({ a: 1 }));
});
test("ten formats in both edition languages", () => {
  for (const locale of localeSchema.options) {
    const es = locale === "es-MX";
    const examples = [1234, 1234.5, 0.25, 0.255, 3, 12, 2.5, 1234, "2026-03", "2026-03"];
    assert.deepEqual(formatSchema.options.map((f, i) => formatRef(examples[i]!, f, locale)), [
      "1,234", "1,234.5", "25%", "25.5%", "3 pp", "+12", "2.5×", es ? "1.2\u00a0k" : "1.2K",
      es ? "marzo" : "March", es ? "marzo de 2026" : "March 2026",
    ]);
    assert.equal(formatRef(null, "entero", locale), "–");
    assert.throws(() => formatRef("2026-19", "mes", locale));
  }
});
test("the base spells out collected conversation and rejects internal populations", () => {
  const base = syntheticRefs.q_000000000001.base;
  assert.match(baseText(base, "en-US"), /^Collected conversation .*Mexico.*January/);
  assert.match(baseText(base, "es-MX"), /^Conversación recolectada .*México.*enero/);
  for (const label of ["sample", "muestra", "analizadas", "procesadas", "processed", "analyzed"])
    assert.ok(!baseSchema.safeParse({ ...base, label }).success);
});
test("dataset checks shapes and page size", () => {
  const result = (n: number) => datasetSchema.safeParse({ ...data, rows: Array(n).fill(data.rows[0]), total_rows: n });
  assert.ok(result(200).success);
  assert.ok(!result(201).success);
  assert.ok(!datasetSchema.safeParse({ ...data, rows: [{ ...data.rows[0], marca: 123 }] }).success);
  assert.ok(!datasetSchema.safeParse({ ...data, columns: [...data.columns, data.columns[0]] }).success);
});
