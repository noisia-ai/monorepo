import test from "node:test";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { applySignalListeningReviewV1, applySignalListeningRuleMergesV1, buildSignalListeningReviewPayloadV1, signalListeningPairQuestionV1, signalListeningPairVerdictV1, clusterSignalListeningOrphansV1, decideSignalListeningCycleStopV1,
  signalListeningReviewCostMicroUsdV1, SIGNAL_LISTENING_CYCLE_POLICY_V1 as policy, validateSignalListeningCatalogV1,
  buildSignalListeningPurityBatchesV1, decideSignalListeningPurityV1, signalListeningFisherOneSidedV1, signalListeningPurityClosedTopicsV1,
  signalListeningBinomialLowerTailV1, signalListeningControlCandidatesV1, signalListeningUnstableReadingsV1, readSignalListeningPurityVerdictsV1, signalListeningOrphanExamplesV1, signalListeningPlacementOptionsV1,
  signalListeningPlacementQuestionV1, signalListeningRequiredOrphanGroupsV1, SIGNAL_LISTENING_PLACEMENT_NONE_V1, SIGNAL_LISTENING_PURITY_SCHEMA_V1, SIGNAL_LISTENING_REVIEW_SCHEMA_V1,
  SIGNAL_LISTENING_REVIEW_SYSTEM_V1, SIGNAL_LISTENING_ROUND_LIMIT_V1, signalListeningClosingPlacementV1, SIGNAL_LISTENING_REVIEW_SCHEMA_ORPHANS_V1,
  SIGNAL_LISTENING_REVIEW_SYSTEM_ORPHANS_V1, signalListeningCatchAllTopicV1, signalListeningReviewPromptV1,
  type SignalListeningCatalogTopicV1, type SignalListeningCycleEvidenceV1 } from "./signal-listening-cycle-v1";

const topic = (topic_key: string, extra: Partial<SignalListeningCatalogTopicV1> = {}): SignalListeningCatalogTopicV1 => ({ topic_key,
  localization: { original_language: "pt-BR", original: { name: `${topic_key} pt`, definition: `Sobre ${topic_key}.` },
    en: { name: `${topic_key} en`, definition: `About ${topic_key}.` }, es: { name: `${topic_key} es`, definition: `Sobre ${topic_key}.` } },
  domain: "category", theme_key: null, origin: "discovery", human_locked: false, source_topic_keys: [], orphan_group_keys: [], ...extra });
const wording = (name: string) => ({ name, definition: `${name}: what it is and what it is not.` });
type Action = "keep" | "redefine" | "merge" | "new";
const proposal = (key: string, action: Action, sources: string[], extra: Record<string, unknown> = {}) => ({ key, action,
  source_topic_keys: sources, orphan_group_keys: [], domain: "category", theme_key: "taste", original_language: "pt-BR",
  original: wording(`${key} pt`), en: wording(`${key} en`), es: wording(`${key} es`), ...extra });
/** Builds the agent's answer: kept topics carry only key, domain and theme. */
const answer = (themeList: unknown[], items: Array<ReturnType<typeof proposal>>) => ({ themes: themeList,
  kept: items.filter(item => item.action === "keep").map(item => ({ key: item.key, domain: item.domain, theme_key: item.theme_key })),
  changed: items.filter(item => item.action !== "keep") });
const themes = [{ key: "taste", name_original: "Sabor", name_en: "Taste", name_es: "Sabor" }];
const catalog = [topic("bitter"), topic("bitterness"), topic("price"), topic("auction"), topic("ritual", { human_locked: true })];
const groups = [{ group_key: "orphans_1", roots: 120, cohesion: 0.6, examples: ["cold one after work"] }];
const evidence = (round: number, orphan_rate: number, twin_root_rate: number): SignalListeningCycleEvidenceV1 => ({ round, roots: 1000, category_roots: 500,
  orphan_roots: Math.round(orphan_rate * 500), orphan_rate, twin_roots: Math.round(twin_root_rate * 500), twin_root_rate, topics: [], twins: [] });

test("a review merges twins, redefines, adds from orphans and marks what is outside", () => {
  const result = applySignalListeningReviewV1({ catalog, orphan_groups: groups, output: answer(themes, [
    proposal("bitterness", "merge", ["bitter", "bitterness"]),
    proposal("price", "redefine", ["price"]),
    proposal("auction", "keep", ["auction"], { domain: "outside" }),
    proposal("after_work", "new", [], { orphan_group_keys: ["orphans_1"] }),
    proposal("ritual", "keep", ["ritual"]),
  ]) });
  assert.deepEqual(result.catalog.map(item => item.topic_key), ["after_work", "auction", "bitterness", "price", "ritual"]);
  assert.deepEqual(result.summary, { kept: 2, redefined: 1, merged: 1, created: 1, retired_by_merge: 1, outside: 1, adjacent: 0, themes: 1, merged_by_rule: 0 });
  assert.equal(result.map_changed, true);
  const merged = result.catalog.find(item => item.topic_key === "bitterness")!;
  assert.deepEqual(merged.source_topic_keys, ["bitter", "bitterness"]); assert.equal(merged.origin, "agent");
  // A kept topic keeps its wording, so its answers stay in the cache; only its place in the map changes.
  const kept = result.catalog.find(item => item.topic_key === "auction")!;
  assert.deepEqual(kept.localization, catalog[3]!.localization); assert.equal(kept.domain, "outside"); assert.equal(kept.theme_key, "taste");
  assert.deepEqual(result.catalog.find(item => item.topic_key === "after_work")!.orphan_group_keys, ["orphans_1"]);
});

test("a topic a person edited is frozen for the agent", () => {
  const result = applySignalListeningReviewV1({ catalog, orphan_groups: groups, output: answer(themes, [
    proposal("ritual", "redefine", ["ritual"]),
    proposal("everything", "merge", ["ritual", "price"]),
  ]) });
  const locked = result.catalog.find(item => item.topic_key === "ritual")!;
  assert.deepEqual(locked.localization, catalog[4]!.localization, "its wording is untouched");
  assert.equal(locked.human_locked, true);
  assert.deepEqual(result.rejected.map(item => item.reason), ["human_locked", "source_already_used"]);
  assert.ok(result.catalog.some(item => item.topic_key === "price"), "the other source of the refused merge is kept");
  assert.equal(result.map_changed, false);
});

test("a partial or sloppy answer never loses a topic", () => {
  const result = applySignalListeningReviewV1({ catalog, orphan_groups: groups, output: answer([], [
    proposal("bitter", "keep", []),
    proposal("Bad Key", "new", [], { orphan_group_keys: ["orphans_1"] }),
    proposal("ghost", "new", [], { orphan_group_keys: ["no_such_group"] }),
    proposal("price", "redefine", ["price"], { en: { name: "", definition: "" } }),
    proposal("bitterness", "merge", ["bitterness"]),
    proposal("bitterness", "redefine", ["bitter"]),
  ]) });
  assert.deepEqual(result.catalog.map(item => item.topic_key), catalog.map(item => item.topic_key).sort());
  assert.deepEqual(result.rejected.map(item => item.reason), ["key_invalid", "new_without_orphan_group", "wording_incomplete", "merge_needs_two_sources", "redefine_needs_its_own_key"]);
  assert.equal(result.map_changed, false);
  assert.equal(result.catalog.every(item => item.theme_key === null), true, "an unknown theme is not invented");
  assert.throws(() => applySignalListeningReviewV1({ catalog, orphan_groups: groups, output: { kept: "no" } }), /listening_review_output_invalid/);
});

test("the stop rule is the round limit, no change, or no improvement", () => {
  const decide = (current: SignalListeningCycleEvidenceV1, previous: SignalListeningCycleEvidenceV1 | null, map_changed = true) =>
    decideSignalListeningCycleStopV1({ policy, current, previous, map_changed }).reason;
  assert.equal(decide(evidence(1, 0.23, 0.08), null), "continue");
  assert.equal(decide(evidence(2, 0.15, 0.03), evidence(1, 0.23, 0.08)), "continue");
  assert.equal(decide(evidence(2, 0.225, 0.075), evidence(1, 0.23, 0.08)), "stagnation");
  assert.equal(decide(evidence(2, 0.229, 0.02), evidence(1, 0.23, 0.08)), "continue", "one of the two improving is enough");
  assert.equal(decide(evidence(2, 0.1, 0.01), evidence(1, 0.23, 0.08), false), "map_unchanged");
  // The loop has four rounds now (the store accepts round numbers up to 4); a cycle stored with three still stops at three.
  assert.equal(decide(evidence(3, 0.05, 0.01), evidence(2, 0.15, 0.03)), "continue");
  assert.equal(decide(evidence(4, 0.05, 0.01), evidence(3, 0.15, 0.03)), "max_rounds");
  const { improvement_on: _on, ...stop } = policy.stop;
  const old = { ...policy, stop: { ...stop, max_rounds: 3 as const } };
  assert.equal(decideSignalListeningCycleStopV1({ policy: old, current: evidence(3, 0.05, 0.01), previous: evidence(2, 0.15, 0.03), map_changed: true }).reason, "max_rounds");
  assert.equal(decide({ ...evidence(1, 0, 0), category_roots: 0, orphan_rate: null, twin_root_rate: null }, null), "no_category_population");
});

