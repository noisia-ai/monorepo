import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import React, { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import test from "node:test";
import { matchesSignalTopic } from "../../components/signal-v2/signal-topic-localization";
import { TopicsManager } from "../../components/brands/TopicsManager";
import type { SignalTopicsManagementProductV1 } from "./signal-topics-management";
import { emptyTopicEditorV1, topicEditorFromDefinitionV1, topicEditorPayloadV1,
  topicDefinitionEditorPayloadV1, SIGNAL_TOPIC_EDITOR_SCOPES_V1 } from "./signal-topic-editor-ui";

// Next compiles JSX automatically; the standalone tsx runner uses the classic runtime.
Object.assign(globalThis, { React });

const base = {
  workspace: { id: "workspace-test", slug: "new-brand", name: "New brand", timezone: "UTC", operational_corpus: null },
  profile: null, active_profile_id: null, topics: [], execution: null, search_execution_id: null, search_is_current: false,
  capabilities: { can_view: true, can_edit: true, can_execute: false, can_adopt: false,
    can_request_processing: true },
  readiness: { state: "awaiting_import", canonical_mentions: 0, operational_corpus_id: null,
    next_action: "import_mentions", reason_code: "topic_mentions_required" },
  embedding_preflight: { status: "blocked", requires_paid_call: false, missing_inputs: 0, estimated_micro_usd: 0,
    embedding_model: null, pricing_version: null, error_code: "topic_mentions_required" },
  discovered: { run_key: null, items: [], available: false }
} as unknown as SignalTopicsManagementProductV1;
const savedTopic = {
  taxonomy_term_id: "term-test", definition_digest: "sha256:test", created_at: "2026-09-07T00:00:00.000Z",
  term_key: "purchase-friction", label: "Purchase friction", definition: "Difficulty completing a purchase",
  scope: "category", discovery_guidance: true, inclusion: [], exclusion: [], positive_examples: [], negative_examples: [],
  lifecycle: "draft", origin: "manual", source: null, definition_revision: 1, updated_at: "2026-09-07T00:00:00.000Z",
  status: "draft", counts: { relevant: 0, doubt: 0, excluded: 0 }
} as SignalTopicsManagementProductV1["topics"][number];
const emergentTopic = { ...savedTopic, scope: "all_conversations", origin: "workspace_discovery", discovery_guidance: false,
  source: { run_key: "engine:local-fixture", candidate_key: "open:cluster-17", candidate_digest: null }
} as SignalTopicsManagementProductV1["topics"][number];

test("topic editing preserves mixed scope and output-only guidance through ordinary edits", () => {
  const editor = topicEditorFromDefinitionV1(emergentTopic);
  assert.deepEqual(topicEditorPayloadV1(editor), topicDefinitionEditorPayloadV1(emergentTopic));
  const renamed = topicEditorPayloadV1({ ...editor, label: " Revised title ", definition: "Revised definition" });
  assert.equal(renamed.scope, "all_conversations");
  assert.equal(renamed.discovery_guidance, false);
  assert.equal(renamed.label, "Revised title");
  assert.equal("origin" in renamed, false, "editing does not rewrite provenance");
  assert.equal("lifecycle" in renamed, false, "editing does not select, publish, or archive");
  assert.equal(topicEditorPayloadV1({ ...editor, discovery_guidance: true }).discovery_guidance, true);
  assert.equal(topicEditorPayloadV1({ ...editor, discovery_guidance: false }).discovery_guidance, false);
});

test("manual and previous interests default to guidance, while emergent defaults remain output-only", () => {
  assert.equal(emptyTopicEditorV1().discovery_guidance, true);
  const withoutGuidance = (topic: typeof savedTopic) => {
    const copy = { ...topic } as Partial<typeof savedTopic>; delete copy.discovery_guidance;
    return copy as typeof savedTopic;
  };
  assert.equal(topicEditorFromDefinitionV1(withoutGuidance(savedTopic)).discovery_guidance, true);
  assert.equal(topicEditorFromDefinitionV1(withoutGuidance(emergentTopic)).discovery_guidance, false);
  assert.equal(topicEditorFromDefinitionV1({ ...savedTopic, discovery_guidance: false }).discovery_guidance, false);
  assert.equal(topicEditorFromDefinitionV1({ ...emergentTopic, discovery_guidance: true }).discovery_guidance, true);
  assert.deepEqual(SIGNAL_TOPIC_EDITOR_SCOPES_V1, ["primary_brand", "competitor", "category", "all_conversations"]);
});

for (const locale of ["es-MX", "en-US"]) {
  const messages = JSON.parse(await readFile(new URL(`../../../messages/${locale}.json`, import.meta.url), "utf8"));
  const render = (data = base, mfpEnabled = false, massLabelingEnabled = false) => renderToStaticMarkup(createElement(NextIntlClientProvider,
    { locale, messages, timeZone: "UTC" } as ComponentProps<typeof NextIntlClientProvider>, createElement(TopicsManager, { brandId: "new-brand-id", workspaceId: "workspace-test", actorId: "00000000-0000-4000-8000-000000000001", initial: data, mfpEnabled, massLabelingEnabled })));
  if (locale === "es-MX") {
    test("the catalog shows the Mexican Spanish translation while the editor retains the source", () => {
      const original = {name:savedTopic.label, definition:savedTopic.definition};
      const es = {name:"Fricción de compra", definition:"Dificultad para terminar una compra"};
      const topic = {...savedTopic, localization:{original_language:"en", original, en:original, es}};
      const html = render({...base, topics:[topic]});
      for (const search of ["friccion", "una compra", "purchase", "completing"]) {
        assert.ok(matchesSignalTopic(topic,locale,search));
      }
      assert.equal(matchesSignalTopic(topic,locale,"absent"),false);
      assert.ok(html.includes(es.name));
      assert.ok(html.includes(es.definition));
      assert.ok(html.includes(original.definition));
      assert.equal(topicEditorFromDefinitionV1(topic).label,original.name);
      assert.equal(topicEditorFromDefinitionV1(topic).definition,original.definition);
    });
    test("the first page only renders 25 catalog topics and marks untranslated text", () => {
      const topics = Array.from({length:26},(_,i)=>({...savedTopic,term_key:"t"+i,label:"Name "+i}));
      const html = render({...base,topics});
      assert.match(html,/Name 24/);
      assert.doesNotMatch(html,/Name 25/);
      assert.match(html,/Idioma original/);
    });
  }
  test(`${locale}: a mass-labeling study uses its settings and unified classification controls`, () => {
    const html = render({ ...base, topics: [savedTopic] }, true, true);
    assert.ok(html.includes(messages.LabelingStudySettings.title));
    assert.ok(html.includes(messages.StudyLabeling.title));
    assert.ok(!html.includes(messages.Mfp.experimental));
    assert.ok(!html.includes(messages.AdminWorkspace.topics.definedInterestDecision.title));
    assert.ok(!html.includes(messages.AdminWorkspace.topics.actions.search));
  });
  test(`${locale}: MFP replaces legacy decision and selection controls without enabling an unloaded action`, () => {
    const html=render({...base,topics:[savedTopic]},true);
    assert.ok(html.includes(messages.Mfp.journey.title));
    assert.ok(html.includes(messages.Mfp.membership.title));
    assert.ok(html.includes(messages.Mfp.experimental));
    assert.ok(!html.includes(messages.AdminWorkspace.topics.definedInterestDecision.title));
    assert.ok(!html.includes(messages.AdminWorkspace.topics.definedInterestSelection.title));
    assert.match(html, /<details open=""/u);
    assert.ok(!html.includes(messages.AdminWorkspace.topics.actions.search));
  });
  test(`${locale}: an empty authorized brand can define interests without implying mentions or execution`, () => {
    const html = render();
    assert.match(html, /href="\/go\/brand\/new-brand-id\/data"/u);
    assert.doesNotMatch(html, /data-client-processing-policy/u);
    assert.match(html, new RegExp(messages.AdminWorkspace.topics.readiness.awaiting_import.title, "u"));
    assert.doesNotMatch(html, /<progress|topics-manager__results/u);
    const create = html.match(/<button[^>]*>[^]*?Create topic<\/button>/u);
    if (locale === "en-US" && create) assert.doesNotMatch(create[0].slice(create[0].lastIndexOf("<button")), /disabled/u);
  });
  test(`${locale}: saved category interests remain editable before import while search stays disabled`, () => {
    const html = render({ ...base, topics: [savedTopic] });
    assert.ok(html.includes(messages.AdminWorkspace.topics.scopes.category));
    assert.doesNotMatch(html, /<fieldset[^>]*disabled/u);
    const searchLabel = messages.AdminWorkspace.topics.actions.search;
    const searchButton = html.match(new RegExp(`<button[^>]*disabled[^>]*>[^<]*(?:<svg[^]*?<\\/svg>)?${searchLabel}<\\/button>`, "u"));
    assert.ok(searchButton, "search must be disabled before data is available");
    assert.match(html, /Difficulty completing a purchase/u);
  });
  test(`${locale}: a defined interest opens before earlier discovered results`, () => {
    const earlier = { ...emergentTopic, term_key: "earlier-discovery", label: "Earlier discovered result" };
    const html = render({ ...base, topics: [earlier, savedTopic] });
    assert.match(html, /<h3[^>]*>Purchase friction<\/h3>/u);
    assert.match(html, /href="#defined-interests"/u);
    const list = html.slice(html.indexOf('id="defined-interests"'), html.indexOf("</aside>"));
    assert.ok(list.indexOf("Purchase friction") < list.indexOf("Earlier discovered result"));
    assert.match(list, /Earlier discovered result/u, "older results remain accessible");
  });
  test(`${locale}: an emergent mixed-scope draft uses the same editor without adopting, guiding, or following automatically`, () => {
    const html = render({ ...base, topics: [emergentTopic] });
    assert.ok(html.includes(messages.AdminWorkspace.topics.scopes.all_conversations));
    assert.ok(html.includes(messages.AdminWorkspace.topics.origin.workspace_discovery));
    assert.ok(html.includes(messages.AdminWorkspace.topics.editor.workspaceSource));
    assert.ok(html.includes(messages.AdminWorkspace.topics.fields.discoveryGuidance));
    const checkbox = html.match(/<input\b[^>]*type="checkbox"[^>]*>/u)?.[0];
    assert.ok(checkbox); assert.doesNotMatch(checkbox, /checked|\brequired\b/u);
    assert.doesNotMatch(html, /<fieldset[^>]*disabled/u);
    assert.doesNotMatch(html, /open:cluster-17/u, "internal cluster identity is not exposed as instructions");
    const buttons = html.match(/<button\b[^]*?<\/button>/gu) ?? [];
    assert.equal(buttons.some((button) => button.includes(messages.AdminWorkspace.topics.actions.follow)), false);
    assert.equal(buttons.some((button) => button.includes(messages.AdminWorkspace.topics.discovered.use)), false);
    assert.match(render({ ...base, topics: [{ ...emergentTopic, discovery_guidance: true }] }), /<input\b[^>]*type="checkbox"[^>]*checked/u);
  });
  test(`${locale}: read-only access disables editing, independently of the presence of data`, () => {
    const html = render({ ...base, topics: [savedTopic], capabilities: { ...base.capabilities, can_edit: false } });
    assert.match(html, /<fieldset[^>]*disabled/u);
    assert.match(html, new RegExp(messages.AdminWorkspace.topics.permissions.readOnly.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "u"));
  });
  test(`${locale}: unresolved processing mode stays neutral while preserving interests and blocking search`, () => {
    const html = render({ ...base, topics: [savedTopic], capabilities: { ...base.capabilities, can_execute: true },
      readiness: { ...base.readiness, state: "needs_preparation", next_action: "prepare_mentions", reason_code: "topic_mentions_not_prepared" }
    });
    assert.ok(!html.includes(messages.AdminWorkspace.topics.readiness.needs_preparation.title));
    assert.ok(!html.includes(messages.AdminWorkspace.topics.actions.viewReceived));
    assert.match(html, /Difficulty completing a purchase/u);
    assert.doesNotMatch(html, /<fieldset[^>]*disabled/u);
    const buttons = html.match(/<button\b[^]*?<\/button>/gu) ?? [];
    const search = buttons.find((button) => button.includes(messages.AdminWorkspace.topics.actions.search));
    assert.ok(search);
    assert.match(search, /^<button[^>]*disabled/u);
  });
}

test("desktop TopicCatalog renders localized rows, date, original badge and an expandable definition with the reader dictionary", async () => {
  const { readerMessages } = await import("../../i18n/reader-messages");
  const { Window } = await import("happy-dom");
  const browser = new Window({width:1440, url:"https://example.invalid/brands/demo/settings/topics"});
  Object.assign(globalThis, { window:browser, self:browser, document:browser.document, navigator:browser.navigator,
    Element:browser.Element, HTMLElement:browser.HTMLElement, Node:browser.Node, ResizeObserver:browser.ResizeObserver,
    getComputedStyle:browser.getComputedStyle.bind(browser), IS_REACT_ACT_ENVIRONMENT:true });
  const {createRoot} = await import("react-dom/client");
  const messages = JSON.parse(await readFile(new URL("../../../messages/es-MX.json", import.meta.url), "utf8"));
  const original = {name:savedTopic.label, definition:savedTopic.definition};
  const es = {name:"Fricción de compra", definition:"Dificultad para terminar una compra"};
  const topics = [
    {...savedTopic, localization:{original_language:"en", original, en:original, es}},
    {...savedTopic, label:"Untitled", term_key:"untitled", updated_at:"2026-12-22T02:30:00Z"},
  ];
  // The surrounding team editor needs its own dictionary. Project only the list as a reader.
  const catalog = JSON.parse(JSON.stringify(messages));
  catalog.AdminWorkspace.topics.list = (readerMessages(messages,"es-MX") as typeof messages).AdminWorkspace.topics.list;
  const element = document.createElement("div");
  document.body.appendChild(element);
  const root = createRoot(element);
  try {
    await React.act(async () => root.render(createElement(NextIntlClientProvider,
      {locale:"es-MX", messages:catalog, timeZone:"UTC"} as ComponentProps<typeof NextIntlClientProvider>,
      createElement(TopicsManager,{brandId:"new-brand-id", workspaceId:"workspace-test",
        actorId:"00000000-0000-4000-8000-000000000001",initial:{...base,workspace:{...base.workspace,timezone:"America/Mexico_City"},topics}}))));
    const table = element.querySelector("table");
    assert.ok(table);
    const list = messages.AdminWorkspace.topics.list;
    assert.ok(table.querySelector("thead")?.textContent?.includes(list.date));
    assert.ok(table.textContent?.includes(list.original));
    assert.match(table.textContent!, /21 dic 2026/);
    const trigger = Array.from(table.querySelectorAll("button")).find(button => button.textContent?.includes(es.name));
    assert.ok(trigger);
    await React.act(async () => trigger.click());
    assert.match(table.textContent!, /Dificultad para terminar una compra/);
    assert.ok(table.textContent?.includes(original.definition));
  } finally {
    await React.act(async () => root.unmount());
    element.remove();
    await browser.happyDOM.close();
  }
});
