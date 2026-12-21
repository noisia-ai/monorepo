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

test("named directions trust the frozen roster and counts only, even with future worker fields",()=>{
  const brief={own_brand:"A",competitors:["B"]};
  const cell={...hidden,mentions:10,trigger:1,barrier:3,tension:6,share_of_directed:0.5};
  const study={...output,features:["subjects","topic_direction"],
    subjects:[{...hidden,key:"s01",name:"A",kind:"own"},{...hidden,key:"s02",name:"B",kind:"competitor"}],
    motives:[{...motive,by_subject:{s01:cell,s02:cell,s03:hidden}}],
    topic_direction:[{...cell,topic_key:"key",verbs:hidden}]};
  const projected=projectStudyOutput(study,brief);
  assert.doesNotMatch(JSON.stringify(projected),/private|s03/);
  assert.deepEqual(projected.motives[0]?.bySubject?.s02,{mentions:10,up:1,down:3,tension:6,saldo:-2});
  assert.deepEqual(projected.topicDirection,[{key:"key",mentions:10,up:1,down:3,tension:6,saldo:-2}]);

  // A malformed or duplicated topic cell drops only that feature; motives stay readable.
  for (const topic_direction of [[{...cell,topic_key:"key",mentions:9}],[...study.topic_direction,...study.topic_direction]]) {
    const safe=projectStudyOutput({...study,topic_direction},brief);
    assert.ok(!("topicDirection" in safe));
    assert.equal(safe.motives[0]?.mentions,20);
  }
  for(const [saved,frozen] of [
    [study,{...brief,competitors:["C"]}],[study,{...brief,competitors:[]}],
    [{...study,subjects:null},brief],[study,undefined],
    ...[undefined,{s01:cell},{s01:cell,s02:{...cell,mentions:9}}].map(by_subject=>
      [{...study,motives:[...study.motives,{...motive,by_subject}]},brief]),
  ]) {
    const safe=projectStudyOutput(saved,frozen);
    assert.ok(!("subjects" in safe));
    assert.ok(safe.motives.every(m=>!("bySubject" in m)));
    assert.deepEqual(safe.topicDirection,projected.topicDirection);
    assert.equal(safe.motives[0]?.mentions,20);
  }
});
