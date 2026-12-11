import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import test from "node:test";
import { signalListeningHiddenTopicV1, signalListeningMapShownV1, signalListeningThemeScopeV1 } from "../../components/signal-v2/SignalListeningMap";

const inside = { out_of_subject: null };
const person = { out_of_subject: { by: "person" as const } };
const loop = { out_of_subject: { by: "loop" as const } };

test("the button of a theme offers to leave it outside while a person can still leave one of its topics outside", () => {
  assert.equal(signalListeningThemeScopeV1([inside, inside]), "outside");
  assert.equal(signalListeningThemeScopeV1([inside, person]), "outside", "half marked: the rest can still be left outside");
  assert.equal(signalListeningThemeScopeV1([inside, loop]), "outside");
});

test("it offers to bring the theme back only when a person left outside every topic the loop did not", () => {
  assert.equal(signalListeningThemeScopeV1([person, person]), "inside");
  assert.equal(signalListeningThemeScopeV1([person, loop]), "inside", "the one the loop read as outside is not counted, and is not brought back");
});

test("a theme the loop read as outside whole, or with no topics on screen, offers nothing: those come back one by one", () => {
  assert.equal(signalListeningThemeScopeV1([loop, loop]), null);
  assert.equal(signalListeningThemeScopeV1([]), null);
});

test("only what the loop read as outside is kept out of sight: a topic a person brought back, or left outside, is shown", () => {
  assert.equal(signalListeningHiddenTopicV1(loop), true);
  assert.equal(signalListeningHiddenTopicV1(inside), false, "brought back by a person: the mark is gone and it shows with the rest");
  assert.equal(signalListeningHiddenTopicV1(person), false, "left outside by a person: in sight, with its mark, so it can be brought back");
});

test("a map is shown, and can be corrected, as soon as it has topics: it does not wait for a loop to review it", () => {
  // Before any loop: one group with no theme, holding the topics of the chosen map.
  assert.equal(signalListeningMapShownV1({ themes: [{ topics: [inside, inside] }] }), true);
  assert.equal(signalListeningMapShownV1({ themes: [{ topics: [] }, { topics: [person] }] }), true);
  // Nothing to show: no map chosen yet, or a map with no topics.
  assert.equal(signalListeningMapShownV1({ themes: [] }), false);
  assert.equal(signalListeningMapShownV1({ themes: [{ topics: [] }] }), false);
});

test("a topics page serving the last valid map says that newer data waits, and only then", async () => {
  const { signalNewDataPendingV1 } = await import("../../components/signal-v2/SignalV2WorkspaceTopics");
  assert.equal(signalNewDataPendingV1({ is_current: true, limitations: ["multilabel_counts_are_not_additive", "new_data_not_processed"] }), true);
  assert.equal(signalNewDataPendingV1({ is_current: true, limitations: ["multilabel_counts_are_not_additive"] }), false);
  assert.equal(signalNewDataPendingV1({ is_current: false, limitations: ["new_data_not_processed"] }), false, "a map that is really stale is shown as stale");
  assert.equal(signalNewDataPendingV1({ is_current: true }), false);
});


test("anyone who sees the map can open a topic and read its mentions; only who may edit gets the corrections", async () => {
  const source = await readFile(new URL("../../components/signal-v2/SignalListeningMap.tsx", import.meta.url), "utf8");
  // The topic is a button for every reader, not only for who can edit.
  assert.doesNotMatch(source, /map\.can_edit \? <button type="button" className="signal-v2-listening__topic"/);
  assert.match(source, /<button type="button" className="signal-v2-listening__topic" aria-expanded=\{open === topic\.topic_key\}/);
  // Every correction, and its error, sits behind the permission to edit.
  for (const operation of ["merge_topics", "remove_label", "move_label"]) {
    const at = source.indexOf(`operation: "${operation}"`);
    assert.ok(at > 0, operation);
    assert.match(source.slice(source.lastIndexOf("map.can_edit", at), at), /^map\.can_edit \? <>/, operation);
  }
  assert.match(source, /\{map\.can_edit && edit\.error \?/);
});
