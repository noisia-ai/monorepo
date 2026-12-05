import test from "node:test";
import assert from "node:assert/strict";
import {
  applySignalStudyMentionLayersV1, applySignalStudyMotivesV1, describeSignalStudyMotiveLiteralV1, describeSignalStudyMotiveSupportV1, planSignalStudyGroupingV1, resolveSignalStudyAxesV1, signalStudyMentionLayersSchemaV1,
  signalStudyMotiveLiteralV1, signalStudyMotivesSchemaV1, signalStudyMotiveSupportV1, signalStudyPoolCanGroupV1, signalStudyPoolSideV1, SIGNAL_STUDY_MENTION_LAYERS_SCHEMA_V1,
  SIGNAL_STUDY_MOTIVES_SCHEMA_V1, SIGNAL_STUDY_TB_TEMPLATE_V3_5 as before, SIGNAL_STUDY_TB_TEMPLATE_V3_6 as template, type SignalStudyGroupV1,
  type SignalStudyLayerPostV1, type SignalStudySubjectV1,
} from "./signal-study-v1";

const subject: SignalStudySubjectV1 = { kind: "category", name: "sparkling water", category: "sparkling water", own_brand: "Brand One", competitors: [], alternatives: [] };
const sides = (pull: number, brake: number) => [...Array<"pull">(pull).fill("pull"), ...Array<"brake">(brake).fill("brake")];

test("a post that holds back is grouped with the brakes; one that pulls, or does both, with the pulls", () => {
  const side = (direction: string, probability = 0.9, rules = template.rules) =>
    signalStudyPoolSideV1(resolveSignalStudyAxesV1(subject, { direction, target: "category", use: "literal", direction_probability: probability }, rules));
  assert.deepEqual(["barrier", "trigger", "mixed"].map(direction => side(direction)), ["brake", "pull", "pull"]);
  // Below its line, a post that only helps discover keeps the side of the direction it probably has.
  assert.equal(side("trigger", 0.6), "pull");
  assert.equal(side("barrier", 0.6, before.rules), "brake");
});

test("pooled as before, the pool is one part grouped only when it can fill two groups", () => {
  assert.deepEqual(planSignalStudyGroupingV1(sides(1000, 936), before.rules).map(part => [part.side, part.rows.length, part.groups]), [["all", 1936, 13]]);
  assert.deepEqual(planSignalStudyGroupingV1(sides(20, 19), before.rules).map(part => part.groups), [0]);
  assert.deepEqual(planSignalStudyGroupingV1(sides(30, 10), before.rules).map(part => part.groups), [6]);
});

test("apart, each side takes its share of the groups and never more than it can fill", () => {
  const plan = (pull: number, brake: number) => planSignalStudyGroupingV1(sides(pull, brake), template.rules).map(part => [part.side, part.rows.length, part.groups]);
  assert.deepEqual(plan(300, 541), [["pull", 300, 6], ["brake", 541, 11]]);
  assert.deepEqual(plan(1100, 836), [["pull", 1100, 20], ["brake", 836, 16]], "together within the most groups");
  // A small pull still gets a group of its own; one smaller than a group gets none.
  assert.deepEqual(plan(20, 480), [["pull", 20, 1], ["brake", 480, 12]], "the larger side keeps its share of the least groups");
  assert.deepEqual(plan(10, 480).map(([, , groups]) => groups), [0, 12]);
  assert.deepEqual(plan(0, 40).map(([, , groups]) => groups), [0, 2]);
  // The pool reaches the planner with one group's worth of posts when they are grouped apart, and two when pooled.
  assert.equal(signalStudyPoolCanGroupV1(template.rules.min_group, template.rules), true);
  assert.deepEqual(plan(template.rules.min_group, 0).map(([, , groups]) => groups), [1, 0]);
  assert.equal(signalStudyPoolCanGroupV1(template.rules.min_group - 1, template.rules), false);
  assert.equal(signalStudyPoolCanGroupV1(before.rules.min_group * 2 - 1, before.rules), false);
  assert.equal(signalStudyPoolCanGroupV1(before.rules.min_group * 2, before.rules), true);
});

