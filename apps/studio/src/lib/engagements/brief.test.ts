import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

import { BRIEF_TEMPLATES } from "./brief-templates";
import { briefAnswerIssues, briefChanges, briefFields, briefProgress, briefTemplateFor, currentBriefTemplate } from "./brief";

const MESSAGES = ["es-MX", "en-US"].map((locale) => ({
  locale,
  briefs: JSON.parse(readFileSync(path.resolve(import.meta.dirname, `../../../messages/${locale}.json`), "utf8")).Briefs as {
    fields: Record<string, { help?: string; label: string }>;
    options: Record<string, Record<string, string>>;
    sections: Record<string, { intro?: string; title: string }>;
    templates: Record<string, { subtitle: string; title: string }>;
  }
}));

test("there is one template for each kind of engagement", () => {
  assert.deepEqual(BRIEF_TEMPLATES.map((template) => template.key), ["brand_study", "brand_report", "political_study", "political_report"]);
  for (const template of BRIEF_TEMPLATES) {
    assert.equal(currentBriefTemplate(template.key), template);
    assert.equal(briefTemplateFor(template.key, template.version), template);
    assert.equal(briefTemplateFor(template.key, template.version + 2), null);
  }
  assert.equal(currentBriefTemplate("survey"), null);
});

test("every template ends with the team's part and covers the five gaps of the brief card", () => {
  for (const template of BRIEF_TEMPLATES) {
    const internal = template.sections.filter((section) => section.internal);
    assert.equal(internal.length, 1, template.key);
    assert.equal(template.sections.at(-1), internal[0], template.key);
    const gaps = new Set(internal[0]!.fields.map((field) => field.gap).filter(Boolean));
    assert.deepEqual([...gaps].sort(), ["closed_date", "exclusions", "low_volume", "paid_or_free", "universe"], template.key);
    // The client's part never carries a field the client must not see.
    assert.equal(template.sections.filter((section) => !section.internal).flatMap((section) => section.fields).some((field) => field.gap), false);
  }
});

test("a field key appears once per template and means the same thing in every template", () => {
  const shapes = new Map<string, string>();
  for (const template of BRIEF_TEMPLATES) {
    const keys = briefFields(template).map((field) => field.key);
    assert.equal(new Set(keys).size, keys.length, template.key);
    for (const field of briefFields(template)) {
      assert.match(field.key, /^[a-z][a-z0-9_]{0,63}$/u);
      for (const option of field.options ?? []) assert.match(option, /^[a-z][a-z0-9_]{0,63}$/u);
      assert.equal(field.kind === "text", !field.options, field.key);
      const shape = JSON.stringify([field.kind, field.options ?? null]);
      assert.equal(shapes.get(field.key) ?? shape, shape, field.key);
      shapes.set(field.key, shape);
    }
  }
});

test("both languages have the wording of every template, section, field and option, and nothing else", () => {
  for (const { locale, briefs } of MESSAGES) {
    const templates=BRIEF_TEMPLATES.map(t=>briefTemplateFor(t.key,2)!);
    const fields = new Map(templates.flatMap((template) => briefFields(template)).map((field) => [field.key, field]));
    const sections = new Map(templates.flatMap((template) => template.sections).map((section) => [section.key, section]));
    assert.deepEqual(Object.keys(briefs.templates).sort(), BRIEF_TEMPLATES.map((template) => template.key).sort(), locale);
    assert.deepEqual(Object.keys(briefs.fields).sort(), [...fields.keys()].sort(), locale);
    assert.deepEqual(Object.keys(briefs.sections).sort(), [...sections.keys()].sort(), locale);
    for (const [key, field] of fields) {
      assert.ok(briefs.fields[key]!.label.trim(), `${locale} ${key}`);
      assert.equal(Boolean(briefs.fields[key]!.help), Boolean(field.help), `${locale} ${key} help`);
      assert.deepEqual(Object.keys(briefs.options[key] ?? {}).sort(), [...(field.options ?? [])].sort(), `${locale} ${key} options`);
    }
    for (const [key, section] of sections) {
      assert.ok(briefs.sections[key]!.title.trim(), `${locale} ${key}`);
      assert.equal(Boolean(briefs.sections[key]!.intro), Boolean(section.intro), `${locale} ${key} intro`);
    }
    assert.deepEqual(Object.keys(briefs.options).sort(), [...fields.values()].filter((field) => field.options).map((field) => field.key).sort(), locale);
  }
});

test("answers are checked against the template", () => {
  const template = currentBriefTemplate("brand_study")!;
  assert.deepEqual(briefAnswerIssues(template, {}), []);
  assert.deepEqual(briefAnswerIssues(template, {
    business_question: "What makes people try an air fryer?", deliverable_language: ["spanish"], study_formats: ["pdf", "pptx"], competitors: ""
  }), []);
  assert.deepEqual(briefAnswerIssues(template, { cadence: ["monthly"] }), [{ code: "unknown_field", field: "cadence" }]);
  assert.deepEqual(briefAnswerIssues(template, { business_question: ["x"] }), [{ code: "wrong_type", field: "business_question" }]);
  assert.deepEqual(briefAnswerIssues(template, { study_formats: "pdf" }), [{ code: "wrong_type", field: "study_formats" }]);
  assert.deepEqual(briefAnswerIssues(template, { study_formats: ["fax"] }), [{ code: "unknown_option", field: "study_formats" }]);
  assert.deepEqual(briefAnswerIssues(template, { deliverable_language: ["spanish", "english"] }), [{ code: "too_many", field: "deliverable_language" }]);
  assert.deepEqual(briefAnswerIssues(template, null), [{ code: "wrong_type", field: "" }]);
});

test("the history lists what changed between two revisions, in the order of the form", () => {
  const template = currentBriefTemplate("brand_study")!;
  const changes = briefChanges(template,
    { competitors: "Kitchen Co", study_formats: ["pdf", "pptx"], company: "Kitchen Co", old_field: "gone" },
    { competitors: "Kitchen Co, Fry House", study_formats: ["pptx", "pdf"], business_question: "Why air fryers?" });
  assert.deepEqual(changes, [
    { field: "company", before: "Kitchen Co", after: null },
    { field: "business_question", before: null, after: "Why air fryers?" },
    { field: "competitors", before: "Kitchen Co", after: "Kitchen Co, Fry House" },
    { field: "old_field", before: "gone", after: null }
  ]);
  assert.deepEqual(briefChanges(template, { company: "A" }, { company: "A" }), []);
  assert.deepEqual(briefChanges(null, {}, { b: "1", a: "2" }).map((change) => change.field), ["a", "b"]);
});

test("progress counts the client's part and the team's part apart", () => {
  const template = currentBriefTemplate("brand_study")!;
  const progress = briefProgress(template, { company: "Kitchen Co", study_formats: ["pdf"], commercial_terms: ["paid"], competitors: "" });
  assert.deepEqual(progress, { client: { filled: 2, total: 27 }, internal: { filled: 1, total: 10 } });
});

test("progress counts only visible comment settings when deciding which draft action to emphasize", () => {
  const template = briefTemplateFor("brand_study",2)!;
  const answers = Object.fromEntries(briefFields(template).map(f=>[f.key,"value"]));
  delete answers.top_posts;
  delete answers.comments_per_post;
  const off = briefProgress(template,{...answers,comments:["no"]}).client;
  assert.equal(off.filled,off.total);
  const on = briefProgress(template,{...answers,comments:["yes"]}).client;
  assert.equal(on.total-on.filled,2);
});