test("stagnation is measured on the posts without a category topic when both rounds carry it", () => {
  const withCategory = (round: number, orphan_rate: number, without: number) => ({ ...evidence(round, orphan_rate, 0.05), without_category_topic_rate: without });
  // Orphans fell by ten points because figurative use got an outside topic, but the category did not move: that is stagnation.
  assert.equal(decideSignalListeningCycleStopV1({ policy, current: withCategory(2, 0.4, 0.6), previous: withCategory(1, 0.5, 0.605), map_changed: true }).reason, "stagnation");
  // The category moved although the orphans barely did: the loop goes on.
  assert.equal(decideSignalListeningCycleStopV1({ policy, current: withCategory(2, 0.495, 0.55), previous: withCategory(1, 0.5, 0.6), map_changed: true }).reason, "continue");
  // A policy stored before the measure existed, or a round measured without it, compares the orphans as before.
  const { improvement_on: _on, ...stop } = policy.stop;
  assert.equal(decideSignalListeningCycleStopV1({ policy: { ...policy, stop }, current: withCategory(2, 0.4, 0.6), previous: withCategory(1, 0.5, 0.605), map_changed: true }).reason, "continue");
  assert.equal(decideSignalListeningCycleStopV1({ policy, current: withCategory(2, 0.4, 0.6), previous: evidence(1, 0.5, 0.05), map_changed: true }).reason, "continue");
});

test("the review payload carries the asked wording, the evidence and the locks", () => {
  const measured: SignalListeningCycleEvidenceV1 = { ...evidence(1, 0.2, 0.05), topics: [{ topic_key: "price", asked: 400, approved: 20, acceptance: 0.05,
    accepted_examples: ["too expensive"], rejected_examples: ["nice label"] }], twins: [{ left: "bitter", right: "bitterness", jointly_asked: 90, jointly_approved: 60,
    jaccard: 0.5, coapproval: 0.66, examples: ["so bitter"] }] };
  const payload = JSON.parse(buildSignalListeningReviewPayloadV1({ category: "sparkling water", question_language: "en", catalog, themes: [], evidence: measured,
    orphan_groups: groups, policy }));
  const price = payload.topics.find((item: { key: string }) => item.key === "price");
  assert.deepEqual([price.name, price.asked, price.accepted, price.weak], ["price en", 400, 20, true]);
  assert.equal(payload.topics.find((item: { key: string }) => item.key === "ritual").locked, true);
  assert.deepEqual(payload.possible_twins[0].topics, ["bitter", "bitterness"]);
  assert.equal(payload.orphan_groups[0].posts, 120);
  assert.equal(payload.population.without_any_topic, 100);
});

test("a catalog needs unique keys and three wordings", () => {
  assert.equal(validateSignalListeningCatalogV1(catalog).length, 5);
  assert.throws(() => validateSignalListeningCatalogV1([topic("a"), topic("a")]), /listening_catalog_invalid/);
  assert.throws(() => validateSignalListeningCatalogV1([{ ...topic("a"), domain: "elsewhere" }]), /listening_catalog_invalid/);
});

test("review cost follows the model price", () => {
  assert.equal(signalListeningReviewCostMicroUsdV1({ input_tokens: 100_000, output_tokens: 20_000 }), 600_000);
});

test("orphans are grouped by direction", () => {
  const dimensions = 3, axes = [[1, 0, 0], [0, 1, 0], [0, 0, 1]], vectors = new Float32Array(90 * dimensions);
  for (let row = 0; row < 90; row++) for (let d = 0; d < dimensions; d++) vectors[row * dimensions + d] = axes[row % 3]![d]! * (1 + row) + ((row * 7 + d * 3) % 5) * 0.02;
  const result = clusterSignalListeningOrphansV1({ vectors, dimensions, groups: 3 });
  assert.deepEqual([...result.sizes].sort(), [30, 30, 30]);
  for (let row = 3; row < 90; row++) assert.equal(result.assignments[row], result.assignments[row % 3], "same direction, same group whatever the length");
  assert.ok(Math.min(...result.similarities) > 0.99);
  assert.equal(clusterSignalListeningOrphansV1({ vectors: vectors.subarray(0, 6), dimensions, groups: 10 }).sizes.reduce((sum, size) => sum + size, 0), 2);
});

test("a kept topic drops its lineage and keeps its exact wording and its theme", () => {
  const spaced = topic("spaced", { source_topic_keys: ["older"], orphan_group_keys: ["orphans_1"], theme_key: "old_theme" });
  spaced.localization.en.definition = "About spaced. ";
  const before = [{ theme_key: "old_theme", name: { original: "Velho", en: "Old", es: "Viejo" } }];
  const result = applySignalListeningReviewV1({ catalog: [spaced, topic("other")], themes: before, orphan_groups: groups, output: answer(themes, [
    proposal("other", "keep", ["other"]) ]) });
  const kept = result.catalog.find(item => item.topic_key === "spaced")!;
  assert.deepEqual([kept.source_topic_keys, kept.orphan_group_keys], [[], []], "old lineage must not steer the next centroid");
  assert.equal(kept.localization.en.definition, "About spaced. ", "trimming would change the identity of an answered question");
  assert.equal(kept.theme_key, "old_theme", "a topic the answer does not mention keeps its theme");
  assert.deepEqual(result.themes.map(item => item.theme_key).sort(), ["old_theme", "taste"]);
});

test("a locked topic can be placed in a theme and a domain without touching its wording", () => {
  const result = applySignalListeningReviewV1({ catalog, orphan_groups: groups, output: answer(themes, [proposal("ritual", "keep", ["ritual"], { domain: "adjacent" })]) });
  const locked = result.catalog.find(item => item.topic_key === "ritual")!;
  assert.deepEqual([locked.domain, locked.theme_key, locked.human_locked], ["adjacent", "taste", true]);
  assert.deepEqual(locked.localization, catalog[4]!.localization);
});

// ---------- two levels of membership, and pairs settled by the classifier

const pair = (left: string, right: string, coapproval: number) => ({ left, right, jointly_asked: 100, jointly_approved: Math.round(coapproval * 100), jaccard: 0.3, coapproval, examples: [] });
const sizes = (values: Record<string, number>) => Object.entries(values).map(([topic_key, approved]) => ({ topic_key, asked: approved * 2, approved, acceptance: 0.5,
  accepted_examples: [], rejected_examples: [] }));
const chosen = (left: string, right: string, both: number, jaccard = 0.3) => ({ left, right, shared: 100, chose_left: 100 - both, chose_right: 0, chose_both: both, chose_neither: 0,
  both_share: both / 100, jaccard });
const measured = { topics: sizes({ bitter: 300, bitterness: 120, price: 80, auction: 10, ritual: 50 }) };

test("the default policy counts a member from 0.85, keeps 0.70 as probable and lets the classifier settle pairs", () => {
  assert.deepEqual([policy.approval, policy.probable, policy.twin.choice_coapproval, policy.twin.merge_both_share, policy.twin.merge_min_jaccard], [0.85, 0.7, 0.4, 0.5, 0.2]);
});

test("a pair accepted together very often is not merged on that signal: it is sent to the classifier", () => {
  const rules = { policy, evidence: { ...measured, twins: [pair("bitter", "bitterness", 0.55), pair("price", "auction", 0.1)] } };
  // The agent left both as they were: nothing is merged, and the pair still gets asked with the wording it has.
  const kept = applySignalListeningReviewV1({ catalog, orphan_groups: groups, rules, output: answer(themes, [
    proposal("bitter", "keep", ["bitter"]), proposal("bitterness", "keep", ["bitterness"])]) });
  assert.deepEqual([kept.catalog.length, kept.rule_merges, kept.probation], [5, [], [{ left: "bitter", right: "bitterness", jaccard: 0.3 }]]);
  assert.equal(kept.map_changed, true, "another round is needed to ask, although no wording changed");
  // The agent wrote contrast for both: same outcome, with the new wording.
  const contrasted = applySignalListeningReviewV1({ catalog, orphan_groups: groups, rules, output: answer(themes, [
    proposal("bitter", "redefine", ["bitter"]), proposal("bitterness", "redefine", ["bitterness"])]) });
  assert.deepEqual([contrasted.rule_merges, contrasted.probation, contrasted.summary.redefined], [[], [{ left: "bitter", right: "bitterness", jaccard: 0.3 }], 2]);
  // The agent merged them because they mean the same: there is no pair left to ask about.
  const merged = applySignalListeningReviewV1({ catalog, orphan_groups: groups, rules, output: answer(themes, [proposal("bitterness", "merge", ["bitter", "bitterness"])]) });
  assert.deepEqual([merged.probation, merged.summary.merged, merged.summary.merged_by_rule], [[], 1, 0]);
});

