import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import test from "node:test";
import React, { act, createElement, StrictMode } from "react";
import { PassThrough } from "node:stream";
import { renderToPipeableStream } from "react-dom/server";
import { createRoot, type Root } from "react-dom/client";
import { Window } from "happy-dom";
import { NextIntlClientProvider } from "next-intl";
import type { SignalBrandMonitoringV1 } from "../signal-v2/brand-monitoring";

const browser = new Window({ url: "https://studio.example.test/signal/synthetic/mentions?view=all_conversations" });
Object.assign(globalThis, { window: browser, self: browser, document: browser.document, navigator: browser.navigator,
  Element: browser.Element, Node: browser.Node, MutationObserver: browser.MutationObserver,
  HTMLButtonElement: browser.HTMLButtonElement, ShadowRoot: browser.ShadowRoot,
  getComputedStyle: browser.getComputedStyle.bind(browser), requestAnimationFrame: browser.requestAnimationFrame.bind(browser),
  cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser), ResizeObserver: browser.ResizeObserver,
  HTMLElement: browser.HTMLElement, React, IS_REACT_ACT_ENVIRONMENT: true });
const require = createRequire(import.meta.url);
const { AppRouterContext } = require("next/dist/shared/lib/app-router-context.shared-runtime");
const router = { back() {}, forward() {}, refresh() {}, push() {}, replace() {}, prefetch() {} };
const { PathnameContext, SearchParamsContext } = require("next/dist/shared/lib/hooks-client-context.shared-runtime");
const imageModule = require("next/image");
Object.assign(imageModule, imageModule.default);
const { SignalV2BrandMonitoring, readSignalModule, ModuleChunkPending } = await import("../../components/signal-v2/SignalV2BrandMonitoring");
const { SignalAppShellProvider } = await import("../../components/signal-v2/SignalAppShellContext");
const { buildAppNavigation } = await import("../navigation/app-navigation");
// Compile the real lazy modules before measuring navigation under concurrent CI load.
await Promise.all([
  import("../../components/signal-v2/SignalV2Mentions"),
  import("../../components/signal-v2/SignalV2WorkspaceTopics"),
  import("../../components/signal-v2/SignalV2TriggersBarriers")
]);
const messages = JSON.parse(await readFile(new URL("../../../messages/en-US.json", import.meta.url), "utf8"));
const unavailable = { state: "not_available", reason: "workspace_has_no_sources" } as const;
const attention = { root_posts: 0, total_interactions: 0, median_interactions: 0, p90_interactions: 0,
  active_root_posts: 0, active_ratio: null, total_views: 0, viewed_root_posts: 0 };
const base = { contract_version: "signal-brand-monitoring-v1", workspace: { id: "workspace", slug: "synthetic", timezone: "UTC" },
  corpus: { id: "workspace", name: null }, coverage: { date_from: null, date_through: null, mentions: 0 },
  filter: { contract_version: "signal-backend-v1", date_range: { start: "2026-09-01", end: "2026-09-24" }, timezone: "UTC", granularity: "day", dimensions: {} },
  comparison: { mode: "none", date_range: null }, comparison_filter: null,
  freshness: { state: "not_available", data: { reason: "workspace_has_no_sources" }, interpretation: { reason: "workspace_has_no_sources" } },
  volume: { ...unavailable, points: [], previous_points: [], current_value: null, previous_value: null, delta: null, delta_ratio: null },
  conversation_structure: { ...unavailable, points: [], summary: { mentions: 0, conversations: 0, root_posts: 0, comments: 0, classified_sentiment: 0 },
    attention, previous_points: [], previous_summary: null },
  sentiment: { ...unavailable, buckets: [], previous_buckets: [] }, emotions: { ...unavailable, buckets: [] },
  platforms: { ...unavailable, buckets: [] }, topics: { ...unavailable, buckets: [] }, narratives: { ...unavailable, buckets: [] },
  attention: { ...attention, ...unavailable, previous: null, previous_total_interactions: null, interactions_delta_ratio: null },
  conversation_drivers: { ...unavailable, items: [] },
  monthly_insights: { contract_version: "signal-monthly-insights-v1", candidate_hash: null, cadence: "rolling_30_days", independent_of_page_filter: true,
    window: null, comparison_window: null, state: "not_available", reason: "workspace_has_no_sources", calculated_through: null,
    context: { state: "not_available", objectives: 0, briefs: 0, audiences: 0, approved_assertions: 0 }, interpretation_state: "not_available", items: [] },
  interpretations: [], highlights: { positive: [], negative: [] }, partial_states: [unavailable]
} as SignalBrandMonitoringV1;

