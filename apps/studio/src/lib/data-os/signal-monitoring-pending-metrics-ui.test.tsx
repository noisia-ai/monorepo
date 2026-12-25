import * as signalReader from "./signal-reader-payload";
import {Window} from "happy-dom";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import React, { createElement } from "react";
import { renderToStaticMarkup, renderToString } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import test from "node:test";
import type { SignalWorkspaceTopicsOverviewV1 } from "@noisia/query-engine";
import type { SignalBrandMonitoringV1 } from "../signal-v2/brand-monitoring";
// Node's CJS/ESM interop exposes next/image's namespace instead of its real
// forwardRef component. Normalize only that package boundary for SSR tests.
const require = createRequire(import.meta.url);
const imageModule = require("next/image");
Object.assign(imageModule, imageModule.default);
const { SignalV2BrandMonitoring, SentimentDonut } = await import("../../components/signal-v2/SignalV2BrandMonitoring");
import { monitoringBundleForReaderV1, monitoringHelpForReaderV1, monitoringOverviewForReaderV1, readsConsumerSignalV1 } from "./signal-consumer-signal-reader";
import { buildNativeSignalMonitoringV1 } from "./signal-workspace-monitoring-native";
Object.assign(globalThis, { React });
// Deliberately synthetic empty monitoring contract, with computed native volume below.
const base = {
  "contract_version": "signal-brand-monitoring-v1",
  "workspace": {
    "id": "workspace",
    "slug": "synthetic-import",
    "timezone": "America/Mexico_City"
  },
  "corpus": {
    "id": "00000000-0000-4000-8000-000000000001",
    "name": null
  },
  "coverage": {
    "date_from": null,
    "date_through": null,
    "mentions": 0
  },
  "filter": {
    "contract_version": "signal-backend-v1",
    "date_range": {
      "start": "2026-09-01",
      "end": "2026-09-24"
    },
    "timezone": "America/Mexico_City",
    "granularity": "day",
    "dimensions": {}
  },
  "comparison": {
    "mode": "previous_period",
    "date_range": {
      "start": "2026-08-08",
      "end": "2026-08-31"
    }
  },
  "comparison_filter": null,
  "freshness": {
    "state": "not_available",
    "data": {
      "reason": "workspace_has_no_sources"
    },
    "interpretation": {
      "reason": "workspace_has_no_sources"
    }
  },
  "volume": {
    "state": "not_available",
    "reason": "workspace_has_no_sources",
    "points": [],
    "previous_points": [],
    "current_value": null,
    "previous_value": null,
    "delta": null,
    "delta_ratio": null
  },
  "conversation_structure": {
    "state": "not_available",
    "reason": "workspace_has_no_sources",
    "points": [],
    "summary": {
      "mentions": 0,
      "conversations": 0,
      "root_posts": 0,
      "comments": 0,
      "classified_sentiment": 0
    },
    "attention": {
      "root_posts": 0,
      "total_interactions": 0,
      "median_interactions": 0,
      "p90_interactions": 0,
      "active_root_posts": 0,
      "active_ratio": null,
      "total_views": 0,
      "viewed_root_posts": 0
    },
    "previous_points": [],
    "previous_summary": null
  },
  "sentiment": {
    "state": "not_available",
    "reason": "workspace_has_no_sources",
    "buckets": [],
    "previous_buckets": []
  },
  "emotions": {
    "state": "not_available",
    "reason": "workspace_has_no_sources",
    "buckets": []
  },
  "platforms": {
    "state": "not_available",
    "reason": "workspace_has_no_sources",
    "buckets": []
  },
  "topics": {
    "state": "not_available",
    "reason": "workspace_has_no_sources",
    "buckets": []
  },
  "narratives": {
    "state": "not_available",
    "reason": "workspace_has_no_sources",
    "buckets": []
  },
  "attention": {
    "root_posts": 0,
    "total_interactions": 0,
    "median_interactions": 0,
    "p90_interactions": 0,
    "active_root_posts": 0,
    "active_ratio": null,
    "total_views": 0,
    "viewed_root_posts": 0,
    "state": "not_available",
    "reason": "workspace_has_no_sources",
    "previous": null,
    "previous_total_interactions": null,
    "interactions_delta_ratio": null
  },
  "conversation_drivers": {
    "state": "not_available",
    "reason": "workspace_has_no_sources",
    "items": []
  },
  "monthly_insights": {
    "contract_version": "signal-monthly-insights-v1",
    "candidate_hash": null,
    "cadence": "rolling_30_days",
    "independent_of_page_filter": true,
    "window": null,
    "comparison_window": null,
    "calculated_through": null,
    "context": {
      "state": "not_available",
      "objectives": 0,
      "briefs": 0,
      "audiences": 0,
      "approved_assertions": 0
    },
    "interpretation_state": "not_available",
    "items": []
  },
  "interpretations": [],
  "highlights": {
    "positive": [],
    "negative": []
  },
  "partial_states": [
    {
      "state": "not_available",
      "reason": "workspace_has_no_sources"
    }
  ]
} as SignalBrandMonitoringV1;
const native: SignalWorkspaceTopicsOverviewV1 = {
  contract_version: "signal-workspace-topics-serving-v1", source: "workspace_computed",
  workspace_id: "workspace", corpus_id: null, scope: "all_conversations",
  generation_id: "00000000-0000-4000-8000-000000000002", source_engine_execution_id: "00000000-0000-4000-8000-000000000003",
  is_current: true, is_processing: false, selection_revision: 0, filters: { date_from: null, date_to: null },
  available_dates: { date_from: "2026-09-01", date_to: "2026-09-03" }, scope_digest: "sha256:scope",
  observed_at: "2026-09-24T00:00:00Z", denominator: 3,
  coverage: { processed: 3, assigned_unique: 0, abstained: 3, noise: null, unresolved: 0, withheld: 0 },
  quality: "not_calibrated", interpretation_coverage: null, terms: [],
  series: [{ date: "2026-09-01", mention_count: 3, assigned_unique: 0 }], limitations: []
};
function figures(html:string) {
  const doc=new Window().document;
  doc.body.innerHTML=html;
  return [...doc.querySelectorAll(".ui-figures .ui-kpi")].map(el=>el.textContent);
}
const computed = () => buildNativeSignalMonitoringV1(structuredClone(base), native);
const fullNative: SignalWorkspaceTopicsOverviewV1 = {
  ...native,
  monitoring: {
    contract_version: "signal-workspace-monitoring-v1", denominator: 3, scope_digest: native.scope_digest, metadata_digest: "sha256:metadata",
    population: { map_id: native.generation_id!, map_digest: "sha256:map", input_revision: "revision", policy_revision: 1 },
    summary: { mentions: 3, conversations: 2, root_posts: 1, comments: 2, unknown_roles: 0, classified_sentiment: 2 },
    series: [{ period_start: "2026-09-01", mentions: 3, conversations: 2, root_posts: 1, comments: 2,
      sentiment: { positive: 1, neutral: 0, negative: 1, classified: 2 } }],
    sentiment: { positive: 1, neutral: 0, negative: 1, unclassified: 1 },
    emotions: [],
    platforms: [{ key: "instagram", count: 3 }],
    attention: { root_posts: 1, total_interactions: 123, median_interactions: 123, p90_interactions: 123,
      active_root_posts: 1, active_ratio: 1, total_views: 456, viewed_root_posts: 1 },
    source_coverage: { sentiment_known: 2, emotion_classified: 0, thread_id_known: 3, content_type_known: 3, engagement_known: 1, views_known: 1,
      engagement_known_root_posts: 1, views_known_root_posts: 1, provider_observation_roots: 3, evidence_eligible: 3, llm_eligible_roots: 0 },
    drivers: [{ id: "synthetic-driver", title: "Synthetic thread", text: "Synthetic driver evidence", url: null,
      platform: "instagram", mention_count: 3, root_post_count: 1, comment_count: 2, interaction_count: 123, view_count: 456, source_sha256: "sha256:text" }],
    highlights: { positive: [{ id: "synthetic-highlight", occurred_at: "2026-09-01", title: null,
      text: "Synthetic positive source", url: null, platform: "instagram", sentiment: 1, engagement: 123,
      reach: null, source_sha256: "sha256:text" }], negative: [] }, limitations: []
  }
};
test("native metadata never inherits a previous population when the DTO is absent or mismatched", () => {
  const previous = buildNativeSignalMonitoringV1(structuredClone(base), fullNative);
  for (const next of [native, { ...fullNative, scope_digest: "sha256:other-scope" },
    { ...fullNative, denominator: 999 }]) {
    const result = buildNativeSignalMonitoringV1(previous, next);
    assert.equal(result.conversation_structure.state, "not_available");
    assert.deepEqual(result.conversation_structure.points, []);
    assert.equal(result.sentiment.state, "not_available");
    assert.deepEqual(result.platforms.buckets, []);
    assert.equal(result.attention.state, "not_available");
    assert.deepEqual(result.conversation_drivers.items, []);
    assert.deepEqual(result.highlights, { positive: [], negative: [] });
  }
});
async function render(locale: string, data = computed(), team = true) {
  const messages = JSON.parse(await readFile(new URL(`../../../messages/${locale}.json`, import.meta.url), "utf8"));
  return renderToStaticMarkup(createElement(NextIntlClientProvider,
    { locale, messages, timeZone: "UTC" } as React.ComponentProps<typeof NextIntlClientProvider>,
    createElement(SignalV2BrandMonitoring, { activeModule: "monitoring", activeStudy: null, brandName: "Synthetic QA",
      coverageHelp: monitoringHelpForReaderV1(locale, team), canRefreshInsights: false, initialData: data,
      initialMention: null, initialMentions: null, initialSettings: null, initialTopicsNarratives: null,
      initialTriggersBarriers: null, legacyOutputId: null, manageTopicsHref: null, strategicStudies: [], userName: "Synthetic QA",
      workspaceOptions: [], workspaceSubjectId: "synthetic-brand", viewKey: "all_conversations" })));
}
for (const locale of ["es-MX", "en-US"]) {
  for (const primaryRole of ["client_viewer", "client_admin"]) {
    test(`${locale}: ${primaryRole} receives availability but no source coverage in HTML, API or page props`, async () => {
      const team = readsConsumerSignalV1({ userType: "client", primaryRole });
      const source = structuredClone(fullNative);
      const coverage = source.monitoring!.source_coverage;
      coverage.thread_id_known = 0;
      coverage.content_type_known = 2;
      coverage.views_known_root_posts = 0;
      const api = monitoringOverviewForReaderV1(source, team);
      const bundle = monitoringBundleForReaderV1({ overview: source }, team);
      assert.deepEqual(api, bundle.overview);
      const data = buildNativeSignalMonitoringV1(structuredClone(base), bundle.overview);
      const props = { initialData: data, initialNativeTopicBundle: bundle, initialTopicsNarratives: api,
        coverageHelp: monitoringHelpForReaderV1(locale, team) };
      const html = await render(locale, data, team);
      const shared = await readFile(new URL(`../../../messages/${locale}.json`, import.meta.url), "utf8");
      assert.doesNotMatch(shared, /Cobertura de la fuente:|Source coverage:|\{classified\} (?:de|of) \{total\}/);
      for (const output of [JSON.stringify(api), JSON.stringify(props), html]) {
        assert.doesNotMatch(output, /source_coverage|content_type_known|thread_id_known|sentiment_known|emotion_classified|unknown_roles|classified_sentiment|engagement_known_root_posts|views_known_root_posts|"classified":|"unclassified":|Cobertura de la fuente:|Source coverage:/);
      }
      assert.equal(data.conversation_structure.summary.conversations, null);
      assert.equal(data.conversation_structure.summary.comments, 2);
      assert.equal(data.sentiment.buckets.length, 3);
      assert.match(html, /signal-v2-sentiment__donut/);
      assert.equal(monitoringOverviewForReaderV1(source, true).monitoring!.source_coverage, coverage);
      assert.ok(monitoringHelpForReaderV1(locale, true)?.structure.includes("{roles}"));
    });
  }

  test(`${locale}: populated native topics stay in Topics instead of repeating in Overview`, async () => {
    const source = structuredClone(fullNative);
    source.terms = ["first", "second"].map(key => ({ term_key: key, kind: "topic", label: `Synthetic ${key} topic`,
      definition: "Synthetic topic definition", definition_revision: 1, definition_digest: `sha256:${key}`,
      selected: true, mention_count: 1, share_of_corpus: 1 / 3, basis: "computed_cluster" }));
    const html = await render(locale, buildNativeSignalMonitoringV1(structuredClone(base), source));
    assert.doesNotMatch(html,/signal-v2-topics-card|Synthetic first topic|signal-v2-data-footer/u);
  });
  test(`${locale}: each highlighted conversation has a tone and no prioritization subtitle`, async () => {
    const source = structuredClone(fullNative);
    const example = source.monitoring!.highlights.positive[0]!;
    source.monitoring!.highlights = { positive: [1, 2].map(index => ({ ...example, id: `synthetic-positive-${index}`,
      text: `Synthetic positive highlight ${index}` })), negative: [1, 2].map(index => ({ ...example, id: `synthetic-negative-${index}`,
      text: `Synthetic negative highlight ${index}`, sentiment: -1 })) };
    const html = await render(locale, buildNativeSignalMonitoringV1(structuredClone(base), source));
    assert.doesNotMatch(html, /señales positivas|señales negativas|positive signals|negative signals|prioritized by/iu);
    assert.equal(html.match(/tw:line-clamp-4/g)?.length,4);
    for (const tone of ["positive", "negative"]) for (const index of [1, 2]) {
      assert.equal(html.split(`Synthetic ${tone} highlight ${index}`).length - 1, 1);
    }
  });
  test(`${locale}: the team donut uses classified mentions and retains private coverage help`, async () => {
    const source = structuredClone(fullNative);
    source.denominator = 11;
    source.series[0]!.mention_count = 11;
    source.monitoring!.denominator = 11;
    source.monitoring!.summary.mentions = 11;
    source.monitoring!.summary.classified_sentiment = 8;
    source.monitoring!.source_coverage.sentiment_known = 8;
    source.monitoring!.sentiment = { positive: 2, neutral: 5, negative: 1, unclassified: 3 };
    source.monitoring!.series[0]!.mentions = 11;
    source.monitoring!.series[0]!.sentiment = { positive: 2, neutral: 5, negative: 1, classified: 8 };
    const data = buildNativeSignalMonitoringV1(structuredClone(base), source);
    const html = await render(locale, data);
    const legend = html.match(/class="signal-v2-sentiment__legend">([\s\S]*?)<\/div>/u)?.[1];
    assert.ok(legend);
    const entries = [...legend.matchAll(/<span>(.*?)<\/span><strong>(.*?)<\/strong>/gu)]
      .map(match => ({ label: match[1], count: Number(match[2]) }));
    assert.deepEqual(entries, (locale === "es-MX" ? ["Positivo", "Neutral", "Negativo"] : ["Positive", "Neutral", "Negative"])
      .map((label, index) => ({ label, count: [2, 5, 1][index] })));
    const center = html.match(/class="signal-v2-sentiment__center"><span>[^<]*<\/span><strong>(\d+)<\/strong>/u)?.[1];
    assert.equal(Number(center), 8);
    assert.equal(entries.reduce((sum, entry) => sum + entry.count, 0), 8);
    assert.doesNotMatch(html, /8 de 11 menciones|8 of 11 mentions/u, "coverage is inside the closed team help");
    assert.equal(data.conversation_structure.summary.classified_sentiment, 8);
    assert.equal(data.coverage.mentions - data.conversation_structure.summary.classified_sentiment, 3);
    assert.equal(source.monitoring!.sentiment.unclassified, 3);
    assert.deepEqual(data.sentiment.buckets.map(bucket => [bucket.value, bucket.sample_size, bucket.denominator]),
      [[2, 2, 11], [5, 5, 11], [1, 1, 11]]);
  });
  for (const [knownThreads, knownRoles] of [[0, 0], [0, 3], [3, 0]] as const) {
    test(`${locale}: thread coverage ${knownThreads} and role coverage ${knownRoles} independently govern numbers and series`, async () => {
      const source = structuredClone(fullNative);
      source.monitoring!.source_coverage.thread_id_known = knownThreads;
      source.monitoring!.source_coverage.content_type_known = knownRoles;
      if (!knownThreads && !knownRoles) {
        source.monitoring!.summary = { mentions: 3, conversations: 0, root_posts: 0, comments: 0, unknown_roles: 3, classified_sentiment: 0 };
        source.monitoring!.series = [{ period_start: "2026-09-01", mentions: 3, conversations: 0, root_posts: 0, comments: 0,
          sentiment: { positive: 0, negative: 0, neutral: 0, classified: 0 } }];
        source.monitoring!.sentiment = { positive: 0, negative: 0, neutral: 0, unclassified: 3 };
        source.monitoring!.source_coverage.sentiment_known = 0;
        source.monitoring!.source_coverage.engagement_known_root_posts = 0;
        source.monitoring!.source_coverage.views_known_root_posts = 0;
        source.monitoring!.drivers = [];
        source.monitoring!.highlights = { positive: [], negative: [] };
      }
      const data = buildNativeSignalMonitoringV1(structuredClone(base), source);
      assert.equal(data.conversation_structure.summary.conversations, knownThreads ? 2 : null);
      assert.equal(data.conversation_structure.summary.root_posts, knownRoles ? 1 : null);
      assert.equal(data.conversation_structure.summary.comments, knownRoles ? 2 : null);
      assert.equal(data.conversation_structure.points[0]!.conversations, knownThreads ? 2 : null);
      assert.equal(data.conversation_structure.points[0]!.root_posts, knownRoles ? 1 : null);
      assert.equal(data.conversation_structure.points[0]!.comments, knownRoles ? 2 : null);
      const html = await render(locale, data);
      const doc = new Window().document;
      doc.body.innerHTML=html;
      assert.deepEqual([...doc.querySelectorAll(".ui-figures .ui-kpi")].slice(0,4).map(el=>el.textContent),
        ["3", knownThreads ? "2" : "—", knownRoles ? "1" : "—", knownRoles ? "2" : "—"]);
      assert.deepEqual([...doc.querySelectorAll('[role="tablist"] [role="tab"]')].map(el=>el.hasAttribute("disabled")||el.getAttribute("aria-disabled")==="true"),
        [false, !knownThreads, !knownRoles, !knownRoles]);
    });
  }
  test(`${locale}: an observed zero remains a zero when its source is known`, async () => {
    const source = structuredClone(fullNative);
    source.monitoring!.summary.root_posts = 0; source.monitoring!.summary.comments = 3;
    source.monitoring!.series[0]!.root_posts = 0; source.monitoring!.series[0]!.comments = 3;
    const data = buildNativeSignalMonitoringV1(structuredClone(base), source);
    assert.equal(data.conversation_structure.summary.root_posts, 0);
    assert.equal(data.conversation_structure.points[0]!.root_posts, 0);
    const html = await render(locale, data);
    const doc = new Window().document;
    doc.body.innerHTML=html;
    assert.equal(doc.querySelectorAll(".ui-figures .ui-kpi")[2]?.textContent,"0");
  });
  test(`${locale}: native source metrics restore all proven dashboard widgets without enabling unsupported comparison`, async () => {
    const data = buildNativeSignalMonitoringV1(structuredClone(base), fullNative);
    assert.deepEqual(data.conversation_structure.summary, fullNative.monitoring!.summary);
    assert.deepEqual(data.conversation_structure.points, fullNative.monitoring!.series);
    assert.equal(data.sentiment.buckets.find(bucket => bucket.key === "positive")?.value, 1);
    assert.equal(data.platforms.buckets[0]?.key, "instagram");
    assert.equal(data.attention.total_interactions, 123);
    assert.equal(data.conversation_drivers.items[0]?.id, "synthetic-driver");
    assert.equal(data.highlights.positive[0]?.text, "Synthetic positive source");
    const html = await render(locale, data);
    assert.match(html, /role="tablist"/);
    assert.deepEqual(figures(html),["3","2","1","2","123","456"]);
    assert.match(html, /Synthetic positive source/);
    assert.doesNotMatch(html, /2 de 3 menciones|2 of 3 mentions|signal-v2-attention-metrics|emotion classifications|clasificación de emociones/u);
    assert.equal(data.comparison_filter, null);
    assert.equal(data.comparison.mode, "none");
  });
  test(`${locale}: missing views stay absent while genuine interaction zero and source emotions remain visible`, async () => {
    const source = structuredClone(fullNative);
    source.monitoring!.source_coverage.views_known_root_posts = 0;
    source.monitoring!.attention.total_views = 0;
    source.monitoring!.attention.total_interactions = 0;
    source.monitoring!.emotions = [{ key: "joy", count: 1 }];
    source.monitoring!.source_coverage.emotion_classified = 1;
    const data = buildNativeSignalMonitoringV1(structuredClone(base), source);
    const html = await render(locale, data);
    assert.equal(data.emotions.buckets[0]?.value, 1);
    assert.equal(data.emotions.state, "partial");
    assert.ok(!html.includes(locale === "es-MX" ? "La fuente no incluye clasificación de emociones" : "The source does not include emotion classifications"));
    assert.deepEqual(figures(html),["3","2","1","2","0"]);
  });
  for (const state of ["not_available", "pending"] as const) {
    test(`${locale}: native ${state} metrics keep dashboard/volume without invented zero enrichment or live highlights`, async () => {
      const data = computed(); data.sentiment.state = state; data.attention.state = state;
      const html = await render(locale, data);
      assert.doesNotMatch(html,/signal-v2-attention-metrics|signal-v2-engagement-card|signal-v2-sentiment__donut|signal-v2-conversations|tw:line-clamp-4/);
      assert.match(html, /signal-v2-dashboard-stage/);
      // The total is the only figure known: it is said once, on its chart, not also in a strip of one.
      assert.deepEqual(figures(html),[]);
      assert.deepEqual(html.match(/<div class="ui-value-line"><strong>([^<]*)<\/strong>/u)?.[1],"3");
      assert.equal(html.split("ui-value-line").length - 1, 1);
      assert.doesNotMatch(html, /Data OS|metricsPending\./);
    });
  }
  for (const state of ["fresh", "stale", "partial"] as const) {
    test(`${locale}: real ${state} zero metrics remain visible`, async () => {
      const data = computed(); data.sentiment.state = state; data.attention.state = state;
      const html = await render(locale, data);
      assert.deepEqual(figures(html),["3","0","0"]);
      assert.doesNotMatch(html, /0 de 0 menciones|0 of 0 mentions/u);
      assert.ok(!html.includes(locale === "es-MX" ? "El sentimiento todavía no está disponible" : "Sentiment is not yet available"));
      assert.ok(!html.includes(locale === "es-MX" ? "Las métricas de interacción todavía no están disponibles" : "Interaction metrics are not yet available"));
    });
  }
  test(`${locale}: existing native highlighted conversations are retained`, async () => {
    const data = computed();
    data.highlights.positive = [{ id: "synthetic-evidence", occurred_at: "2026-09-01", title: null,
      text: "Synthetic highlighted conversation", url: null, platform: "Web", sentiment: 1,
      engagement: 0, reach: null, explanation: "Synthetic evidence" }];
    const html = await render(locale, data);
    assert.match(html, /Synthetic highlighted conversation|Synthetic evidence/);
    assert.match(html,/tw:line-clamp-4/);
    assert.doesNotMatch(html,/1 señal positiva|1 positive signal/);
  });
  test(`${locale}: a highlighted conversation is dated on the workspace's clock, in the language of the page`, async () => {
    // 02:30 UTC on the 27th is still the 26th in Mexico City and already the 27th in Tokyo. Read on the
    // renderer's own clock, the server and the browser disagree and the page fails to hydrate.
    const written = locale === "es-MX" ? (day: number) => `${day} nov 2026` : (day: number) => `Nov ${day}, 2026`;
    for (const [timezone, day] of [["America/Mexico_City", written(26)], ["Asia/Tokyo", written(27)]] as const) {
      const data = computed();
      data.workspace.timezone = timezone;
      data.highlights.positive = [{ id: "synthetic-evidence", occurred_at: "2026-11-27T02:30:00.000Z", title: null,
        text: "Synthetic highlighted conversation", url: null, platform: "Web", sentiment: 1,
        engagement: 0, reach: null, explanation: "Synthetic evidence" }];
      const html = await render(locale, data);
      assert.ok(html.includes(day),day);
    }
  });
  test(`${locale}: native Overview does not present the full corpus dates as the selected period`, async () => {
    const data = computed();
    data.coverage.date_from = "2026-08-01";
    data.coverage.date_through = "2026-12-31";
    data.filter.date_range = { start: "2026-10-01", end: "2026-11-26" };
    const html = await render(locale, data);
    const [start, end] = locale === "es-MX" ? ["1 oct 2026", "26 nov 2026"] : ["Oct 1, 2026", "Nov 26, 2026"];
    assert.ok(html.includes(start) && html.includes(end), "the caption uses the selected dates");
    const full = locale === "es-MX" ? ["1 ago 2026", "31 dic 2026"] : ["Aug 1, 2026", "Dec 31, 2026"];
    for (const date of full) assert.ok(!html.includes(date), "the caption excludes full corpus dates");
    const [other] = locale === "es-MX" ? ["Nov 26, 2026"] : ["26 nov 2026"];
    assert.ok(!html.includes(other), "no date is left in the other language");
  });
  test(`${locale}: legacy monitoring retains its current breakdowns and evidence presentation`, async () => {
    const html = await render(locale, base);
    assert.match(html, /signal-v2-attention-metrics/); assert.match(html, /signal-v2-conversation-columns/);
    assert.ok(html.includes(locale === "es-MX" ? "0 señales positivas" : "0 positive signals"));
  });
}