test("a settled pair merges only when most of its shared posts belong to both", () => {
  const evidence = { ...measured, twins: [pair("bitter", "bitterness", 0.6), pair("price", "auction", 0.5)],
    pair_choices: [chosen("bitter", "bitterness", 62), chosen("price", "auction", 15)] };
  const result = applySignalListeningReviewV1({ catalog, orphan_groups: groups, rules: { policy, evidence }, output: answer(themes, [
    proposal("bitter", "redefine", ["bitter"]), proposal("bitterness", "redefine", ["bitterness"])]) });
  assert.deepEqual(result.rule_merges, [{ stays: "bitter", folded: "bitterness", reason: "belongs_to_both" }], "the agent cannot keep apart what the classifier found to be one");
  assert.deepEqual(result.catalog.find(item => item.topic_key === "bitter")!.source_topic_keys, ["bitter", "bitterness"]);
  assert.ok(result.catalog.some(item => item.topic_key === "price") && result.catalog.some(item => item.topic_key === "auction"), "the pair that came apart stays apart");
  assert.deepEqual(result.probation, [], "a pair that was already settled is not asked again");
  const payload = JSON.parse(buildSignalListeningReviewPayloadV1({ category: "beer", question_language: "en", catalog, themes: [], orphan_groups: [], policy,
    evidence: { round: 2, roots: 10, category_roots: 5, orphan_roots: 1, orphan_rate: 0.2, twin_roots: 1, twin_root_rate: 0.2, topics: [],
      twins: [pair("price", "ritual", 0.5), pair("price", "auction", 0.5), pair("bitter", "price", 0.1)], pair_choices: evidence.pair_choices } }));
  assert.deepEqual(payload.possible_twins.map((item: { topics: string[]; must_merge?: boolean; needs_contrast?: boolean }) => [item.topics.join("+"), item.must_merge ?? false, item.needs_contrast ?? false]),
    [["bitter+bitterness", true, false], ["price+ritual", false, true], ["bitter+price", false, false]]);
});

test("the rule respects people's edits, follows chains by size, and does nothing for loops that started before it", () => {
  // A topic a person edited is never folded by the rule.
  const locked = applySignalListeningRuleMergesV1({ catalog, themes: [], policy, evidence: { ...measured, twins: [], pair_choices: [chosen("price", "ritual", 90)] } });
  assert.deepEqual([locked.rule_merges.length, locked.rejected.map(item => item.reason), locked.map_changed], [0, ["rule_merge_human_locked"], false]);
  // bitter (300) takes bitterness (50) in first; price (100) then meets what stands in its place: 350, not 50.
  const chain = applySignalListeningRuleMergesV1({ catalog, themes: [], policy, evidence: { topics: sizes({ bitter: 300, bitterness: 50, price: 100, auction: 10, ritual: 50 }),
    twins: [], pair_choices: [chosen("bitter", "bitterness", 80), chosen("bitterness", "price", 70)] } });
  assert.deepEqual(chain.rule_merges, [{ stays: "bitter", folded: "bitterness", reason: "belongs_to_both" }, { stays: "bitter", folded: "price", reason: "belongs_to_both" }]);
  assert.deepEqual(chain.catalog.find(item => item.topic_key === "bitter")!.source_topic_keys, ["bitter", "bitterness", "price"]);
  assert.deepEqual(chain.catalog.find(item => item.topic_key === "bitter")!.localization, catalog[0]!.localization, "the wording of the largest topic is the one that stays");
  // Posts that belong to both of two topics that barely overlap as a whole are real overlap, not one topic: no merge.
  const magnet = applySignalListeningRuleMergesV1({ catalog, themes: [], policy, evidence: { ...measured, twins: [], pair_choices: [chosen("bitter", "bitterness", 97, 0.04)] } });
  assert.deepEqual([magnet.rule_merges.length, magnet.catalog.length, magnet.map_changed], [0, 5, false]);
  // At the end of a loop every possible twin that was not asked about goes to the classifier as it is worded, whatever its line.
  const end = applySignalListeningRuleMergesV1({ catalog, themes: [], policy, evidence: { ...measured, twins: [pair("bitter", "bitterness", 0.9), pair("price", "auction", 0.2)] } });
  assert.deepEqual([end.rule_merges.length, end.probation.map(item => `${item.left}+${item.right}`), end.catalog.length], [0, ["bitter+bitterness", "price+auction"], 5]);
  // During the loop only the pairs accepted together very often are sent; the review writes contrast for the rest.
  const during = applySignalListeningReviewV1({ catalog, orphan_groups: groups, output: answer(themes, []), rules: { policy,
    evidence: { ...measured, twins: [pair("bitter", "bitterness", 0.9), pair("price", "auction", 0.2)] } } });
  assert.deepEqual(during.probation.map(item => `${item.left}+${item.right}`), ["bitter+bitterness"]);
  // One it already chose for is not asked again, and one of its topics folded by a merge is no longer a pair.
  const asked = applySignalListeningRuleMergesV1({ catalog, themes: [], policy, evidence: { ...measured,
    twins: [pair("bitter", "bitterness", 0.9), pair("bitterness", "price", 0.8)], pair_choices: [chosen("bitter", "bitterness", 80)] } });
  assert.deepEqual([asked.rule_merges.length, asked.probation.length], [1, 0]);
  // A policy without the rule never asks nor merges on its own.
  const { choice_coapproval: _ask, merge_both_share: _share, ...twin } = policy.twin;
  const old = applySignalListeningReviewV1({ catalog, orphan_groups: groups, output: answer(themes, []), rules: { policy: { ...policy, twin },
    evidence: { ...measured, twins: [pair("bitter", "bitterness", 0.9)], pair_choices: [chosen("bitter", "bitterness", 90)] } } });
  assert.deepEqual([old.rule_merges.length, old.probation.length, old.map_changed], [0, 0, false]);
});

test("the pair question asks which of the two a post belongs to, and its answer decides both memberships", () => {
  const left = { topic_key: "bitter", name: "Bitter", definition: "About bitterness as taste, not as a mood." };
  const right = { topic_key: "price", name: "Price", definition: "About what it costs, not what it tastes like." };
  const question = signalListeningPairQuestionV1("jev-1.13.0", left, right);
  assert.equal(question.kind, "choice");
  assert.equal(question.label, "pair:bitter+price");
  assert.match(question.question_digest, /^sha256:[0-9a-f]{64}$/u);
  assert.deepEqual(Object.keys((question.wire as { criteria: Record<string, string> }).criteria), ["left", "right", "both", "neither"]);
  // Neither is said to be a valid answer: the first wording never got it, and blind judges gave it to one post in five.
  assert.match((question.wire as { instructions: { question: string } }).instructions.question, /Choose neither when it meets neither definition: that is a valid answer/u);
  // New wording on either side is a new question; the same wording is the same question.
  assert.notEqual(signalListeningPairQuestionV1("jev-1.13.0", { ...left, definition: "Anything bitter." }, right).question_digest, question.question_digest);
  assert.equal(signalListeningPairQuestionV1("jev-1.13.0", left, right).question_digest, question.question_digest);
  assert.deepEqual(["left", "right", "both", "neither", "other", null].map(choice => signalListeningPairVerdictV1(choice)),
    [{ left: true, right: false }, { left: false, right: true }, { left: true, right: true }, { left: false, right: false }, null, null]);
});

test("a topic remembers every topic folded into it, so what people corrected on them is not lost", () => {
  // By the rule: bitter takes bitterness in, then price.
  const chain = applySignalListeningRuleMergesV1({ catalog, themes: [], policy, evidence: { topics: sizes({ bitter: 300, bitterness: 50, price: 100, auction: 10, ritual: 50 }),
    twins: [], pair_choices: [chosen("bitter", "bitterness", 80), chosen("bitterness", "price", 70)] } });
  assert.deepEqual(chain.catalog.find(item => item.topic_key === "bitter")!.folded_keys, ["bitterness", "price"]);
  // A later round keeps the memory although the topic starts it without lineage.
  const later = applySignalListeningReviewV1({ catalog: chain.catalog, orphan_groups: groups, output: answer(themes, []) });
  const kept = later.catalog.find(item => item.topic_key === "bitter")!;
  assert.deepEqual([kept.source_topic_keys, kept.folded_keys], [[], ["bitterness", "price"]]);
  // By the agent: a merge under a new key remembers its sources and what they already held.
  const merged = applySignalListeningReviewV1({ catalog: chain.catalog, orphan_groups: groups,
    output: answer(themes, [proposal("taste_and_cost", "merge", ["bitter", "auction"])]) });
  assert.deepEqual(merged.catalog.find(item => item.topic_key === "taste_and_cost")!.folded_keys, ["auction", "bitter", "bitterness", "price"]);
  // A topic nothing was folded into carries no such list.
  assert.equal(chain.catalog.find(item => item.topic_key === "auction")!.folded_keys, undefined);
});

// ---------- R19: every large orphan group gets a destination

const orphanGroups = [
  { group_key: "orphans_1", roots: 600, cohesion: 0.48, examples: ["used as a nickname for a rival team"] },
  { group_key: "orphans_2", roots: 250, cohesion: 0.7, examples: ["a refill that lasts the whole week"] },
  { group_key: "orphans_3", roots: 100, cohesion: 0.6, examples: ["random chatter"] },
  { group_key: "orphans_4", roots: 50, cohesion: 0.65, examples: ["the bottle cap breaks"] },
];
const outsideTopic = (key: string, extra: Partial<SignalListeningCatalogTopicV1> = {}) => topic(key, { domain: "outside", ...extra });
const withGroups = (items: Array<ReturnType<typeof proposal>>, destinations: unknown) => ({ ...answer(themes, items), orphan_groups: destinations });

