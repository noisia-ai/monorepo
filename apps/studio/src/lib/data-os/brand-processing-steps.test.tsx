import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { analysisRejection } from "../../components/brands/useWorkspaceAnalysis";
import { BrandProcessingSteps, ProcessingTimeline } from "../../components/brands/BrandProcessingSteps";
import { TopicsManager } from "../../components/brands/TopicsManager";
import { buildAppNavigation } from "../navigation/app-navigation";
import type { SignalTopicsManagementProductV1 } from "./signal-topics-management";

Object.assign(globalThis, { React });
const router = { back() {}, forward() {}, refresh() {}, hmrRefresh() {}, push() {}, replace() {}, prefetch() {} };
const workspaceId = "abcdef01-0000-4000-8000-000000000001", brandId = "abcdef02-0000-4000-8000-000000000002";
const source = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const catalog = JSON.parse(JSON.stringify({ workspace: { id: workspaceId, slug: "brand-one", name: "Synthetic brand", timezone: "UTC", operational_corpus: null },
  profile: null, active_profile_id: null, topics: [], execution: null, search_execution_id: null, search_is_current: false,
  capabilities: { can_view: true, can_edit: true, can_execute: false, can_adopt: false, can_request_processing: true },
  readiness: { state: "awaiting_import", canonical_mentions: 0, operational_corpus_id: null, next_action: "import_mentions", reason_code: "topic_mentions_required" },
  embedding_preflight: { status: "blocked", requires_paid_call: false, missing_inputs: 0, estimated_micro_usd: 0, embedding_model: null, pricing_version: null, error_code: "topic_mentions_required" },
  discovered: { run_key: null, items: [], available: false } })) as SignalTopicsManagementProductV1;

for (const locale of ["es-MX", "en-US"]) {
  const messages = JSON.parse(source(`../../../messages/${locale}.json`));
  const render = (node: React.ReactNode) => renderToStaticMarkup(<AppRouterContext.Provider value={router as never}>
    <NextIntlClientProvider locale={locale} messages={messages} timeZone="UTC">{node}</NextIntlClientProvider></AppRouterContext.Provider>);
  // What each step is called on screen, in the order the steps are done.
  test(`${locale}: the clock shows stopped steps, a direct action and grouped figures`,()=>{
    const html=render(<ProcessingTimeline rows={[{stage:"map",status:"stopped",items:89081,total:89081,rate:2382,remaining:60,cause:null},
      {stage:"listening",status:"queued",items:0,total:1000,rate:null,remaining:null,cause:null}]} open={()=>{}}/>);
    assert.ok(!html.includes(new Intl.NumberFormat(locale).format(89081)));
    assert.ok(!html.includes(new Intl.NumberFormat(locale).format(2382)));
    assert.equal((html.match(/<button/g)??[]).length,2);
    assert.equal((html.match(/data-help=/g)??[]).length,1);
    assert.ok(html.includes(messages.AdminWorkspace.topics.clock.rate));
    assert.ok(html.includes(messages.AdminWorkspace.topics.clock.map));
    assert.ok(html.includes(messages.AdminWorkspace.topics.clock.stopped));
    assert.match(html,/role="alert"/u);
    assert.match(html,/ui-table/u);
  });
  const steps = [messages.LabelingStudySettings.title, messages.AdminWorkspace.topics.analysis.title, messages.StudyLabeling.title];

  test(`${locale}: the processing of a brand is one walk, in order, with the product's own steps`, () => {
    const html = render(<BrandProcessingSteps brandId={brandId} workspaceId={workspaceId} catalogVersion="empty:0" signalHref="/brands/brand-one/listening/topics" />);
    const at = steps.map(step => html.indexOf(step));
    assert.ok(at.every(position => position >= 0), "the study, the analysis and the classification are there");
    assert.deepEqual([...at].sort((a, b) => a - b), at, "from top to bottom, as they are done");
    // The button that starts the first analysis of a new brand is on a screen again.
    assert.ok(html.includes(messages.AdminWorkspace.topics.analysis.start));
    assert.doesNotMatch(html, /USD|\$\d/u);
  });

  test(`${locale}: the topics screen mounts the team's processing only when it is told to, never because of the page it is on`, () => {
    const navigation = { dataHref: "/brands/brand-one/sources/imports", signalHref: "/brands/brand-one/listening/topics", processingHref: "/brands/brand-one/sources/processing" };
    const shown = render(<TopicsManager massLabelingEnabled showProcessing brandId={brandId} workspaceId={workspaceId} actorId="00000000-0000-4000-8000-000000000001"
      initial={catalog} navigation={navigation} />);
    assert.ok(steps.every(step => shown.includes(step)));
    // The same page, the same brand, the same person's grant in the browser: without the server's word, nothing.
    for (const props of [{}, { showProcessing: false }]) {
      const hidden = render(<TopicsManager massLabelingEnabled {...props} brandId={brandId} workspaceId={workspaceId} actorId="00000000-0000-4000-8000-000000000001"
        initial={catalog} navigation={navigation} />);
      assert.ok(!hidden.includes(messages.StudyLabeling.title) && !hidden.includes(messages.LabelingStudySettings.title));
      assert.ok(hidden.includes(messages.AdminWorkspace.topics.actions.create), "the catalog is still edited there");
    }
  });

  test(`${locale}: the texts that sent people elsewhere point at where the work is done`, () => {
    assert.doesNotMatch(messages.AdminWorkspace.data.corpusPreparation.body.completed, /Topics|Tópicos/u);
    assert.doesNotMatch(messages.Listening.metrics.empty, /brand profile|ficha de la marca/u);
    assert.ok(messages.AdminWorkspace.topics.editor.pendingAction.length > 0);
  });
}

