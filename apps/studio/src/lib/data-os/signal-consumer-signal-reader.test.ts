import assert from "node:assert/strict";
import test from "node:test";
import { bundleForReaderV1, overviewForReaderV1, readsConsumerSignalV1 } from "./signal-consumer-signal-reader";

const source = {
  scope_digest: "scope",
  denominator: 87,
  population: { map_id: "internal-map", input_revision: "internal-input", policy_revision: 9123 },
  metadata_digest: "internal-digest",
  source_coverage: {
    content_type_known: 74, sentiment_known: 87, engagement_known_root_posts: 65, views_known_root_posts: 61,
    emotion_classified: 52, thread_id_known: 48, llm_eligible_roots: 39, evidence_eligible: 43, future_internal_count: 41
  },
  summary: { mentions: 87 }
};
for (const primaryRole of ["client_admin", "client_viewer"]) {
  test(`monitoring withholds nested processing metadata from ${primaryRole} on the page and in the API`, () => {
    const team = readsConsumerSignalV1({ userType: "client", primaryRole });
    const overview = { coverage: { processed: 87 }, monitoring: source };
    const expected = {
      scope_digest: "scope", denominator: 87, summary: { mentions: 87 },
      source_coverage: {
        content_type_known: 74, sentiment_known: 87, engagement_known_root_posts: 65, views_known_root_posts: 61,
        emotion_classified: 52, thread_id_known: 48
      }
    };
    assert.deepEqual(overviewForReaderV1(overview, team).monitoring, expected);
    assert.deepEqual(bundleForReaderV1({ overview }, team).overview.monitoring, expected);
    assert.deepEqual(overviewForReaderV1({ monitoring: source }, team).monitoring, expected);
    assert.equal(overviewForReaderV1(overview, true), overview);
    assert.equal(source.source_coverage.llm_eligible_roots, 39);
    assert.equal(source.population.map_id, "internal-map");
  });
}