test("the largest groups that hold most of the orphans must get a destination, and the review is told which", () => {
  assert.deepEqual(signalListeningRequiredOrphanGroupsV1(orphanGroups, 0.8), ["orphans_1", "orphans_2"]);
  assert.deepEqual(signalListeningRequiredOrphanGroupsV1(orphanGroups, 0.9), ["orphans_1", "orphans_2", "orphans_3"]);
  assert.deepEqual(signalListeningRequiredOrphanGroupsV1(orphanGroups, undefined), [], "a policy without the rule marks nothing");
  const payload = JSON.parse(buildSignalListeningReviewPayloadV1({ category: "sparkling water", question_language: "en", catalog, themes: [], policy,
    evidence: evidence(1, 0.5, 0.05), orphan_groups: [...orphanGroups].reverse() }));
  assert.deepEqual(payload.orphan_groups.map((group: { key: string; cohesion: number; needs_destination?: boolean }) => [group.key, group.cohesion, group.needs_destination ?? false]),
    [["orphans_1", 0.48, true], ["orphans_2", 0.7, true], ["orphans_3", 0.6, false], ["orphans_4", 0.65, false]], "largest first, with how alike its posts are");
  // The answer is asked for the destinations right after the themes, before any topic is written.
  assert.deepEqual(SIGNAL_LISTENING_REVIEW_SCHEMA_ORPHANS_V1.required, ["themes", "orphan_groups", "changed", "kept"]);
  assert.deepEqual(Object.keys(SIGNAL_LISTENING_REVIEW_SCHEMA_ORPHANS_V1.properties), ["themes", "orphan_groups", "changed", "kept"]);
  // Words of the category used in another sense get an outside topic, not nothing; and a new topic is never the category in general.
  assert.doesNotMatch(SIGNAL_LISTENING_REVIEW_SYSTEM_ORPHANS_V1, /Vocabulary of the category alone is not a topic/u);
  assert.match(SIGNAL_LISTENING_REVIEW_SYSTEM_ORPHANS_V1, /outside: the posts use the words of the category in another sense/u);
  assert.match(SIGNAL_LISTENING_REVIEW_SYSTEM_ORPHANS_V1, /in sentence case in every language/u);
  assert.doesNotMatch(SIGNAL_LISTENING_REVIEW_SYSTEM_V1, /sentence case/u, "loops stored before orphan destinations keep their prompt byte for byte");
  assert.match(SIGNAL_LISTENING_REVIEW_SYSTEM_ORPHANS_V1, /A new topic names a specific theme or use; it is never the category in general/u);
  assert.deepEqual(signalListeningReviewPromptV1(policy), { system: SIGNAL_LISTENING_REVIEW_SYSTEM_ORPHANS_V1, schema: SIGNAL_LISTENING_REVIEW_SCHEMA_ORPHANS_V1 });
});

test("loose groups are shown with more examples; a stored policy without the rule keeps eight", () => {
  assert.equal(signalListeningOrphanExamplesV1(policy.orphan, 0.5), 16);
  assert.equal(signalListeningOrphanExamplesV1(policy.orphan, 0.55), 8, "the line itself is not loose");
  const { loose_cohesion: _line, examples_loose: _more, ...old } = policy.orphan;
  assert.equal(signalListeningOrphanExamplesV1(old, 0.2), 8);
});

test("a review sends figurative use to an outside topic that stays visible, the category to a new topic, and noise nowhere", () => {
  const rules = { policy, evidence: { topics: [], twins: [] } };
  const result = applySignalListeningReviewV1({ catalog: [...catalog, outsideTopic("games")], orphan_groups: orphanGroups, rules, output: withGroups([
    proposal("nickname_use", "new", [], { orphan_group_keys: ["orphans_1"], domain: "outside" }),
    proposal("weekly_refill", "new", [], { orphan_group_keys: ["orphans_2"] }),
  ], [
    { key: "orphans_1", disposition: "outside", topic_key: "nickname_use" },
    { key: "orphans_2", disposition: "new", topic_key: "weekly_refill" },
    { key: "orphans_3", disposition: "noise", topic_key: "" },
  ]) });
  const outside = result.catalog.find(item => item.topic_key === "nickname_use")!;
  assert.deepEqual([outside.domain, outside.from_outside_disposition, outside.orphan_group_keys], ["outside", true, ["orphans_1"]]);
  assert.equal(result.catalog.find(item => item.topic_key === "weekly_refill")!.from_outside_disposition, undefined);
  assert.deepEqual(result.dispositions!.groups.map(group => [group.group_key, group.disposition, group.applied, group.reason ?? null]),
    [["orphans_1", "outside", true, null], ["orphans_2", "new", true, null], ["orphans_3", "noise", true, null], ["orphans_4", null, false, "missing"]]);
  assert.deepEqual([result.dispositions!.required, result.dispositions!.missing_required, result.dispositions!.covered_share], [["orphans_1", "orphans_2"], [], 0.95]);
  assert.equal(result.summary.outside, 2, "the outside topic is counted with the others, hidden only by default");
});

test("a destination that breaks a rule is reported, never invented, and a malformed list never loses the review", () => {
  const rules = { policy, evidence: { topics: [], twins: [] } };
  const result = applySignalListeningReviewV1({ catalog: [...catalog, outsideTopic("games")], orphan_groups: orphanGroups, rules, output: withGroups([
    proposal("refill", "new", [], { orphan_group_keys: ["orphans_2"] }),
  ], [
    { key: "orphans_1", disposition: "outside", topic_key: "price" },
    { key: "orphans_2", disposition: "outside", topic_key: "refill" },
    { key: "orphans_2", disposition: "noise", topic_key: "" },
    { key: "orphans_9", disposition: "noise", topic_key: "" },
    { key: "orphans_3", disposition: "maybe", topic_key: "" },
    "not an entry", null,
  ]) });
  assert.deepEqual(result.dispositions!.groups.slice(0, 2).map(group => [group.group_key, group.applied, group.reason ?? null]),
    [["orphans_1", false, "target_not_outside"], ["orphans_2", true, null]]);
  // Every group the new topic was built on went outside: the topic is outside, whatever the answer labelled it.
  assert.deepEqual(result.dispositions!.set_outside, ["refill"]);
  assert.equal(result.catalog.find(item => item.topic_key === "refill")!.domain, "outside");
  assert.deepEqual(result.dispositions!.missing_required, ["orphans_1"]);
  assert.deepEqual(result.rejected.map(item => item.reason).sort(),
    ["disposition_group_unknown", "disposition_group_unknown", "disposition_group_unknown", "disposition_invalid", "disposition_repeated"]);
  // An answer without destinations still applies; its new topics imply the destination of their groups.
  const older = applySignalListeningReviewV1({ catalog, orphan_groups: orphanGroups, rules, output: answer(themes, [proposal("refill", "new", [], { orphan_group_keys: ["orphans_2"] })]) });
  assert.deepEqual(older.dispositions!.groups.find(group => group.group_key === "orphans_2"), { group_key: "orphans_2", roots: 250, disposition: "new", topic_key: "refill",
    implied: true, applied: true });
  assert.deepEqual(applySignalListeningReviewV1({ catalog, orphan_groups: orphanGroups, rules, output: { ...answer(themes, []), orphan_groups: "none" } }).dispositions!.missing_required,
    ["orphans_1", "orphans_2"]);
  // Without the rules of a loop with destinations, nothing is read from them.
  assert.equal(applySignalListeningReviewV1({ catalog, orphan_groups: orphanGroups, output: withGroups([], [{ key: "orphans_1", disposition: "noise", topic_key: "" }]) })
    .dispositions, undefined);
});

test("a group can join an existing topic: its centre moves towards the group, so the loop asks again", () => {
  const rules = { policy, evidence: { topics: [], twins: [] } };
  const result = applySignalListeningReviewV1({ catalog: [...catalog, outsideTopic("games")], orphan_groups: orphanGroups, rules, output: withGroups([],
    [{ key: "orphans_1", disposition: "outside", topic_key: "games" }, { key: "orphans_4", disposition: "new", topic_key: "price" },
      { key: "orphans_2", disposition: "new", topic_key: "games" }]) });
  const games = result.catalog.find(item => item.topic_key === "games")!;
  assert.deepEqual([games.orphan_group_keys, games.from_outside_disposition, games.localization], [["orphans_1"], true, outsideTopic("games").localization]);
  assert.deepEqual(result.catalog.find(item => item.topic_key === "price")!.orphan_group_keys, ["orphans_4"]);
  assert.equal(result.dispositions!.groups.find(group => group.group_key === "orphans_2")!.reason, "target_is_outside");
  assert.deepEqual([result.dispositions!.joined, result.map_changed], [["games", "price"], true]);
  // The mark travels with the topic while it stays outside, and is dropped if a later review places it in the category.
  const later = applySignalListeningReviewV1({ catalog: result.catalog, orphan_groups: [], rules, output: answer(themes, [proposal("games", "keep", ["games"], { domain: "outside" })]) });
  assert.equal(later.catalog.find(item => item.topic_key === "games")!.from_outside_disposition, true);
  const moved = applySignalListeningReviewV1({ catalog: result.catalog, orphan_groups: [], rules, output: answer(themes, [proposal("games", "keep", ["games"], { domain: "category" })]) });
  assert.equal(moved.catalog.find(item => item.topic_key === "games")!.from_outside_disposition, undefined);
  assert.throws(() => validateSignalListeningCatalogV1([{ ...topic("a"), from_outside_disposition: false }]), /listening_catalog_invalid/);
});

