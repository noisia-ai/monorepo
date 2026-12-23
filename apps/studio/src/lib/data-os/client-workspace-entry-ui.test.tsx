import { buildAppNavigation } from "../navigation/app-navigation";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider, useTranslations } from "next-intl";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { ClientBrandWorkspaceData } from "../../components/brands/ClientBrandWorkspaceData";
import { TopicsManager } from "../../components/brands/TopicsManager";
import { searchDate, searchState, AcquisitionPlanManager, AcquisitionBriefForm } from "../../components/admin/AcquisitionPlanManager";
import type { ClientBrandWorkspaceEntryV1 } from "./workspace-management-entry";
import type { SignalTopicsManagementProductV1 } from "./signal-topics-management";
Object.assign(globalThis, { React });
const router = { back() {}, forward() {}, refresh() {}, hmrRefresh() {}, push() {}, replace() {}, prefetch() {} };
const entry: ClientBrandWorkspaceEntryV1 = { workspaceId: "abcdef01-0000-4000-8000-000000000001", workspaceSlug: "brand-one",
  brandId: "abcdef02-0000-4000-8000-000000000002", name: "First assigned brand", timezone: "UTC", requestScope: "actor-one-workspace-one",
  canManageBrandContext: true,
  capabilities: { can_view: true, can_edit_topics: true, can_import_mentions: true, can_select_signal: true,
    can_execute_topics: false, can_adopt_topics: false, can_request_processing: true },
  navigation: { brandOsHref: "/signal/brand-one/manage/brand-os", topicsHref: "/signal/brand-one/manage/topics", dataHref: "/signal/brand-one/manage/data", signalHref: "/signal/brand-one" } };
const catalog = JSON.parse(JSON.stringify({ workspace: { id: entry.workspaceId, slug: entry.workspaceSlug, name: entry.name, timezone: "UTC", operational_corpus: null },
  profile: null, active_profile_id: null, topics: [], execution: null, search_execution_id: null, search_is_current: false,
  capabilities: { can_view: true, can_edit: true, can_execute: false, can_adopt: false,
    can_request_processing: true },
  readiness: { state: "awaiting_import", canonical_mentions: 0, operational_corpus_id: null, next_action: "import_mentions", reason_code: "topic_mentions_required" },
  embedding_preflight: { status: "blocked", requires_paid_call: false, missing_inputs: 0, estimated_micro_usd: 0, embedding_model: null, pricing_version: null, error_code: "topic_mentions_required" },
  discovered: { run_key: null, items: [], available: false } })) as SignalTopicsManagementProductV1;