// Production GET with synthetic access and storage. Exercise the serialized response,
// the three copies sent to the client component, and the component's server markup.
async function servedOverview(overview: typeof fullNative, role: string) {
  const ts = await import("typescript");
  const file = new URL("../../app/api/data-os/signal/[workspaceId]/topics-narratives/monitoring/route.ts", import.meta.url);
  const dependencies:Record<string,unknown> = {
    "@/lib/data-os/signal-reader-payload": signalReader,
    "@/lib/data-os/signal-consumer-signal-reader": await import("./signal-consumer-signal-reader"),
    "@/lib/data-os/signal-imported-serving": {allowImportedSignalFallbackV1:()=>true},
    "@/lib/data-os/signal-workspace-topics-native": {loadNativeSignalTopicsPageV1:async()=>({overview})},
    "../../topics/_lib":{
      loadSignalWorkspaceContextForTopics:async()=>({workspace:{id:"workspace",timezone:"UTC"},
        session:{appUser:{id:"reader",primaryRole:role,userType:role==="analyst"?"noisia_internal":"client"}}}),
      topicResponse:Response.json.bind(Response),
    }
  };
  const handler={} as {GET:(request:Request,context:object)=>Promise<Response>};
  const code=ts.transpileModule(await readFile(file,"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}});
  new Function("require","exports",code.outputText)((id:string)=>dependencies[id],handler);
  const request=new Request("https://studio.invalid/monitoring?view=all_conversations",{
    headers:role==="analyst"?{cookie:"noisia-listening-preview-workspace=1"}:{}
  });
  const response=await handler.GET(request,{params:Promise.resolve({workspaceId:"workspace"})});
  assert.equal(response.status,200);
  return await response.json() as typeof fullNative;
}

for (const locale of ["en-US","es-MX"]) {
  const partial = structuredClone(fullNative);
  const m = partial.monitoring!;
  partial.denominator = m.denominator = m.summary.mentions = m.series[0]!.mentions = partial.series[0]!.mention_count = 3849;
  m.summary.classified_sentiment = m.source_coverage.sentiment_known = 1710;
  const tones = {positive:615,neutral:820,negative:275};
  m.sentiment = {...tones,unclassified:2139};
  m.series[0]!.sentiment = {...tones,classified:1710};
  Object.assign(m.summary,{sample_size:1637});
  Object.assign(m.series[0]!,{analyzed_mentions:1643});
  Object.assign(partial,{evidence_visible_total:1827});
  partial.coverage.processed=1673;
  test(locale + " team sentiment centres the classified base", async () => {
    const data = buildNativeSignalMonitoringV1(structuredClone(base), partial);
    const doc = new Window().document;
    doc.body.innerHTML = await render(locale, data, true);
    assert.equal(doc.querySelector(".signal-v2-sentiment__center strong")?.textContent, "1,710");
  });
  test(locale + " monthly balance follows the authorized base", async () => {
    const { monthlySentimentBalance } = await import("../../components/signal-v2/SignalV2BrandMonitoring");
    assert.equal(monthlySentimentBalance({ mentions: 3849, sentiment: { ...tones, classified: 1710 } }), 19.9);
    assert.equal(monthlySentimentBalance({ mentions: 3849, sentiment: tones }), 8.8);
    assert.equal(monthlySentimentBalance({ mentions: 3849, sentiment: { ...tones, classified: 0 } }), null);
  });
  for (const role of ["client_viewer","client_admin","analyst"]) {
    const name=locale+" "+(role==="analyst"?"preview":role);
    test(name+" partial sentiment GET uses the collected cut without internal totals",async()=>{
      const api=await servedOverview(partial,role);
      assert.equal(api.denominator,3849);
      assert.deepEqual(api.monitoring?.sentiment,tones);
      assert.doesNotMatch(JSON.stringify(api),/1710|2139|1637|1643|1827|1673/);
    });
    test(name+" partial sentiment hydration contains counts only for public labels",()=>{
      const team = readsConsumerSignalV1({primaryRole:role,userType:role==="analyst"?"noisia_internal":"client"},
        new Request("https://studio.invalid/",{headers:{cookie:"noisia-listening-preview-workspace=1"}}),"workspace");
      const bundle=monitoringBundleForReaderV1({overview:partial},team);
      const initialData=buildNativeSignalMonitoringV1(structuredClone(base),bundle.overview);
      const flight=JSON.stringify({initialData,initialTopicsNarratives:bundle.overview,initialNativeTopicBundle:bundle});
      assert.deepEqual(initialData.sentiment.buckets.map(b=>[b.value,b.denominator]),[[615,3849],[820,3849],[275,3849]]);
      assert.doesNotMatch(flight,/1710|2139|1637|1643|1827|1673/);
    });
    test(name+" partial sentiment HTML centres the collected total and keeps label counts",async()=>{
      const html=await render(locale,buildNativeSignalMonitoringV1(structuredClone(base),await servedOverview(partial,role)),false);
      const doc=new Window().document;
      doc.body.innerHTML=html;
      assert.equal(doc.querySelector(".signal-v2-sentiment__center strong")?.textContent,"3,849");
      assert.deepEqual([...doc.querySelectorAll(".signal-v2-sentiment__legend strong")].map(el=>el.textContent),["615","820","275","2,139"]);
      assert.match(html, locale === "es-MX" ? /Sin señal clara/ : /No clear signal/);
      assert.doesNotMatch(html,/1,?710|1,?637|1,?643|1,?827|1,?673/);
    });
  }
}

for (const locale of ["es-MX", "en-US"] as const) {
  test(locale + " keeps the collected base on hydration, selection and reset", async () => {
    const browser = new Window({url:"https://studio.invalid/"});
    const globals = Object.getOwnPropertyDescriptors(globalThis);
    Object.assign(globalThis, { window: browser, self: browser, document: browser.document,
      navigator: browser.navigator, HTMLElement: browser.HTMLElement, Element: browser.Element, Node: browser.Node, IS_REACT_ACT_ENVIRONMENT: true });
    const { hydrateRoot } = await import("react-dom/client");
    const { readerMessages } = await import("../../i18n/reader-messages");
    const messages = readerMessages(JSON.parse(await readFile(new URL(`../../../messages/${locale}.json`, import.meta.url), "utf8")), locale);
    const source = structuredClone(fullNative);
    source.denominator = source.monitoring!.summary.mentions = source.monitoring!.denominator = 3849;
    source.monitoring!.sentiment = { positive: 615, neutral: 820, negative: 275, unclassified: 2139 };
    source.monitoring!.source_coverage.sentiment_known = source.monitoring!.summary.classified_sentiment = 1710;
    const data = buildNativeSignalMonitoringV1(structuredClone(base), await servedOverview(source, "client_viewer"));
    const props = { buckets: data.sentiment.buckets, previousBuckets: [], collected: data.volume.current_value!,
      previousCollected: null, hasComparison: false };
    const tree = (values: typeof props) => <NextIntlClientProvider locale={locale} timeZone="UTC" messages={messages}>
      <SentimentDonut {...values} />
    </NextIntlClientProvider>;
    const element = document.createElement("div");
    document.body.appendChild(element);
    element.innerHTML = renderToString(tree(props));
    const failures: unknown[] = [];
    let root!: ReturnType<typeof hydrateRoot>;
    await React.act(async () => {
      root = hydrateRoot(element, tree(JSON.parse(JSON.stringify(props))), { onRecoverableError: error => failures.push(error) });
    });
    try {
      const center = () => element.querySelector(".signal-v2-sentiment__center strong")?.textContent;
      assert.deepEqual(failures, []);
      assert.equal(center(), "3,849");
      const button = element.querySelector<HTMLButtonElement>(".signal-v2-sentiment__legend button")!;
      await React.act(async () => button.click());
      assert.equal(center(), "615");
      await React.act(async () => button.click());
      assert.equal(center(), "3,849");
      assert.match(element.textContent!, /2,?139/);
      assert.doesNotMatch(element.textContent!, /1,?710/);
    } finally {
      await React.act(async () => root.unmount());
      element.remove();
      for (const key of ["window","self","document","navigator","HTMLElement","Element","Node","IS_REACT_ACT_ENVIRONMENT"]) {
        const descriptor = Object.getOwnPropertyDescriptor(globals, key)?.value;
        if (descriptor) Object.defineProperty(globalThis, key, descriptor);
        else Reflect.deleteProperty(globalThis, key);
      }
      await browser.happyDOM.close();
    }
  });
}

for (const locale of ["en-US", "es-MX"]) {
  test(locale+" legacy current and previous cuts keep their own collected denominators",async()=>{
    const {clientMonitoring}=await import("./legacy-listening-reader");
    const data=buildNativeSignalMonitoringV1(structuredClone(base),fullNative);
    const structure=data.conversation_structure;
    structure.summary.classified_sentiment=1710;
    structure.previous_summary={...structure.summary,classified_sentiment:1437};
    structure.points[0]!.sentiment.classified=1710;
    structure.previous_points=structuredClone(structure.points);
    structure.attention.viewed_root_posts=data.attention.viewed_root_posts=1643;
    data.freshness.data={source_coverage:{views_known_root_posts:1643}};
    data.freshness.interpretation={processed_mentions:1673};
    data.volume.current_value=3849;
    data.volume.previous_value=3200;
    data.sentiment.buckets=[{...data.sentiment.buckets[0]!,value:615/1710,denominator:1710,sample_size:615}];
    data.sentiment.previous_buckets=[{...data.sentiment.buckets[0]!,value:273/1437,denominator:1437,sample_size:273}];
    const result=clientMonitoring(data);
    const props=JSON.stringify({initialData:result});
    const html=await render(locale,JSON.parse(props).initialData,false);
    for (const copy of [JSON.stringify(result),props,html]) assert.doesNotMatch(copy,/1,?710|1,?437|1,?643|1,?673/);
    assert.equal(result.sentiment.buckets[0]!.denominator,3849);
    assert.equal(result.sentiment.previous_buckets[0]!.denominator,3200);
    assert.equal(data.conversation_structure.summary.classified_sentiment,1710);
  });
}

test("a missing volume series never substitutes all-time brand coverage for the filtered period", async () => {
  const { clientMonitoring } = await import("./legacy-listening-reader");
  const data = buildNativeSignalMonitoringV1(structuredClone(base), fullNative);
  data.freshness.data = {};
  data.coverage.mentions = 9823;
  data.volume.current_value = null;
  data.conversation_structure.summary.mentions = 3849;
  const result = clientMonitoring(data);
  const doc = new Window().document;
  doc.body.innerHTML = await render("es-MX", result, false);
  assert.equal(doc.querySelector(".signal-v2-sentiment__center strong")?.textContent, "3,849");
  assert.equal(result.sentiment.buckets[0]?.denominator, 3849);
});