// ---------- R19: placing the orphans just below the line

test("the default policy places orphans from 0.50 among three topics and judges purity on fifteen posts per side", () => {
  assert.deepEqual([policy.placement, policy.purity?.sample, policy.purity?.max_drop, policy.stop.max_rounds, policy.stop.improvement_on, policy.orphan.disposition_coverage],
    [{ min_probability: 0.5, options: 3 }, 15, 0.05, 4, "without_category_topic", 0.8]);
  assert.equal(SIGNAL_LISTENING_ROUND_LIMIT_V1, 4);
});

test("a post is asked to place only when it holds no topic and its likeliest topic reached the line", () => {
  const place = policy.placement!, same = (key: string) => [key];
  assert.deepEqual(signalListeningPlacementOptionsV1(place, [{ topic_key: "price", probability: 0.62, ok: false }, { topic_key: "bitter", probability: 0.4, ok: false },
    { topic_key: "auction", probability: 0.05, ok: false }, { topic_key: "ritual", probability: 0.3, ok: false }], same), ["bitter", "price", "ritual"], "three likeliest, in key order");
  assert.equal(signalListeningPlacementOptionsV1(place, [{ topic_key: "price", probability: 0.49, ok: false }], same), null, "below the line");
  assert.equal(signalListeningPlacementOptionsV1(place, [{ topic_key: "price", probability: 0.62, ok: false }, { topic_key: "bitter", probability: 0.9, ok: true }], same), null,
    "a member is not an orphan");
  assert.equal(signalListeningPlacementOptionsV1(place, [], same), null);
  // A topic folded into another in this round is offered as the topic that stands for it now; a key that would read as `none` is never offered.
  assert.deepEqual(signalListeningPlacementOptionsV1(place, [{ topic_key: "old", probability: 0.7, ok: false }, { topic_key: "none", probability: 0.6, ok: false },
    { topic_key: "price", probability: 0.55, ok: false }, { topic_key: "gone", probability: 0.52, ok: false }],
    key => key === "old" ? ["bitterness"] : key === "gone" ? [] : [key]), ["bitterness", "price"]);
});

test("the placement question offers k topics and none, and is one question for the same topics whatever their order", () => {
  const worded = (topic_key: string) => ({ topic_key, name: `${topic_key} name`, definition: `About ${topic_key}, not about anything else.` });
  const question = signalListeningPlacementQuestionV1("jev-1.13.0", [worded("price"), worded("bitter"), worded("ritual")]);
  assert.equal(question.kind, "choice");
  assert.equal(question.label, "place:bitter+price+ritual");
  const criteria = (question.wire as { criteria: Record<string, string> }).criteria;
  assert.deepEqual(Object.keys(criteria), ["bitter", "price", "ritual", SIGNAL_LISTENING_PLACEMENT_NONE_V1]);
  assert.equal(criteria.price, "price name: About price, not about anything else.");
  assert.match((question.wire as { instructions: { question: string } }).instructions.question, /Choose none when it meets none of the definitions: that is a valid answer/u);
  assert.equal(signalListeningPlacementQuestionV1("jev-1.13.0", [worded("ritual"), worded("price"), worded("bitter")]).question_digest, question.question_digest);
  assert.notEqual(signalListeningPlacementQuestionV1("jev-1.13.0", [worded("price"), worded("bitter")]).question_digest, question.question_digest);
  assert.notEqual(signalListeningPlacementQuestionV1("jev-1.13.0", [{ ...worded("price"), definition: "Anything." }, worded("bitter"), worded("ritual")]).question_digest,
    question.question_digest, "new wording of any option is a new question");
  assert.throws(() => signalListeningPlacementQuestionV1("jev-1.13.0", []), /listening_placement_invalid/);
  assert.throws(() => signalListeningPlacementQuestionV1("jev-1.13.0", [worded("none")]), /listening_placement_invalid/);
  // The pair question is untouched: answers already paid for keep their identity.
  assert.deepEqual(Object.keys((signalListeningPairQuestionV1("jev-1.13.0", worded("bitter"), worded("price")).wire as { criteria: Record<string, string> }).criteria),
    ["left", "right", "both", "neither"]);
});

// ---------- R19: purity by a blind sample

const posts = (topic_key: string, side: "sample" | "control", count: number) => Array.from({ length: count }, (_, index) =>
  ({ root_id: `${topic_key}-${side}-${index}`, text: `post ${index} about ${topic_key}`, side }));
const judgedTopic = (topic_key: string, sample: number, control: number) => ({ topic_key, name: topic_key, definition: `About ${topic_key}.`,
  posts: [...posts(topic_key, "sample", sample), ...posts(topic_key, "control", control)] });

test("purity calls keep a topic's posts together, hide which were placed, and have stable keys", () => {
  const batches = buildSignalListeningPurityBatchesV1({ posts_per_call: 60, topics: [judgedTopic("price", 15, 15), judgedTopic("bitter", 15, 15), judgedTopic("ritual", 10, 0),
    judgedTopic("empty", 0, 0)] });
  assert.deepEqual(batches.map(batch => [...new Set(batch.items.map(item => item.topic_key))].sort()), [["bitter", "price"], ["ritual"]]);
  const payload = JSON.parse(batches[0]!.payload);
  assert.deepEqual(Object.keys(payload.posts[0]).sort(), ["id", "text", "topic"], "the judge never sees whether a post was placed");
  assert.deepEqual(payload.posts.map((post: { id: string }) => post.id), batches[0]!.items.map(item => item.id));
  assert.ok(batches[0]!.items.slice(0, 15).some(item => item.side === "control") && batches[0]!.items.slice(0, 15).some(item => item.side === "sample"), "sides are mixed");
  const again = buildSignalListeningPurityBatchesV1({ posts_per_call: 60, topics: [judgedTopic("bitter", 15, 15), judgedTopic("price", 15, 15), judgedTopic("ritual", 10, 0)] });
  assert.deepEqual(again.map(batch => batch.batch_key), batches.map(batch => batch.batch_key), "a restart finds the stored answer again");
  assert.match(batches[0]!.batch_key, /^purity_[0-9a-f]{24}$/u);
  assert.deepEqual(SIGNAL_LISTENING_PURITY_SCHEMA_V1.properties.verdicts.items.properties.fit.enum, ["yes", "partial", "no"]);
  // The topics that placed the most posts are judged first: if the budget ends before the calls do, the least is lost.
  const weighed = buildSignalListeningPurityBatchesV1({ posts_per_call: 30, topics: [{ ...judgedTopic("bitter", 15, 15), weight: 3 }, { ...judgedTopic("price", 15, 15), weight: 200 },
    { ...judgedTopic("ritual", 15, 15), weight: 40 }, judgedTopic("zest", 15, 15)] });
  assert.deepEqual(weighed.map(batch => batch.items[0]!.topic_key), ["price", "ritual", "bitter", "zest"]);
});