for (const locale of ["es-MX", "en-US"]) {
  const messages = JSON.parse(await readFile(new URL(`../../../messages/${locale}.json`, import.meta.url), "utf8"));
  const render = (children: React.ReactNode) => renderToStaticMarkup(<NextIntlClientProvider locale={locale} timeZone="UTC" messages={messages} onError={(error) => { throw error; }}>
    <AppRouterContext.Provider value={router}>{children}</AppRouterContext.Provider>
  </NextIntlClientProvider>);
  test(`${locale}: searches wait for the plan before painting the composer and imports mount only file actions`, () => {
    const labels = messages.AdminWorkspace.data.acquisition;
    const mount = (surface:"imports"|"searches") => render(<AcquisitionPlanManager surface={surface} workspaceId={entry.workspaceId} timezone="UTC" importsOnly={surface==="imports"} />);
    const searches = mount("searches"), imports = mount("imports");
    assert.ok(searches.includes(messages.AdminWorkspace.data.corpusReadiness.loading));
    assert.ok(!searches.includes(labels.actions.prepare));
    assert.ok(!searches.includes(labels.manualImport.body));
    assert.ok(imports.includes(labels.manualImport.body));
    assert.ok(!imports.includes(labels.actions.prepare));
  });
  test(`${locale}: Global acquisition explains availability without a failing form`, () => {
    function GlobalBrief() {
      const t = useTranslations("AdminWorkspace.data.acquisition");
      const brief = { options: { countries: [] } } as unknown as React.ComponentProps<typeof AcquisitionBriefForm>["brief"];
      return <AcquisitionBriefForm t={t} brief={brief} busy={false} error="raw_failure" locale={locale} onSubmit={() => assert.fail()} />;
    }
    const html = render(<GlobalBrief />);
    assert.match(html, locale === "es-MX" ? /sin restricción de país/u : /without a country restriction/u);
    assert.doesNotMatch(html, /raw_failure|<form|<select|<button/u);
  });
  test(`${locale}: Topics keeps draft authoring but hides processing for server-incapable client`, () => {
    const html = render(<TopicsManager brandId={entry.brandId} workspaceId={entry.workspaceId} actorId="00000000-0000-4000-8000-000000000001" initial={catalog}
      requestScope={entry.requestScope} navigation={entry.navigation} />);
    // A stale processing grant cannot mount operator effects in the client shell.
    for (const variant of [{}, { mfpEnabled: true }, { massLabelingEnabled: true }]) {
      const markup = render(<TopicsManager {...variant} brandId={entry.brandId} workspaceId={entry.workspaceId}
        actorId="00000000-0000-4000-8000-000000000001" initial={catalog} navigation={entry.navigation} />);
      assert.doesNotMatch(markup, /role="alert"|client-processing-journey|mfp-journey|topics-manager__preparation|\/manage\/data|admin-topic-analysis/u);
      assert.ok(markup.includes(messages.AdminWorkspace.topics.actions.create));
    }
    assert.ok(html.includes(messages.AdminWorkspace.topics.actions.create));
    assert.doesNotMatch(html, /data-analysis-receipt|data-incremental-editorial|\/studio|admin-topic-analysis/u);
    assert.ok(!html.includes(messages.AdminWorkspace.topics.actions.search));
    const denied = render(<TopicsManager brandId={entry.brandId} workspaceId={entry.workspaceId} actorId="00000000-0000-4000-8000-000000000001" initial={{ ...catalog,
      capabilities: { can_view: false, can_edit: false, can_execute: false, can_adopt: false,
        can_request_processing: false } }} requestScope={entry.requestScope} navigation={entry.navigation} />);
    assert.match(denied, /role="alert"/u); assert.doesNotMatch(denied, /<input|<button/u);
  });
  test(`${locale}: viewer data exposes unknown receipt honestly without import or model controls`, () => {
    const viewer = { ...entry, canManageBrandContext: false,
      capabilities: { ...entry.capabilities, can_import_mentions: false, can_edit_topics: false, can_select_signal: false } };
    const html = render(<ClientBrandWorkspaceData entry={viewer} corpus={null} initialReadiness={null} />);
    assert.ok(html.includes(messages.ClientWorkspaceEntry.dataReadOnly));
    assert.doesNotMatch(html, /<form|type="file"|query-generation|data-incremental-editorial/u);
    assert.ok(html.includes("—"));
  });
  test(`${locale}: import-only clients have no configuration or generation command, while internal controls remain`, () => {
    const denied = render(<AcquisitionPlanManager workspaceId={entry.workspaceId} timezone="UTC" importsOnly canProcess={false} configurationRequest={1} />);
    const acquisition = messages.AdminWorkspace.data.acquisition;
    for (const text of [acquisition.manualImport.prepareQueries, acquisition.manualImport.configuration,
      acquisition.actions.prepare, acquisition.actions.addConnector, acquisition.actions.promote])
      assert.ok(!denied.includes(text), text);
    const internal = render(<AcquisitionPlanManager workspaceId={entry.workspaceId} timezone="UTC" importsOnly />);
    assert.ok(internal.includes(acquisition.manualImport.prepareQueries), "internal default remains unchanged");
    assert.ok(internal.includes(acquisition.manualImport.configuration));
  });
}

test("the old Signal entrance uses accessible brands and skips client queries for the team", async () => {
  const page = await readFile(new URL("../../app/signal/page.tsx", import.meta.url), "utf8");
  const team = page.indexOf('if (appUser.userType === "noisia_internal") redirect("/brands")');
  assert.ok(team > page.indexOf('await requirePortalUser("/signal")') && team >= 0);
  assert.ok(page.indexOf("await clientBrandLinks(appUser)") > team);
  assert.ok(page.includes('redirect(clientBrandDestination(brands) ?? "/brands")'));
  assert.doesNotMatch(page, /listSignalOutputsForUser|ClientBrandWorkspaceList/);
});

