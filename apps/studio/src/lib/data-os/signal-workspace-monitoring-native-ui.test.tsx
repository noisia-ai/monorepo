import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import React, { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import test from "node:test";
import type { SignalWorkspaceImportedOverviewV1, SignalWorkspaceDefinedInterestOverviewV1,
  SignalWorkspaceOverviewV1 } from "@noisia/query-engine";
import type { SignalBrandMonitoringV1 } from "../signal-v2/brand-monitoring";
// Node's CJS/ESM interop exposes next/image's namespace instead of its real
// forwardRef component. Normalize only that package boundary for SSR tests.
const require = createRequire(import.meta.url);
const imageModule = require("next/image");
Object.assign(imageModule, imageModule.default);
const { SignalV2BrandMonitoring, nativeWorkspaceNavigationQueryV1, signalFigureCountV1 } = await import("../../components/signal-v2/SignalV2BrandMonitoring");
import { buildNativeSignalMonitoringV1 } from "./signal-workspace-monitoring-native";
Object.assign(globalThis, { React });
// Deliberately synthetic empty monitoring contract, with imported volume below.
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
const imported: SignalWorkspaceImportedOverviewV1 = {
  contract_version: "signal-workspace-topics-serving-v1", source: "workspace_imported", classification_state: "pending",
  workspace_id: "workspace", corpus_id: null, scope: "all_conversations", generation_id: null, source_engine_execution_id: null,
  is_current: true, is_processing: false, selection_revision: 0, filters: { date_from: null, date_to: null },
  available_dates: { date_from: "2026-09-01", date_to: "2026-09-03" }, scope_digest: "sha256:scope",
  observed_at: "2026-09-24T00:00:00Z", denominator: 3, evidence_visible_total: 3,
  coverage: { processed: null, assigned_unique: null, abstained: null, noise: null, unresolved: null, withheld: null },
  quality: "not_analyzed", interpretation_coverage: null, terms: [],
  series: [{ date: "2026-09-01", mention_count: 3, assigned_unique: null }], limitations: ["classification_required"]
};
const defined: SignalWorkspaceDefinedInterestOverviewV1 = {
  ...imported, source: "workspace_defined_interest", classification_state: "ready",
  interest_generation_ids: ["00000000-0000-4000-8000-000000000002"], interest_selection_digest: "sha256:selection",
  quality: "not_calibrated", selection_revision: 0, evidence_visible_total: 3,
  coverage: { processed: 3, assigned_unique: 1, abstained: null, noise: null, unresolved: null, withheld: 0 },
  terms: [{ term_key: "activation_consent", kind: "topic", label: "Unrequested activation", definition: "Alexa+ activated without consent",
    definition_revision: 1, definition_digest: "sha256:definition", selected: true, mention_count: 1, share_of_corpus: 1 / 3,
    basis: "defined_interest", interest_generation_id: "00000000-0000-4000-8000-000000000002", evidence_available: false }],
  series: [{ date: "2026-09-01", mention_count: 3, assigned_unique: 1 }], limitations: ["interest_only_not_open_discovery"]
};
async function render(locale: string, native = true, overview: SignalWorkspaceOverviewV1 = imported) {
  const messages = JSON.parse(await readFile(new URL(`../../../messages/${locale}.json`, import.meta.url), "utf8"));
  return renderToStaticMarkup(createElement(NextIntlClientProvider,
    { locale, messages, timeZone: "UTC" } as React.ComponentProps<typeof NextIntlClientProvider>,
    createElement(SignalV2BrandMonitoring, { activeModule: "monitoring", activeStudy: null, brandName: "Synthetic QA",
      canRefreshInsights: false, initialData: native ? buildNativeSignalMonitoringV1(base, overview) : base,
      initialMention: null, initialMentions: null, initialSettings: null, initialTopicsNarratives: native ? overview : null,
      initialTriggersBarriers: null, legacyOutputId: null, manageTopicsHref: null, strategicStudies: [], userName: "Synthetic QA",
      workspaceOptions: [], workspaceSubjectId: "synthetic-brand", viewKey: native ? "all_conversations" : "brand" })));
}
for (const locale of ["es-MX", "en-US"]) {
  test(`${locale}: imported overview keeps real volume and the dashboard but does not present pending enrichment as zero`, async () => {
    const html = await render(locale);
    assert.doesNotMatch(html,/signal-v2-sentiment__donut|signal-v2-engagement-card|signal-v2-conversations|signal-v2-attention-metrics|0 of 0 mentions|0 de 0 menciones/);
    assert.match(html, /signal-v2-dashboard-stage/);
    assert.match(html, /<strong[^>]*>3<\/strong>/);
  });
  test(`${locale}: legacy monitoring retains its current breakdowns and evidence presentation`, async () => {
    const html = await render(locale, false);
    assert.match(html, /signal-v2-attention-metrics/);
    assert.match(html, /signal-v2-conversation-columns/);
    assert.ok(html.includes(locale === "es-MX" ? "0 señales positivas" : "0 positive signals"));
  });
  test(`${locale}: a classified interest is shown without claiming open discovery or pending classification`, async () => {
    const html = await render(locale, true, defined);
    assert.ok(html.includes(locale === "es-MX" ? "Intereses definidos" : "Defined interests"));
    assert.ok(html.includes(locale === "es-MX" ? "El descubrimiento abierto aún no se ha ejecutado"
      : "Open discovery has not been run"));
    assert.ok(!html.includes(locale === "es-MX" ? "Los tópicos de estas menciones todavía están pendientes"
      : "Topics for these mentions are still pending"));
  });
}

test("native SPA navigation retains the server-normalized conversation segment across monitoring and topics", () => {
  for (const segment of ["conversation", "advertising", "hashtags", "all"] as const) {
    const filters = { date_from: "2026-01-01", date_to: "2026-01-31", conversation_segment: segment };
    for (const target of ["monitoring", "topics", "mentions"] as const) {
      const query = nativeWorkspaceNavigationQueryV1(filters, target);
      assert.equal(query.get("conversation_segment"), segment);
      assert.equal(query.get("date_from"), filters.date_from);
      assert.equal(query.get("date_to"), filters.date_to);
      assert.equal(query.get("cursor"), null);
      assert.equal(query.get("scope_digest"), null);
    }
  }
  assert.equal(nativeWorkspaceNavigationQueryV1(undefined, "topics").has("conversation_segment"), false);
  assert.equal(nativeWorkspaceNavigationQueryV1({ conversation_segment: "advertising" }, "mentions").get("conversation_segment"), "advertising");
});

test("questions defer to the main action of Topics and Studies", async () => {
  const { BrandQuestions } = await import("../../components/signal-v2/BrandQuestions");
  const messages = JSON.parse(await readFile(new URL("../../../messages/en-US.json", import.meta.url), "utf8"));
  for (const screen of ["overview", "mentions", "topics", "studies"] as const) {
    const html = renderToStaticMarkup(createElement(NextIntlClientProvider,
      { locale: "en-US", messages, timeZone: "UTC" } as React.ComponentProps<typeof NextIntlClientProvider>,
      createElement(BrandQuestions, { ask: async () => ({ state: "unavailable" as const }), team: true,
        filters: { screen, slug: "synthetic", start: "2026-09-01", end: "2026-09-24", focus: "default", country: "", segment: "conversation" } })));
    const ask = html.match(/<button[^>]*>Ask<\/button>/u)?.[0];
    assert.ok(ask);
    assert.doesNotMatch(ask, /\shidden\b/u);
    assert.equal(ask.includes("ui-button--primary"), screen === "overview" || screen === "mentions", screen);
  }
});

test("the question to the agent is in sight on Overview: it is not behind a closed disclosure", async () => {
  const { BrandQuestions } = await import("../../components/signal-v2/BrandQuestions");
  const messages = JSON.parse(await readFile(new URL("../../../messages/en-US.json", import.meta.url), "utf8"));
  const html = renderToStaticMarkup(createElement(NextIntlClientProvider,
    { locale: "en-US", messages, timeZone: "UTC" } as React.ComponentProps<typeof NextIntlClientProvider>,
    createElement(BrandQuestions, { ask: async () => ({ state: "unavailable" as const }), team: true,
      filters: { slug: "synthetic", start: "2026-09-01", end: "2026-09-24" } as never })));
  // Nothing folds: the optional survey file is a quiet button beside the action, as in any chat.
  assert.equal(html.includes("<details"), false);
  assert.match(html, /<input hidden="" type="file" accept="\.csv,text\/csv"\/>/u);
  assert.match(html, /<button[^>]*>(?:<svg.*?<\/svg>)?Attach survey \(CSV\)<\/button>/u);
  // The field comes first, then the file button and the action on one row, then the suggestions.
  assert.ok(html.indexOf("<textarea") < html.indexOf('type="file"'));
  assert.ok(html.indexOf("Attach survey (CSV)") < html.indexOf(">Ask<"));
  assert.ok(html.indexOf(">Ask<") < html.indexOf("Which topics grew this month?"));
  // The note about the file waits under its name: before a file is chosen it is not in the way.
  assert.equal(html.includes("Columns: score"), false);
  assert.match(html, /id="ask-noisia"/u);
  // The box has one name, its heading: a label on the sheet and another on the conversation said it three times.
  assert.equal(html.split("Ask about this brand").length - 1, 1);
  assert.match(html, /<h[23][^>]*>Ask about this brand/u);
  assert.match(html, /<textarea/u);
  assert.match(html, /Which topics grew this month\?/u);
});

test("Overview says each figure once: a single total stays on its chart, several get the strip", async () => {
  // Only the mentions total is known: no strip of one card above a chart that repeats it.
  const single = await render("en-US");
  assert.doesNotMatch(single, /ui-figures/u);
  assert.equal(single.match(/<strong[^>]*>3<\/strong>/gu)?.length, 1);
  assert.match(single, /ui-value-line/u);
  // Several figures: the strip carries them and the chart under it does not repeat the selected one.
  const several = await render("en-US", false);
  assert.match(several, /ui-figures/u);
  assert.doesNotMatch(several, /ui-value-line/u);
  assert.equal(signalFigureCountV1(true), 1);
  assert.equal(signalFigureCountV1(true, { interactions: null, views: null }), 1);
  assert.equal(signalFigureCountV1(true, { interactions: 40, views: null }), 2);
  assert.equal(signalFigureCountV1(false), 4);
  assert.equal(signalFigureCountV1(false, { interactions: 40, views: 900 }), 6);
});

test("a card alone on the dashboard takes the whole row", async () => {
  const css = await readFile(new URL("../../components/ui/ui.css", import.meta.url), "utf8");
  assert.match(css, /\.ui-dashboard > :only-child \{ grid-column: 1 \/ -1; \}/u);
  // It comes after the span rules of every width, so it wins at equal weight.
  assert.ok(css.lastIndexOf(".ui-dashboard > :only-child") > css.lastIndexOf(".ui-dashboard > [data-span=wide]"));
});

test("a distribution and a filtered topic legend use the question's original option color", async () => {
  const { UiShareBar, UiSeriesKey } = await import("../../components/ui/UiQuestion");
  const { seriesColor } = await import("../../components/ui/UiChart");
  const props = { locale: "en-US", timeZone: "UTC", messages: {}, children: createElement(UiShareBar,
    { name: "Service", count: 5, total: 10, series: 2 }) };
  const distribution = renderToStaticMarkup(createElement(NextIntlClientProvider, props));
  const key = renderToStaticMarkup(createElement(UiSeriesKey, { names: ["Service"], series: [2] }));
  for (const html of [distribution, key]) {
    assert.ok(html.includes(seriesColor(2)));
    assert.ok(!html.includes(seriesColor(0)));
  }
});

test("the question action is available before the composer receives focus", async () => {
  const source = await readFile(new URL("../../components/signal-v2/BrandQuestions.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(source, /hidden=\{!expanded/);
  // The rendered button and its hierarchy are checked above for every screen.
});

test("both monitoring error banners have a localized dismissal distinct from search", async () => {
  const source = await readFile(new URL("../../components/signal-v2/SignalV2BrandMonitoring.tsx", import.meta.url), "utf8");
  assert.equal(source.match(/label=\{controls\("closeError"\)\} onClick=\{\(\) => set(?:InsightRun)?Error\(null\)/g)?.length, 2);
  for (const locale of ["en-US", "es-MX"]) {
    const messages = JSON.parse(await readFile(new URL("../../../messages/" + locale + ".json", import.meta.url), "utf8"));
    assert.equal(messages.Controls.closeError, locale === "es-MX" ? "Cerrar error" : "Dismiss error");
  }
});

test("a hovered sentiment slice highlights the matching shared row", async () => {
  const { Button } = await import("../../components/ui/primitives/button");
  const html = renderToStaticMarkup(<Button row data-highlighted>Neutral</Button>);
  assert.match(html, /data-highlighted=/);
  assert.match(html, /data-\[highlighted\]:bg-secondary/);
});
