import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { signalMentionKeptConditionSqlV1, signalMentionNamesCategoryJoinSqlV1, signalMentionNamesCategorySqlV1, SIGNAL_MENTION_FOCUS_RULE_V1, signalMentionKeptFilterJoinSqlV1 } from "./signal-mention-attributes-store";
import { readFile } from "node:fs/promises";
import { SIGNAL_WORKSPACE_BRAND_COUNTRIES_SQL_V1, signalBrandCountryCodesV1, signalMentionAttributeFilterValuesV1, signalMentionsPopulationSqlV1,
  signalWorkspacePopulationSqlV1 } from "./signal-workspace-topics-serving";

const map = "00000000-0000-4000-8000-000000000003";
const flags = { imported: true, facet_enabled: false, search: false, segment: "all" as const, mass_labeling: true };
const columns = { country: "attribute_country", category_focus: "category_focus" };
/** The numbers of the parameters a statement names, in order and without repeats. */
const named = (sql: string) => [...new Set([...sql.matchAll(/\$(\d+)/gu)].map(match => Number(match[1])))].sort((a, b) => a - b);

test("the two filters are read as codes and labels, and anything else is not a filter", () => {
  assert.deepEqual(signalMentionAttributeFilterValuesV1({}), {});
  assert.deepEqual(signalMentionAttributeFilterValuesV1({ countries: [], category_focus: [] }), {}, "an empty filter is no filter");
  assert.deepEqual(signalMentionAttributeFilterValuesV1({ countries: [" mx ", "", "MX", "cl"], category_focus: ["undetermined", "about", "about"] }),
    { countries: ["", "CL", "MX"], category_focus: ["about", "undetermined"] });
  for (const bad of [{ countries: "MX" }, { countries: ["MEXICO"] }, { countries: ["M1"] }, { countries: ["MX'"] }, { countries: [1] },
    { countries: Array.from({ length: 61 }, () => "MX") }, { category_focus: "about" }, { category_focus: ["maybe"] }, { category_focus: ["about", "x"] },
    { category_focus: ["about", "about", "about", "about", "about"] }]) assert.equal(signalMentionAttributeFilterValuesV1(bad), null, JSON.stringify(bad));
});

