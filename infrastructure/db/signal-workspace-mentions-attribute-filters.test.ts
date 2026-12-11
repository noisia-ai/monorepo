import test from "node:test";
import assert from "node:assert/strict";
import { signalMentionAttributeParamsV1, type SignalMentionAttributeSourcesV1 } from "./signal-mention-attributes";
import { signalMentionAttributeFiltersV1, signalMentionsStatementPartsV1 } from "./signal-workspace-topics-serving";

const sources: SignalMentionAttributeSourcesV1 = { workspace_id: "00000000-0000-4000-8000-000000000002", map_id: "00000000-0000-4000-8000-000000000003",
  market: { key: "market", question_id: 41, countries: { mexico: "MX" } }, pages: {}, pages_study_id: null, focus_question_id: 52 };
const flags = { imported: false, facet_enabled: false, search: false, segment: "all" as const, mass_labeling: true };
/** The numbers of the parameters a statement names, in order and without repeats. */
const named = (sql: string) => [...new Set([...sql.matchAll(/\$(\d+)/gu)].map(match => Number(match[1])))].sort((a, b) => a - b);

test("a brand that is not served from a map has no per-mention filter to apply", () => {
  assert.deepEqual(signalMentionAttributeFiltersV1({ countries: ["MX"], category_focus: ["about"] }, null), {});
  assert.deepEqual(signalMentionAttributeFiltersV1({}, sources), {});
});

test("before the pass has run, a filter that keeps the undetermined keeps everything and is dropped", () => {
  const unasked = { focus_question_id: null };
  assert.deepEqual(signalMentionAttributeFiltersV1({ category_focus: ["about", "undetermined"] }, unasked), {});
  assert.deepEqual(signalMentionAttributeFiltersV1({ countries: ["", "MX"], category_focus: ["about", "undetermined"] }, unasked), { countries: ["", "MX"] });
  // A filter that leaves the undetermined out still filters: it is the person's choice, and it finds nothing yet.
  assert.deepEqual(signalMentionAttributeFiltersV1({ category_focus: ["about"] }, unasked), { category_focus: ["about"] });
  // Once the pass has stored answers the same default filters.
  assert.deepEqual(signalMentionAttributeFiltersV1({ category_focus: ["about", "undetermined"] }, sources), { category_focus: ["about", "undetermined"] });
});

test("the list without a filter sends the statement and the parameters it always sent", () => {
  for (const applied of [{}, { countries: undefined }]) {
    const parts = signalMentionsStatementPartsV1(flags, sources, applied);
    assert.deepEqual(parts.params, []);
    assert.doesNotMatch(parts.population, /mention_attributes/u);
    assert.ok(Math.max(...named(parts.population)) <= 8, "the population names nothing past the list's own eight parameters");
  }
  // Nothing to read the attributes from: asking for a filter changes nothing either.
  assert.deepEqual(signalMentionsStatementPartsV1(flags, null, { countries: ["MX"] }).params, []);
});

test("with a filter the reader takes parameters 13 to 19 and the two filters 20 and 21, with no gap", () => {
  const parts = signalMentionsStatementPartsV1(flags, sources, { countries: ["", "MX"] });
  assert.deepEqual(parts.params, [...signalMentionAttributeParamsV1(sources), ["", "MX"], null]);
  assert.equal(parts.params.length, 9);
  assert.deepEqual(named(parts.population).filter(n => n > 12), [13, 14, 15, 16, 17, 18, 19, 20, 21]);
  assert.match(parts.population, /\), mention_attributes AS MATERIALIZED \(\s+SELECT item\.root_id,/u);
  assert.match(parts.population, /AND root\.root_id IN \(SELECT root_id FROM mention_attributes WHERE \(\$20::text\[\] IS NULL OR COALESCE\(country,''\)=ANY\(\$20::text\[\]\)\)\s+AND \(\$21::text\[\] IS NULL OR category_focus=ANY\(\$21::text\[\]\)\)\)/u);
  // The filter sits in the same list the page, its total and its cursor are read from.
  assert.ok(parts.population.indexOf("mention_attributes AS") < parts.population.indexOf("filtered_mentions AS"));
  const both = signalMentionsStatementPartsV1(flags, sources, { category_focus: ["about", "undetermined"] });
  assert.deepEqual(both.params.slice(7), [null, ["about", "undetermined"]]);
});