test("both brand output IDs and authorized workspace IDs lead to Listening", async () => {
  const source = await readFile(new URL("../../app/signal/[outputId]/page.tsx", import.meta.url), "utf8");
  const guard = source.indexOf('await requirePortalUser(');
  assert.ok(guard >= 0 && source.indexOf('await getSignalOutputForUser(session.appUser, outputId)') > guard);
  assert.ok(source.indexOf('await resolveSignalWorkspaceForUser(session.appUser, { workspaceId: outputId })') > guard);
  assert.ok(source.includes('redirectLegacyBrand(session.appUser, output.brandId, "knowledge")'));
  assert.ok(source.includes('redirectLegacyBrand(session.appUser, workspace.subject.id, "knowledge")'));
});

test("client Data keeps legacy processing and acquisition controls outside the policy view", async () => {
  const source = await readFile(new URL("../../components/brands/ClientBrandWorkspaceData.tsx", import.meta.url), "utf8");
  assert.match(source, /WorkspaceCorpusReadinessPanel[\s\S]{0,180}showProcessingControls=\{false\}/u);
  assert.match(source, /SelfServiceImportManager[\s\S]{0,220}canProcess=\{false\}/u);
  assert.match(source, /<ClientProcessingJourney workspaceId=\{entry\.workspaceId\}/u);
});

test("client Data resolves access before redirecting to the brand", async () => {
  const source = await readFile(new URL("../../app/signal/[outputId]/manage/data/page.tsx", import.meta.url), "utf8");
  const check=source.indexOf("if (!entry) notFound()");
  assert.ok(check>=0 && source.indexOf('redirectLegacyBrand(session.appUser, entry.brandId, "sources")')>check);
});

test("neither client role receives internal navigation or publishing actions",()=>{
  for (const role of ["client_viewer","client_admin"] as const) {
    const nav=buildAppNavigation({role,brand:{slug:"sample",name:"Sample"}});
    assert.ok(nav);
    assert.deepEqual(nav.brand?.items.map(entry=>entry.key),[...(role==="client_admin"?["briefs"]:[]),"knowledge","knowledge-topics","knowledge-mentions","boards","deliverables"]);
    assert.doesNotMatch(JSON.stringify(nav),/processing|manage|settings|sources/u);
  }
});

test("a search space has one status even if earlier imports succeeded",()=>{
  assert.equal(searchState(false,undefined,undefined,0,false),"empty");
  assert.equal(searchState(true,undefined,undefined,0,true),"ready");
  assert.equal(searchState(true,undefined,undefined,0,false),"upload");
  assert.equal(searchState(true,undefined,undefined,15,false),"data");
  for(const [status,expected] of [["queued","running"],["failed","failed"],["paused_budget","paused"]] as const)
    assert.equal(searchState(true,{status,quote:null},undefined,15,false),expected);
});

test("search calendar dates survive both offsets while timestamps still use local time",()=>{
  for(const zone of ["America/Mexico_City","Asia/Tokyo"]){
    assert.equal(searchDate("2025-12-01","en-US",zone),"Dec 1, 2025");
    assert.equal(searchDate("2026-11-30","en-US",zone),"Nov 30, 2026");
  }
  assert.equal(searchDate("2025-12-01T00:00:00Z","en-US","America/Mexico_City"),"Nov 30, 2025");
});

test("client creation uses the current entry with a scoped admin context, even with a single brand", async () => {
  const list = await readFile(new URL("../../app/(app)/brands/page.tsx", import.meta.url), "utf8");
  const page = await readFile(new URL("../../app/(app)/new/brand/page.tsx", import.meta.url), "utf8");
  assert.match(list, /loadClientBrandCreationContextV1\(session.appUser\)/);
  assert.match(list, /if \(destination && !canCreateBrand\)/);
  assert.match(list, /canCreateBrand && <UiLinkButton[^>]+href=\{APP_NEW_BRAND_PATH\}/);
  assert.match(page, /loadClientBrandCreationContextV1\(session.appUser\)/);
  assert.match(page, /if \(!context \|\| query.c !== undefined\) notFound\(\)/);
  assert.ok(page.indexOf("<ClientBrandConversation") < page.indexOf("await readWholeOnboardingConversation"));
  assert.doesNotMatch(list, /\/signal\/brands\/new/);
});

