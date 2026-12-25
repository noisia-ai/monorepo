import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import React, { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import test from "node:test";
import tokens from "../../../../../packages/ui-tokens/tokens.json";
import { chartSeries, seriesColor } from "../../components/ui/UiChart";
import ts from "typescript";
import {localizedSignalTopic} from "../../components/signal-v2/signal-topic-localization";
import * as attributeChoice from "../../components/signal-v2/signal-mention-attribute-choice";
import * as positionWording from "../../components/signal-v2/signal-position-wording";
import { overviewForReaderV1 } from "./signal-consumer-signal-reader";
import {validNativeTopicDetail} from "../../components/signal-v2/SignalWorkspaceTopicDetail";
import type { SignalWorkspaceTopicReadBundleV1 } from "@noisia/db";
import type { SignalWorkspaceTopicsOverviewV1, SignalWorkspaceOverviewV1, SignalWorkspaceImportedOverviewV1,
  SignalWorkspaceDefinedInterestOverviewV1 } from "@noisia/query-engine";
import { todayForSignalTimezone } from "../../components/signal-v2/SignalAnalyticsFilter";
import { SignalEvidenceDrawer } from "../../components/signal-v2/SignalEvidenceDrawer";
import { validInitialTopicBundle, SignalV2WorkspaceTopics, SignalWorkspaceTopicDisposition, nativeTopicsVolumeChartV1, workspaceTermsForSectionV1, selectWorkspaceTermV1 } from "../../components/signal-v2/SignalV2WorkspaceTopics";
import { SignalTopicsRankingCard, SignalTopicsRankingList } from "../../components/signal-v2/SignalTopicsPrimitives";
import { buildSignalTopicSentimentOption, buildSignalTopicTrendOption } from "../../components/signal-v2/SignalTopicChartOptions";
Object.assign(globalThis, { React });
const data: SignalWorkspaceTopicsOverviewV1 = {
  contract_version: "signal-workspace-topics-serving-v1", source: "workspace_computed", workspace_id: "workspace", corpus_id: null,
  scope: "all_conversations", generation_id: "generation", source_engine_execution_id: "engine", is_current: true, is_processing: false, selection_revision: 3,
  filters: { date_from: null, date_to: null }, available_dates: { date_from: "2026-09-01", date_to: "2026-09-08" },
  scope_digest: "sha256:scope", observed_at: "2026-09-08T00:00:00.000000Z", denominator: 10,
  coverage: { processed: 10, assigned_unique: 8, abstained: 1, noise: null, unresolved: 1, withheld: 2 }, interpretation_coverage: { interpreted_unit_count: 32, expected_unit_count: 357, complete: false }, quality: "not_calibrated",
  terms: ["Delivery", "Support"].map((label, index) => ({ term_key: `topic${index}`, label, definition: `${label} experiences`,
    kind: "topic" as const, definition_revision: 1, definition_digest: "sha256:def", selected: true, mention_count: 7, share_of_corpus: 0.7, basis: "computed_cluster" })),
  series: [], limitations: ["computed_memberships_not_semantic_precision"]
};
async function render(locale: string, payload: SignalWorkspaceOverviewV1 = data, surface: "summary" | "topics" | "consumers" = "topics", refreshFailed = false) {
  const messages = JSON.parse(await readFile(new URL(`../../../messages/${locale}.json`, import.meta.url), "utf8"));
  return renderToStaticMarkup(createElement(NextIntlClientProvider,
    { locale, messages, timeZone: "UTC" } as React.ComponentProps<typeof NextIntlClientProvider>,
    createElement(SignalV2WorkspaceTopics, { brandName: "Alexa Plus", data: payload, loading: false, surface, refreshFailed,
      onRefresh: async () => true, onOpenTopics: () => undefined, onOpenMentions: () => undefined,
      manageTopicsHref: "/brands/brand/settings/topics", onApplyFilter: async () => true, workspaceTimezone: "America/Mexico_City" })));
}
test("native Signal renders computed multilabel counts without claiming calibrated quality or a study corpus", async () => {
  const html = await render("es-MX");
  assert.match(html, /Pertenencia calculada/); assert.match(html, /no está calibrada/);
  assert.match(html, /sumar más de 100%/); assert.match(html, /Delivery/); assert.match(html, /Support/);
  assert.match(html, /En Tópicos seleccionados/); assert.match(html, /Zona horaria de la marca: America\/Mexico_City/);
  assert.match(html, /Datos: Alexa Plus/);
  assert.doesNotMatch(html, /Precisión:|studio\/corpora|Investigar insights/);
  assert.ok(html.indexOf("Tópicos seleccionados") < html.indexOf("Pertenencia calculada"));
});
test("empty completed catalogue is actionable without creating synthetic Topics or narratives", async () => {
  const html = await render("en-US", { ...data, terms: [] });
  assert.match(html, /No Topics selected/); assert.match(html, /Manage Topics/);
  assert.match(html, /Narratives and insights are not yet available/); assert.doesNotMatch(html, /topic0|topic1/);
});
test("a defined interest labels settled citations and never presents cluster evidence as its decision", async () => {
  const interest: SignalWorkspaceDefinedInterestOverviewV1 = {
    ...data, source: "workspace_defined_interest", classification_state: "ready", generation_id: null,
    source_engine_execution_id: null, interest_generation_ids: ["interest-generation"],
    interest_selection_digest: "sha256:selection", evidence_visible_total: 10,
    coverage: { processed: 10, assigned_unique: 2, abstained: null, noise: null, unresolved: null, withheld: 0 },
    terms: [{ ...data.terms[0]!, term_key: "activation", label: "Unrequested activation", kind: "topic",
      basis: "defined_interest", interest_generation_id: "interest-generation", evidence_available: true,
      mention_count: 2, share_of_corpus: 0.2 }]
  };
  const cited = await render("en-US", interest);
  assert.match(cited, /Defined interests/);
  assert.match(cited, /Membership evidence/);
  const source = await readFile(new URL("../../components/signal-v2/SignalV2WorkspaceTopics.tsx", import.meta.url), "utf8");
  assert.match(source, /item\.evidence_origin === "human_correction" \? t\("humanCorrection"\)/u);
  assert.match(source, /item\.decision_citation \? t\("citedDecision"\)/u);
  assert.doesNotMatch(cited, /Clusters were computed from the mentions/);
  const pending = await render("en-US", { ...interest,
    terms: [{ ...interest.terms[0]!, evidence_available: false }] });
  assert.match(pending, /Decision citations are not available here yet/);
  const evidenceButton = pending.match(/<button\b[^>]*>(?:(?!<\/button>)[\s\S])*View evidence<\/button>/)?.[0];
  assert.ok(evidenceButton); assert.match(evidenceButton, /disabled=""/);
});
test("consolidated Signal separates Topics and narratives and exposes real editorial dispositions", async () => {
  const consolidated = { ...data,
    coverage: { ...data.coverage, abstained: 3, noise: 3, unresolved: 2 },
    terms: [...data.terms, { ...data.terms[0]!, term_key: "narrative0", kind: "narrative" as const,
      label: "Alexa+ changes daily routines", definition: "People describe Alexa+ as changing recurring household routines.", mention_count: 4, share_of_corpus: 0.4 }]
  };
  const html = await render("en-US", consolidated);
  assert.match(html, /Topics<span class="ui-tabs__count">2<\/span>/); assert.match(html, /Narratives<span class="ui-tabs__count">1<\/span>/);
  assert.match(html, /Noise<span class="ui-tabs__count">3<\/span>/); assert.match(html, /Unresolved<span class="ui-tabs__count">2<\/span>/);
  assert.doesNotMatch(html, /Narratives and insights are not yet available/);
  assert.deepEqual(workspaceTermsForSectionV1(consolidated, "topics").map(term => term.term_key), ["topic0", "topic1"]);
  assert.deepEqual(workspaceTermsForSectionV1(consolidated, "narratives").map(term => term.term_key), ["narrative0"]);
  const narrativeDisposition = renderToStaticMarkup(createElement(NextIntlClientProvider,
    { locale: "en-US", messages: JSON.parse(await readFile(new URL("../../../messages/en-US.json", import.meta.url), "utf8")), timeZone: "UTC" } as React.ComponentProps<typeof NextIntlClientProvider>,
    createElement(SignalWorkspaceTopicDisposition, { section: "noise", data: consolidated })));
  assert.match(narrativeDisposition, /data-availability="available"/); assert.match(narrativeDisposition, /<strong>3<\/strong>/);
  assert.match(narrativeDisposition, /classified as Noise/);
});

test("native Topic and Narrative panels request evidence through their matching kind route", async () => {
  const source = await readFile(new URL("../../components/signal-v2/SignalV2WorkspaceTopics.tsx", import.meta.url), "utf8");
  assert.match(source, /topics-narratives\/\$\{sectionKind\}\/\$\{encodeURIComponent\(termKey\)\}\/\$\{cursor \? "evidence" : "inspection"\}/u);
  assert.match(source, /body\.kind !== sectionKind/u);
  assert.match(source, /page\.kind === sectionKind/u);
});
test("the Topics calendar uses the workspace timezone on both sides of UTC midnight", t => {
  const cases = [
    { instant: "2026-09-27T04:30:00.000Z", expected: { mexico: "2026-09-26", london: "2026-09-27" } },
    { instant: "2026-09-27T06:30:00.000Z", expected: { mexico: "2026-09-27", london: "2026-09-27" } }
  ];
  for (const item of cases) {
    t.mock.timers.enable({ apis: ["Date"], now: new Date(item.instant) });
    try {
      assert.equal(todayForSignalTimezone("America/Mexico_City").toString(), item.expected.mexico);
      assert.equal(todayForSignalTimezone("Europe/London").toString(), item.expected.london);
    } finally { t.mock.timers.reset(); }
  }
  assert.equal(todayForSignalTimezone("not/a-timezone").toString(), todayForSignalTimezone("UTC").toString());
});
test("native Topics pass the workspace timezone into the calendar filter", async () => {
  const source = await readFile(new URL("../../components/signal-v2/SignalV2WorkspaceTopics.tsx", import.meta.url), "utf8");
  assert.match(source, /date_range: \{ start: dateFrom, end: dateTo \}[\s\S]*timezone: workspaceTimezone/u);
});
test("native Signal routes preserve workspace timezone from initial load through filtering and navigation", async () => {
  const monitoring = await readFile(new URL("../../components/signal-v2/SignalV2BrandMonitoring.tsx", import.meta.url), "utf8");
  const page = await readFile(new URL("../../components/signal-v2/SignalV2WorkspacePage.tsx", import.meta.url), "utf8");
  const topics = await readFile(new URL("../../components/signal-v2/SignalV2WorkspaceTopics.tsx", import.meta.url), "utf8");
  const evidenceDrawer = await readFile(new URL("../../components/signal-v2/SignalEvidenceDrawer.tsx", import.meta.url), "utf8");
  const commandsRoute = await readFile(new URL("../../app/api/data-os/signal/[workspaceId]/topics/[termKey]/commands/route.ts", import.meta.url), "utf8");
  assert.doesNotMatch(monitoring, /timezone(?::|",\s*)\s*"UTC"/u);
  assert.match(monitoring, /timezone: data\.workspace\.timezone/u);
  assert.match(monitoring, /params\.set\("timezone", data\.workspace\.timezone\)/u);
  assert.match(monitoring, /query\.set\("timezone", data\.workspace\.timezone\)/u);
  assert.match(page, /timezone: workspace\.timezone, date_range/u);
  assert.match(topics, /<SignalEvidenceDrawer[\s\S]*?timeZone=\{workspaceTimezone\}/u);
  assert.match(evidenceDrawer, /formatSignalEvidenceDateV1\(record\.occurredAt, locale, timeZone\)/u);
  assert.equal((commandsRoute.match(/timezone: loaded\.workspace\.timezone/gu) ?? []).length, 2);
});
test("stale generation preserves counts while disabling stale evidence access", async () => {
  const html = await render("en-US", { ...data, is_current: false });
  assert.match(html, /Previous result/); assert.match(html, /last complete result is retained/);
  const evidenceButton = html.match(/<button\b[^>]*>(?:(?!<\/button>)[\s\S])*View evidence<\/button>/)?.[0];
  assert.ok(evidenceButton); assert.match(evidenceButton, /disabled=""/);
});

for (const locale of ["es-MX", "en-US"]) {
  test(`${locale}: native summary and Topics share partial unit coverage, overlapping root counts and citations`, async () => {
    const summary = await render(locale, data, "summary"), topics = await render(locale);
    const expected = locale === "es-MX" ? "Interpretación parcial: 32 de 357" : "Partial interpretation: 32 of 357";
    for (const html of [summary, topics]) {
      assert.ok(html.includes(expected)); assert.match(html, /Delivery|Support/);
      assert.ok(html.includes(locale === "es-MX" ? "conteos pueden superponerse" : "counts can overlap"));
      assert.match(html, /<strong>10<\/strong>/); assert.match(html, /<strong>8<\/strong>/);
      assert.doesNotMatch(html, /Precisión:|precision:|1,000|1000/);
    }
    assert.ok(summary.includes(locale === "es-MX" ? "Resumen" : "Overview"));
    assert.ok(summary.includes(locale === "es-MX" ? "Ver todos los Tópicos" : "View all Topics"));
  });
  test(`${locale}: refresh remains available before dated projection and complete/unknown coverage stays honest`, async () => {
    const pending = await render(locale, { ...data, terms: [], generation_id: null, interpretation_coverage: null,
      is_current: false, is_processing: true, available_dates: { date_from: null, date_to: null } }, "summary");
    assert.ok(pending.includes(locale === "es-MX" ? "Preparando el resultado" : "Preparing the Topics result"));
    assert.ok(pending.includes(locale === "es-MX" ? ">Actualizar</button>" : ">Refresh</button>"));
    assert.doesNotMatch(pending, /32[^]*357/);
    const complete = await render(locale, { ...data, interpretation_coverage: { interpreted_unit_count: 357, expected_unit_count: 357, complete: true } });
    assert.ok(complete.includes(locale === "es-MX" ? "Interpretación completa" : "Interpretation is complete"));
    const unknown = await render(locale, { ...data, interpretation_coverage: null });
    assert.ok(unknown.includes(locale === "es-MX" ? "avance de interpretación" : "Interpretation progress"));
    assert.doesNotMatch(unknown, /32[^]*357/);
  });
}

test("failed refresh remains visible in native summary while preserving counts and manual recovery", async () => {
  for (const locale of ["es-MX", "en-US"]) {
    const html = await render(locale, data, "summary", true);
    assert.match(html, /role="alert"/);
    assert.ok(html.includes(locale === "es-MX" ? "No se pudo actualizar" : "could not be refreshed"));
    assert.match(html, /<strong>10<\/strong>/); assert.match(html, /Delivery/);
    assert.ok(html.includes(locale === "es-MX" ? ">Actualizar</button>" : ">Refresh</button>"));
  }
});

for (const locale of ["es-MX", "en-US"]) {
  test(`${locale}: native Topics reuse ranking and detail with unavailable editorial dimensions instead of invented zeroes`, async () => {
    const html = await render(locale);
    assert.equal((html.match(/role="tab"/g) ?? []).length, 4);
    assert.equal((html.match(/role="tabpanel"/g) ?? []).length, 1);
    assert.equal((html.match(/aria-selected="true"/g) ?? []).length, 1);
    assert.ok(html.includes(locale === "es-MX" ? 'Ruido<span class="ui-tabs__count">No disponible</span>' : 'Noise<span class="ui-tabs__count">Unavailable</span>'));
    assert.ok(html.includes(locale === "es-MX" ? 'Narrativas<span class="ui-tabs__count">No disponible</span>' : 'Narratives<span class="ui-tabs__count">Unavailable</span>'));
    assert.match(html, /signal-v2-tn__ranking-metrics--native/);
    assert.match(html, /signal-v2-tn__definition/);
    assert.ok(html.includes(locale === "es-MX" ? "Presencia de este concepto" : "This concept over time"));
    assert.ok(html.includes(locale === "es-MX" ? "Versión de la definición" : "Definition version"));
    assert.doesNotMatch(html, /claude|voyage|sha256:|input_tokens|workspace_computed|Investigar insights|Research insights/i);
  });
  for (const section of ["narratives", "noise", "unresolved"] as const) {
    test(`${locale}: ${section} explains only the dimension the native contract proves`, async () => {
      const messages = JSON.parse(await readFile(new URL(`../../../messages/${locale}.json`, import.meta.url), "utf8"));
      const html = renderToStaticMarkup(createElement(NextIntlClientProvider,
        { locale, messages, timeZone: "UTC" } as React.ComponentProps<typeof NextIntlClientProvider>,
        createElement(SignalWorkspaceTopicDisposition, { section, data })));
      assert.match(html, new RegExp(`data-availability="${section === "unresolved" ? "available" : "not_available"}"`));
      assert.doesNotMatch(html, /Delivery|Support|<button|<strong>0<\/strong>/);
      if (section === "noise") assert.ok(html.includes(locale === "es-MX" ? "no equivale" : "is not an editorial"));
      if (section === "unresolved") { assert.match(html, /<strong>1<\/strong>/); assert.ok(html.includes(locale === "es-MX" ? "superponerse" : "overlap")); }
    });
  }
}

test("the shared ranking retains governed comparison and renders true zero volumes without synthetic minimum bars", () => {
  const html = renderToStaticMarkup(createElement(SignalTopicsRankingList, {
    entries: [{ key: "zero", label: "No evidence", count: 0, formattedCount: "0", share: "0%", change: createElement("span", { className: "signal-v2-tn__delta" }, "—") }],
    labels: { term: "Topic", count: "Mentions", share: "Share", change: "Change" }, selectedKey: "zero", onSelect: () => undefined
  }));
  assert.match(html, /width:0%/); assert.match(html, /<span>Change<\/span>/); assert.match(html, /signal-v2-tn__delta/);
  assert.match(html, /aria-pressed="true"/); assert.doesNotMatch(html, /ranking-metrics--native/);
});

test("the shared ranking card preserves the Laika view switch for native catalogues", () => {
  const html = renderToStaticMarkup(createElement(SignalTopicsRankingCard, {
    activeView: "list", eyebrow: "Presence", title: "Selected Topics", viewLabel: "Topics view",
    views: [{ key: "chart", label: "Chart" }, { key: "list", label: "List" }], onViewChange: () => undefined
  }, createElement("p", null, "Real catalogue")));
  assert.match(html, /signal-v2-tn__ranking/); assert.match(html, /aria-label="Topics view"/);
  assert.match(html, /aria-pressed="true"[^>]*>List/); assert.match(html, /Real catalogue/);
});

test("shared Laika chart primitives preserve real values for governed and native Topics", () => {
  const trend = buildSignalTopicTrendOption([{ label: "1 Sep", value: 0 }, { label: "2 Sep", value: 12 }], "Mentions", false) as {
    animation: boolean; xAxis: { data: string[] }; series: Array<{ areaStyle: { opacity: number; color:string }; data: number[] }>;
  };
  assert.equal(trend.animation, false); assert.deepEqual(trend.xAxis.data, ["1 Sep", "2 Sep"]);
  assert.deepEqual(trend.series[0]!.data, [0, 12]); assert.equal(trend.series[0]!.areaStyle.opacity, tokens.plot.area);
  assert.equal(trend.series[0]!.areaStyle.color, seriesColor(0));
  const sentiment = buildSignalTopicSentimentOption({ positive: 3, neutral: 2, negative: 5 },
    { positive: "Positive", neutral: "Neutral", negative: "Negative" }, false) as {
      animation: boolean; graphic: Array<{ style: { text: string } }>;
      series: Array<{ data: Array<{ value: number; itemStyle:{color:string} }> }>;
    };
  assert.equal(sentiment.animation, false); assert.equal(sentiment.graphic[0]!.style.text, "10");
  assert.deepEqual(sentiment.series[0]!.data.map(item => item.value), [3, 2, 5]);
  assert.deepEqual(sentiment.series[0]!.data.map(item => item.itemStyle.color),
    [tokens.color.positive, tokens.color.muted, tokens.color.coral]);
});

test("the real native Topics route opens one evidence mention through the enriched Mentions view", async () => {
  const source = await readFile(
    new URL("../../components/signal-v2/SignalV2BrandMonitoring.tsx", import.meta.url),
    "utf8"
  );
  assert.match(source, /<SignalV2WorkspaceTopics[\s\S]*brandName=\{brandName\}[\s\S]*workspaceTimezone=\{data\.workspace\.timezone\}/u);
  assert.match(source, /onOpenMentions=\{\(\) => void navigateToModule\("mentions"\)\}/u);
  assert.match(source, /onOpenMention=\{mentionId => \{[\s\S]*new URLSearchParams\(\{ view: "all_conversations", mention: mentionId \}\)[\s\S]*navigateToModule\("mentions", "push", params\)/u);
  assert.match(source, /initialMention=\{mentionsData\.native \? mentionsData\.record \?\? null : initialMention\}/u);
});

test("native volume chart preserves exact keys and counts, with no fabricated sentiment or proximity", () => {
  const terms = [{ ...data.terms[0]!, mention_count: 0 }, { ...data.terms[1]!, label: "Same name", mention_count: 12 }];
  const option = nativeTopicsVolumeChartV1(terms, "topic1", "Mentions");
  assert.deepEqual(option.series[0]!.data.map(item => [item.name, item.value]), [["topic0", 0], ["topic1", 12]]);
  assert.equal(option.yAxis.axisLabel.formatter("topic1"), "Same name");
  assert.equal(option.series[0]!.data[1]!.itemStyle.color, seriesColor(0));
  const bar = option.series[0]!.data[0]!.itemStyle;
  assert.equal(bar.color, seriesColor(0));
  assert.ok(bar.opacity > 0 && bar.opacity < option.series[0]!.data[1]!.itemStyle.opacity);
  assert.equal(option.animation, false); assert.equal(option.tooltip.renderMode, "richText");
  assert.doesNotMatch(JSON.stringify(option), /sentiment|positive|negative|scatter/);
});

for (const locale of ["es-MX", "en-US"]) {
  test(`${locale}: evidence without an occurrence date stays unavailable instead of becoming Unix epoch`, async () => {
    const messages = JSON.parse(await readFile(new URL(`../../../messages/${locale}.json`, import.meta.url), "utf8"));
    const html = renderToStaticMarkup(createElement(NextIntlClientProvider,
      { locale, messages, timeZone: "UTC" } as React.ComponentProps<typeof NextIntlClientProvider>,
      createElement(SignalEvidenceDrawer, {
        ariaLabel: "Evidence",
        closeLabel: "Close",
        eyebrow: "Topic",
        intro: "Source evidence",
        loading: false,
        loadingLabel: "Loading",
        onClose: () => undefined,
        openOriginalLabel: "Open original",
        openingEnrichedLabel: "Opening",
        records: [{ body: "Real mention without a published date", id: "mention", occurredAt: null, platform: "reddit",
          provenanceLabel: "Human correction, not a Claude citation" }],
        title: "Topic",
        viewEnrichedLabel: "Open mention"
      })));
    assert.match(html, /<time>—<\/time>/);
    assert.match(html, /Human correction, not a Claude citation/);
    assert.doesNotMatch(html, /1970|Jan 1|1 ene|1 de ene/i);
  });
}


for (const locale of ["es-MX", "en-US"]) {
  test(`${locale}: first import has a pending Topics state without Noise or fictitious classification counts`, async () => {
    const imported: SignalWorkspaceImportedOverviewV1 = { ...data, source: "workspace_imported", classification_state: "pending",
      generation_id: null, source_engine_execution_id: null, quality: "not_analyzed", evidence_visible_total: 7,
      terms: [], series: [], interpretation_coverage: null,
      coverage: { processed: null, assigned_unique: null, abstained: null, noise: null, unresolved: null, withheld: null } };
    const html = await render(locale, imported);
    assert.ok(html.includes(locale === "es-MX" ? "Tus conversaciones ya están disponibles" : "Your conversations are available"));
    assert.ok(html.includes(locale === "es-MX" ? "10 menciones" : "10 mentions"));
    assert.ok(html.includes(locale === "es-MX" ? "pendiente" : "pending"));
    assert.doesNotMatch(html, /Noise|Pertenencia calculada|Computed membership|<span>0<\/span>|topic0|topic1/);
    assert.match(html, /signal-v2-module-header|signal-v2-page-head/);
  });
}

for (const locale of ["es-MX", "en-US"]) test(`${locale}: MFP shows relevance and semantic membership without cluster or approval claims`, async () => {
  const mfp: SignalWorkspaceTopicsOverviewV1 = {...data, generation_id:null,source_engine_execution_id:null,interpretation_coverage:null,
    denominator:905, coverage:{processed:905,assigned_unique:4,noise:null,unresolved:370,abstained:0,withheld:0},
    membership_population:{relevant:374,unrelated:422,spam:40,unknown:69,without_concept:370},
    terms:data.terms.map((term,index)=>({...term,basis:"concept_membership",mention_count:index?3:1}))};
  const html = await render(locale,mfp);
  assert.ok(html.includes(locale === "es-MX" ? "pertenencia semántica vigente" : "current semantic membership"));
  assert.ok(html.includes(locale === "es-MX" ? "Spam o bots" : "Spam or bots"));
  assert.ok(html.includes(locale === "es-MX" ? "Relevancia sin determinar" : "Undetermined relevance"));
  assert.match(html,/>40</); assert.match(html,/>69</);
  assert.ok(html.includes(locale === "es-MX" ? "es un subconjunto" : "is a subset"));
  assert.ok(!html.includes(locale === "es-MX" ? "una decisión aprobada" : "an approved decision"));
  assert.ok(!html.includes(locale === "es-MX" ? "Los grupos se calcularon" : "Clusters were computed"));
});

for(const locale of ["es-MX","en-US"])test(`${locale}: without-concept tab and KPI use the relevant population rather than legacy unresolved coverage`,async()=>{
 const html=await render(locale,{...data,denominator:1176,coverage:{processed:1176,assigned_unique:45,noise:null,unresolved:134,abstained:0,withheld:0},
  membership_population:{relevant:468,unrelated:481,spam:30,unknown:107,without_concept:423}});
 const messages=JSON.parse(await readFile(new URL(`../../../messages/${locale}.json`,import.meta.url),"utf8"));
 const label=messages.SignalV2.workspaceTopics.mfp.without_concept;
 assert.ok(html.includes(`${label}<span class="ui-tabs__count">423</span>`));
 assert.ok((html.match(/>423</gu)??[]).length>=2,"tab and KPI both show423");
 assert.doesNotMatch(html,/>134</u);
});

const initialBundle: SignalWorkspaceTopicReadBundleV1 = {
  contract_version: "signal-workspace-topic-read-bundle-v1", overview: data,
  detail: { contract_version: "signal-workspace-topic-detail-v1", workspace_id: data.workspace_id,
    generation_id: data.generation_id, scope_digest: data.scope_digest, kind: "topic", term_key: "topic0",
    mention_count: 7, undated_mentions: 7, series: [],
    sentiment: { positive: 0, neutral: 0, negative: 0, unclassified: 7, meaning: "evidence_sentiment_not_topic_polarity" },
    related_topics: [], relationship_meaning: "cooccurrence_not_causality" },
  evidence: { contract_version: "signal-workspace-topic-evidence-v1", workspace_id: data.workspace_id,
    generation_id: data.generation_id, scope_digest: data.scope_digest, kind: "topic", term_key: "topic0",
    items: [{ mention_id: "root", text: "Initial complete evidence", evidence_fragment: null, platform: "web", occurred_at: null, url: null }], next_cursor: null },
};
test("initial detail/evidence only hydrate the exact current workspace, digest, generation, term and snapshot", () => {
  assert.equal(validInitialTopicBundle(initialBundle, data), initialBundle);
  for (const field of ["workspace_id", "scope_digest", "generation_id", "observed_at"] as const)
    assert.equal(validInitialTopicBundle(initialBundle, { ...data, [field]: "changed" }), null);
  assert.equal(validInitialTopicBundle(initialBundle, { ...data, is_current: false }), null);
  assert.equal(validInitialTopicBundle({ ...initialBundle, detail: { ...initialBundle.detail!, term_key: "topic1" } }, data), null);
  assert.equal(validInitialTopicBundle({ ...initialBundle, evidence: { ...initialBundle.evidence!, kind: "narrative" } }, data), null);
  assert.equal(validInitialTopicBundle({ ...initialBundle, evidence: { ...initialBundle.evidence!, workspace_id: "foreign" } }, data), null);
});
test("SSR renders selected metrics and evidence together without an initial loading waterfall", async () => {
  const messages = JSON.parse(await readFile(new URL("../../../messages/es-MX.json", import.meta.url), "utf8"));
  const html = renderToStaticMarkup(createElement(NextIntlClientProvider, { locale: "es-MX", messages, timeZone: "UTC" } as React.ComponentProps<typeof NextIntlClientProvider>,
    createElement(SignalV2WorkspaceTopics, { brandName: "QA", data, initialBundle, loading: false,
      manageTopicsHref: null, onApplyFilter: async () => true, onOpenMentions() {}, workspaceTimezone: "UTC" })));
  assert.match(html, /Initial complete evidence/);
  assert.match(html, /Sin sentimiento disponible: 7/);
  assert.doesNotMatch(html, /Cargando…|Cargando\.\.\./);
});

test("English is the default while an explicit Spanish preference is preserved", async () => {
  const { defaultLocale, getLocaleFromPreferences, resolveRequestLocale } = await import("../../i18n/locales");
  assert.equal(defaultLocale, "en-US");
  assert.equal(resolveRequestLocale(undefined), "en-US");
  assert.equal(resolveRequestLocale("pt-BR"), "en-US");
  assert.equal(resolveRequestLocale("es-MX"), "es-MX");
  assert.equal(getLocaleFromPreferences({ locale: "es-MX" }), "es-MX");
  const requestSource = await readFile(new URL("../../i18n/request.ts", import.meta.url), "utf8");
  assert.doesNotMatch(requestSource, /accept-language|pickLocaleFromAcceptLanguage/);
});

const localizedPilot: SignalWorkspaceTopicsOverviewV1 = {
  ...data,
  filters: { ...data.filters, conversation_segment: "conversation" },
  population_segments: { all: 10, conversation: 6, advertising: 3, hashtags: 1 },
  consumer_indicators: { eligible: 4, processed: 4, trigger: 2, barrier: 1, none: 0, intermediate: 1, unresolved: 0 },
  terms: [
    { ...data.terms[0]!, label: "Encontros com amigos", definition: "Pessoas descrevem encontros.",
      localization: { original_language: "pt", original: { name: "Encontros com amigos", definition: "Pessoas descrevem encontros." },
        en: { name: "Meeting friends", definition: "People describe gatherings." },
        es: { name: "Encuentros con amigos", definition: "Personas describen reuniones." } } },
    { ...data.terms[1]!, term_key: "defined-interest", label: "Apostas", definition: "Publicações sobre apostas.",
      basis: "defined_interest", interest_generation_id: "interest-generation" }
  ]
};

for (const locale of ["en-US", "es-MX"]) test(`${locale}: translated topics preserve the visible corpus original and separate interests`, async () => {
  const html = await render(locale, localizedPilot);
  assert.match(html, locale === "en-US" ? /Meeting friends/ : /Encuentros con amigos/);
  assert.match(html, locale === "en-US" ? /People describe gatherings/ : /Personas describen reuniones/);
  assert.match(html, /lang="pt">Encontros com amigos/);
  assert.match(html, /lang="pt">Pessoas descrevem encontros/);
  assert.match(html, locale === "en-US" ? /Defined interests<span class="ui-tabs__count">1<\/span>/ : /Intereses definidos<span class="ui-tabs__count">1<\/span>/);
  assert.equal(workspaceTermsForSectionV1(localizedPilot, "topics").length, 1);
  assert.equal(workspaceTermsForSectionV1(localizedPilot, "interests")[0]!.term_key, "defined-interest");
  assert.match(html, locale === "en-US" ? /Consumer motivators and barriers/ : /Motivadores y barreras de consumidores/);
});

for (const locale of ["en-US", "es-MX"]) test(`${locale}: a brand of position reads for and against, and a brand of consumers still reads motivators and barriers`, async () => {
  const es = locale === "es-MX";
  const consumers = await render(locale, localizedPilot);
  for (const word of es ? ["Motivadores y barreras de consumidores", "<h3 class=\"ui-card-title\">Motivadores</h3>", "<h3 class=\"ui-card-title\">Barreras</h3>"]
    : ["Consumer motivators and barriers", "<h3 class=\"ui-card-title\">Motivators</h3>", "<h3 class=\"ui-card-title\">Barriers</h3>"]) assert.ok(consumers.includes(word), word);
  for (const word of es ? ["Posturas a favor y en contra", "<h3 class=\"ui-card-title\">A favor</h3>", "<h3 class=\"ui-card-title\">En contra</h3>"]
    : ["Positions for and against", "<h3 class=\"ui-card-title\">In favor</h3>", "<h3 class=\"ui-card-title\">Against</h3>"]) assert.ok(!consumers.includes(word), word);
  const position = await render(locale, { ...localizedPilot, consumer_indicators: { ...localizedPilot.consumer_indicators!, mixed: 1 } });
  for (const word of es ? ["Posturas a favor y en contra", "<h3 class=\"ui-card-title\">A favor</h3>", "<h3 class=\"ui-card-title\">En contra</h3>"]
    : ["Positions for and against", "<h3 class=\"ui-card-title\">In favor</h3>", "<h3 class=\"ui-card-title\">Against</h3>"]) assert.ok(position.includes(word), word);
  for (const word of es ? ["Motivadores y barreras de consumidores", "<h3 class=\"ui-card-title\">Motivadores</h3>", "<h3 class=\"ui-card-title\">Barreras</h3>"]
    : ["Consumer motivators and barriers", "<h3 class=\"ui-card-title\">Motivators</h3>", "<h3 class=\"ui-card-title\">Barriers</h3>"]) assert.ok(!position.includes(word), word);
});

test("localized charts retain topic keys and memberships while presenting the selected interface language", () => {
  const before = structuredClone(localizedPilot);
  const chart = nativeTopicsVolumeChartV1(localizedPilot.terms, "topic0", "Mentions", "en-US");
  assert.equal(chart.tooltip.formatter({ name: "topic0", value: 7 }), "Meeting friends: 7");
  assert.deepEqual(chart.series[0]!.data.map(item => [item.name, item.value]), [["topic0", 7], ["defined-interest", 7]]);
  assert.deepEqual(localizedPilot, before);
});

test("segment controls name each segment without a count of its own and requests preserve the selected segment", async () => {
  const messages = JSON.parse(await readFile(new URL("../../../messages/en-US.json", import.meta.url), "utf8"));
  // The shared picker mounts its menu on demand. Render each selection
  // and check its accessible name and exact text on the closed trigger.
  for (const [segment, label] of [
    ["conversation", "Conversation"], ["advertising", "Advertising"], ["hashtags", "Hashtag-only posts"]
  ] as const) {
    const data = { ...localizedPilot, filters: { ...localizedPilot.filters, conversation_segment: segment } };
    const html = renderToStaticMarkup(createElement(NextIntlClientProvider,
      { locale: "en-US", messages, timeZone: "UTC" } as React.ComponentProps<typeof NextIntlClientProvider>,
      createElement(SignalV2WorkspaceTopics, { brandName: "QA", data, loading: false,
        onConversationSegment: async () => true, onOpenMentions() {}, onApplyFilter: async () => true,
        manageTopicsHref: null, workspaceTimezone: "UTC" })));
    const control = html.match(/<button[^>]*role="combobox"[^>]*aria-label="Content"[^>]*><span>([^<]*)<\/span>/u);
    assert.equal(control?.[1], label);
  }
  const source = await readFile(new URL("../../components/signal-v2/SignalV2WorkspaceTopics.tsx", import.meta.url), "utf8");
  assert.match(source, /params.set\("conversation_segment", data.filters.conversation_segment\)/);
  const page = await readFile(new URL("../../components/signal-v2/SignalV2WorkspacePage.tsx", import.meta.url), "utf8");
  assert.match(page, /!params.has\("conversation_segment"\).*params.set\("conversation_segment", "conversation"\)/);
});


test("the native consumer report renders corrected indicators and keeps legacy reports available", async () => {
  const html = await render("en-US", localizedPilot, "consumers");
  assert.match(html, /Consumer motivators and barriers/);
  assert.match(html, /Individual consumers, excluding advertising/);
  assert.match(html, /View motivator examples/);
  assert.match(html, /View barrier examples/);
  assert.doesNotMatch(html, /Selected Topics|Meeting friends|Encontros com amigos/);
  const page = await readFile(new URL("../../components/signal-v2/SignalV2WorkspacePage.tsx", import.meta.url), "utf8");
  assert.match(page, /native && \(!activeReportKey \|\| native.consumer_indicators \|\| native.population_segments\)/);
  const shell = await readFile(new URL("../../components/signal-v2/SignalV2BrandMonitoring.tsx", import.meta.url), "utf8");
  assert.match(shell, /surface="consumers"/);
  assert.match(shell, /currentModule === "study" && currentStudy && triggersBarriersData/);
});

for (const locale of ["es-MX", "en-US"]) test(`${locale}: a client reads the finished studies first and never the per-mention signal box`, async () => {
  const messages = JSON.parse(await readFile(new URL(`../../../messages/${locale}.json`, import.meta.url), "utf8"));
  const html = (teamView: boolean | undefined) => renderToStaticMarkup(createElement(NextIntlClientProvider,
    { locale, messages, timeZone: "UTC" } as React.ComponentProps<typeof NextIntlClientProvider>,
    createElement(SignalV2WorkspaceTopics, { brandName: "QA", data: localizedPilot, loading: false, surface: "consumers",
      onOpenMentions() {}, onApplyFilter: async () => true, manageTopicsHref: null, workspaceTimezone: "UTC",
      ...(teamView === undefined ? {} : { teamView }) })));
  const es = locale === "es-MX";
  const client = html(false);
  assert.ok(client.includes(es ? "Estudios de tu marca" : "Your brand’s studies"));
  assert.ok(client.includes(es ? "Cargando los estudios" : "Loading the studies"));
  assert.ok(!client.includes(es ? "Ver ejemplos de motivadores" : "View motivator examples"));
  assert.ok(!client.includes(es ? "Motivadores y barreras de consumidores" : "Consumer motivators and barriers"));
  assert.doesNotMatch(client, /ui-metrics/);
  // A client is shown the collected conversation and what a study found, never a count of an analysed subset: not the
  // four numbers of the box, not what they are counted over, and not their names.
  assert.doesNotMatch(client, /role="note"/);
  for (const word of es ? ["Motivadores", "Barreras", "Ninguno", "Intermedios", "revisadas", "elegibles"] : ["Motivators", "Barriers", "Neither", "Intermediate", "reviewed", "eligible"])
    assert.ok(!client.includes(word), `${word} reached the client`);
  // The team, and every reader outside the single app, keeps the box, under the studies.
  for (const team of [html(true), html(undefined)]) {
    assert.ok(team.includes(es ? "Ver ejemplos de motivadores" : "View motivator examples"));
    assert.match(team, /ui-metrics/);
    // The team reads the four numbers with what they are counted over and with whose signal it is.
    assert.match(team, /role="note"/);
    assert.ok(team.includes(es ? "Señal por mención del clasificador, no de un estudio: 4 menciones de consumidores revisadas, de 4 elegibles"
      : "Per-mention signal of the classifier, not of a study: 4 consumer mentions reviewed, of 4 eligible"));
    assert.ok(team.indexOf(es ? "Cargando los estudios" : "Loading the studies") < team.indexOf("ui-metrics"));
  }
  const shell = await readFile(new URL("../../components/signal-v2/SignalV2BrandMonitoring.tsx", import.meta.url), "utf8");
  assert.match(shell, /const teamView = !appShell \|\| appShell\.navigation\.audience === "team";/);
  assert.match(shell, /surface="consumers"[^>]*teamView=\{teamView\}/);
});

test("Deliverables of a brand served from a map show its studies whether or not the map has the signal box", async () => {
  const withoutBox = { ...localizedPilot }; delete (withoutBox as { consumer_indicators?: unknown }).consumer_indicators;
  assert.ok(withoutBox.population_segments, "the fixture is a brand served from a map");
  const html = await render("en-US", withoutBox as typeof localizedPilot, "consumers");
  assert.match(html, /Loading the studies/);
  // The team is told the box is not ready; nothing of it is invented.
  assert.match(html, /Consumer review is pending/);
  assert.doesNotMatch(html, /signal-v2-tn__term-metrics|ui-metrics/);
  const shell = await readFile(new URL("../../components/signal-v2/SignalV2BrandMonitoring.tsx", import.meta.url), "utf8");
  assert.match(shell, /Boolean\(topicsNarrativesData\.consumer_indicators \|\| topicsNarrativesData\.population_segments\)/);
});

test("relationship selection changes section before selecting an interest or topic key", () => {
  const payload: SignalWorkspaceTopicsOverviewV1 = { ...data,
    population_segments: { all: 10, conversation: 7, advertising: 2, hashtags: 1 },
    terms: [...data.terms, { ...data.terms[0]!, term_key: "interest", label: "Synthetic interest", basis: "defined_interest" }],
  };
  let section: "topics" | "narratives" | "noise" | "unresolved" | "interests" = "topics";
  let selected = "topic0";
  const actions: string[] = [];
  const choose = (key: string) => selectWorkspaceTermV1(payload, key, next => {
    section = next; actions.push(`section:${next}`);
  }, next => {
    assert.equal(workspaceTermsForSectionV1(payload, section as "topics" | "narratives" | "interests").some(term => term.term_key === next), true);
    selected = next; actions.push(`key:${next}`);
  });
  choose("interest");
  assert.deepEqual(actions, ["section:interests", "key:interest"]);
  assert.equal(selected, "interest");
  actions.length = 0;
  choose("topic1");
  assert.deepEqual(actions, ["section:topics", "key:topic1"]);
  assert.equal(selected, "topic1");
  actions.length = 0;
  choose("not-in-authorized-payload");
  assert.deepEqual(actions, []);
  assert.equal(selected, "topic1");
});


test("mass overview SSR shows original topic copy and an explicit details action before inspection",async()=>{
 const html=await render("en-US",localizedPilot);
 assert.match(html,/Meeting friends/);assert.match(html,/Encontros com amigos/);assert.match(html,/View details and examples/);
 assert.doesNotMatch(html,/Loading…|Loading\.\.\./);
 assert.doesNotMatch(html,/No evidence available/);
 const stale=await render("en-US",{...localizedPilot,is_current:false});
 assert.doesNotMatch(stale,/Loading…|Loading\.\.\./);
 const consumers=await render("en-US",localizedPilot,"consumers");
 assert.doesNotMatch(consumers,/Loading…|Loading\.\.\./);
});

type InspectionElement = { type: unknown; props: Record<string, unknown> };
type InspectionSlot = { initial: unknown; value: unknown };
/** Run the production component with persistent hooks and controlled transport. */
async function initialInspectionFixture(payload: SignalWorkspaceTopicsOverviewV1,
  bundle: SignalWorkspaceTopicReadBundleV1 | null = null, surface = "topics", consumer = false) {
  type Hook = { value?: unknown; dependencies?: readonly unknown[]; cleanup?: () => void };
  const cells: Hook[] = [], slots: InspectionSlot[] = [];
  const effects: Array<{ cell: Hook; effect: () => void | (() => void) }> = [];
  let position = 0, dirty = false, tree: InspectionElement;
  const cell = () => cells[position++] ?? (cells[position - 1] = {});
  const equal = (left: readonly unknown[] | undefined, right: readonly unknown[]) =>
    Boolean(left && left.length === right.length && left.every((value, index) => Object.is(value, right[index])));
  const memo = (build: () => unknown, dependencies: readonly unknown[]) => {
    const current = cell();
    if (!equal(current.dependencies, dependencies)) {
      current.value = build(); current.dependencies = dependencies;
    }
    return current.value;
  };
  const jsx = (type: unknown, props: Record<string, unknown>): InspectionElement => ({ type, props });
  const hooks = {
    useId: () => "synthetic-tabs", useMemo: memo,
    useCallback: (value: unknown, dependencies: readonly unknown[]) => memo(() => value, dependencies),
    useRef: (value: unknown) => {
      const current = cell();
      if (!current.value) current.value = { current: value };
      return current.value;
    },
    useEffect: (effect: () => void | (() => void), dependencies: readonly unknown[]) => {
      const current = cell();
      if (!equal(current.dependencies, dependencies)) {
        effects.push({ cell: current, effect }); current.dependencies = dependencies;
      }
    },
    useState: (initial: unknown) => {
      const current = cell();
      if (!current.value) {
        const value = typeof initial === "function" ? initial() : initial;
        const slot = { initial: value, value }; slots.push(slot); current.value = slot;
      }
      const slot = current.value as InspectionSlot;
      return [slot.value, (next: unknown) => {
        const value = typeof next === "function" ? next(slot.value) : next;
        if (!Object.is(value, slot.value)) { slot.value = value; dirty = true; }
      }];
    }
  };
  const presentation = new Set(["../ui/UiTabs", "../ui/primitives/inputs", "../ui/UiProcess","../ui/primitives/surfaces","../ui/UiButton","../ui/UiTag","../ui/UiSheet","../ui/UiMetric","../ui/UiFeedback","../ui/UiFilterBar","next/link", "@phosphor-icons/react", "./SignalV2ModuleHeader", "./SignalAnalyticsFilter",
    "./SignalDataScopeFilter", "./SignalEChart", "./SignalSourceIcon", "./SignalEvidenceDrawer", "./SignalConsumerEvidence",
    "./SignalTopicsPrimitives", "./SignalTopicChartOptions", "./SignalListeningMap", "./SignalFinishedStudies", "./SignalMentionAttributeFilters"]);
  const dependencies: Record<string, unknown> = {
    "react": hooks, "react/jsx-runtime": { jsx, jsxs: jsx, Fragment: "fragment" },
    "next-intl": { useLocale: () => "en-US", useTranslations: () => (key: string) => key },
    "./signal-topic-localization": { localizedSignalTopic }, "./SignalWorkspaceTopicDetail": { validNativeTopicDetail },
    "./signal-mention-attribute-choice": attributeChoice,
    "../../../../../packages/ui-tokens/tokens.json": { default: tokens },
    "../ui/UiChart": { chartSeries, seriesColor },
    "../ui/UiPeriod": { formatPeriod: () => "period" },
    "./signal-position-wording": positionWording
  };
  const exports: Record<string, unknown> = {};
  const source = await readFile(new URL(`../../components/signal-v2/${consumer ? "SignalConsumerEvidence" : "SignalV2WorkspaceTopics"}.tsx`, import.meta.url), "utf8");
  new Function("require", "exports", ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX
  } }).outputText)((name: string) => {
    if (name in dependencies) return dependencies[name];
    assert.ok(presentation.has(name), name);
    return new Proxy({}, { get: (_target, key) => String(key) });
  }, exports);
  let props = { brandName: "Synthetic QA", data: payload, initialBundle: bundle, surface,
    loading: false, refreshFailed: false, workspaceTimezone: "UTC", onOpenMentions: () => {} };
  const component = exports[consumer ? "SignalConsumerEvidence" : "SignalV2WorkspaceTopics"] as (value: typeof props) => InspectionElement;
  const render = () => {
    position = 0; dirty = false;
    const root = component(props);
    tree = typeof root.type === "function" ? root.type(root.props) : root;
  };
  const flush = () => {
    for (let turn = 0; turn < 20; turn++) {
      if (dirty) render();
      for (const pending of effects.splice(0)) {
        pending.cell.cleanup?.();
        pending.cell.cleanup = pending.effect() || undefined;
      }
      if (!dirty && !effects.length) return;
    }
    throw Error("component failed to settle");
  };
  render();
  return { slots, get tree() { return tree; }, start: flush, flush,
    update(next: Partial<typeof props>) { props = { ...props, ...next }; render(); flush(); },
    cleanup() { for (const current of cells) current.cleanup?.(); }
  };
}
function inspectionElement(value: unknown, match: (element: InspectionElement) => boolean): InspectionElement | undefined {
  if (!value || typeof value !== "object") return;
  const element = value as InspectionElement, children = element.props?.children;
  if (match(element)) return element;
  for (const child of Array.isArray(children) ? children.flat() : [children]) {
    const found = inspectionElement(child, match); if (found) return found;
  }
}
function inspectionAction(tree: InspectionElement, label = "detailsAndEvidence") {
  const action = inspectionElement(tree, element => (element.type === "button" || element.type === "UiButton")
    && (element.props.children === label || Array.isArray(element.props.children) && element.props.children.includes(label)));
  assert.ok(action, `missing action ${label}`);
  return action;
}
function pressInspection(tree: InspectionElement, label = "detailsAndEvidence") {
  const action = inspectionAction(tree, label);
  assert.equal(action.props.disabled, false);
  (action.props.onClick as () => void)();
}
const nextInspectionTick = () => new Promise(resolve => setImmediate(resolve));
const deferredMassData: SignalWorkspaceTopicsOverviewV1 = { ...localizedPilot, generation_id: null,
  terms: localizedPilot.terms.map((term, index) => index === 0 ? { ...term, basis: "concept_membership" } : term) };
const inspectedMassBundle: SignalWorkspaceTopicReadBundleV1 = { ...initialBundle, overview: deferredMassData,
  detail: { ...initialBundle.detail!, generation_id: null }, evidence: { ...initialBundle.evidence!, generation_id: null } };

test("mass mount, overview refresh and topic selection wait for explicit details interaction", async () => {
  const prior = globalThis.fetch, calls: Array<{ url: string; signal: AbortSignal | null | undefined }> = [];
  let respond!: (value: Response) => void;
  globalThis.fetch = (async (url, options) => {
    calls.push({ url: String(url), signal: options?.signal });
    return new Promise<Response>(resolve => { respond = resolve; });
  }) as typeof fetch;
  const fixture = await initialInspectionFixture(deferredMassData);
  try {
    fixture.start(); assert.equal(calls.length, 0);
    fixture.update({ data: { ...deferredMassData, observed_at: "2026-11-12T00:00:00Z",
      terms: deferredMassData.terms.map(term => ({ ...term })) } });
    assert.equal(calls.length, 0);
    const ranking = inspectionElement(fixture.tree, element => element.type === "SignalTopicsRankingList"); assert.ok(ranking);
    (ranking.props.onSelect as (key: string) => void)("topic1"); fixture.flush();
    assert.equal(calls.length, 0);
    (ranking.props.onSelect as (key: string) => void)("topic0"); fixture.flush();
    assert.equal(calls.length, 0);
    pressInspection(fixture.tree); pressInspection(fixture.tree); fixture.flush();
    assert.equal(calls.length, 1, "rapid repeated clicks share the pending inspection");
    const url = new URL(calls[0]!.url, "https://synthetic.invalid");
    assert.match(url.pathname, /topic\/topic0\/inspection$/u);
    assert.equal(url.searchParams.get("scope_digest"), deferredMassData.scope_digest);
    assert.equal(url.searchParams.get("conversation_segment"), "conversation");
    respond(Response.json(inspectedMassBundle)); await nextInspectionTick(); fixture.flush();
    assert.ok(fixture.slots.some(slot => JSON.stringify(slot.value) === JSON.stringify(inspectedMassBundle.detail)));
    assert.ok(fixture.slots.some(slot => JSON.stringify(slot.value) === JSON.stringify(inspectedMassBundle.evidence)));
    fixture.update({ data: { ...deferredMassData, observed_at: "2026-11-12T00:01:00Z" } });
    assert.equal(calls.length, 1, "a new overview observation must not repeat an inspection for the same scope");
  } finally { fixture.cleanup(); globalThis.fetch = prior; }
});
test("complete bundles hydrate without fetching and legacy computed views retain automatic inspection", async () => {
  const prior = globalThis.fetch; let calls = 0;
  globalThis.fetch = (async () => { calls++; return Response.json(initialBundle); }) as typeof fetch;
  try {
    for (const [payload, bundle, surface] of [
      [deferredMassData, inspectedMassBundle, "topics"], [deferredMassData, null, "consumers"],
      [{ ...deferredMassData, is_current: false }, null, "topics"], [{ ...deferredMassData, terms: [] }, null, "topics"]
    ] as Array<[SignalWorkspaceTopicsOverviewV1, SignalWorkspaceTopicReadBundleV1 | null, string]>) {
      const fixture = await initialInspectionFixture(payload, bundle, surface); fixture.start();
      assert.equal(calls, 0); fixture.cleanup();
    }
    const legacy = await initialInspectionFixture(data); legacy.start();
    await nextInspectionTick(); legacy.flush(); assert.equal(calls, 1); legacy.cleanup();
  } finally { globalThis.fetch = prior; }
});
test("filter loading aborts inspection, blocks retained handlers and discards the late response", async () => {
  const prior = globalThis.fetch; let calls = 0, respond!: (value: Response) => void, signal: AbortSignal | null | undefined;
  globalThis.fetch = (async (_url, options) => {
    calls++; signal = options?.signal; return new Promise<Response>(resolve => { respond = resolve; });
  }) as typeof fetch;
  const fixture = await initialInspectionFixture(deferredMassData);
  try {
    fixture.start(); const previousButton = inspectionAction(fixture.tree);
    pressInspection(fixture.tree); fixture.flush(); assert.equal(calls, 1);
    fixture.update({ loading: true }); assert.equal(signal?.aborted, true);
    (previousButton.props.onClick as () => void)(); assert.equal(calls, 1);
    respond(Response.json(inspectedMassBundle)); await nextInspectionTick(); fixture.flush();
    assert.equal(fixture.slots.some(slot => slot.value && typeof slot.value === "object" && "contract_version" in slot.value), false);
    fixture.update({ loading: false, refreshFailed: true });
    assert.equal(inspectionAction(fixture.tree).props.disabled, true);
    fixture.update({ refreshFailed: false }); assert.equal(calls, 1);
    pressInspection(fixture.tree); assert.equal(calls, 2);
  } finally { fixture.cleanup(); globalThis.fetch = prior; }
});
test("a changed segment fences the old scope and sends no inspection until requested", async () => {
  const prior = globalThis.fetch, calls: Array<{ url: string; signal: AbortSignal | null | undefined; resolve: (value: Response) => void }> = [];
  globalThis.fetch = (async (url, options) => new Promise<Response>(resolve => {
    calls.push({ url: String(url), signal: options?.signal, resolve });
  })) as typeof fetch;
  const fixture = await initialInspectionFixture(deferredMassData);
  try {
    fixture.start(); pressInspection(fixture.tree); fixture.flush();
    const changed = { ...deferredMassData, scope_digest: "sha256:advertising", filters: { ...deferredMassData.filters, conversation_segment: "advertising" as const } };
    fixture.update({ data: changed }); assert.equal(calls[0]!.signal?.aborted, true); assert.equal(calls.length, 1);
    calls[0]!.resolve(Response.json(inspectedMassBundle)); await nextInspectionTick(); fixture.flush();
    assert.equal(fixture.slots.some(slot => slot.value && typeof slot.value === "object" && "contract_version" in slot.value), false);
    pressInspection(fixture.tree); assert.equal(calls.length, 2);
    const url = new URL(calls[1]!.url, "https://synthetic.invalid");
    assert.equal(url.searchParams.get("scope_digest"), changed.scope_digest);
    assert.equal(url.searchParams.get("conversation_segment"), "advertising");
  } finally { fixture.cleanup(); globalThis.fetch = prior; }
});
test("explicit inspections reject revocation or foreign scope and allow retry after a transient error", async () => {
  const prior = globalThis.fetch;
  try {
    for (const outcome of [403, "foreign-scope", "aborted", 500] as const) {
      let respond!: (value: Response) => void, signal: AbortSignal | null | undefined, calls = 0;
      globalThis.fetch = (async (_url, options) => {
        calls++; signal = options?.signal; return new Promise<Response>(resolve => { respond = resolve; });
      }) as typeof fetch;
      const fixture = await initialInspectionFixture(deferredMassData); fixture.start(); pressInspection(fixture.tree); fixture.flush();
      if (outcome === "aborted") { fixture.cleanup(); assert.equal(signal?.aborted, true); }
      respond(typeof outcome === "number" ? Response.json({}, { status: outcome }) : Response.json({ ...inspectedMassBundle,
        evidence: { ...inspectedMassBundle.evidence!, scope_digest: outcome === "foreign-scope" ? "foreign" : deferredMassData.scope_digest } }));
      await nextInspectionTick(); fixture.flush();
      assert.equal(fixture.slots.some(slot => slot.value && typeof slot.value === "object" && "contract_version" in slot.value), false);
      if (outcome !== "aborted") assert.ok(fixture.slots.some(slot => slot.value === (outcome === 500 ? "evidenceError" : "evidenceStale")));
      if (outcome === 500) {
        const retry = inspectionAction(fixture.tree, "detailMetrics.retry"); (retry.props.onClick as () => void)();
        assert.equal(calls, 2);
        respond(Response.json(inspectedMassBundle)); await nextInspectionTick(); fixture.flush();
        assert.ok(fixture.slots.some(slot => JSON.stringify(slot.value) === JSON.stringify(inspectedMassBundle.evidence)));
      }
      fixture.cleanup();
    }
  } finally { globalThis.fetch = prior; }
});
test("consumer examples abort during filtering and retained pagination cannot start another read", async () => {
  const prior = globalThis.fetch, requests: Array<{ signal: AbortSignal | null | undefined; resolve: (value: Response) => void }> = [];
  globalThis.fetch = (async (_url, options) => new Promise<Response>(resolve => {
    requests.push({ signal: options?.signal, resolve });
  })) as typeof fetch;
  const fixture = await initialInspectionFixture(deferredMassData, null, "consumers", true);
  try {
    fixture.start(); pressInspection(fixture.tree, "consumers.triggerExamples"); fixture.flush();
    assert.equal(requests.length, 1);
    fixture.update({ loading: true }); assert.equal(requests[0]!.signal?.aborted, true);
    const drawer = inspectionElement(fixture.tree, element => element.type === "SignalEvidenceDrawer"); assert.ok(drawer);
    requests[0]!.resolve(Response.json({ contract_version: "mass-labeling-consumer-evidence-v1", workspace_id: deferredMassData.workspace_id,
      scope_digest: deferredMassData.scope_digest, choice: "trigger", items: [{ mention_id: "too-late", text: "late" }], next_cursor: "next" }));
    await nextInspectionTick(); fixture.flush();
    assert.equal(fixture.slots.some(slot => slot.value && typeof slot.value === "object" && "contract_version" in slot.value), false);
    fixture.update({ loading: false }); pressInspection(fixture.tree, "consumers.triggerExamples");
    assert.equal(requests.length, 2);
    requests[1]!.resolve(Response.json({ contract_version: "mass-labeling-consumer-evidence-v1", workspace_id: deferredMassData.workspace_id,
      scope_digest: deferredMassData.scope_digest, choice: "trigger", items: [{ mention_id: "first", text: "current" }], next_cursor: "next" }));
    await nextInspectionTick(); fixture.flush();
    const loadedDrawer = inspectionElement(fixture.tree, element => element.type === "SignalEvidenceDrawer"); assert.ok(loadedDrawer);
    assert.equal(typeof loadedDrawer.props.onLoadMore, "function");
    fixture.update({ loading: true });
    (loadedDrawer.props.onLoadMore as () => void)(); assert.equal(requests.length, 2);
  } finally { fixture.cleanup(); globalThis.fetch = prior; }
});

// A client is shown the collected conversation and its topics. The totals of what was processed (put in a topic, left
// out, pending, the groups of the map) are the team's: they do not leave the server for a client, and the screen does
// not draw them for one.
const processedFigures = ["9,051", "7,043", "613", "411", "977", "6,001", "502", "317", "2,203", "1,409", "5,551", "3,299", "3,571"];
const countedMap: SignalWorkspaceTopicsOverviewV1 = { ...data, denominator: 12_345, population_segments: { all: 13_000, conversation: 12_345, advertising: 600, hashtags: 55 },
  coverage: { processed: 9_051, assigned_unique: 7_043, abstained: 613, noise: 411, unresolved: 977, withheld: 0 },
  membership_population: { relevant: 6_001, unrelated: 502, spam: 317, unknown: 2_203, without_concept: 1_409 },
  interpretation_coverage: { interpreted_unit_count: 3_299, expected_unit_count: 3_571, complete: false },
  series: [{ date: "2026-09-07", mention_count: 800, assigned_unique: 5_551 }],
  terms: [{ ...data.terms[0]!, mention_count: 4_321, share_of_corpus: 0.35 }, { ...data.terms[1]!, term_key: "a-narrative", kind: "narrative", label: "A narrative", mention_count: 2_468, share_of_corpus: 0.2 }] };
const renderFor = async (payload: SignalWorkspaceOverviewV1, teamView: boolean) => {
  const messages = JSON.parse(await readFile(new URL("../../../messages/en-US.json", import.meta.url), "utf8"));
  return renderToStaticMarkup(createElement(NextIntlClientProvider, { locale: "en-US", messages, timeZone: "UTC" } as React.ComponentProps<typeof NextIntlClientProvider>,
    createElement(SignalV2WorkspaceTopics, { brandName: "QA", data: payload, loading: false, surface: "topics", teamView, onRefresh: async () => true,
      onOpenMentions() {}, onApplyFilter: async () => true, manageTopicsHref: null, workspaceTimezone: "UTC" })));
};
for (const [name, payload] of [["a map with memberships", countedMap], ["topics an editor consolidated", { ...countedMap, membership_population: undefined, population_segments: undefined }]] as const) {
  test(`a client's Topics screen of ${name} draws the conversation and its topics, and no total of what was processed`, async () => {
    // The team is drawn the totals: the figures below are on the screen, so their absence for a client means something.
    const team = await renderFor(payload, true);
    assert.ok(team.includes("7,043") && (team.includes("977") || team.includes("1,409")), "the team reads how many mentions are in a topic and how many are not");
    assert.match(team, /-unresolved"/u);
    // What a client receives, and what the screen does with it.
    const received = overviewForReaderV1(payload, false);
    const client = await renderFor(received, false);
    for (const figure of processedFigures) assert.equal(client.includes(figure), false, `${figure} is not drawn for a client`);
    assert.equal(JSON.stringify(received).includes("7043") || JSON.stringify(received).includes("1409"), false, "and does not travel");
    assert.doesNotMatch(client, /-noise"/u);
    assert.doesNotMatch(client, /-unresolved"/u);
    if (payload.population_segments) {
      // A client of a brand served from a map is shown its map of topics: none of the totals was ever part of that.
      assert.ok(client.includes("Loading the topic map"));
    } else {
      // The collected conversation and each topic with its mentions are there.
      assert.ok(client.includes("12,345"), "how many mentions were collected");
      assert.ok(client.includes("4,321"), "the mentions of a topic");
      // No tab for what was left out or is pending; the narratives are still offered, with how many there are, because
      // the answer says in words that an editor consolidated them.
      assert.match(client, /-narratives"[^>]*>[^<]*<span class="ui-tabs__count">1<\/span>/u);
      assert.match(client, /-topics"/u);
    }
    // The same screen, were the totals to reach it for a client: it still does not draw them.
    const leaked = await renderFor(payload, false);
    for (const figure of processedFigures) assert.equal(leaked.includes(figure), false, `${figure} is not drawn for a client even if it arrived`);
  });
}

const directPalette = /seriesColor\(\s*[01]\s*\)|\btokens\s*\.\s*chart\s*\[|(?<!&)#[a-f\d]{3,8}\b/i;
test("the Signal palette guard catches direct chart indexes and literal chart colors", () => {
  for (const value of ["tokens.chart[2]", "tokens.chart [ index ]", '"#fff"', "'#987abc'"])
    assert.match("const option = { itemStyle: { color: " + value + " } };", directPalette, value);
});

test("Signal keeps the same primary and comparison series in every chart", async () => {
  assert.equal(chartSeries.primary, seriesColor(0));
  assert.equal(chartSeries.secondary, seriesColor(1));
  assert.notEqual(chartSeries.primary, chartSeries.secondary);
  for (const file of ["MonthlyInsightCarousel.tsx", "SignalV2TopicsNarratives.tsx",
    "SignalV2BrandMonitoring.tsx", "SignalTopicChartOptions.ts", "SignalV2WorkspaceTopics.tsx"]) {
    const source = await readFile(new URL("../../components/signal-v2/" + file, import.meta.url), "utf8");
    assert.match(source, /chartSeries\.primary/, file);
    assert.doesNotMatch(source, directPalette, file);
    if (file === "MonthlyInsightCarousel.tsx" || file === "SignalV2BrandMonitoring.tsx") {
      assert.match(source, /color: \[chartSeries\.primary, chartSeries\.secondary\]/, file);
      assert.doesNotMatch(source, /color: \[chartSeries\.secondary/, file);
    }
  }
});

for (const locale of ["en-US","es-MX"]) {
  test(locale+" partial topic sentiment computes the remainder locally without publishing internal counts", async()=>{
    const {bundleForReaderV1}=await import("./signal-consumer-signal-reader");
    const {SignalWorkspaceTopicDetailMetrics}=await import("../../components/signal-v2/SignalWorkspaceTopicDetail");
    const source=structuredClone(initialBundle);
    const original=source.detail!;
    original.mention_count=original.undated_mentions=3849;
    Object.assign(original.sentiment,{positive:615,neutral:820,negative:275,unclassified:2139});
    const bundle=bundleForReaderV1(source,false);
    const detail=bundle.detail!;
    const messages=JSON.parse(await readFile(new URL(`../../../messages/${locale}.json`,import.meta.url),"utf8"));
    const html=renderToStaticMarkup(createElement(NextIntlClientProvider,
      {locale,messages,timeZone:"UTC"} as React.ComponentProps<typeof NextIntlClientProvider>,
      createElement(SignalWorkspaceTopicDetailMetrics,{detail,onSelect:()=>undefined})));
    assert.match(html,locale==="es-MX" ? /Sin señal clara/ : /No clear signal/);
    assert.match(html,/2,?139/);
    assert.doesNotMatch(html,/1,?710/);
    for(const output of [JSON.stringify(bundle),JSON.stringify({initialNativeTopicBundle:bundle})]){
      assert.doesNotMatch(output,/2,?139|1,?710/);
      assert.match(output,/615/);
    }
    assert.equal(validNativeTopicDetail(detail,original),true);
    assert.equal(validNativeTopicDetail({...detail,mention_count:700,undated_mentions:700},original),false);
    assert.equal(bundleForReaderV1(source,true).detail!.sentiment.unclassified,2139);
  });
}

test("a partial sentiment arc and its hover use all mentions of the topic",async()=>{
  const {buildSignalTopicSentimentOption}=await import("../../components/signal-v2/SignalTopicChartOptions");
  const option=buildSignalTopicSentimentOption({positive:615,neutral:820,negative:275},
    {positive:"Positive",neutral:"Neutral",negative:"Negative"},false,3849) as {
      series:{endAngle:number}[];tooltip:{formatter:(item:object)=>string};graphic:{style:{text:string}}[]
    };
  assert.equal(option.graphic[0]!.style.text,"3849");
  assert.equal(option.series[0]!.endAngle,90-360*1710/3849);
  assert.match(option.tooltip.formatter({name:"Positive",value:615,percent:36}),/615 · 16\.0%/);
});

test("legacy group, history and term detail never send the classified base to a client",async()=>{
  const {clientTaxonomy,clientTerm}=await import("./legacy-listening-reader");
  const coverage={included_mentions:3849,classified_mentions:1710,processed_mentions:1801,unclassified_mentions:2139,
    coverage:1710/3849,pending_mentions:2048,tag_assertions:2034,rejected_mentions:91};
  const term={mention_count:615,share_of_classified:615/1710,share_of_included:615/3849};
  const section={coverage,terms:[term],series:[{mention_count:1710,denominator:3849,share_of_included:1710/3849}]};
  const overview=clientTaxonomy({topics:section,narratives:section} as unknown as Parameters<typeof clientTaxonomy>[0]);
  const detail=clientTerm({coverage,term,sentiment:{total_mentions:615,positive_mentions:327,
    classified_mentions:421,unclassified_mentions:194}} as unknown as Parameters<typeof clientTerm>[0]);
  for(const data of [overview,detail]){
    assert.match(JSON.stringify(data),/3849/);
    assert.match(JSON.stringify(data),/615/);
    assert.doesNotMatch(JSON.stringify(data),/1710|1801|2139|2048|2034|classified_mentions|processed_mentions|share_of_classified/);
  }
  assert.equal(detail.sentiment.positive_mentions,327);
  assert.equal(section.coverage.processed_mentions,1801);
});

test("only team relationship lift uses the classified base", async()=>{
  const {buildRelationshipMetrics}=await import("../../components/signal-v2/SignalV2TopicsNarratives");
  const terms=[{term_key:"a",mention_count:10},{term_key:"b",mention_count:20}];
  const pairs=[{left_term_key:"a",right_term_key:"b",mention_count:4,meaning:"cooccurrence_not_causality" as const}];
  const coverage={included_mentions:200,classified_mentions:100};
  assert.equal(buildRelationshipMetrics(terms,pairs,coverage,false)[0]!.lift,4);
  assert.equal(buildRelationshipMetrics(terms,pairs,coverage,true)[0]!.lift,2);
});