function mentionPayload(workspaceId = "workspace") {
  const record = { subject_id: "00000000-0000-4000-8000-000000000003", occurred_at: "2026-09-01T12:00:00Z",
    text_snippet: "Synthetic evidence from the native read", title: null, url: "https://example.test/mention", platform: "web",
    language: "en", country: null, content_type: "post", conversation_role: "root_post", sentiment: null,
    sentiment_score: null, engagement: {}, interaction_count: 0, thread_key: "synthetic-thread", tags: [],
    entities: [], features: [], attribution: [], tb_classification: null };
  return { contract_version: "signal-backend-v1", metric_key: "mention.volume", filters_hash: "sha256:synthetic",
    total_count: 1, records: [record], page: { limit: 50, offset: 0, next_cursor: null, next_offset: null },
    filter: base.filter, comparison: base.comparison,
    native: { workspace_id: workspaceId, generation_id: null, scope_digest: "sha256:synthetic", is_current: true,
      is_processing: false, available_dates: { date_from: "2026-09-01", date_to: "2026-09-24" },
      filters: { date_from: null, date_to: null, search_query: null, platforms: [] }, sort_direction: "desc",
      metric_denominator: 1, evidence_visible_total: 1, withheld_evidence_count: 0, integrity_withheld_count: 0 } };
}
function response(workspaceId = "workspace") { return Response.json(mentionPayload(workspaceId)); }
async function mount(module: "monitoring" | "mentions" | "topics" = "mentions", studies = false, brandRoute?: string) {
  const element = document.createElement("div"); document.body.appendChild(element);
  const root: Root = createRoot(element);
  const render = async (workspaceId = "workspace") => {
    await act(async () => root.render(createElement(StrictMode, null, createElement(AppRouterContext.Provider, { value: router }, createElement(NextIntlClientProvider,
      { locale: "en-US", messages, timeZone: "UTC" } as React.ComponentProps<typeof NextIntlClientProvider>, createElement(SignalV2BrandMonitoring,
        { key: `${workspaceId}:${module}`, activeModule: module, activeStudy: null, brandName: "Synthetic QA",
          brandRoute, deferredInitialModule: brandRoute && module==="topics" ? undefined : module, canRefreshInsights: false,
          initialData: { ...base, workspace: { ...base.workspace, id: workspaceId } },
          initialMention: null, initialMentions: null, initialSettings: null,
          initialTopicsNarratives: null, initialTriggersBarriers: null, legacyOutputId: null, manageTopicsHref: null,
          strategicStudies: studies ? [{ id: "triggers-barriers", reportKey: "triggers-barriers", title: "Triggers & Barriers",
            href: "/signal/synthetic/reports/triggers-barriers", status: "not_available", legacyOutputId: null,
            currentRelease: null, releases: [] }] : [], userName: "Synthetic operator", workspaceOptions: [], workspaceSubjectId: "brand", viewKey: "all_conversations" }))))));
  };
  await render();
  return { element, render, async close() { await act(async () => root.unmount()); element.remove(); } };
}
async function settle() { await act(async () => { await new Promise(resolve => setTimeout(resolve, 30)); }); }
async function until(ready: () => boolean) {
  const deadline = performance.now() + 30_000;
  while (!ready() && performance.now() < deadline) await settle();
  assert.ok(ready(), document.body.textContent?.slice(-500));
}
async function click(element: Element | null) {
  assert.ok(element);
  await act(async () => { element.dispatchEvent(new browser.MouseEvent("click", { bubbles: true, cancelable: true }) as unknown as Event); });
}
const isEvidenceVisible = () => document.body.textContent?.includes("Synthetic evidence from the native read") ?? false;
function refreshButton() { return [...document.querySelectorAll("button")].find(button => button.textContent === "Refresh") ?? null; }

test("the mounted native shell starts exactly one deferred read in StrictMode and keeps the URL filters", async () => {
  const calls: string[] = [], saved = globalThis.fetch;
  browser.history.replaceState(null, "", "/signal/synthetic/mentions?view=all_conversations&date_from=2026-09-01");
  globalThis.fetch = async input => { calls.push(String(input)); return new Response("{}", { status: 403 }); };
  const app = await mount();
  try {
    await until(() => Boolean(document.querySelector('[role="alert"]'))); await settle(); assert.equal(calls.length, 1);
    assert.equal(new URL(calls[0]!, browser.location.origin).searchParams.get("date_from"), "2026-09-01");
    assert.ok(document.querySelector('[role="alert"]')); assert.ok(refreshButton());
  } finally { await app.close(); globalThis.fetch = saved; }
});

test("a transport rejection retries once, renders the real table, and opens its excerpt without a document reload", async () => {
  const calls: string[] = [], saved = globalThis.fetch;
  browser.history.replaceState(null, "", "/signal/synthetic/mentions?view=all_conversations");
  globalThis.fetch = async input => { calls.push(String(input)); if (calls.length === 1) throw new TypeError("Failed to fetch"); return response(); };
  const app = await mount();
  try {
    await until(isEvidenceVisible); assert.equal(calls.length, 2); assert.equal(calls[0], calls[1]);
    await click(document.querySelector("tbody tr"));
    assert.ok(document.body.textContent?.includes("Mention excerpt"));
    assert.equal(browser.location.search.includes("mention="), true);
  } finally { await app.close(); globalThis.fetch = saved; }
});

test("two transport failures expose an actionable refresh which succeeds on the same mounted document", async () => {
  let calls = 0; const saved = globalThis.fetch;
  browser.history.replaceState(null, "", "/signal/synthetic/mentions?view=all_conversations");
  globalThis.fetch = async () => { if (++calls <= 2) throw new TypeError("network changed"); return response(); };
  const app = await mount();
  try {
    await until(() => Boolean(document.querySelector('[role="alert"]'))); assert.equal(calls, 2);
    assert.equal(document.querySelectorAll("h1").length, 1);
    await click(refreshButton()); await until(isEvidenceVisible); assert.equal(calls, 3);
    assert.equal(document.querySelectorAll("h1").length, 1);
    assert.equal(app.element.isConnected, true);
  } finally { await app.close(); globalThis.fetch = saved; }
});

