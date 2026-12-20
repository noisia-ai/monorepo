import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
require("tsx/cjs");
const { syntheticDocument, syntheticRefs, syntheticResolvedPage, syntheticResolvedStories,
  studyDocumentSchema, resolvedPageSchema, resolvedStoriesSchema, assertClientSafe } =
  require("../../apps/studio/src/lib/study-spec/index.ts");

test("the published study survives the JSON boundary without private evidence", () => {
  const roundTrip = value => JSON.parse(JSON.stringify(value));
  assert.deepEqual(studyDocumentSchema.parse(roundTrip(syntheticDocument)), syntheticDocument);
  assert.throws(() => assertClientSafe(roundTrip(syntheticRefs)));
  for (const [schema, expected] of [[resolvedPageSchema, syntheticResolvedPage], [resolvedStoriesSchema, syntheticResolvedStories]]) {
    const payload = roundTrip(expected);
    assertClientSafe(payload);
    assert.deepEqual(schema.parse(payload), expected);
  }
});