test("purity verdicts are read tolerantly and a batch stays only if it fits about as well as the topic's own members", () => {
  const [batch] = buildSignalListeningPurityBatchesV1({ posts_per_call: 200, topics: [judgedTopic("price", 10, 10), judgedTopic("bitter", 10, 10),
    judgedTopic("ritual", 10, 0), judgedTopic("fresh", 20, 0), judgedTopic("unread", 10, 10)] });
  const items = batch!.items, fit = (topic_key: string, side: "sample" | "control", yes: number) => items.filter(item => item.topic_key === topic_key && item.side === side)
    .map((item, index) => ({ id: item.id, fit: index < yes ? "yes" : index === yes ? "partial" : "no" }));
  const output = { verdicts: [...fit("price", "sample", 8), ...fit("price", "control", 8), ...fit("bitter", "sample", 5), ...fit("bitter", "control", 9),
    ...fit("ritual", "sample", 7), ...fit("fresh", "sample", 18), { id: "p999", fit: "yes" }, { id: items[0]!.id, fit: "no" }, { id: "x", fit: "maybe" }, null] };
  const verdicts = readSignalListeningPurityVerdictsV1(output, items);
  assert.equal(verdicts.size, 70, "unknown, repeated and malformed verdicts are ignored");
  assert.equal(readSignalListeningPurityVerdictsV1("not json", items).size, 0);
  const decided = decideSignalListeningPurityV1({ policy: policy.purity!, items, verdicts, topics: [
    { topic_key: "price", kind: "placed", members: 300, placed: 40 }, { topic_key: "bitter", kind: "placed", members: 100, placed: 30 },
    { topic_key: "ritual", kind: "placed", members: 0, placed: 10 }, { topic_key: "fresh", kind: "new", members: 50, placed: 0 },
    { topic_key: "unread", kind: "placed", members: 80, placed: 12 }] });
  const by = new Map(decided.topics.map(topic => [topic.topic_key, topic]));
  assert.deepEqual([by.get("price")!.kept, by.get("price")!.reason, by.get("price")!.sample], [true, "fits_like_control", { judged: 10, yes: 8, partial: 1 }]);
  assert.deepEqual([by.get("bitter")!.kept, by.get("bitter")!.reason], [false, "below_floor"], "50 % of it fits: the floor is read first");
  // The loops before the exact test compared with the control alone, and said so.
  const { clearly_below: _test, close_rejected: _close, ...compared } = policy.purity!;
  assert.deepEqual(decideSignalListeningPurityV1({ policy: compared, items, verdicts, topics: [{ topic_key: "bitter", kind: "placed", members: 100, placed: 30 }] }).topics
    .map(topic => [topic.kept, topic.reason, topic.p_value]), [[false, "below_control", undefined]], "50 % against 90 % of its members");
  assert.deepEqual([by.get("ritual")!.kept, by.get("ritual")!.reason], [true, "fits_floor"], "no member of its own: held to the floor");
  assert.deepEqual([by.get("fresh")!.kept, by.get("fresh")!.reason, by.get("fresh")!.sample_yes_rate], [null, "measured", 0.9]);
  assert.deepEqual([by.get("unread")!.kept, by.get("unread")!.reason], [false, "not_judged"]);
  // Before: members only (price 300 × 0.8, bitter 100 × 0.9). After: plus the kept batches (price 40 × 0.8, ritual 10 × 0.7) and the new
  // topic (50 × 0.9); the dropped bitter batch adds nothing.
  assert.equal(Math.round(decided.map_purity_before! * 10_000), Math.round((300 * 0.8 + 100 * 0.9) / 400 * 10_000));
  assert.equal(Math.round(decided.map_purity_after! * 10_000), Math.round((300 * 0.8 + 100 * 0.9 + 40 * 0.8 + 10 * 0.7 + 50 * 0.9) / 500 * 10_000));
  // The floor is absolute. A batch with six in ten fitting does not stay because the members of its topic fit no better;
  // the first loops of R19, without `absolute_floor`, kept it. At the floor exactly it stays.
  const poor = (yes: number, purity = policy.purity!) => {
    const own = [...Array.from({ length: 10 }, (_, index) => ({ id: `s${index}`, topic_key: "loose", root_id: `s${index}`, side: "sample" as const })),
      ...Array.from({ length: 10 }, (_, index) => ({ id: `c${index}`, topic_key: "loose", root_id: `c${index}`, side: "control" as const }))];
    return decideSignalListeningPurityV1({ policy: purity, items: own, topics: [{ topic_key: "loose", kind: "placed", members: 100, placed: 40 }],
      verdicts: new Map(own.map(item => [item.id, Number(item.id.slice(1)) < (item.side === "sample" ? yes : 5) ? "yes" as const : "partial" as const])) }).topics[0]!;
  };
  assert.deepEqual([poor(6).kept, poor(6).reason, poor(6).control_yes_rate], [false, "below_floor", 0.5]);
  assert.deepEqual([poor(7).kept, poor(7).reason], [true, "fits_like_control"]);
  assert.deepEqual([poor(6, { ...policy.purity!, absolute_floor: undefined }).kept, poor(6, { ...policy.purity!, absolute_floor: undefined }).reason], [true, "fits_like_control"]);
  assert.equal(policy.purity!.absolute_floor, true);
  // Exactly five points below the control is still kept: the comparison is not decided by a rounding hair.
  const edge = decideSignalListeningPurityV1({ policy: { ...policy.purity!, max_drop: 0.1 }, items, verdicts, topics: [{ topic_key: "price", kind: "placed", members: 10, placed: 10 }] });
  assert.equal(edge.topics[0]!.kept, true);
});

test("a loop that ends, also after a first review that changed nothing, places its orphans once when placement is on and the budget pays", () => {
  const closing = (change: Partial<Parameters<typeof signalListeningClosingPlacementV1>[0]>) => signalListeningClosingPlacementV1({ policy, orphan_roots: 120, round_no: 1,
    remaining_micro_usd: 600_000, purity_reserve_micro_usd: 500_000, ...change });
  // Placement never runs in the first round: a loop that stops after its first review places only through this pass.
  assert.equal(closing({}), true);
  assert.equal(closing({ policy: { ...policy, placement: undefined } }), false, "placement off");
  assert.equal(closing({ orphan_roots: 0 }), false, "no orphans left");
  assert.equal(closing({ round_no: SIGNAL_LISTENING_ROUND_LIMIT_V1 }), false, "no round fits after the last one");
  assert.equal(closing({ remaining_micro_usd: 549_999 }), false, "the pass and its purity sample do not fit");
  assert.equal(closing({ remaining_micro_usd: 50_000, purity_reserve_micro_usd: 0 }), true, "without a purity rule only the pass is paid");
});

// ---------- R19 review of H4: loops stored before, and the category in general

test("a loop stored before orphan destinations is reviewed with develop's prompt, schema and payload, byte for byte", () => {
  const sha = (value: string) => createHash("sha256").update(value).digest("hex").slice(0, 16);
  const { placement: _placement, purity: _purity, ...rest } = policy;
  const old = { ...rest, orphan: { min_roots_to_regroup: 200, roots_per_group: 250, min_group: 25, max_groups: 40, examples: 8 }, stop: { max_rounds: 3 as const, min_improvement: 0.01 } };
  // Hashes taken from develop before R19: its prompt, its schema and its payload for this map.
  const prompt = signalListeningReviewPromptV1(old);
  assert.equal(prompt.system, SIGNAL_LISTENING_REVIEW_SYSTEM_V1);
  assert.equal(prompt.schema, SIGNAL_LISTENING_REVIEW_SCHEMA_V1);
  assert.equal(sha(prompt.system), "adcbd5fe14c01b1e");
  assert.equal(sha(JSON.stringify(prompt.schema)), "89298d255faf777c");
  const small = (topic_key: string) => ({ ...topic(topic_key), localization: { original_language: "pt-BR", original: { name: `${topic_key} pt`, definition: `Sobre ${topic_key}.` },
    en: { name: `${topic_key} en`, definition: `About ${topic_key}.` }, es: { name: `${topic_key} es`, definition: `Sobre ${topic_key}.` } } });
  const payload = buildSignalListeningReviewPayloadV1({ category: "sparkling water", question_language: "en", catalog: [small("bitter"), small("price")], themes: [],
    evidence: evidence(1, 0.5, 0.05), policy: old, orphan_groups: [{ group_key: "orphans_2", roots: 250, cohesion: 0.7, examples: ["b"] },
      { group_key: "orphans_1", roots: 600, cohesion: 0.48, examples: ["a"] }] });
  assert.equal(sha(payload), "110f9866a952f434");
  // Its answer is applied as before: no destinations read, no topic refused for being the category.
  const result = applySignalListeningReviewV1({ catalog, orphan_groups: orphanGroups, rules: { policy: old, evidence: { topics: [], twins: [] },
    scope: { category: "sparkling water", lexicon_terms: ["sparkling water"] } }, output: withGroups([proposal("sparkling_water", "new", [], { orphan_group_keys: ["orphans_1"] })],
    [{ key: "orphans_1", disposition: "noise", topic_key: "" }]) });
  assert.equal(result.dispositions, undefined);
  assert.ok(result.catalog.some(item => item.topic_key === "sparkling_water"));
});

test("a new topic that only names the category or its lexicon is refused as a catch-all", () => {
  const scope = { category: "agua con gas", lexicon_terms: ["agua mineral", "sparkling water", "seltzer"] };
  const worded = (name: string, definition: string) => ({ name, definition });
  const specific = worded("Price of sparkling water", "Posts about how much sparkling water costs or whether it is worth its price.");
  const only = (key: string, ...wordings: Array<{ name: string; definition: string }>) => signalListeningCatchAllTopicV1({ key, wordings: wordings.length ? wordings : [specific], ...scope });
  assert.equal(only("sparkling_water"), true, "the key is the lexicon");
  assert.equal(only("sparkling_water_general"), true, "and a word that says nothing");
  assert.equal(only("seltzer_posts"), true);
  assert.equal(only("water_price", worded("Agua con gas en general", "Publicaciones sobre agua con gas.")), true, "a name or definition in another language");
  assert.equal(only("water_price", worded("Sparkling water price", "Posts that mention sparkling water.")), true, "a definition that is only the category");
  assert.equal(only("sparkling_water_price"), false);
  assert.equal(only("seltzer_cocktails", worded("Seltzer in cocktails", "Posts about mixing seltzer into cocktails or long drinks.")), false);
  // In a review with destinations the proposal is refused, and its groups are reported without a destination.
  const rules = { policy, evidence: { topics: [], twins: [] }, scope };
  const result = applySignalListeningReviewV1({ catalog, orphan_groups: orphanGroups, rules, output: withGroups([
    proposal("sparkling_water", "new", [], { orphan_group_keys: ["orphans_1"], original: worded("Agua con gas", "Todo sobre agua con gas."),
      en: worded("Sparkling water", "Everything about sparkling water."), es: worded("Agua con gas", "Todo sobre agua con gas.") }),
    proposal("seltzer_cocktails", "new", [], { orphan_group_keys: ["orphans_2"], en: worded("Seltzer in cocktails", "Posts about mixing seltzer into cocktails.") }),
  ], [{ key: "orphans_1", disposition: "new", topic_key: "sparkling_water" }, { key: "orphans_2", disposition: "new", topic_key: "seltzer_cocktails" }]) });
  assert.deepEqual(result.rejected.filter(item => item.reason === "catch_all"), [{ key: "sparkling_water", reason: "catch_all" }]);
  assert.equal(result.catalog.some(item => item.topic_key === "sparkling_water"), false);
  assert.ok(result.catalog.some(item => item.topic_key === "seltzer_cocktails"));
  assert.equal(result.dispositions!.groups.find(group => group.group_key === "orphans_1")!.reason, "target_unknown");
});