test("the condition is written from a closed set and stops at anything else", () => {
  assert.equal(signalMentionKeptConditionSqlV1(columns, {}), null);
  assert.equal(signalMentionKeptConditionSqlV1(columns, { countries: ["", "MX"] }), "COALESCE(attribute_country,'') IN ('','MX')");
  assert.equal(signalMentionKeptConditionSqlV1(columns, { category_focus: ["about", "undetermined"] }), "category_focus IN ('about','undetermined')");
  assert.equal(signalMentionKeptConditionSqlV1(columns, { countries: ["MX"], category_focus: ["passing"] }),
    "COALESCE(attribute_country,'') IN ('MX') AND category_focus IN ('passing')");
  // The four labels together, or none asked, leave nothing out.
  assert.equal(signalMentionKeptConditionSqlV1(columns, { category_focus: ["about", "passing", "other_sense", "undetermined"] }), null);
  // The topic map writes the same condition, with its default when nobody chose.
  const kept = { country: "kept.country", category_focus: "COALESCE(kept.category_focus,'undetermined')" };
  for (const filters of [{ countries: ["MX"], category_focus: ["passing" as const] }])
    assert.ok(signalMentionKeptFilterJoinSqlV1({ map: "$2", root: "member.root_id" }, filters).includes(`WHERE ${signalMentionKeptConditionSqlV1(kept, filters)})`));
  // «Not judged yet», asked for beside other labels, is what names the category. A reader who knows whether a mention
  // names it says so, and the condition is written with it; with every label nothing is left out, as before.
  const named = { ...columns, names_category: "names_category" };
  assert.equal(signalMentionKeptConditionSqlV1(named, { category_focus: ["about", "undetermined"] }), "(category_focus IN ('about') OR (category_focus='undetermined' AND names_category))");
  assert.equal(signalMentionKeptConditionSqlV1(named, { category_focus: ["undetermined"] }), "((category_focus='undetermined' AND names_category))");
  assert.equal(signalMentionKeptConditionSqlV1(named, { countries: ["MX"], category_focus: ["about", "passing", "undetermined"] }),
    "COALESCE(attribute_country,'') IN ('MX') AND (category_focus IN ('about','passing') OR (category_focus='undetermined' AND names_category))");
  assert.equal(signalMentionKeptConditionSqlV1(named, { category_focus: ["passing"] }), "category_focus IN ('passing')");
  assert.equal(signalMentionKeptConditionSqlV1(named, { category_focus: ["about", "passing", "other_sense", "undetermined"] }), null);
  assert.equal(SIGNAL_MENTION_FOCUS_RULE_V1, "undetermined-names-category-v1");
  // Whether a mention names the category: the lexicon put it there, at the brand's settings of today.
  assert.equal(signalMentionNamesCategorySqlV1({ workspace: "$1::uuid", root: "root.root_id" }).replace(/\s+/gu, " "),
    "(EXISTS(SELECT 1 FROM signal_mass_labeling_category_matches named WHERE named.workspace_id=$1::uuid AND named.root_id=root.root_id AND named.matched "
    + "AND named.policy_revision=(SELECT max(policy.revision) FROM signal_mass_labeling_study_policies policy WHERE policy.workspace_id=$1::uuid)) "
    // A brand whose lexicon matched nothing cannot say which mentions name its category: for it the rule leaves nothing out.
    + "OR NOT EXISTS(SELECT 1 FROM signal_mass_labeling_category_matches any_named WHERE any_named.workspace_id=$1::uuid AND any_named.matched "
    + "AND any_named.policy_revision=(SELECT max(policy.revision) FROM signal_mass_labeling_study_policies policy WHERE policy.workspace_id=$1::uuid)))");
  // A statement that reads every mention of a map reads it through a join, never with a lookup of its own for each
  // mention: the same rows, and nothing tied to the row being read but the join.
  const joined = signalMentionNamesCategoryJoinSqlV1({ workspace: "$1::uuid", root: "frozen.root_id" });
  assert.equal(joined.join.replace(/\s+/gu, " "), "LEFT JOIN signal_mass_labeling_category_matches named ON named.workspace_id=$1::uuid AND named.root_id=frozen.root_id AND named.matched "
    + "AND named.policy_revision=(SELECT max(policy.revision) FROM signal_mass_labeling_study_policies policy WHERE policy.workspace_id=$1::uuid)");
  assert.equal(joined.names.replace(/\s+/gu, " "), "(named.root_id IS NOT NULL OR NOT EXISTS(SELECT 1 FROM signal_mass_labeling_category_matches any_named WHERE any_named.workspace_id=$1::uuid AND any_named.matched "
    + "AND any_named.policy_revision=(SELECT max(policy.revision) FROM signal_mass_labeling_study_policies policy WHERE policy.workspace_id=$1::uuid)))");
  assert.equal(/frozen\.root_id/u.test(joined.names), false, "what is read over the join names no mention");
  const serving = readFileSync(new URL("./signal-workspace-topics-serving.ts", import.meta.url), "utf8");
  assert.ok(serving.includes('${signalMentionNamesCategoryJoinSqlV1({ workspace: "$1::uuid", root: "mention.id" }).names} names_category,'));
  assert.ok(serving.includes('${signalMentionNamesCategoryJoinSqlV1({ workspace: "$1::uuid", root: "frozen.root_id" }).join}'));
  // The topic map and the list of mentions write the rule with the mention and the workspace each of them has at hand.
  const byMap = signalMentionKeptFilterJoinSqlV1({ map: "$2", root: "member.root_id" }, { countries: ["", "MX"], category_focus: ["about", "undetermined"] });
  assert.ok(byMap.includes("COALESCE(kept.country,'') IN ('','MX') AND (COALESCE(kept.category_focus,'undetermined') IN ('about') OR (COALESCE(kept.category_focus,'undetermined')='undetermined' AND (EXISTS("));
  // With nobody choosing, the topic map shows the default labels under the same rule.
  assert.equal(signalMentionKeptFilterJoinSqlV1({ map: "$2", root: "member.root_id" }), signalMentionKeptFilterJoinSqlV1({ map: "$2", root: "member.root_id" }, { category_focus: ["about", "undetermined"] }));
  assert.ok(signalMentionKeptFilterJoinSqlV1({ map: "$2", root: "member.root_id" }).includes("WHERE (COALESCE(kept.category_focus,'undetermined') IN ('about') OR (COALESCE(kept.category_focus,'undetermined')='undetermined' AND (EXISTS("));
  assert.throws(() => signalMentionKeptConditionSqlV1(columns, { category_focus: [] }), /mention_attribute_filter_invalid/u);
  for (const unsafe of [{ countries: ["MX' OR '1'='1"] }, { countries: ["mx"] }, { countries: ["M;"] }, { category_focus: ["about') OR ('1'='1" as never] }])
    assert.throws(() => signalMentionKeptConditionSqlV1(columns, unsafe), /mention_attribute_filter_invalid/u, JSON.stringify(unsafe));
});

