import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
import { SIGNAL_TOPIC_CATEGORY_MARK_RULE_V1, signalTopicCategoryMarkV1, signalTopicCategoryReachSqlV1, signalTopicThreadsSqlV1,
  splitSignalTopicsOutsideCategoryV1 } from "./signal-topic-category-mark";

test("a topic almost none of whose mentions names the category is outside it; one where few do is for review", () => {
  assert.deepEqual({ ...SIGNAL_TOPIC_CATEGORY_MARK_RULE_V1 }, { contract_version: "signal-topic-category-mark-v1", min_mentions: 20, outside_max_share: 0.2, review_max_share: 0.5 });
  // The lines are inclusive: exactly a fifth is outside, exactly a half is for review.
  assert.equal(signalTopicCategoryMarkV1({ mentions: 20, naming: 0 }), "outside");
  assert.equal(signalTopicCategoryMarkV1({ mentions: 20, naming: 4 }), "outside");
  assert.equal(signalTopicCategoryMarkV1({ mentions: 20, naming: 5 }), "review");
  assert.equal(signalTopicCategoryMarkV1({ mentions: 20, naming: 10 }), "review");
  assert.equal(signalTopicCategoryMarkV1({ mentions: 20, naming: 11 }), null);
  assert.equal(signalTopicCategoryMarkV1({ mentions: 2981, naming: 2832 }), null, "a topic of the category");
  assert.equal(signalTopicCategoryMarkV1({ mentions: 960, naming: 0 }), "outside", "replies to a company's customer service");
  // A small topic is never marked: three mentions say nothing of where a topic belongs.
  assert.equal(signalTopicCategoryMarkV1({ mentions: 19, naming: 0 }), null);
  assert.equal(signalTopicCategoryMarkV1({ mentions: 0, naming: 0 }), null);
  // Another rule can be read with the same function.
  assert.equal(signalTopicCategoryMarkV1({ mentions: 10, naming: 3 }, { min_mentions: 5, outside_max_share: 0.3, review_max_share: 0.6 }), "outside");
  for (const bad of [{ mentions: 5, naming: 6 }, { mentions: -1, naming: 0 }, { mentions: 5, naming: -1 }, { mentions: 1.5, naming: 1 }]) {
    assert.throws(() => signalTopicCategoryMarkV1(bad), /topic_category_reach_invalid/u);
  }
});

test("the reach of a topic is counted on the members the page lists, with the lexicon the brand has today", () => {
  const sql = signalTopicCategoryReachSqlV1({ members: "effective", workspace: "$1" });
  assert.match(sql, /^SELECT member\.topic_key,count\(\*\)::int mentions,count\(\*\) FILTER \(WHERE lexical\.matched\)::int naming\s+FROM effective member/u);
  assert.match(sql, /LEFT JOIN signal_mass_labeling_category_matches lexical ON lexical\.workspace_id=\$1 AND lexical\.root_id=member\.root_id/u);
  assert.match(sql, /lexical\.policy_revision=\(SELECT max\(policy\.revision\) FROM signal_mass_labeling_study_policies policy WHERE policy\.workspace_id=\$1\)\s+GROUP BY 1$/u);
  // A mention the lexicon never read counts as a member that does not name the category: it is not dropped.
  assert.equal(/\bJOIN signal_mass_labeling_category_matches/u.test(sql.replace("LEFT JOIN", "")), false);
});

test("the threads of a topic are the publications its mentions hang from", () => {
  const sql = signalTopicThreadsSqlV1({ members: "effective", workspace: "$1" });
  assert.match(sql, /THEN 'c:'\|\|md5\(btrim\(mention\.raw_metadata#>>'\{row,context\}'\)\) ELSE 'm:'\|\|mention\.id::text END thread/u);
  assert.match(sql, /mention\.content_type IN\('comment','comments','comentario','comentarios'\)/u);
  assert.match(sql, /\(sum\(mentions\) FILTER \(WHERE place<=3\)\)::int top_threads_mentions/u);
  assert.match(sql, /FROM effective member JOIN mentions mention ON mention\.workspace_id=\$1 AND mention\.id=member\.root_id/u);
});

test("topics outside the category are listed apart by default, and nothing is dropped", () => {
  const topic = (topic_key: string, mark: "outside" | "review" | null) => ({ topic_key, category_reach: { mentions: 40, naming: 2, mark } });
  const themes = [
    { theme_key: "water", topics: [topic("scarcity", null), topic("replies", "outside"), topic("reactions", "review")] },
    { theme_key: "service", topics: [topic("support", "outside")] },
    { theme_key: null, topics: [topic("loose", null)] }];
  const hidden = splitSignalTopicsOutsideCategoryV1(themes, "hide");
  assert.deepEqual(hidden.themes.map(theme => [theme.theme_key, theme.topics.map(item => item.topic_key)]), [["water", ["scarcity", "reactions"]], [null, ["loose"]]],
    "a topic for review stays; a theme left with no topic is not listed");
  assert.deepEqual(hidden.outside_category.map(item => item.topic_key), ["replies", "support"]);
  const before = themes.flatMap(theme => theme.topics).length;
  assert.equal(hidden.themes.flatMap(theme => theme.topics).length + hidden.outside_category.length, before, "every topic is in one place or the other");
  // Asked to show them, the map is the one it was.
  const shown = splitSignalTopicsOutsideCategoryV1(themes, "show");
  assert.equal(shown.themes, themes); assert.deepEqual(shown.outside_category, []);
  // The themes it was given are not changed.
  assert.equal(themes[0]!.topics.length, 3);
});

test("the map of themes reads the reach with its counts in one pass, marks each topic, and an audit's export hides none", () => {
  const edits = readFileSync(new URL("./signal-listening-edits.ts", import.meta.url), "utf8");
  assert.match(edits, /counted AS \(SELECT member\.topic_key,count\(\*\)::int mentions FROM effective member \$\{counted\.join\} GROUP BY 1\),\s+reach AS \(\$\{signalTopicCategoryReachSqlV1\(\{ members: "effective", workspace: "\$1" \}\)\}\)/u);
  assert.match(edits, /FROM counted FULL JOIN reach USING\(topic_key\)/u, "a topic nothing of which is in the period still has its reach");
  assert.match(edits, /category_reach: reachOf\(topic\.topic_key\)/u);
  assert.match(edits, /splitSignalTopicsOutsideCategoryV1\(themes, access\.outside_category \?\? "hide"\)/u);
  // The mark does not put a topic outside the brand's subject: that stays a person's decision, and a study's cut with it.
  assert.equal(/category_reach[^\n]*out_of_subject|outOfSubject\([^)]*reach/u.test(edits), false);
  const script = readFileSync(new URL("../../services/workers/scripts/signal-listening-run.ts", import.meta.url), "utf8");
  assert.match(script, /readSignalListeningMapV1\(\{ \.\.\.access, attributes: \{ category_focus: \[\.\.\.SIGNAL_MENTION_CATEGORY_FOCUS_V1\] \}, outside_category: "show" \}\)/u);
});