test("theme outputs and workspaces leave the retired viewer without opening a report", async () => {
  const source = await readFile(new URL("../../app/signal/[outputId]/page.tsx", import.meta.url), "utf8");
  assert.match(source, /redirect\("\/brands"\)/);
  assert.doesNotMatch(source, /SignalV2WorkspacePage|SignalReportShell|output\.payload/);
});

test("brand progress uses the workspace clock for the most recent study and preserves calendar bounds", async () => {
  const source = await readFile(new URL("../../components/brands/BrandOverview.tsx", import.meta.url), "utf8");
  assert.match(source, /formatStudioDate\(data.latest/);
  assert.match(source, /formatStudioRange\(data.period.start/);
  assert.match(source, /timeZone: identity.timezone/);
});

test("the retired workspace inventory component has no active route or definition", async () => {
  await assert.rejects(readFile(new URL("../../components/brands/ClientBrandWorkspaceList.tsx", import.meta.url), "utf8"), {code:"ENOENT"});
});

test("approved reviews open the current brand studies, including a draft without a public output", async () => {
  const read = (file: string) => readFile(new URL("../../" + file, import.meta.url), "utf8");
  const composer = await read("components/analysis/SignalComposer.tsx");
  const review = await read("components/team-pages/StudyReview.tsx");
  const route = await read("app/(app-brand)/brands/[slug]/studies/manage/review/[analysisId]/page.tsx");
  assert.ok(!composer.includes('href={`/signal/'));
  assert.ok(composer.includes("<UiLinkButton href={studiesHref}>"));
  assert.ok(review.includes("studiesHref={studiesHref}"));
  assert.ok(route.includes('studiesHref={appBrandPath(slug,"deliverables")}'));
});

test("a published analysis referenced by an older strategic report reaches Studies after brand authorization", async () => {
  const source = await readFile(new URL("../../app/signal/[outputId]/page.tsx", import.meta.url), "utf8");
  const auth = source.indexOf("await getSignalOutputForUser(session.appUser, outputId)");
  const branch = source.indexOf("if (output.tbAnalysisId)");
  assert.ok(auth > 0 && branch > auth && branch > source.indexOf("if (output.brandId)"));
  assert.ok(source.slice(branch).includes('redirectLegacyBrand(session.appUser, output.brandId, "deliverables")'));
});

test("home ranks comparable topics by absolute movement without inventing a baseline", async () => {
  const { movingTopics } = await import("../../components/brands/BrandActivity");
  const row = (key:string, now:number, previous:number|null) => ({
    key, name:{es:key,en:key}, current:{mentions:now}, previous:previous===null ? null : {mentions:previous},
  });
  const rows = [row("steady",500,500),row("new",900,null),row("up",20,9),row("down",3,19)];
  assert.deepEqual(movingTopics(rows).map(item=>[item.key,item.change]), [["down",-16],["up",11]]);
});

test("home requests the current map for both recent mentions and the selected mention", async () => {
  const { brandMentionParams } = await import("../../components/brands/BrandActivity");
  const period = {start:"2026-11-21",end:"2026-12-20"};
  const list = brandMentionParams(period);
  assert.equal(list.get("limit"),"4");
  assert.equal(list.get("direction"),"desc");
  const detail = brandMentionParams(period,"sample");
  assert.equal(detail.get("mention"),"sample");
  assert.equal(detail.has("limit"),false);
  for (const params of [list,detail]) {
    assert.equal(params.get("conversation_segment"),"all");
    assert.equal(params.get("view"),"all_conversations");
    assert.equal(params.get("start"),period.start);
    assert.equal(params.get("end"),period.end);
  }
});