test("the list joins what is kept for the map only when there is a filter, and names no new parameter", () => {
  const plain = signalMentionsPopulationSqlV1(flags, map, {});
  assert.equal(plain, signalMentionsPopulationSqlV1(flags, null, { countries: ["MX"] }), "without a map there is nothing to filter by");
  assert.doesNotMatch(plain, /LEFT JOIN signal_mass_labeling_root_attributes kept/u);
  const filtered = signalMentionsPopulationSqlV1(flags, map.toUpperCase(), { countries: ["", "MX"], category_focus: ["about", "undetermined"] });
  assert.match(filtered, new RegExp(`LEFT JOIN signal_mass_labeling_root_attributes kept ON kept\\.map_id='${map}'::uuid AND kept\\.root_id=root\\.root_id`, "u"));
  assert.match(filtered, /AND COALESCE\(kept\.country,''\) IN \('','MX'\) AND \(COALESCE\(kept\.category_focus,'undetermined'\) IN \('about'\) OR \(COALESCE\(kept\.category_focus,'undetermined'\)='undetermined' AND \(EXISTS\(SELECT 1 FROM signal_mass_labeling_category_matches named WHERE named\.workspace_id=\$1::uuid AND named\.root_id=root\.root_id AND named\.matched/u);
  assert.match(filtered, /policy\.workspace_id=\$1::uuid\)\)\)\)\)\n\)$/u);
  assert.deepEqual(named(filtered), named(plain), "the filter is written into the statement: no parameter is added, so none can be misnumbered");
  assert.deepEqual([...new Set(named(filtered).filter(n=>n>8))], [13,14], "only language and author follow the four cursor and page parameters");
  // The join sits in the list the page, its total and its cursor are read from.
  assert.ok(filtered.indexOf("filtered_mentions AS") < filtered.indexOf("signal_mass_labeling_root_attributes kept"));
  assert.throws(() => signalMentionsPopulationSqlV1(flags, "not-a-map", { countries: ["MX"] }), /mention_attribute_map_invalid/u);
});