for (const status of [401, 403, 404, 409, 422]) {
  test(`native navigation does not retry permission, scope or validation status ${status}`, async () => {
    let calls = 0; const saved = globalThis.fetch;
    globalThis.fetch = async () => { calls++; return new Response("{}", { status }); };
    const app = await mount();
    try { await until(() => Boolean(document.querySelector('[role="alert"]'))); await settle(); assert.equal(calls, 1); }
    finally { await app.close(); globalThis.fetch = saved; }
  });
}

for (const status of [502, 503, 504]) {
  test(`native navigation recovers from one proxy status ${status}`, async () => {
    let calls = 0; const saved = globalThis.fetch;
    globalThis.fetch = async () => ++calls === 1 ? new Response("{}", { status }) : response();
    const app = await mount();
    try { await until(isEvidenceVisible); assert.equal(calls, 2); }
    finally { await app.close(); globalThis.fetch = saved; }
  });
}

test("a scope change aborts the old GET and discards its late response without retrying", async () => {
  const calls: Array<{ url: string; signal: AbortSignal | null | undefined }> = [];
  let finishOld: ((value: Response) => void) | undefined;
  const saved = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), signal: init?.signal });
    if (calls.length === 1) return new Promise<Response>(resolve => { finishOld = resolve; });
    return response("other-workspace");
  };
  const app = await mount();
  try {
    await until(() => calls.length === 1); await app.render("other-workspace");
    await until(isEvidenceVisible); assert.equal(calls[0]!.signal?.aborted, true);
    await act(async () => { finishOld!(response()); }); await settle();
    assert.equal(calls.length, 2); assert.ok(calls[1]!.url.includes("other-workspace"));
    assert.equal(document.querySelectorAll("tbody tr").length, 1);
  } finally { await app.close(); globalThis.fetch = saved; }
});

test("the mounted shell waits for network recovery before sending its second GET", async t => {
  const schedule = browser.setTimeout.bind(browser), saved = globalThis.fetch;
  let releaseRetry: (() => void) | undefined, calls = 0;
  t.mock.method(browser, "setTimeout", ((callback: (...args: unknown[]) => void, delay?: number, ...args: unknown[]) => {
    if (delay === 1_500) {
      const timer = schedule(() => undefined, 120_000);
      releaseRetry = () => { browser.clearTimeout(timer); callback(...args); };
      return timer;
    }
    return schedule(callback, delay, ...args);
  }) as typeof browser.setTimeout);
  globalThis.fetch = async () => { if (++calls === 1) throw new TypeError("network changed"); return response(); };
  const app = await mount();
  try {
    await until(() => Boolean(releaseRetry)); await settle(); assert.equal(calls, 1);
    await act(async () => releaseRetry!()); await until(isEvidenceVisible); assert.equal(calls, 2);
  } finally { await app.close(); globalThis.fetch = saved; }
});

test("unmount during the network recovery wait cancels the second GET", async t => {
  const schedule = browser.setTimeout.bind(browser), saved = globalThis.fetch;
  let releaseRetry: (() => void) | undefined, calls = 0;
  t.mock.method(browser, "setTimeout", ((callback: (...args: unknown[]) => void, delay?: number, ...args: unknown[]) => {
    if (delay === 1_500) {
      const timer = schedule(() => undefined, 120_000);
      releaseRetry = () => { browser.clearTimeout(timer); callback(...args); };
      return timer;
    }
    return schedule(callback, delay, ...args);
  }) as typeof browser.setTimeout);
  globalThis.fetch = async () => { calls++; throw new TypeError("network changed"); };
  const app = await mount();
  try {
    await until(() => Boolean(releaseRetry)); await app.close();
    await act(async () => releaseRetry!()); await settle(); assert.equal(calls, 1);
  } finally { globalThis.fetch = saved; }
});

test("an aborted pending read on unmount is not retried", async () => {
  let calls = 0, requestSignal: AbortSignal | null | undefined;
  const saved = globalThis.fetch;
  globalThis.fetch = async (_url, init) => {
    calls++; requestSignal = init?.signal;
    return new Promise<Response>((_resolve, reject) => requestSignal?.addEventListener("abort", () => reject(requestSignal?.reason), { once: true }));
  };
  const app = await mount();
  try {
    await until(() => calls === 1); await app.close();
    assert.equal(requestSignal?.aborted, true); await settle(); assert.equal(calls, 1);
  } finally { globalThis.fetch = saved; }
});


function overviewPayload() {
  return { contract_version: "signal-workspace-topics-serving-v1", source: "workspace_imported", classification_state: "pending",
    workspace_id: "workspace", corpus_id: null, scope: "all_conversations", generation_id: null, source_engine_execution_id: null,
    is_current: true, is_processing: false, selection_revision: 0, filters: { date_from: null, date_to: null },
    available_dates: { date_from: "2026-09-01", date_to: "2026-09-24" }, scope_digest: "sha256:synthetic",
    observed_at: "2026-09-24T00:00:00Z", denominator: 1, evidence_visible_total: 1,
    coverage: { processed: null, assigned_unique: null, abstained: null, noise: null, unresolved: null, withheld: null },
    quality: "not_analyzed", interpretation_coverage: null, terms: [], series: [], limitations: ["classification_required"] };
}

