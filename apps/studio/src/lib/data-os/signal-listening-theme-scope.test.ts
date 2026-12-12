import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import test from "node:test";
import { signalListeningHiddenTopicV1, signalListeningLeftOutByPersonV1, signalListeningMapShownV1, signalListeningThemeScopeV1, signalReviewedTopicsBelowV1 } from "../../components/signal-v2/SignalListeningMap";
import { listeningMapForReaderV1 } from "./signal-listening-api";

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

test("the map and the mentions of a topic are read for the country and the relevance of the page they are on", async () => {
  const map = await readFile(new URL("../../components/signal-v2/SignalListeningMap.tsx", import.meta.url), "utf8");
  // Kept as plain words, so a refresh of the page that changes neither does not reset the map.
  assert.match(map, /const country = filters \? signalCountryChoiceV1\(filters\) : null, focus = filters \? signalFocusChoiceV1\(filters\) : null;/);
  assert.match(map, /if \(country !== null && focus !== null\) setSignalMentionAttributeParamsV1\(query, undefined, \{ country, focus \}\);/);
  assert.match(map, /\}, \[start, end, timezone, segment, country, focus\]\);/);
  const page = await readFile(new URL("../../components/signal-v2/SignalV2WorkspaceTopics.tsx", import.meta.url), "utf8");
  assert.match(page, /<SignalReviewedTopics enabled=\{surface === "topics"\}[^>]*filters=\{data\.filters\}/);
  for (const route of ["route.ts", "mentions/route.ts"]) {
    const source = await readFile(new URL(`../../app/api/data-os/signal/[workspaceId]/listening/map/${route}`, import.meta.url), "utf8");
    assert.match(source, /signalListeningAttributesV1\(query\)/, route);
    assert.match(source, /"country", "focus"\]\.includes\(name\)/, route);
    assert.match(source, /segment, attributes \}\)/, route);
    assert.match(source, /!attributes/, route);
  }
});

test("the earlier list is never taken for the map, and a client of a brand served from a map never reads it", () => {
  const below = (state: "loading" | "shown" | "absent", reviewed: boolean, clientView: boolean, servedFromMap: boolean) =>
    signalReviewedTopicsBelowV1({ state, reviewed, clientView, servedFromMap });
  // While the map is being read a line says so and the earlier list is not on screen: folded for the team, absent for a client.
  for (const served of [true, false]) {
    assert.equal(below("loading", false, false, served), "loadingFolded");
    assert.equal(below("loading", false, true, served), "loading");
  }
  // The team: folded under a reviewed map, open when the map was not reviewed or is not there.
  assert.equal(below("shown", true, false, true), "folded");
  assert.equal(below("shown", false, false, true), "open");
  assert.equal(below("absent", false, false, true), "open");
  // A client of a brand served from a map: nothing under the map, and a plain line when there is no map yet.
  assert.equal(below("shown", true, true, true), "none");
  assert.equal(below("shown", false, true, true), "none");
  assert.equal(below("absent", false, true, true), "notReady");
  // A brand that is not served from a map keeps the list it always had, for a client too.
  assert.equal(below("absent", false, true, false), "open");
  assert.equal(below("shown", true, true, false), "none");
});

test("the map's own quality marks leave the server only for the team", async () => {
  const map = { cycle_id: "c", round: 4, can_edit: true, themes: [{ theme_key: "t", topics: [
    { topic_key: "a", mentions: 10, probable_mentions: 4, under_floor: { judged: 5, yes: 1, measured_in_round: 2 } },
    { topic_key: "b", mentions: 3, probable_mentions: 0 }] }] };
  assert.equal(listeningMapForReaderV1(map, true), map, "the team reads it as it came");
  const reader = listeningMapForReaderV1(map, false);
  assert.deepEqual(reader.themes[0]!.topics, [{ topic_key: "a", mentions: 10, probable_mentions: 0 }, { topic_key: "b", mentions: 3, probable_mentions: 0 }]);
  assert.equal(reader.cycle_id, null);
  assert.equal(reader.round, null);
  assert.equal(reader.can_edit, true);
  assert.equal(listeningMapForReaderV1({ ...map, can_edit: false }, false).can_edit, false);
  assert.equal(reader.reviewed, true);
  assert.equal(listeningMapForReaderV1({ ...map, cycle_id: null }, false).reviewed, false);
  const marked = listeningMapForReaderV1({ ...map, themes: [{ topics: [{ probable_mentions: 3,
    out_of_subject: { by: "person", reason: "private", at: "private" } }] }] }, false);
  assert.doesNotMatch(JSON.stringify(marked), /private/);
  assert.equal(map.themes[0]!.topics[0]!.probable_mentions, 4, "what was read is not changed");
  const root = "../../app/api/data-os/signal/[workspaceId]/listening/map";
  assert.ok((await readFile(new URL(`${root}/route.ts`, import.meta.url), "utf8")).includes("readsConsumerSignalV1(loaded.session.appUser)));"));
  assert.ok((await readFile(new URL(`${root}/mentions/route.ts`, import.meta.url), "utf8"))
    .includes(`if (level === "probable" && !readsConsumerSignalV1(loaded.session.appUser)) return topicResponse({ error: "listening_mentions_unavailable" }, 404);`));
});

test("the head of the map says how many topics a person left outside, and the reason is read beside the mark", async () => {
  assert.equal(signalListeningLeftOutByPersonV1({ themes: [{ topics: [inside, person, loop] }, { topics: [person, person] }, { topics: [] }] }), 3);
  assert.equal(signalListeningLeftOutByPersonV1({ themes: [{ topics: [inside, loop] }] }), 0);
  assert.equal(signalListeningLeftOutByPersonV1({ themes: [] }), 0);
  const source = await readFile(new URL("../../components/signal-v2/SignalListeningMap.tsx", import.meta.url), "utf8");
  // Nothing is said when nobody left anything outside.
  assert.match(source, /\{leftOut \? ` \$\{t\("leftOutByPerson", \{ count: leftOut \}\)\}` : ""\}/u);
  // The reason a person wrote is shown where the mark is, to who may correct the map; the loop's reading has none to show.
  assert.match(source, /map\.can_edit && topic\.out_of_subject\.by === "person" && topic\.out_of_subject\.reason \? ` \(\$\{t\("scopeWhy", \{ reason: topic\.out_of_subject\.reason \}\)\}\)` : ""/u);
  for (const locale of ["es-MX", "en-US"]) {
    const messages = JSON.parse(await readFile(new URL(`../../../messages/${locale}.json`, import.meta.url), "utf8"));
    assert.match(messages.Listening.map.leftOutByPerson, /\{count, plural, one \{# .*\} other \{# .*\}\}/u);
  }
});

test("a page read again with another country reads the map once, not once for the country and once for the refresh", async () => {
  const source = await readFile(new URL("../../components/signal-v2/SignalListeningMap.tsx", import.meta.url), "utf8");
  // The reading that follows a change of what the map is read for also counts as the refresh that came with it.
  assert.match(source, /const refreshed = useRef\(refreshKey\), latestRefresh = useRef\(refreshKey\);\n  latestRefresh\.current = refreshKey;/u);
  assert.match(source, /setMap\(null\); setOpen\(null\); setSettled\(false\);\n    refreshed\.current = latestRefresh\.current;/u);
  // The effect that reads for a new period, segment, country or relevance comes before the one that reads for a refresh.
  assert.ok(source.indexOf("refreshed.current = latestRefresh.current;") < source.indexOf("if (refreshed.current === refreshKey) return;"));
});