test("every statement of a page reads the same filtered population, with the parameters it always had", () => {
  const condition = signalMentionKeptConditionSqlV1(columns, { countries: ["MX"], category_focus: ["about", "undetermined"] })!;
  // The argument lists of the statements that read a page's population for a brand served from a map.
  const statements: Array<[string, (scope: unknown) => string]> = [
    ["overview", scope => signalWorkspacePopulationSqlV1(true, false, false, false, false, true, true, scope as never, true, true, false, false)],
    ["overview for monitoring", scope => signalWorkspacePopulationSqlV1(true, false, false, false, false, true, true, scope as never, true, true, false, true)],
    ["monitoring windows", scope => signalWorkspacePopulationSqlV1(true, false, false, false, false, undefined, true, scope as never, false, false, false, true)],
    ["topic detail", scope => signalWorkspacePopulationSqlV1(true, false, false, false, false, true, true, scope as never)],
    ["consumer evidence", scope => signalWorkspacePopulationSqlV1(true, false, false, true, false, undefined, true, scope as never)],
    ["membership evidence", scope => signalWorkspacePopulationSqlV1(true, false, false, true, false, true, true, scope as never)],
    ["interest evidence", scope => signalWorkspacePopulationSqlV1(true, true, false, false, false, true, true, scope as never)],
    ["consumer indicators", scope => signalWorkspacePopulationSqlV1(true, false, false, false, false, undefined, true, scope as never, false)]
  ];
  for (const [name, build] of statements) {
    const plain = build({ segment: "conversation", attributes: null }), filtered = build({ segment: "conversation", attributes: condition });
    assert.equal(build("conversation"), plain, `${name}: a bare segment reads what a scope without a filter reads`);
    assert.match(plain, /LEFT JOIN signal_mass_labeling_root_attributes attributes ON attributes\.map_id=frozen\.map_id AND attributes\.root_id=frozen\.root_id/u, name);
    assert.match(plain, /attributes\.country attribute_country,COALESCE\(attributes\.category_focus,'undetermined'\) category_focus,/u, name);
    assert.equal(filtered.split(condition).length - 1, 1, `${name}: the filter is applied once`);
    // It is applied where the period is, before the segment: what a page counts by segment adds up to what it shows.
    const at = filtered.indexOf(condition);
    assert.ok(at > filtered.indexOf("period_all_roots AS") && at < filtered.indexOf("period_roots AS"), name);
    assert.equal(filtered.replace(`\n    AND ${condition}`, ""), plain, `${name}: nothing else changes`);
    assert.deepEqual(named(filtered), named(plain), `${name}: no parameter is added`);
    assert.ok(Math.max(...named(filtered)) <= 6, `${name}: the population names its own six parameters and no more`);
  }
  // A brand that is not served from a map has no kept attributes: the statement is the one it always was.
  const legacy = signalWorkspacePopulationSqlV1(false, false, false, false, false, true, false, { segment: "all", attributes: condition } as never);
  assert.doesNotMatch(legacy, /signal_mass_labeling_root_attributes|attribute_country/u);
  assert.equal(legacy, signalWorkspacePopulationSqlV1(false, false, false, false, false, true, false, "all"));
});

test("the options of the filters carry the brand's own markets, read after the reader was checked and without a count", async () => {
  assert.deepEqual(signalBrandCountryCodesV1(["mx", " BR ", "MX", "Mexico", "", null, 3, "cl"]), ["MX", "BR", "CL"]);
  assert.deepEqual(signalBrandCountryCodesV1([]), []);
  assert.deepEqual(signalBrandCountryCodesV1(null), []);
  assert.deepEqual(signalBrandCountryCodesV1(undefined), []);
  // One brand, the one of the workspace asked for: the statement names a single parameter and counts nothing.
  assert.deepEqual(named(SIGNAL_WORKSPACE_BRAND_COUNTRIES_SQL_V1), [1]);
  assert.match(SIGNAL_WORKSPACE_BRAND_COUNTRIES_SQL_V1, /JOIN brands brand ON brand\.id=workspace\.brand_id WHERE workspace\.id=\$1::uuid/u);
  assert.doesNotMatch(SIGNAL_WORKSPACE_BRAND_COUNTRIES_SQL_V1, /count\(/iu);
  const source = await readFile(new URL("./signal-workspace-topics-serving.ts", import.meta.url), "utf8");
  const body = source.slice(source.indexOf("export async function loadSignalWorkspaceMentionAttributeOptionsV1"));
  const checked = body.indexOf('if (!capabilities.can_view) return fail("workspace_topics_forbidden", 403);');
  const read = body.indexOf("SIGNAL_WORKSPACE_BRAND_COUNTRIES_SQL_V1");
  assert.ok(checked > 0 && read > checked, "the brand is read only for a reader who may see the workspace");
  // A brand with nothing kept for its map still gets no control: the markets are read after that, not before.
  assert.ok(read > body.indexOf("if (!kept) return null;"));
});