test("a topic the last review created whose own members fit it under the floor is withdrawn in the first round it is in", () => {
  const items = [...Array.from({ length: 10 }, (_, index) => ({ id: `n${index}`, topic_key: "general_talk", root_id: `n${index}`, side: "sample" as const })),
    ...Array.from({ length: 10 }, (_, index) => ({ id: `c${index}`, topic_key: "refill", root_id: `c${index}`, side: "control" as const })),
    ...Array.from({ length: 10 }, (_, index) => ({ id: `s${index}`, topic_key: "refill", root_id: `s${index}`, side: "sample" as const }))];
  // general_talk: 5 of 10 of its own members fit; refill: its members 6 of 10, what was placed in it 6 of 10.
  const verdicts = new Map(items.map(item => [item.id, Number(item.id.slice(1)) < (item.topic_key === "general_talk" ? 5 : 6) ? "yes" as const : "no" as const]));
  const topics = [{ topic_key: "general_talk", kind: "new" as const, members: 200, placed: 0, created: true },
    { topic_key: "refill", kind: "placed" as const, members: 100, placed: 30, created: true }];
  const at = (round_no: number, purity = policy.purity!) => decideSignalListeningPurityV1({ policy: purity, items, verdicts, topics, round_no });
  // Round two is the first a new topic is in: withdrawn there, no loop ends with it whatever stops the loop.
  for (const round_no of [2, 3, 4]) {
    const decided = at(round_no);
    assert.deepEqual(decided.topics.map(topic => [topic.topic_key, topic.kept, topic.reason, topic.withdrawn ?? false]),
      [["general_talk", false, "new_below_floor", true], ["refill", false, "new_below_floor", true]], `round ${round_no}`);
    assert.equal(decided.map_purity_after, null, "nothing withdrawn is counted after the round");
  }
  // The first loops of R19 only measured in round two, and kept a batch that fit like its poor control.
  const first = { ...policy.purity!, withdraw_new_from_round: 3, absolute_floor: undefined };
  assert.deepEqual(at(2, first).topics.map(topic => [topic.topic_key, topic.kept, topic.reason, topic.withdrawn ?? false]),
    [["general_talk", null, "measured", false], ["refill", true, "fits_like_control", false]], "round two only measures");
  assert.equal(at(3, first).topics.every(topic => topic.withdrawn), true);
  const { withdraw_new_from_round: _from, ...older } = policy.purity!;
  assert.equal(at(4, older).topics.some(topic => topic.withdrawn), false, "a policy without the rule withdraws nothing");
  // Without the rule the batch is decided on its own: six in ten fit, like its control, and that is under the floor.
  assert.deepEqual(at(4, older).topics.map(topic => [topic.topic_key, topic.kept, topic.reason]), [["general_talk", null, "measured"], ["refill", false, "below_floor"]]);
  // A new topic nobody could judge is not published on the classifier's word alone: it leaves too. A topic the last
  // review did not create stays, judged or not.
  const unread = (purity = policy.purity!) => decideSignalListeningPurityV1({ policy: purity, items, verdicts: new Map(), round_no: 2,
    topics: [{ ...topics[0]!, created: true }, { ...topics[1]!, created: false }] });
  assert.deepEqual(unread().topics.map(topic => [topic.topic_key, topic.kept, topic.reason, topic.withdrawn ?? false]),
    [["general_talk", false, "new_not_judged", true], ["refill", false, "not_judged", false]]);
  // The first loops of R19 kept a new topic whose purity nobody could read.
  assert.equal(unread({ ...policy.purity!, withdraw_unjudged_new: undefined }).topics.some(topic => topic.withdrawn), false);
  assert.equal(policy.purity!.withdraw_unjudged_new, true);
  assert.deepEqual([policy.purity!.call_reserve_micro_usd, policy.purity!.round_reserve_micro_usd, policy.purity!.withdraw_new_from_round], [100_000, 1_500_000, 2]);
});

test("over the floor a batch leaves only when it is clearly worse than its control, and under the floor it always leaves", () => {
  const decide = (sample: [number, number], control: [number, number], purity = policy.purity!) => {
    const side = (name: "sample" | "control", size: number) => Array.from({ length: size }, (_, index) => ({ id: `${name[0]}${index}`, topic_key: "deals", root_id: `${name[0]}${index}`, side: name }));
    const own = [...side("sample", sample[1]), ...side("control", control[1])];
    // A post that does not fit is read as partial: a partial is not a yes.
    return decideSignalListeningPurityV1({ policy: purity, items: own, topics: [{ topic_key: "deals", kind: "placed", members: 200, placed: 180 }],
      verdicts: new Map(own.map(item => [item.id, Number(item.id.slice(1)) < (item.side === "sample" ? sample[0] : control[0]) ? "yes" as const : "partial" as const])) }).topics[0]!;
  };
  const read = (topic: ReturnType<typeof decide>) => [topic.kept, topic.reason, topic.p_value === undefined ? null : Number(topic.p_value.toFixed(3))];
  assert.deepEqual([policy.purity!.clearly_below, policy.purity!.max_drop, policy.purity!.floor], [{ p_value: 0.1 }, 0.05, 0.7]);
  // One or two posts of fifteen that do not fit, against a control where all do, cannot be told from chance.
  assert.deepEqual(read(decide([14, 15], [15, 15])), [true, "not_clearly_below", 0.5]);
  assert.deepEqual(read(decide([13, 15], [15, 15])), [true, "not_clearly_below", 0.241]);
  // Four can: it leaves, over the floor as it is.
  assert.deepEqual(read(decide([11, 15], [15, 15])), [false, "below_control", 0.05]);
  // Under the floor it leaves whatever its control reads, and the test is not asked.
  assert.deepEqual(read(decide([8, 15], [15, 15])), [false, "below_floor", null]);
  assert.deepEqual(read(decide([10, 15], [10, 15])), [false, "below_floor", null], "no worse than a control that is itself poor");
  // Within the drop allowed nothing is tested; a control that is poor and a batch over the floor stay together.
  assert.deepEqual(read(decide([15, 15], [15, 15])), [true, "fits_like_control", null]);
  assert.deepEqual(read(decide([11, 15], [12, 15])), [true, "not_clearly_below", 0.5]);
  // A small batch is held to the same test: two of seven that do not fit against fifteen of fifteen is not chance.
  assert.deepEqual(read(decide([5, 7], [15, 15])), [false, "below_control", 0.091]);
  assert.deepEqual(read(decide([3, 4], [13, 15])), [true, "not_clearly_below", 0.53]);
  // Both conditions at once: a difference the test calls clear but inside the drop allowed stays.
  assert.deepEqual(read(decide([180, 200], [198, 200], { ...policy.purity!, max_drop: 0.1 })), [true, "fits_like_control", null]);
  assert.deepEqual(read(decide([180, 200], [198, 200])).slice(0, 2), [false, "below_control"]);
  // The loops before the test dropped 14 of 15 against 15 of 15, and their stored rule still does.
  const { clearly_below: _test, ...before } = policy.purity!;
  assert.deepEqual(read(decide([14, 15], [15, 15], before)), [false, "below_control", null]);
  // The test itself: exact, one-sided, and 1 when a side is empty.
  assert.equal(Number(signalListeningFisherOneSidedV1({ judged: 15, yes: 11 }, { judged: 15, yes: 15 }).toFixed(4)), 0.0498);
  assert.equal(signalListeningFisherOneSidedV1({ judged: 15, yes: 15 }, { judged: 15, yes: 11 }), 1);
  assert.equal(signalListeningFisherOneSidedV1({ judged: 0, yes: 0 }, { judged: 15, yes: 15 }), 1);
});