test("the Processing page decides on the server who sees the steps: a team person who may ask for processing, on a brand whose product is the map", () => {
  const page = source("../../app/(app-brand)/brands/[slug]/sources/processing/page.tsx");
  // The page is the team's: a client never gets to it.
  assert.match(page, /requireBrandSection\(slug, "sources-mentions", searchParams\)/u);
  const ways = (role: string) => JSON.stringify(buildAppNavigation({ brand: { slug: "brand-one", name: "Brand" }, role }));
  assert.match(ways("noisia_admin"), /sources\/processing/u, "an administrator of the team has it in the brand's menu");
  for (const role of ["client_admin", "client_viewer"]) assert.doesNotMatch(ways(role), /sources\/processing/u, `${role} has no way to the Processing page`);
  // And within the team, what the server says the person may do, not what the browser holds.
  assert.match(source("./processing-controls.ts"), /const showProcessing = Boolean\(topics\?\.capabilities\.can_view && topics\.capabilities\.can_request_processing && massLabeling\);/u);
  assert.match(page, /\{showProcessing && topics \? \(\s+<BrandProcessingSteps /u);
  // After text and vectors, as their continuation.
  assert.ok(page.indexOf("<WorkspaceCorpusReadinessPanel") < page.indexOf("<BrandProcessingSteps"));
  // The topics screens keep the catalog and say nothing of processing; the notice of a pending calculation links here.
  const topics = source("../../app/(app-brand)/brands/[slug]/settings/topics/page.tsx");
  assert.match(topics, /processingHref: appBrandPath\(slug, "sources-mentions"\)/u);
  assert.match(topics, /showProcessing=\{false\}/u);
  assert.doesNotMatch(source("../../app/signal/[outputId]/manage/topics/page.tsx"), /showProcessing/u);
  const manager = source("../../components/brands/TopicsManager.tsx");
  assert.match(manager, /const processingVisible = showProcessing \?\? !navigation;/u);
  assert.match(manager, /\{navigation\?\.processingHref \? \(\s+<UiLinkButton href=\{navigation\.processingHref\}>\{t\("editor\.pendingAction"\)\}<\/UiLinkButton>/u);
  // The vectors are shown open: what is being made is not behind a fold.
  assert.match(source("../../components/admin/WorkspaceCorpusEmbeddingsControls.tsx"), /<UiDisclosure open title=/u);
});

test("retry a lost response with its key, release only explicit input errors",()=>{
  assert.equal(analysisRejection(503,null),undefined);
  for(const status of [408,429,500,502,503,504]){
    for(const error of ["workspace_analysis_request_rejected","workspace_analysis_category_required"])
      assert.equal(analysisRejection(status,{error}),undefined);
  }
  assert.equal(analysisRejection(422,{error:"unknown"}),undefined);
  assert.equal(analysisRejection(400,null),undefined);
  assert.equal(analysisRejection(422,{error:"workspace_analysis_category_required"}),"workspace_analysis_category_required");
});