test("Topics to Mentions uses the native API and applies the table on the mounted shell", async () => {
  const calls: string[] = [], saved = globalThis.fetch;
  browser.history.replaceState(null, "", "/signal/synthetic/topics-narratives?view=all_conversations");
  globalThis.fetch = async url => {
    calls.push(String(url));
    return String(url).includes("/mentions?") ? response() : Response.json(overviewPayload());
  };
  const app = await mount("topics");
  try {
    await until(() => !document.querySelector(".signal-v2-module-skeleton"));
    await click(document.querySelector('a[href*="/mentions"]'));
    await until(isEvidenceVisible);
    assert.equal(calls.length, 2); assert.ok(calls[1]!.includes("/mentions?"));
    assert.equal(browser.location.pathname, "/signal/synthetic/mentions");
    // Happy DOM truncates forward history on replaceState. Restore the saved URL
    // and dispatch its native traversal event to exercise the real popstate handler.
    await act(async () => {
      browser.history.replaceState(null, "", "/signal/synthetic/topics-narratives?view=all_conversations");
      browser.dispatchEvent(new browser.PopStateEvent("popstate"));
    });
    await until(() => calls.length === 3 && browser.location.pathname.endsWith("topics-narratives")
      && !isEvidenceVisible() && !document.querySelector(".signal-v2-module-skeleton"));
    await act(async () => {
      browser.history.replaceState(null, "", "/signal/synthetic/mentions?view=all_conversations");
      browser.dispatchEvent(new browser.PopStateEvent("popstate"));
    });
    await until(() => browser.location.pathname.endsWith("/mentions") && isEvidenceVisible());
    assert.equal(calls.length, 4);
  } finally { await app.close(); globalThis.fetch = saved; }
});

for (const target of ["monitoring", "topics"] as const) {
  test(`${target} bootstrap failure preserves the original all-time URL`, async () => {
    const saved = globalThis.fetch;
    const path = `/signal/synthetic${target === "topics" ? "/topics-narratives" : ""}?view=all_conversations`;
    browser.history.replaceState(null, "", path);
    globalThis.fetch = async () => { throw new TypeError("network changed"); };
    const app = await mount(target);
    try {
      await until(() => Boolean(document.querySelector('[role="alert"]')));
      assert.equal(browser.location.pathname + browser.location.search, path);
    } finally { await app.close(); globalThis.fetch = saved; }
  });
}

test("a study opened during bootstrap can replace the cancelled initial read and resolve its skeleton", async () => {
  let firstSignal: AbortSignal | null | undefined;
  const saved = globalThis.fetch;
  browser.history.replaceState(null, "", "/signal/synthetic/topics-narratives?view=all_conversations");
  globalThis.fetch = async (url, init) => {
    if (!String(url).includes("triggers-barriers")) {
      firstSignal = init?.signal;
      return new Promise<Response>((_resolve, reject) => firstSignal?.addEventListener("abort", () => reject(firstSignal?.reason), { once: true }));
    }
    return Response.json({ contract_version: "signal-triggers-barriers-v2", workspace_id: "workspace",
      study: { id: "triggers-barriers", title: "Synthetic strategic report" }, cut: { analysis_id: "synthetic-analysis" },
      filter: base.filter, comparison: base.comparison, coverage: { date_from: "2026-09-01", date_through: "2026-09-24" },
      corpus: base.corpus, metrics: { coded_mentions_total: 0 }, findings: [], finding_time_series: [],
      initial_finding: null, initial_evidence: null });
  };
  const app = await mount("topics", true);
  try {
    await until(() => Boolean(firstSignal));
    await click(document.querySelector('a[href*="/reports/triggers-barriers"]'));
    await until(() => document.body.textContent?.includes("Synthetic strategic report") ?? false);
    assert.equal(firstSignal?.aborted, true);
    assert.equal(browser.location.pathname, "/signal/synthetic/reports/triggers-barriers");
  } finally { await app.close(); globalThis.fetch = saved; }
});