test("a topic that lost its batch for purity takes no placements in later rounds of the loop, unless its wording changed", () => {
  const worded = (topic_key: string, definition: string) => ({ ...topic(topic_key), localization: { original_language: "en", original: { name: topic_key, definition },
    en: { name: topic_key, definition }, es: { name: topic_key, definition } } });
  const judged = (topic_key: string, kept: boolean | null, reason: string, kind: "placed" | "new" = "placed") => ({ topic_key, kind, members: 100, placed: 30,
    sample: { judged: 15, yes: 6, partial: 0 }, control: { judged: 15, yes: 15, partial: 0 }, sample_yes_rate: 0.4, control_yes_rate: 1, kept, reason }) as never;
  const round2 = { round_no: 2, catalog: [worded("health", "v1"), worded("deals", "v1"), worded("recipes", "v1"), worded("price", "v1"), worded("unread", "v1"), worded("fresh", "v1")],
    purity_topics: [judged("health", false, "below_control"), judged("deals", false, "below_floor"), judged("recipes", true, "not_clearly_below"), judged("price", false, "below_control"),
      judged("unread", false, "not_judged"), judged("fresh", false, "new_below_floor", "new")] };
  // Round 3 asks health with a new wording; the rest as they were.
  const now = [worded("health", "v2"), worded("deals", "v1"), worded("recipes", "v1"), worded("price", "v1"), worded("unread", "v1")];
  assert.deepEqual([...signalListeningPurityClosedTopicsV1({ earlier: [round2], catalog: now, language: "en" })], [["deals", 2], ["price", 2]],
    "a batch nobody judged lost nothing to purity, a new topic is not a batch, and a new wording opens its topic again");
  // Round 3 judged health again with its new wording and dropped it; round 4 asks it the same way: closed since round 3.
  const round3 = { round_no: 3, catalog: now, purity_topics: [judged("health", false, "below_control")] };
  assert.deepEqual([...signalListeningPurityClosedTopicsV1({ earlier: [round3, round2], catalog: now, language: "en" })], [["deals", 2], ["price", 2], ["health", 3]]);
  // A topic that is no longer in the round is not listed, and a round that judged nothing closes nothing.
  assert.deepEqual([...signalListeningPurityClosedTopicsV1({ earlier: [round2, { round_no: 3, catalog: now, purity_topics: null }], catalog: now.slice(0, 2), language: "en" })], [["deals", 2]]);
  // What closing does to a post: the closed topic is not an option, and it does not lend its probability to the others.
  const place = policy.placement!, same = (key: string) => [key], closed = new Set(["deals"]);
  const standing = [{ topic_key: "deals", probability: 0.8, ok: false }, { topic_key: "price", probability: 0.6, ok: false }, { topic_key: "health", probability: 0.2, ok: false }];
  assert.deepEqual(signalListeningPlacementOptionsV1(place, standing, same), ["deals", "health", "price"]);
  assert.deepEqual(signalListeningPlacementOptionsV1(place, standing, same, closed), ["health", "price"]);
  assert.equal(signalListeningPlacementOptionsV1(place, [standing[0]!, { topic_key: "price", probability: 0.4, ok: false }], same, closed), null, "the best open topic is under the line");
  assert.equal(signalListeningPlacementOptionsV1(place, [standing[0]!], same, closed), null, "its only likely topic is closed: it is not asked");
  // A topic folded into another is closed through its heir.
  assert.deepEqual(signalListeningPlacementOptionsV1(place, [{ topic_key: "old", probability: 0.9, ok: false }, standing[1]!], key => key === "old" ? ["deals"] : [key], closed), ["price"]);
  assert.equal(policy.purity!.close_rejected, true);
});

test("a topic is under the floor only when both halves of its control, thirty posts, are clearly under it", () => {
  const rule = policy.purity!;
  assert.deepEqual([rule.under_floor, rule.unstable_reading, rule.floor], [{ min_judged: 30, p_value: 0.1 }, { min_moved: 5, min_shared: 12 }, 0.7]);
  // The exact lower tail against the floor, on the readings of the loop that asked for the rule.
  const tail = (yes: number, judged: number) => Number(signalListeningBinomialLowerTailV1(yes, judged, 0.7).toFixed(4));
  assert.deepEqual([tail(19, 45), tail(24, 45), tail(21, 30), tail(9, 15), tail(7, 15)], [0.0001, 0.0135, 0.5685, 0.2784, 0.05]);
  assert.equal(signalListeningBinomialLowerTailV1(0, 0, 0.7), 1);
  const decide = (control: number, more: number | null, purity = rule) => {
    const side = (name: "sample" | "control" | "control_more", size: number) => Array.from({ length: size }, (_, index) => ({ id: `${name}${index}`, topic_key: "nutrition", root_id: `${name}${index}`, side: name }));
    const own = [...side("sample", 15), ...side("control", 15), ...(more === null ? [] : side("control_more", 15))];
    const yes = (item: (typeof own)[number]) => Number(item.id.replace(/\D+/gu, "")) < (item.side === "sample" ? 15 : item.side === "control" ? control : more!);
    return decideSignalListeningPurityV1({ policy: purity, items: own, topics: [{ topic_key: "nutrition", kind: "placed", members: 800, placed: 90 }],
      verdicts: new Map(own.map(item => [item.id, yes(item) ? "yes" as const : "partial" as const])) }).topics[0]!;
  };
  const read = (topic: ReturnType<typeof decide>) => [topic.control.yes, topic.control_more?.yes ?? null, topic.under_floor ? [topic.under_floor.judged, topic.under_floor.yes, Number(topic.under_floor.p_value.toFixed(4))] : null];
  // Fifteen posts alone say nothing, however low they read: the same fifteen read 6, 14 and 4 yes in three rounds.
  assert.deepEqual(read(decide(5, null)), [5, null, null]);
  // With the other half read: 10 of 30 is clearly under the floor.
  assert.deepEqual(read(decide(5, 5)), [5, 5, [30, 10, 0]]);
  // A first half that read low and a second that read well: 21 of 30 is the floor itself, and 19 of 30 is not clearly under it.
  assert.deepEqual(read(decide(9, 12)), [9, 12, null]);
  assert.deepEqual(read(decide(9, 10)), [9, 10, null], "63 % of thirty, p 0.27: chance could give it");
  assert.deepEqual(read(decide(7, 9)), [7, 9, [30, 16, 0.0401]]);
  // It marks the topic and nothing else: the batch placed in it is decided as before, on the first half of the control.
  const marked = decide(5, 5);
  assert.deepEqual([marked.kept, marked.reason, marked.control_yes_rate, marked.withdrawn ?? false], [true, "fits_like_control", 5 / 15, false]);
  // The topics whose other half is judged: a first reading under the floor. A loop stored before the rule extends none.
  const first = [{ topic_key: "low", kind: "placed" as const, control: { judged: 15, yes: 9, partial: 0 }, control_yes_rate: 0.6 },
    { topic_key: "fine", kind: "placed" as const, control: { judged: 15, yes: 11, partial: 0 }, control_yes_rate: 11 / 15 },
    { topic_key: "none", kind: "placed" as const, control: { judged: 0, yes: 0, partial: 0 }, control_yes_rate: null },
    { topic_key: "fresh", kind: "new" as const, control: { judged: 0, yes: 0, partial: 0 }, control_yes_rate: null }];
  assert.deepEqual(signalListeningControlCandidatesV1(rule, first), ["low"]);
  const { under_floor: _rule, ...before } = rule;
  assert.deepEqual([signalListeningControlCandidatesV1(before, first), read(decide(5, 5, before))], [[], [5, 5, null]]);
});

test("a control that reads very differently on the same posts in two rounds is marked as an unstable reading", () => {
  const rule = policy.purity!.unstable_reading!;
  const reading = (yes: number, size = 15, from = 0) => new Map(Array.from({ length: size }, (_, index) => [`m${from + index}`, index < yes ? "yes" as const : "partial" as const]));
  const marked = signalListeningUnstableReadingsV1({ rule, now: new Map([["support", reading(4)], ["price", reading(13)], ["trade", reading(4, 15, 6)], ["new", reading(2)]]),
    before: new Map([["support", reading(14)], ["price", reading(15)], ["trade", reading(15)]]) });
  // 14 of 15 and then 4 of 15 on the same posts: marked. Two posts moved: not. Only nine posts in common: not compared.
  assert.deepEqual([...marked], [["support", { shared: 15, yes_before: 14, yes_now: 4 }]]);
  assert.equal(signalListeningUnstableReadingsV1({ rule: undefined, now: new Map([["support", reading(4)]]), before: new Map([["support", reading(14)]]) }).size, 0);
});

test("where a line is applied, stagnation is read on the base of the loop, and only when both rounds carry it", () => {
  const universe = { base: "category_not_passing" as const } as never;
  const onBase = (round: number, whole: number, base: number, stop_base: "category" | "category_not_passing" = "category_not_passing") => ({ ...evidence(round, whole, 0.05), without_category_topic_rate: whole,
    on_base: { universe, base_roots: 100, orphan_roots: Math.round(base * 100), orphan_rate: base, without_category_topic_roots: Math.round(base * 100), without_category_topic_rate: base }, stop_base });
  const reason = (current: SignalListeningCycleEvidenceV1, previous: SignalListeningCycleEvidenceV1) => decideSignalListeningCycleStopV1({ policy, current, previous, map_changed: true }).reason;
  // The whole category moved by ten points because articles that only name it found a topic; the base did not move: that is stagnation.
  assert.equal(reason(onBase(2, 0.4, 0.5), onBase(1, 0.5, 0.502)), "stagnation");
  // The whole category did not move and the base did: the loop goes on.
  assert.equal(reason(onBase(2, 0.5, 0.4), onBase(1, 0.502, 0.5)), "continue");
  // A loop whose base is the whole category is read on the whole category, as before, whatever its count on the base says.
  assert.equal(reason(onBase(2, 0.4, 0.5, "category"), onBase(1, 0.5, 0.502, "category")), "continue");
  // A round without the count on the base cannot be compared on it: the whole category is compared.
  const { on_base: _none, stop_base: _base, ...before } = onBase(1, 0.5, 0.502);
  assert.equal(reason(onBase(2, 0.4, 0.5), before as never), "continue");
  // A loop that compares orphans, not posts without a category topic, reads the orphans of the base.
  const { improvement_on: _on, ...stop } = policy.stop;
  assert.equal(decideSignalListeningCycleStopV1({ policy: { ...policy, stop }, current: onBase(2, 0.4, 0.5), previous: onBase(1, 0.5, 0.502), map_changed: true }).reason, "stagnation");
});