test("the same reason twice is one motive, and a motive too small to stand is set aside", () => {
  const roots = (from: number, to: number) => new Set(Array.from({ length: to - from }, (_, index) => `r${from + index}`));
  const members = new Map([["taste", roots(0, 100)], ["flavour", new Set([...roots(70, 100), ...roots(200, 210)])], ["rare", roots(300, 310)], ["price", roots(95, 115)]]);
  const support = signalStudyMotiveSupportV1({ motive_keys: ["taste", "flavour", "rare", "price", "empty"], members, subject_roots: 500, rules: template.rules });
  assert.equal(support.threshold, 15);
  assert.deepEqual(support.merged, [{ motive_key: "flavour", into: "taste", overlap: 0.75, mentions: 40 }]);
  assert.deepEqual(support.too_small, [{ motive_key: "rare", mentions: 10 }, { motive_key: "empty", mentions: 0 }].sort((a, b) => b.mentions - a.mentions));
  assert.deepEqual(support.kept, ["price", "taste"]);
  // The share sets the line when the subject is large.
  assert.equal(signalStudyMotiveSupportV1({ motive_keys: [], members, subject_roots: 2000, rules: template.rules }).threshold, 30);
  // Without the rules nothing is set aside.
  const none = signalStudyMotiveSupportV1({ motive_keys: ["taste", "flavour", "rare"], members, subject_roots: 500, rules: before.rules });
  assert.deepEqual([none.threshold, none.merged, none.too_small, none.kept], [0, [], [], ["flavour", "rare", "taste"]]);
});

const group = (key: string): SignalStudyGroupV1 => ({ group_key: key, roots: 20, directions: { trigger: 20 }, sample: [] });
const wording = (name: string) => ({ original_language: "en", original: { name, definition: `${name}.` }, en: { name, definition: `${name}.` }, es: { name, definition: `${name}.` } });

test("naming sets aside the groups that are not about consuming the subject, before any motive takes them", () => {
  assert.equal(signalStudyMotivesSchemaV1(before), SIGNAL_STUDY_MOTIVES_SCHEMA_V1);
  assert.deepEqual(signalStudyMotivesSchemaV1(template).required, ["motives", "non_consumption_groups", "insufficient_groups"]);
  const named = applySignalStudyMotivesV1({ groups: ["group_1", "group_2", "group_3", "group_4"].map(group), output: {
    motives: [{ key: "taste", group_keys: ["group_1", "group_2"], ...wording("Taste") }, { key: "nickname", group_keys: ["group_3"], ...wording("Nickname") }],
    non_consumption_groups: ["group_3", "group_9"], insufficient_groups: [] } });
  assert.deepEqual(named.motives.map(motive => [motive.motive_key, motive.group_keys]), [["taste", ["group_1", "group_2"]]]);
  assert.deepEqual(named.non_consumption_groups, ["group_3"]);
  assert.deepEqual(named.rejected, [{ key: "nickname", reason: "no_groups", name: "Nickname" }]);
  assert.deepEqual(named.uncovered_groups, ["group_4"]);
  // An answer of an earlier template, without the field, still reads.
  assert.deepEqual(applySignalStudyMotivesV1({ groups: [group("group_1")], output: { motives: [], insufficient_groups: ["group_1"] } }).non_consumption_groups, []);
});

