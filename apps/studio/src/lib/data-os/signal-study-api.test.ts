import assert from "node:assert/strict";
import test from "node:test";
import { studyBriefChoiceV1, studyContinueInputSchemaV1, studyCreateInputSchemaV1 } from "./signal-study-api";

const idempotency_key = "00000000-0000-4000-8000-000000000001";
const input = { name: "Sparkling water study", idempotency_key,
  subject: { kind: "category", name: "sparkling water", category: "sparkling water", own_brand: "Brand One", competitors: [], alternatives: [] } };

test("a study is created without a ceiling: the server sets it, and there is no least amount to ask for", () => {
  assert.equal(studyCreateInputSchemaV1.safeParse(input).success, true);
  assert.equal(studyCreateInputSchemaV1.safeParse({ ...input, cap_micro_usd: 1_000_000 }).success, true, "below what used to be the least");
  for (const cap_micro_usd of [0, -1, 0.5, 900_000_000]) assert.equal(studyCreateInputSchemaV1.safeParse({ ...input, cap_micro_usd }).success, false);
  assert.equal(studyCreateInputSchemaV1.safeParse({ ...input, workspace_id: "injected" }).success, false);
});

test("going on with a paused study sends only the action and the key of the click", () => {
  assert.equal(studyContinueInputSchemaV1.safeParse({ action: "continue", idempotency_key }).success, true);
  assert.equal(studyContinueInputSchemaV1.safeParse({ action: "continue" }).success, false);
  assert.equal(studyContinueInputSchemaV1.safeParse({ action: "continue", idempotency_key, cap_micro_usd: 50_000_000 }).success, false, "the ceiling is not the client's to send");
  assert.equal(studyContinueInputSchemaV1.safeParse({ action: "retry", idempotency_key }).success, false);
});

test("a study is offered to start from the approved revision of a brief, or from its latest one when nobody approved it", () => {
  assert.deepEqual(studyBriefChoiceV1({ status: "approved", approved_revision: 2, revision: 3 }), { approved: true, revision: 2 });
  assert.deepEqual(studyBriefChoiceV1({ status: "draft", approved_revision: null, revision: 4 }), { approved: false, revision: 4 },
    "the approval does not hold the study back");
  assert.equal(studyBriefChoiceV1({ status: "archived", approved_revision: 2, revision: 3 }), null);
  assert.equal(studyBriefChoiceV1({ status: "draft", approved_revision: null, revision: 0 }), null, "a brief with nothing written starts nothing");
});


test("choosing a brief fills what the brief already says, and never what the person wrote", async () => {
  const { studyFormFromBriefV1 } = await import("./signal-study-api");
  const empty = { name: "", kind: "category" as const, subject: "", category: "", own_brand: "", competitors: "", alternatives: "", lexicon: "" };
  const brief = { title: "  Sparkling water in Mexico ", answers: { brand_subject: "Brand  One sparkling water", industry: "Sparkling water",
    study_subject: "brand_vs_competitors", competitors: "Fizz Co, Bubble House y Tonic & Co; Agua Uno\nFizz Co", company: "Brand One Holdings" } };
  const filled = studyFormFromBriefV1(empty, brief);
  assert.deepEqual(filled, { ...empty, name: "Sparkling water in Mexico", kind: "own_brand", subject: "Brand One sparkling water", category: "Sparkling water",
    own_brand: "Brand One sparkling water", competitors: "Fizz Co\nBubble House\nTonic & Co\nAgua Uno" });
  // The fields the form does not read from the brief stay as they were.
  assert.equal(filled.alternatives, ""); assert.equal(filled.lexicon, "");
  // A brief about the whole category makes a study of the category; one that does not say leaves the kind alone.
  assert.equal(studyFormFromBriefV1(empty, { title: "A", answers: { study_subject: "whole_category" } }).kind, "category");
  assert.equal(studyFormFromBriefV1({ ...empty, kind: "alternative" }, { title: "A", answers: {} }).kind, "alternative");
  // What the person already wrote is theirs: only the empty fields are filled, and the kind is no longer the brief's to say.
  const written = studyFormFromBriefV1({ ...empty, name: "My study", category: "Soft drinks", kind: "category" }, brief);
  assert.equal(written.name, "My study"); assert.equal(written.category, "Soft drinks"); assert.equal(written.kind, "category");
  assert.equal(written.subject, "Brand One sparkling water");
  // Answers that are not text (a list, a number, nothing) fill nothing, and long ones are cut to what the form accepts.
  const odd = studyFormFromBriefV1(empty, { title: "T".repeat(300), answers: { brand_subject: ["a"], industry: 3, competitors: null } });
  assert.deepEqual([odd.subject, odd.category, odd.own_brand, odd.competitors], ["", "", "", ""]);
  assert.equal(odd.name.length, 200);
  // What it fills passes the form's own check once the person adds nothing else.
  assert.equal(studyCreateInputSchemaV1.safeParse({ name: filled.name, idempotency_key, subject: { kind: filled.kind, name: filled.subject, category: filled.category,
    own_brand: filled.own_brand, competitors: filled.competitors.split("\n"), alternatives: [] } }).success, true);

  const { readFile } = await import("node:fs/promises");
  const screen = await readFile(new URL("../../components/brands/Studies.tsx", import.meta.url), "utf8");
  // It reads the revision the study will start from, and says that it filled the form.
  assert.match(screen, /const read = json\?\.data\?\.revisions\.find\(item => item\.revision === briefRevision\);/u);
  assert.match(screen, /setForm\(current => studyFormFromBriefV1\(current, \{ title: json\.data!\.engagement\.title, answers: read\.answers \}\)\);/u);
  assert.match(screen, /\{filledFrom && filledFrom === brief \? <p className="admin-drawer-form__hint" role="status">\{t\("form\.fromBrief"\)\}<\/p> : null\}/u);
  for (const locale of ["es-MX", "en-US"]) {
    const messages = JSON.parse(await readFile(new URL(`../../../messages/${locale}.json`, import.meta.url), "utf8"));
    assert.equal(typeof messages.Studies.form.fromBrief, "string");
  }
});
