import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import React, { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import test from "node:test";
import { AdminMentionOperatorPrimaryPanel, type SignalAdminMentionOperatorV1 } from "../../components/admin/AdminMentionOperatorPanel";
import { signalMentionCountryChoicesV1 } from "../../components/signal-v2/signal-mention-attribute-choice";
import { mentionGroups } from "../../components/ui/UiMention";
import { MentionExcerpt, SignalV2Mentions, nativeMentionQueryParams, signalMentionsTotalNoteV1, type SignalMentionsViewData } from "../../components/signal-v2/SignalV2Mentions";

Object.assign(globalThis, { React });
const record = { subject_id: "00000000-0000-4000-8000-000000000003", occurred_at: "", text_snippet: "Evidence outside selected Topics.",
  title: null, url: "https://example.org/original", platform: "Web", language: null, country: null, content_type: "unknown", conversation_role: "root_post" as const,
  sentiment: null, sentiment_score: null, engagement: {}, interaction_count: 0, thread_key: "thread", tags: [], entities: [], features: [], attribution: [], tb_classification: null };
const data: SignalMentionsViewData = {
  contract_version: "signal-backend-v1", metric_key: "mention.volume", filters_hash: "sha256:scope", total_count: 7, records: [record],
  page: { limit: 50, offset: 0, next_cursor: null, next_offset: null },
  filter: { contract_version: "signal-backend-v1", date_range: { start: "2026-09-01", end: "2026-09-09" }, timezone: "UTC", granularity: "day", dimensions: {} },
  comparison: { mode: "none", date_range: null },
  native: { workspace_id: "workspace", generation_id: "generation", scope_digest: "sha256:scope", is_current: true, is_processing: false,
    available_dates: { date_from: "2026-09-01", date_to: "2026-09-09" }, filters: { date_from: null, date_to: null, search_query: null, platforms: [] },
    sort_direction: "desc", collected_total: 10, metric_denominator: 9, evidence_visible_total: 7, withheld_evidence_count: 2, integrity_withheld_count: 1 }
};
async function render(locale: string, payload = data, drawer = false, teamView = false) {
  const messages = JSON.parse(await readFile(new URL(`../../../messages/${locale}.json`, import.meta.url), "utf8"));
  return renderToStaticMarkup(createElement(NextIntlClientProvider,
    { locale, messages, timeZone: "UTC" } as React.ComponentProps<typeof NextIntlClientProvider>,
    createElement(SignalV2Mentions, { brandName: "Sample brand", coverage: { date_from: "2026-09-01", date_through: "2026-09-09" },
      data: payload, teamView, initialMention: drawer ? record : null, loading: false, onApplyFilter: async () => true, onDataChange: () => undefined,
      onOpenControls: () => undefined, workspaceId: "workspace" })));
}
for (const locale of ["es-MX", "en-US"]) {
  test(`${locale}: only the team sees usage diagnostics even with cached team counts`, async () => {
    const warning = locale === "es-MX" ? /permisos de uso actuales/ : /current usage permissions/;
    assert.match(await render(locale, data, false, true), warning);
    assert.doesNotMatch(await render(locale), warning);
  });
  test(`${locale}: native list uses its whole readable universe and does not invent legacy enrichment`, async () => {
    const html = await render(locale, { ...data, filter: { ...data.filter, timezone: "America/Mexico_City" } });
    assert.doesNotMatch(html, /matching the selected filters|cumplen los filtros elegidos/iu);
    // One total, the collected mentions: never a second figure for the ones whose text can be opened.
    assert.ok(html.includes(locale === "es-MX" ? "10 menciones recolectadas" : "10 mentions collected"));
    assert.ok(!html.includes(locale === "es-MX" ? "con texto disponible" : "with text available"));
    assert.ok(html.includes(locale === "es-MX" ? "resultados parciales" : "partial results"));
    assert.doesNotMatch(html, /Todas las fechas|All dates|Zona horaria de la marca|Brand time zone/);
    assert.match(html, locale==="es-MX"?/Periodo/ : /Date range/);
    assert.doesNotMatch(html, /Fechas en UTC|Dates in UTC|Live evidence|Evidencia viva/);
    assert.match(html, /data-ui-filter-bar/);
    assert.match(html, /Evidence outside selected Topics\./);
    assert.doesNotMatch(html, /signal-v2-mentions-table__(scope|sentiment|engagement|context|role)/);
    assert.doesNotMatch(html, /signal-v2-mentions-export|No attribution|Sin atribución|1970/);
    assert.match(html, />—<\/div>/);
  });
  test(`${locale}: distinguish the default category from a network and text search`, async () => {
    const native = data.native!;
    const filters = {...native.filters, category_focus:["primary"], focus_choice:"default"};
    const category = await render(locale, {...data, native:{...native, filters}});
    assert.match(category, locale==="es-MX" ? /sobre la categoría/ : /about the category/);
    const search = await render(locale, {...data, native:{...native,
      filters:{...filters, platforms:["instagram"], search_query:"delivery"}}});
    assert.match(search, locale==="es-MX" ? /cumplen los filtros elegidos/ : /matching the selected filters/);
  });
  test(`${locale}: native drawer labels a fragment and never claims full or enriched text`, async () => {
    // The sheet is portalled after hydration. Exercise its content independently of the portal.
    const messages = JSON.parse(await readFile(new URL(`../../../messages/${locale}.json`, import.meta.url), "utf8"));
    const html = renderToStaticMarkup(createElement(NextIntlClientProvider,
      {locale,messages,timeZone:"UTC"} as React.ComponentProps<typeof NextIntlClientProvider>,
      createElement(MentionExcerpt,{selected:record})));
    assert.match(html,/Evidence outside selected Topics/);
    assert.match(html, /https:\/\/example.org\/original/);
    assert.doesNotMatch(html, /signal-v2-mention-drawer__(metrics|scope|empty|tb|metadata)|1970/);
  });
  test(`${locale}: undated-only and empty results keep refresh without invented date bounds`, async () => {
    const html = await render(locale, { ...data, records: [], total_count: 0, native: { ...data.native!, available_dates: { date_from: null, date_to: null } } });
    assert.ok(html.includes(locale === "es-MX" ? ">Actualizar</button>" : ">Refresh</button>"));
    assert.doesNotMatch(html, /Evidence outside|Invalid Date|1970/);
  });
}
test("native query preserves all-time, literal search and exact repeated platforms without leaking legacy filters", () => {
  const query = nativeMentionQueryParams({ ...data, filter: { ...data.filter, dimensions: { country: ["MX"] } },
    native: { ...data.native!, filters: { ...data.native!.filters, search_query: "100% _delivery", platforms: ["Web, forums", "Reddit"] } } });
  assert.equal(query.get("view"), "all_conversations"); assert.equal(query.get("q"), "100% _delivery");
  assert.deepEqual(query.getAll("platform"), ["Web, forums", "Reddit"]);
  for (const key of ["start", "end", "offset", "dimension.country", "compare", "scope_digest", "cursor"]) assert.equal(query.has(key), false);
  assert.equal(nativeMentionQueryParams(data, { date_from: "2026-08-01", date_to: "2026-10-01" }).get("start"), "2026-08-01");
});
test("a sentiment filter uses the matching total and survives changing another field", async () => {
  const scoped = { ...data, native: { ...data.native!, filters: { ...data.native!.filters, sentiment: "neutral" as const } } };
  assert.equal(nativeMentionQueryParams(scoped, { author: "example" }).get("sentiment"), "neutral");
  assert.equal(nativeMentionQueryParams(scoped, { sentiment: undefined }).has("sentiment"), false);
  const html=await render("en-US",scoped);
  assert.match(html,/10 mentions collected/);
  assert.match(html,/7 with visible text matching the selected filters/);
});
test("native paging, search and focus queries preserve the server-normalized segment", () => {
  const scoped = { ...data, native: { ...data.native!, filters: { ...data.native!.filters, conversation_segment: "advertising" as const } } };
  assert.equal(nativeMentionQueryParams(scoped).get("conversation_segment"), "advertising");
  assert.equal(nativeMentionQueryParams(scoped, { search_query: "literal", date_from: "2026-09-01" }).get("conversation_segment"), "advertising");
});
test("stale native data cannot render a retained row or an initial drawer even before effects", async () => {
  const html = await render("en-US", { ...data, native: { ...data.native!, is_current: false } }, true);
  assert.doesNotMatch(html, /Evidence outside selected Topics|example.org\/original|signal-v2-mention-drawer__verbatim/);
  assert.match(html, /10 mentions collected/);
});
test("workspace entry and client navigation request list plus focus in one native read", async () => {
  const [entry, navigation] = await Promise.all([
    readFile(new URL("../../components/signal-v2/SignalV2WorkspacePage.tsx", import.meta.url), "utf8"),
    readFile(new URL("../../components/signal-v2/SignalV2BrandMonitoring.tsx", import.meta.url), "utf8")
  ]);
  assert.doesNotMatch(entry, /splitNativeMentionsFocusQuery|focusQuery/u);
  assert.match(entry, /native = await loadNativeSignalMentionsV1\(scope, params\);\s+focused = native\?\.record/u);
  assert.match(navigation, /const requestQuery = new URLSearchParams\(query\);[\s\S]*readSignalModule\(`\$\{endpoint\}\?\$\{requestQuery\}`/u);
  assert.doesNotMatch(navigation, /focusedResponse|focusQuery/u);
});


for (const locale of ["es-MX", "en-US"]) {
  test(`${locale}: imported mention text is usable while classification remains explicitly pending`, async () => {
    const html = await render(locale, { ...data, native: { ...data.native!, source: "workspace_imported",
      classification_state: "pending", generation_id: null } });
    assert.match(html, /Evidence outside selected Topics/);
    assert.ok(html.includes(locale === "es-MX" ? "Conversaciones importadas de tu marca" : "Imported conversations for your brand"));
    assert.doesNotMatch(html, /Conversaciones del análisis de tu marca|Conversations from your brand analysis/);
    // The line says why this total can differ from the other pages, in place of a second figure.
    assert.ok(html.includes(locale === "es-MX" ? "todavía no tienen tópico, así que aún no cuentan en Resumen ni en Tópicos" : "have no topic yet, so they do not count in Overview or Topics"));
    assert.ok(!html.includes(locale === "es-MX" ? "con texto disponible" : "with text available"));
    assert.doesNotMatch(html, /Noise|1970|signal-v2-mentions-table__sentiment/);
  });
}

for (const locale of ["es-MX", "en-US"]) test(`${locale}: country and relevance are offered only to a brand that has a map to read them from`, async () => {
  const es = locale === "es-MX";
  const chosen = { ...data.native!.filters, country_choice: "MX", focus_choice: "passing" };
  // Without anything kept for a map the list has no such control, whatever the address says.
  const without = await render(locale, { ...data, native: { ...data.native!, filters: chosen } });
  assert.doesNotMatch(without, /signal-v2-attribute-filters/);
  const offered = await render(locale, { ...data, native: { ...data.native!, mention_attributes: { category_focus_asked: false, current: true }, filters: chosen } });
  assert.doesNotMatch(without, /aria-label="(?:País|Country) · /);
  assert.match(offered, /aria-label="(?:País|Country) · M[ée]xico"/);
  assert.ok(offered.includes(es?"Sólo lo de paso":"Only in passing"));
  assert.ok(offered.includes(es?"Más filtros":"More filters"));
});

test("the person's choice travels in the address of every page of the list", () => {
  const chosen = { ...data, native: { ...data.native!, filters: { ...data.native!.filters, country_choice: "none", focus_choice: "passing" } } };
  const params = nativeMentionQueryParams(chosen);
  assert.equal(params.get("country"), "none"); assert.equal(params.get("focus"), "passing");
  // The default is the absence of the parameter, and a new choice replaces the old one.
  const plain = nativeMentionQueryParams(data);
  assert.equal(plain.has("country"), false); assert.equal(plain.has("focus"), false);
  const changed = nativeMentionQueryParams(chosen, { country_choice: "", focus_choice: "default" });
  assert.equal(changed.has("country"), false); assert.equal(changed.has("focus"), false);
  assert.equal(nativeMentionQueryParams(data, { country_choice: "CL", focus_choice: "all" }).toString().includes("country=CL&focus=all"), true);
});

test("the country filter lists the countries of the map, then «no country», and never loses the one chosen", () => {
  assert.deepEqual(signalMentionCountryChoicesV1(["MX", "", "ES"], ""), ["MX", "ES", "none"]);
  assert.deepEqual(signalMentionCountryChoicesV1(["MX"], ""), ["MX"]);
  assert.deepEqual(signalMentionCountryChoicesV1([], "CL"), ["CL"]);
  assert.deepEqual(signalMentionCountryChoicesV1(["MX"], "none"), ["MX", "none"]);
  assert.deepEqual(signalMentionCountryChoicesV1(["MX", "CL"], "CL"), ["MX", "CL"]);
});

test("the list says why its total differs from the other pages, and never calls a classified brand pending", async () => {
  const filters = data.native!.filters;
  // A brand served from a map is classified: read for all its content the list also holds advertising and hashtag-only posts.
  assert.equal(signalMentionsTotalNoteV1({ served_from_map: true, filters, classification_state: "pending" }), "allContent");
  assert.equal(signalMentionsTotalNoteV1({ served_from_map: true, filters: { ...filters, conversation_segment: "all" }, classification_state: "pending" }), "allContent");
  // Read for one segment it counts what the other pages count: there is nothing to explain.
  assert.equal(signalMentionsTotalNoteV1({ served_from_map: true, filters: { ...filters, conversation_segment: "conversation" } }), null);
  // Any other brand keeps the line it had.
  assert.equal(signalMentionsTotalNoteV1({ filters, classification_state: "pending" }), "pendingTopics");
  assert.equal(signalMentionsTotalNoteV1({ served_from_map: false, filters }), "unassigned");
  for (const locale of ["es-MX", "en-US"]) {
    const html = await render(locale, { ...data, native: { ...data.native!, source: "workspace_imported", classification_state: "pending", served_from_map: true } as never });
    assert.ok(html.includes(locale === "es-MX" ? "también la publicidad y las publicaciones de sólo hashtags" : "advertising and hashtag-only posts too"));
    assert.ok(!html.includes(locale === "es-MX" ? "todavía no tienen tópico" : "have no topic yet"));
  }
});

test("restored mentions show one neutral length label and no historical exclusion in the operator panel", async () => {
  const operator: SignalAdminMentionOperatorV1 = {
    contract_version: "signal-admin-mention-operator-v1",
    canonical: { requested_mention_id: "one", mention_id: "one", requested_via_alias: false, aliases: [] },
    author: null, inclusion: { status: "included", exclusion_reason: null, quality_score: null,
      quality_flags: { previous_exclusion_reason: "text_under_30_chars", short_text: true, text_under_30_chars: true } },
    provenance: { imports: [], studies: [] }, semantic: { current: [], history: [], review_events: [] },
    operational: { populations: [] }, enrichment: { tags: [], entities: [], features: [] },
    triggers_barriers: { codings: [], evidence_and_releases: [] }, governance: { history: [], latest_review_request: null },
  };
  for (const locale of ["en-US", "es-MX"]) {
    const messages = JSON.parse(await readFile(new URL(`../../../messages/${locale}.json`, import.meta.url), "utf8"));
    const html = renderToStaticMarkup(createElement(NextIntlClientProvider,
      { locale, messages, timeZone:"UTC" } as React.ComponentProps<typeof NextIntlClientProvider>,
      createElement(AdminMentionOperatorPrimaryPanel, { operator, error:null, loading:false })));
    assert.equal(html.split(locale === "es-MX" ? "Texto breve" : "Short text").length, 2);
    assert.doesNotMatch(html, /previous_exclusion_reason|text_under_30_chars|too short|demasiado breve/i);
  }
});
test("Listening navigation and native mention notes use the current product names", async () => {
  for (const locale of ["es-MX","en-US"]) {
    const messages = JSON.parse(await readFile(new URL(`../../../messages/${locale}.json`, import.meta.url), "utf8"));
    const brand = messages.App.nav.brand;
    const texts = [brand.knowledge,brand["knowledge-topics"],brand["knowledge-mentions"],
      ...Object.values(messages.SignalV2.mentions.native)];
    assert.doesNotMatch(texts.join(" "), /what we know|lo que sabemos|monitoreo|monitoring|\bSignal\b/i);
  }
});

test("repeated excerpts keep all source rows and separate short answers and platforms",()=>{
  const row={text_snippet:"This repeated promotion for a long article has the same visible content",platform:"web"};
  const records=[row,{...row,text_snippet:"yes"},{...row,text_snippet:"yes"},{...row,platform:"forum"},{...row}];
  const groups=mentionGroups(records);
  assert.deepEqual(groups.map(group=>group.length),[2,1,1,1]);
  assert.equal(new Set(groups.flat()).size,records.length);
});

test("the interactions metric uses the short table label in both languages", async () => {
  for (const locale of ["en-US","es-MX"]) {
    const {SignalV2} = JSON.parse(await readFile(new URL(`../../../messages/${locale}.json`, import.meta.url), "utf8"));
    assert.equal(SignalV2.cards.attention.totalInteractions, SignalV2.mentions.table.engagement);
  }
});

for (const locale of ["en-US", "es-MX"]) test(locale+" mentions serialize the collected cut without a processing denominator",async()=>{
  const {nativeMentionsViewDataV1}=await import("./signal-workspace-mentions-native");
  const page = {
    ...data.native, items:[], page_offset:0, sort:{direction:"desc"}, next_cursor:null, total_count:3849,
    collected_total:3849, metric_denominator:1710, evidence_visible_total:1653, withheld_evidence_count:1472,
    integrity_withheld_count:1437, is_processing:true
  } as unknown as Parameters<typeof nativeMentionsViewDataV1>[0];
  const payload=nativeMentionsViewDataV1(page,25);
  const json=await Response.json(payload).text();
  const props=JSON.stringify({initialMentions:JSON.parse(json)});
  const html=await render(locale,JSON.parse(props).initialMentions);
  for(const copy of [json,props,html]){
    assert.match(copy,/3,?849/);
    assert.doesNotMatch(copy,/1,?710|1,?653|1,?472|1,?437/);
  }
});
