import assert from "node:assert/strict";
import test from "node:test";
import { forbiddenKeys, projectStudyOutput } from "./forbidden";

const hidden = { ...Object.fromEntries(forbiddenKeys.map(key => [key, "private"])), future: "private" };
const words = { ...hidden, name: "Synthetic", definition: "Invented" };
const rows = [{ ...hidden, key: "Example", mentions: 20 }];
const motive = {
  ...hidden, motive_key: "m01", wording: { ...hidden, original_language: "en", en: words, es: words, original: words },
  layer: "example", permission: "yes", mentions: 20, share_of_directed: 0.5,
  mentions_with_trigger_signal: 10, mentions_with_barrier_signal: 7, mentions_with_tension: 3,
  by_channel: rows, by_month: rows, listening_topics: rows, layer_record: { ...hidden, proofs: ["Example"] },
  verbatims: [{ ...hidden, quote: "Invented", platform: "Example", published_at: null, url: "https://example.invalid" }],
};
const output = { ...hidden, contract_version: "signal-study-output-v1", cut: { ...hidden, corpus_mentions: 80, mentions: 44 }, motives: [motive] };

test("only the collected total and explicitly public evidence survive nested worker fields", () => {
  const result = projectStudyOutput(output);
  const json = JSON.stringify(result);
  for (const key of forbiddenKeys) assert.ok(!json.includes('"' + key + '":'), key);
  assert.doesNotMatch(json, /private/);
  assert.deepEqual(Object.keys(result), ["corpus_mentions", "motives"]);
  assert.equal(result.corpus_mentions, 80);
  const m = result.motives[0]!;
  assert.deepEqual([m.key, m.trigger, m.barrier, m.tension], ["m01", 10, 7, 3]);
  assert.deepEqual(m.layer_record, { proofs: ["Example"] });
  assert.deepEqual(m.verbatims[0], { quote: "Invented", platform: "Example", published_at: null, url: "https://example.invalid" });
  assert.deepEqual(m.by_month, [{ key: "Example", mentions: 20 }]);
  assert.equal(m.wording.en.name, "Synthetic");
});
test("an unexpected version or nested object cannot masquerade as a public scalar", () => {
  assert.throws(() => projectStudyOutput({ ...output, contract_version: "unknown" }));
  assert.throws(() => projectStudyOutput({ ...output, motives: [{ ...motive, layer_record: { proofs: [hidden] } }] }), /^Error: Invalid study output$/);
});