test("a stalled GET times out twice and exposes manual refresh even when fetch rejects AbortError", async t => {
  const expiries: Array<() => void> = [], saved = globalThis.fetch;
  const schedule = browser.setTimeout.bind(browser);
  t.mock.method(browser, "setTimeout", ((callback: (...args: unknown[]) => void, delay?: number, ...args: unknown[]) => {
    if (delay === 60_000) { expiries.push(() => callback(...args)); return schedule(() => undefined, 120_000); }
    return schedule(callback, delay, ...args);
  }) as typeof browser.setTimeout);
  let calls = 0;
  globalThis.fetch = async (_url, init) => {
    calls++;
    return new Promise<Response>((_resolve, reject) => init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")), { once: true }));
  };
  const app = await mount();
  try {
    await until(() => expiries.length === 1);
    await act(async () => expiries.shift()!());
    await until(() => calls === 2 && expiries.length === 1);
    await act(async () => expiries.shift()!());
    await until(() => Boolean(document.querySelector('[role="alert"]')));
    assert.equal(calls, 2); assert.ok(refreshButton());
  } finally { await app.close(); globalThis.fetch = saved; }
});

test("the same attempt deadline also bounds a stalled module chunk", async t => {
  const expiries: Array<() => void> = [], saved = globalThis.fetch;
  const schedule = browser.setTimeout.bind(browser);
  t.mock.method(browser, "setTimeout", ((callback: (...args: unknown[]) => void, delay?: number, ...args: unknown[]) => {
    if (delay === 60_000) { expiries.push(() => callback(...args)); return schedule(() => undefined, 120_000); }
    return schedule(callback, delay, ...args);
  }) as typeof browser.setTimeout);
  let calls = 0;
  globalThis.fetch = async () => { calls++; return response(); };
  const pending = readSignalModule("/synthetic", new AbortController().signal, () => new Promise(() => undefined));
  const rejected = assert.rejects(pending, { name: "TimeoutError" });
  try {
    await until(() => expiries.length === 1); expiries.shift()!();
    await until(() => calls === 2 && expiries.length === 1); expiries.shift()!();
    await rejected; assert.equal(calls, 2);
  } finally { globalThis.fetch = saved; }
});

test("the explicit native entry authorizes before returning a lightweight shell and leaves other scopes on their reader path", async () => {
  const source = await readFile(new URL("../../components/signal-v2/SignalV2WorkspacePage.tsx", import.meta.url), "utf8");
  const start = source.indexOf('if (query.view === "all_conversations" && !activeReportKey');
  const end = source.indexOf('if (activeModule === "mentions" && !activeReportKey)', start);
  assert.ok(start > source.indexOf("await requirePortalUser(returnPath)"));
  assert.ok(start > source.indexOf("await resolveSignalWorkspaceForUser"));
  assert.ok(start > source.indexOf('if (!workspace || workspace.status !== "active") notFound()'));
  const branch = source.slice(start, end);
  assert.match(branch, /activeModule === "monitoring".*activeModule === "mentions".*activeModule === "topics"/u);
  assert.match(branch, /deferredInitialModule=\{initial.mentionsUnavailable \|\| \(app && activeModule === "topics"\) \? undefined : activeModule\}/u);
  assert.doesNotMatch(branch, /loadNativeSignal(?:TopicsPage|Mentions)V1/u);
  assert.match(source.slice(end), /await loadNativeSignalMentionsV1/u);
  assert.match(source.slice(end), /await loadNativeSignalTopicsPageV1/u);
});

test("the Mentions link preserves the cut until Clear, then Back restores the filtered list", async () => {
  const saved = globalThis.fetch, calls: string[] = [];
  const ref = "t" + "a".repeat(32);
  browser.history.replaceState(null, "", `/brands/synthetic/listening/mentions?view=all_conversations&mapTopic=${ref}&start=2026-12-01&country=CA&focus=about&segment=conversation`);
  globalThis.fetch = async input => {
    calls.push(String(input));
    if (!String(input).includes("/listening/map/")) return response();
    const offset = Number(new URL(String(input), browser.location.origin).searchParams.get("offset"));
    return Response.json({ total: 31, name: { en: "Pickup" }, mentions: Array.from({ length: offset ? 1 : 30 }, (_, i) =>
      ({ root_id: "row" + (i + offset), text: "Example " + (i + offset) })) });
  };
  const app = await mount("mentions", false, "synthetic");
  try {
    await until(() => Boolean(app.element.querySelector(".ui-quote")));
    assert.equal(app.element.querySelectorAll(".ui-quote").length, 30);
    assert.match(app.element.textContent!, /Pickup/u);
    await click([...app.element.querySelectorAll("button")].find(item => item.textContent === "Next") ?? null);
    await until(() => app.element.querySelector(".ui-quote")?.textContent?.includes("Example 30") === true);
    for (const url of calls) {
      assert.match(url, /listening\/map\/mentions\?/u);
      const query = new URL(url, browser.location.origin).searchParams;
      assert.deepEqual(["topic", "start", "country", "focus", "segment"].map(k => query.get(k)), [ref, "2026-12-01", "CA", "about", "conversation"]);
    }
    assert.ok(calls.at(-1)?.includes("offset=30"));
    const filtered = browser.location.href;
    await click(app.element.querySelector(".ui-page .ui-button"));
    assert.match(calls.at(-1)!, /workspace\/mentions\?/u);
    assert.ok(!calls.at(-1)?.includes("mapTopic"));
    await until(isEvidenceVisible);
    assert.equal(app.element.querySelector(".ui-quote"), null);
    assert.equal(new URL(browser.location.href).searchParams.has("mapTopic"), false);
    await act(async () => {
      browser.history.replaceState(null, "", filtered);
      browser.dispatchEvent(new browser.PopStateEvent("popstate"));
    });
    await until(() => Boolean(app.element.querySelector(".ui-quote")));
    assert.equal(isEvidenceVisible(), false);
    assert.match(calls.at(-1)!, /listening\/map\/mentions\?/u);
  } finally { await app.close(); globalThis.fetch = saved; }
});

test("the brand Topics shell opens the dashboard without running the native map or its evidence reads", async () => {
  const calls: URL[] = [], saved = globalThis.fetch;
  browser.history.replaceState(null, "", "/brands/synthetic/listening/topics");
  globalThis.fetch = async input => {
    calls.push(new URL(String(input), browser.location.origin));
    return Response.json({}, {status:403});
  };
  const app = await mount("topics", false, "synthetic");
  try {
    await settle();
    assert.deepEqual(calls.map(c => [c.pathname, c.searchParams.get("dashboard")]), [
      ["/api/data-os/signal/workspace/listening/map","1"],
    ]);
  } finally { await app.close(); globalThis.fetch = saved; }
});

// A DOM-only check misses the hidden resolved chunk that ships beside the fallback.
for (const section of ["mentions","topics","study"] as const) test(`${section}` + " streaming the module placeholder and the resolved page emits one H1 in the whole response", async () => {
  const { UiPage } = await import("../../components/ui/primitives/surfaces");
  let resume!: () => void;
  const waiting = new Promise<void>(resolve => { resume = resolve; });
  const Module = React.lazy(async () => {
    await waiting;
    return { default: () => <UiPage title="Mentions"><span>Ready</span></UiPage> };
  });
  const html = await new Promise<string>((resolve, reject) => {
    let body = "";
    const output = new PassThrough();
    output.setEncoding("utf8");
    output.on("data", chunk => { body += chunk; });
    output.on("end", () => resolve(body));
    output.on("error", reject);
    const stream = renderToPipeableStream(
      <NextIntlClientProvider locale="en-US" messages={messages} timeZone="UTC">
        <main><React.Suspense fallback={<ModuleChunkPending section={section}/>}><Module /></React.Suspense></main>
      </NextIntlClientProvider>,
      {
        onShellReady() {
          stream.pipe(output);
          setImmediate(resume);
        },
        onError: reject,
      },
    );
  });
  assert.match(html, /ui-skeleton/);
  assert.ok(html.includes(messages.App.pending[section]));
  assert.equal(html.includes("ui-mention-gallery"), section === "mentions");
  assert.equal(html.includes('data-ui-skeleton="page"'), section === "topics");
  assert.match(html, /Ready/);
  assert.equal(html.match(/<h1\b/g)?.length, 1);
});

test("a late response cannot restore Mentions before Next commits the new route", async () => {
  const saved = globalThis.fetch;
  browser.history.replaceState(null, "", "/brands/demo/listening/mentions?view=all_conversations");
  let release: ((result: Response) => void) | undefined;
  globalThis.fetch = async () => new Promise<Response>(resolve => { release = resolve; });
  const app = await mount("mentions", false, "demo");
  try {
    await until(() => !!release);
    const destination = "/brands/demo/studies?keep=1";
    browser.history.pushState({ destination: true }, "", destination);
    await act(async () => { release!(response()); });
    await settle();
    assert.equal(browser.location.pathname + browser.location.search, destination);
    assert.deepEqual(browser.history.state, { destination: true });
    assert.equal(isEvidenceVisible(), false);
  } finally { await app.close(); globalThis.fetch = saved; }
});

type EmptyReason = "source_missing" | "population_unavailable" | "empty_result";
async function mountEmpty(module: "study" | "monitoring" | "topics", manageTopicsHref: string | null,
  options: { legacy?: boolean; reason?: EmptyReason; canRefreshInsights?: boolean; client?: boolean; admin?: boolean; team?: boolean } = {}) {
  const element = document.createElement("div"); document.body.appendChild(element);
  const root: Root = createRoot(element);
  const page = createElement(SignalV2BrandMonitoring,
    { activeModule: module, activeStudy: null, brandName: "Synthetic QA", brandRoute: options.legacy ? undefined : "demo",
      canRefreshInsights: options.canRefreshInsights ?? false, emptyWorkspace: true,
      emptyWorkspaceReason: options.reason ?? "source_missing", initialData: base, initialMention: null,
      initialMentions: null, initialSettings: null, initialTopicsNarratives: null, initialTriggersBarriers: null, legacyOutputId: null,
      manageTopicsHref, strategicStudies: [], userName: "Synthetic operator", workspaceOptions: [], workspaceSubjectId: "brand",
      viewKey: "all_conversations" });
  // A client reads the page inside the app's shell, which is what tells the page who is reading.
  const shell = options.client || options.team
    ? buildAppNavigation({ role: options.admin ? "client_admin" : options.client ? "client_viewer" : "noisia_admin", brand: { name: "Synthetic QA", slug: "demo" } }) : null;
  if (shell) assert.equal(shell.audience, options.client ? "client" : "team");
  await act(async () => root.render(createElement(AppRouterContext.Provider, { value: router }, createElement(NextIntlClientProvider,
    { locale: "en-US", messages, timeZone: "UTC" } as React.ComponentProps<typeof NextIntlClientProvider>,
    shell ? createElement(PathnameContext.Provider, { value: "/brands/demo/studies" }, createElement(SearchParamsContext.Provider,
      { value: new URLSearchParams() }, createElement(SignalAppShellProvider, { value: { brandSlug: "demo", navigation: shell } } as never, page))) : page))));
  return { element, async close() { await act(async () => root.unmount()); element.remove(); } };
}

test("Studies with nothing to serve lists the brand's studies under Studies and points the team to the one button that starts a study", async () => {
  const saved = globalThis.fetch;
  const reads: string[] = [];
  globalThis.fetch = async input => { reads.push(String(input)); return Response.json({ studies: [] }); };
  browser.history.replaceState(null, "", "/brands/demo/studies");
  // The team's study actions read the address of the page as a browser gives it.
  Object.assign(globalThis, { location: browser.location });
  const app = await mountEmpty("study", "/brands/demo/settings/topics", { team: true });
  try {
    await until(() => app.element.textContent?.includes("Start the first one with \u00abNew study\u00bb.") ?? false);
    const text = app.element.textContent ?? "";
    assert.doesNotMatch(text, /no conversations|Go to sources|No data yet/u);
    // The help on how to read a study belongs to a list that has studies.
    assert.doesNotMatch(text, /Open a study to read/u);
    assert.equal(app.element.querySelector("h1")?.textContent, "Studies");
    // One way in: the button the text names is on the page once, beside the title, and nothing sends the team elsewhere.
    const start = [...app.element.querySelectorAll("button")].filter(button => button.textContent === "New study");
    assert.equal(start.length, 1);
    assert.ok(app.element.querySelector("h1")?.closest("header")?.contains(start[0]!));
    assert.equal([...app.element.querySelectorAll("a")].some(link => link.textContent?.includes("Open briefs")), false);
    assert.match(text, /Drafts/u);
    assert.deepEqual(reads, ["/api/data-os/signal/workspace/studies"]);
  } finally { await app.close(); globalThis.fetch = saved; Reflect.deleteProperty(globalThis, "location"); }
});

test("a client on the empty Studies page reads that there are no studies yet, without the team's next step or its drafts", async () => {
  const saved = globalThis.fetch;
  globalThis.fetch = async () => Response.json({ studies: [] });
  browser.history.replaceState(null, "", "/brands/demo/studies");
  const app = await mountEmpty("study", null, { client: true });
  try {
    await until(() => app.element.textContent?.includes("There are no finished studies for this brand yet.") ?? false);
    assert.equal(app.element.querySelector("h1")?.textContent, "Studies");
    assert.doesNotMatch(app.element.textContent ?? "", /Start the first|New study|Drafts|Runs/u);
  } finally { await app.close(); globalThis.fetch = saved; }
});

test("an empty listening page names what is missing, and only who can act gets the steps, the action and the things to check", async () => {
  browser.history.replaceState(null, "", "/brands/demo/listening");
  const team = await mountEmpty("monitoring", "/brands/demo/settings/topics", { reason: "empty_result" });
  try {
    await settle();
    assert.match(team.element.textContent ?? "", /There are no mentions to show for this period\./u);
    assert.match(team.element.textContent ?? "", /Check that the import finished/u);
    const action = [...team.element.querySelectorAll("a")].find(link => link.textContent?.includes("Review sources"));
    assert.equal(action?.getAttribute("href"), "/brands/demo/sources/searches");
  } finally { await team.close(); }
  const reader = await mountEmpty("monitoring", null, { reason: "empty_result" });
  try {
    await settle();
    const text = reader.element.textContent ?? "";
    assert.match(text, /There is nothing to show for this period yet\./u);
    assert.doesNotMatch(text, /Check|import|Review sources|Upload/u);
    assert.equal(reader.element.querySelector(".signal-v2-empty-workspace__steps"), null);
  } finally { await reader.close(); }
});

test("the action of an empty page is named after where it leads", async () => {
  browser.history.replaceState(null, "", "/brands/demo/listening");
  const topics = await mountEmpty("monitoring", "/brands/demo/settings/topics", { reason: "population_unavailable" });
  try {
    await settle();
    const action = [...topics.element.querySelectorAll("a")].find(link => link.textContent?.includes("Review topics"));
    assert.equal(action?.getAttribute("href"), "/brands/demo/settings/topics");
  } finally { await topics.close(); }
  // Topics are pending, but this reader has no topics page to open: the action leads to the sources and says so.
  const sources = await mountEmpty("monitoring", null, { reason: "population_unavailable", canRefreshInsights: true });
  try {
    await settle();
    assert.equal([...sources.element.querySelectorAll("a")].some(link => link.textContent?.includes("Review topics")), false);
    const action = [...sources.element.querySelectorAll("a")].find(link => link.textContent?.includes("Review sources"));
    assert.equal(action?.getAttribute("href"), "/brands/demo/sources/searches");
  } finally { await sources.close(); }
});

test("only an authorized client administrator can open the map from empty listening", async () => {
  browser.history.replaceState(null, "", "/brands/demo/listening");
  const map = "/brands/demo/listening/topics?map=edit";
  for (const [admin, href] of [[true, map], [true, null], [false, null]] as const) {
    const app = await mountEmpty("monitoring", href,
      { client: true, admin, reason: "population_unavailable", canRefreshInsights: true });
    try {
      await settle();
      const links = [...app.element.querySelectorAll("a")];
      assert.equal(links.find(link => link.textContent?.includes("Review topics"))?.getAttribute("href") ?? null, href);
      assert.equal(links.some(link => link.textContent?.includes("Review sources")), false);
    } finally { await app.close(); }
  }
});

test("strategic links do not rely on the retired decision anchor", async () => {
  const source = await readFile(new URL("../../components/signal-v2/SignalV2BrandMonitoring.tsx", import.meta.url), "utf8");
  assert.equal(source.includes("#tb-decision-field"), false);
});

for (const [reason, label, href] of [
  ["source_missing", "Go to sources", "/brands/demo/sources/searches"],
  ["empty_result", "Review sources", "/brands/demo/sources/searches"],
  ["population_unavailable", "Review topics", "/brands/demo/settings/topics"]
] as const) {
  test("empty team Topics directs the operator according to " + reason, async () => {
    browser.history.replaceState(null, "", "/brands/demo/listening/topics");
    const saved = globalThis.fetch;
    globalThis.fetch = async () => Response.json({ current: { mentions: 0 }, groups: [] });
    try {
      const app = await mountEmpty("topics", "/brands/demo/settings/topics", { team:true, reason, canRefreshInsights:true });
      try {
        await settle();
        const action = [...app.element.querySelectorAll("a")].find(a => a.textContent === label);
        assert.equal(action?.getAttribute("href"), href, app.element.textContent ?? "");
      } finally { await app.close(); }
    } finally { globalThis.fetch = saved; }
  });
}

test("legacy team without sources goes to the brand before configuring topics", async () => {
  browser.history.replaceState(null, "", "/signal/demo");
  const app = await mountEmpty("monitoring", "/go/brand/brand/topics", { legacy:true, reason:"source_missing", canRefreshInsights:true });
  try {
    await settle();
    const action = [...app.element.querySelectorAll("a")].find(a => a.textContent === "Go to sources");
    assert.equal(action?.getAttribute("href"), "/go/brand/brand");
  } finally { await app.close(); }
});

for (const locale of ["es-MX", "en-US"] as const) for (const team of [true, false])
test(locale + " published report GET, accessible labels and hydration for " + (team ? "team" : "client"), async () => {
  const {SignalV2TriggersBarriers}=await import("../../components/signal-v2/SignalV2TriggersBarriers");
  const {renderToString}=await import("react-dom/server");
  const {hydrateRoot}=await import("react-dom/client");
  const {readerMessages}=await import("../../i18n/reader-messages");
  const catalog = JSON.parse(await readFile(new URL(`../../../messages/${locale}.json`,import.meta.url),"utf8"));
  const messages = team ? catalog : readerMessages(catalog, locale);
  const report={
    contract_version:"signal-triggers-barriers-v2",workspace_id:"workspace",study:{id:"triggers-barriers",title:"Example"},
    cut:{analysis_id:"analysis"},filter:base.filter,comparison:base.comparison,coverage:{date_from:"2026-09-01",date_through:"2026-09-24"},
    corpus:{total_mentions:3849},metrics:{coded_mentions_total:1710,tags_total:1735,features_total:1837},
    findings:[{finding_id:"one",finding_name:"Delivery",frequency_mentions:615,layer:"personal",mobility:"estructural",
      polarity:"trigger",confidence:"high",intensity_score:3,composite_score:4,share_of_findings_pct:615/1710*100}],
    finding_time_series:[],initial_finding:null,initial_evidence:null
  };
  const ts=await import("typescript");
  const deps:Record<string,unknown>={
    "@/app/api/data-os/_lib/load":{loadSignalWorkspaceContext:async()=>({workspace:{},session:{appUser:team ? {primaryRole:"analyst",userType:"noisia_internal"} : {primaryRole:"client_viewer",userType:"client"}}})},
    "@/lib/data-os/signal-consumer-signal-reader":await import("./signal-consumer-signal-reader"),
    "@/lib/data-os/legacy-listening-reader":await import("./legacy-listening-reader"),
    "@/lib/data-os/signal-triggers-barriers-serving":{loadSignalTriggersBarriersOverviewV2:async()=>report},
    "@/lib/data-os/signal-workspace-serving":{signalJsonResponse:(_:Request,value:object)=>Response.json(value)}
  };
  const file=new URL("../../app/api/data-os/signal/[workspaceId]/triggers-barriers/route.ts",import.meta.url);
  const route={} as {GET:(request:Request,context:object)=>Promise<Response>};
  const code=ts.transpileModule(await readFile(file,"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}});
  new Function("require","exports",code.outputText)((id:string)=>deps[id],route);
  const response=await route.GET(new Request("https://studio.invalid/triggers-barriers"),{params:Promise.resolve({workspaceId:"workspace"})});
  const json=await response.text();
  const tree=<AppRouterContext.Provider value={router}><NextIntlClientProvider messages={messages} locale={locale} timeZone="UTC">
    <SignalV2TriggersBarriers brandName="Example" workspaceSlug="example" onOpenMentions={()=>{}} data={JSON.parse(json)}/>
  </NextIntlClientProvider></AppRouterContext.Provider>;
  const node=document.createElement("div");
  document.body.appendChild(node);
  const html=renderToString(tree);
  node.innerHTML=html;
  const errors:unknown[]=[];
  let root!:ReturnType<typeof hydrateRoot>;
  try{
    await act(async()=>{root=hydrateRoot(node,tree,{onRecoverableError:e=>errors.push(e)});});
    assert.deepEqual(errors,[]);
    await click([...node.querySelectorAll(".signal-v2-filter-anchor button")].find(button =>
      button.textContent?.includes("Example")) ?? null);
    const scope = node.querySelector(".signal-v2-scope-popover");
    assert.equal(scope?.querySelector("dd")?.textContent, team ? "1,710" : "3,849");
    assert.equal(scope?.querySelector("dt")?.textContent, locale === "es-MX"
      ? (team ? "Menciones clasificadas" : "Menciones recolectadas")
      : (team ? "Classified mentions" : "Collected mentions"));
    if (team) {
      for (const output of [html, node.innerHTML]) {
        assert.match(output, /1,?710/);
        assert.doesNotMatch(output, /3,?849/);
        assert.match(output, locale === "es-MX" ? /menciones clasificadas/ : /classified mentions/);
      }
      return;
    }
    for (const output of [json, html, node.innerHTML]) {
      assert.match(output,/3,?849/);
      assert.match(output,/615/);
      assert.doesNotMatch(output,/1,?710|1,?735|1,?837|coded_mentions_total|share_of_findings_pct/);
    }
  }finally{
    await act(async()=>root.unmount());
    node.remove();
  }
});