test("each reading of the layers says how a post uses the word, and a motive mostly not literal does not stand", () => {
  assert.equal(signalStudyMentionLayersSchemaV1(before), SIGNAL_STUDY_MENTION_LAYERS_SCHEMA_V1);
  const wire = signalStudyMentionLayersSchemaV1(template) as unknown as { properties: { posts: { items: { required: string[] } } } };
  assert.deepEqual(wire.properties.posts.items.required, ["id", "use", "proof", "normative_proof", "layer"]);
  assert.match(template.editorial.layers, /figurative when the word names a person or a group/u);
  assert.match(template.editorial.motives, /non_consumption_groups/u);
  const posts: SignalStudyLayerPostV1[] = [
    ...["p1", "p2", "p3", "p4"].map(id => ({ id, motive_key: "taste", text: "I drink it every single day after work" })),
    ...["p5", "p6"].map(id => ({ id, motive_key: "insult", text: "that politician is a real sparkling water" })),
    { id: "p7", motive_key: "unread", text: "I drink it every single day after work" }];
  const reading = (uses: Record<string, string>) => applySignalStudyMentionLayersV1({ posts, output: { posts: posts.map(post => ({ id: post.id, proof: "",
    normative_proof: "", layer: "unclear", ...(uses[post.id] ? { use: uses[post.id] } : {}) })) } });
  const first = reading({ p1: "literal", p2: "literal", p3: "literal", p4: "other", p5: "figurative", p6: "literal" });
  const second = reading({ p1: "literal", p2: "literal", p3: "literal", p4: "literal", p5: "figurative", p6: "figurative" });
  assert.equal(first.get("p5")!.use, "figurative");
  assert.equal(first.get("p7")!.use, undefined);
  assert.deepEqual(signalStudyMotiveLiteralV1({ posts, readings: [first, second], min: 0.7 }), [
    { motive_key: "insult", readings: 4, literal: 1, share: 0.25, stands: false },
    { motive_key: "taste", readings: 8, literal: 7, share: 0.875, stands: true },
    { motive_key: "unread", readings: 0, literal: 0, share: null, stands: true }]);
  assert.throws(() => applySignalStudyMentionLayersV1({ posts, output: { posts: [{ id: "p1", proof: "", normative_proof: "", layer: "unclear", use: "ironic" }] } }));
});

test("a motive set aside keeps its words and why, and one that matched another names it without saying it was merged", () => {
  const words = (name: string, nombre: string) => ({ original_language: "en", original: { name, definition: `${name}.` }, en: { name, definition: `${name}.` },
    es: { name: nombre, definition: `${nombre}.` } });
  const wording = new Map([["taste", words("Taste", "Sabor")], ["flavour", words("Flavour", "Gusto")], ["rare", words("Rare", "Raro")], ["insult", words("Insult", "Insulto")]]);
  const support = describeSignalStudyMotiveSupportV1({ threshold: 15, kept: ["taste"], merged: [{ motive_key: "flavour", into: "taste", overlap: 0.75, mentions: 40 }],
    too_small: [{ motive_key: "rare", mentions: 10 }] }, wording);
  assert.deepEqual(support.merged, [{ motive_key: "flavour", into: "taste", overlap: 0.75, mentions: 40, reason: "merged", wording: wording.get("flavour"),
    into_name: { en: "Taste", es: "Sabor" }, note: { en: 'Set aside: it matches "Taste"', es: "Apartado por coincidir con «Sabor»" } }]);
  assert.deepEqual(support.too_small, [{ motive_key: "rare", mentions: 10, reason: "too_small", threshold: 15, wording: wording.get("rare"),
    note: { en: "Set aside: too few mentions", es: "Apartado por tener pocas menciones" } }]);
  assert.deepEqual([support.threshold, support.kept], [15, ["taste"]]);
  assert.doesNotMatch(JSON.stringify(support), /fusion|merged into/u);
  const literal = describeSignalStudyMotiveLiteralV1([{ motive_key: "insult", readings: 4, literal: 1, share: 0.25, stands: false },
    { motive_key: "taste", readings: 8, literal: 7, share: 0.875, stands: true }], wording);
  assert.deepEqual(literal, [{ motive_key: "insult", readings: 4, literal: 1, share: 0.25, stands: false, reason: "not_literal", wording: wording.get("insult"),
    note: { en: "Set aside: its posts do not use the word literally", es: "Apartado por uso no literal" } },
    { motive_key: "taste", readings: 8, literal: 7, share: 0.875, stands: true }]);
});
