import { exportSpec } from "./conversation-export";
import assert from "node:assert/strict";
import test from "node:test";
import type { SignalWorkspaceMentionsPageV1, SignalWorkspaceImportedMentionsPageV1 } from "@noisia/db";
import { loadNativeSignalMentionsV1, nativeMentionsErrorResponseV1,
  nativeMentionAttributeChoiceV1, nativeMentionsQueryV1, nativeMentionsViewDataV1 } from "./signal-workspace-mentions-native";

const workspace = "10000000-0000-0000-0000-000000000001", actor = "10000000-0000-0000-0000-000000000002";
const mention = "10000000-0000-0000-0000-000000000003", digest = `sha256:${"a".repeat(64)}`;
const scope = { workspace_id: workspace, actor_user_id: actor };
function page(): SignalWorkspaceMentionsPageV1 {
  return { contract_version: "signal-workspace-mentions-v1", workspace_id: workspace, generation_id: "generation",
    source_engine_execution_id: "engine", is_current: true, is_processing: false, scope_digest: digest,
    filters: { date_from: null, date_to: null, search_query: null, platforms: [] },
    sort: { field: "published", direction: "desc" }, available_dates: { date_from: "2026-01-01", date_to: "2026-09-01" },
    available_platforms: ["web", "x"],
    collected_total: 12, metric_denominator: 8, evidence_visible_total: 6, total_count: 6, withheld_evidence_count: 1, integrity_withheld_count: 1,
    items: [{ mention_id: mention, author: " @sample ", occurred_at: null, text_snippet: "A real unassigned conversation", text_truncated: false, title: null,
      url: null, platform: "web", language: "es", country: "MX", content_type: null, engagement: {}, thread_key: mention,
      resolution_state: "abstained", has_unresolved_topics: true }], page_offset: 0, next_cursor: "next" };
}

test("native dates, literal search and repeated platforms preserve their exact meaning", () => {
  assert.deepEqual(nativeMentionsQueryV1(new URLSearchParams("start=2026-01-01&end=2026-09-01&q=50%25_off&platform=web&platform=x&platform=web&direction=asc")), {
    date_from: "2026-01-01", date_to: "2026-09-01", with_attributes: true, category_focus: ["about", "undetermined"], search_query: "50%_off", platforms: ["web", "x"],
    sort_direction: "asc", limit: 50
  });
  assert.deepEqual(nativeMentionsQueryV1(new URLSearchParams()), { with_attributes: true, category_focus: ["about", "undetermined"], platforms: [], sort_direction: "desc", limit: 50 });
  assert.deepEqual(nativeMentionsQueryV1(new URLSearchParams("timezone=America/Mexico_City")),
    { with_attributes: true, category_focus: ["about", "undetermined"], platforms: [], sort_direction: "desc", limit: 50 });
});

test("the list leaves out what is in passing or in another sense by default, and a person can ask for anything else", () => {
  const query = (text: string) => nativeMentionsQueryV1(new URLSearchParams(text));
  // What has no label yet stays in the default, so a brand whose pass has not run still shows every mention.
  assert.deepEqual(query("").category_focus, ["about", "undetermined"]);
  assert.equal(query("focus=all").category_focus, undefined);
  for (const label of ["about", "passing", "other_sense", "undetermined"]) assert.deepEqual(query(`focus=${label}`).category_focus, [label]);
  // A mention opened by its id is shown whatever its label.
  assert.equal(query(`mention=${mention}`).category_focus, undefined);
  assert.deepEqual(query(`mention=${mention}&focus=passing`).category_focus, ["passing"]);
  // The country is one code, read in upper case, or «no country».
  assert.equal(query("").countries, undefined);
  assert.deepEqual(query("country=mx").countries, ["MX"]);
  assert.deepEqual(query("country=none").countries, [""]);
  for (const bad of ["country=", "country=M", "country=MEXICO", "country=M1", "country=MX&country=CL", "focus=", "focus=todo", "focus=about&focus=passing"])
    assert.throws(() => query(bad), { status: 422 }, bad);
  assert.deepEqual(nativeMentionAttributeChoiceV1(new URLSearchParams("")), { country_choice: "", focus_choice: "default" });
  assert.deepEqual(nativeMentionAttributeChoiceV1(new URLSearchParams("country=mx&focus=all")), { country_choice: "MX", focus_choice: "all" });
  assert.deepEqual(nativeMentionAttributeChoiceV1(new URLSearchParams("country=none&focus=passing")), { country_choice: "none", focus_choice: "passing" });
});

test("the view keeps what the person chose and says whether the brand can filter by mention", () => {
  const plain = nativeMentionsViewDataV1(page(), 50);
  assert.equal(plain.native.filters.country_choice, "");
  assert.equal(plain.native.filters.focus_choice, "default");
  assert.equal(plain.native.mention_attributes, null);
  const chosen = nativeMentionsViewDataV1({ ...page(), mention_attributes: { category_focus_asked: false, current: true } }, 50, undefined, null, "UTC",
    { country_choice: "MX", focus_choice: "all" });
  assert.equal(chosen.native.filters.country_choice, "MX");
  assert.equal(chosen.native.filters.focus_choice, "all");
  assert.deepEqual(chosen.native.mention_attributes, { category_focus_asked: false, current: true });
});
test("mention entry preserves the exact conversation segment without broadening old all-content requests", () => {
  for (const segment of ["all", "conversation", "advertising", "hashtags"]) {
    assert.equal(nativeMentionsQueryV1(new URLSearchParams(`conversation_segment=${segment}`)).conversation_segment, segment);
  }
  assert.equal(nativeMentionsQueryV1(new URLSearchParams()).conversation_segment, undefined);
  for (const query of ["conversation_segment=", "conversation_segment=unknown", "conversation_segment=all&conversation_segment=conversation"]) {
    assert.throws(() => nativeMentionsQueryV1(new URLSearchParams(query)), { status: 422 });
  }
});

test("unsupported dimensions, ambiguous aliases, malformed limits and fabricated scopes fail closed", () => {
  for (const query of ["view=brand", "view=all_conversations&view=brand",
    "compare=previous_period", "dimension.topic=one", "dimension.platform=web", "metric_key=topic.volume",
    "sort=engagement", "sort=platform", "offset=1", "start=2026-02-30", "start=0000-01-01", "start=",
    "start=2026-09-01&end=2026-01-01", "start=2026-01-01&date_from=2026-01-02", "q=a&q=b",
    "limit=101", "limit=0", "limit=", "limit=1.2", "limit=1e1", "limit=%20", "platform=",
    "direction=DESC", "scope_digest=other", "cursor=", "mention=private", `cursor=opaque&mention=${mention}`,
    "actor_user_id=other", "generation_id=other", "imported_fallback=true", "q=%00"]) {
    assert.throws(() => nativeMentionsQueryV1(new URLSearchParams(query)), error =>
      Boolean(error && typeof error === "object" && "status" in error && error.status === 422), query);
  }
});

test("paging and focus pass only the server-authorized caller with the exact native scope", async () => {
  let seen: unknown;
  const read = async (args: unknown) => { seen = args; return page(); };
  const result = await loadNativeSignalMentionsV1(scope,
    new URLSearchParams(`mention=${mention}&scope_digest=${digest}&view=all_conversations&limit=25`), { read });
  assert.deepEqual(seen, { ...scope, timezone: "UTC", with_attributes: true, platforms: [], sort_direction: "desc", limit: 25,
    expected_scope_digest: digest, focus_mention_id: mention });
  assert.equal(result?.record?.subject_id, mention);
  assert.equal(result?.native.generation_id, "generation");
  assert.equal(result?.filters_hash, digest);
  assert.equal(result?.filter.timezone, "UTC");
});

test("workspace timezone is server scoped and returned for rendering native mention instants", async () => {
  let seen: unknown;
  const result = await loadNativeSignalMentionsV1({ ...scope, timezone: "America/Mexico_City" },
    new URLSearchParams("timezone=Europe/London"), { read: async args => { seen = args; return page(); } });
  assert.equal((seen as { timezone: string }).timezone, "America/Mexico_City");
  assert.equal(result?.filter.timezone, "America/Mexico_City");
});

test("one authorized page can carry an out-of-page focus without changing list pagination", async () => {
  const focusedId = "10000000-0000-0000-0000-000000000004";
  const source = page();
  source.focused_item = { ...source.items[0]!, mention_id: focusedId, text_snippet: "Focused evidence" };
  const result = nativeMentionsViewDataV1(source, 1, focusedId);
  assert.deepEqual(result.records.map(item => item.subject_id), [mention]);
  assert.equal(result.record?.subject_id, focusedId);
  assert.equal(result.record?.text_snippet, "Focused evidence");
  assert.equal(result.page.next_cursor, "next");
});

test("all-time evidence retains undated and unassigned roots without fabricating legacy attribution", () => {
  const result = nativeMentionsViewDataV1(page(), 50, undefined, undefined, undefined, undefined, true);
  assert.equal(result.native.filters.date_from, null);
  assert.equal(result.records[0]?.occurred_at, "");
  assert.equal(result.records[0]?.author, "@sample");
  assert.equal(result.records[0]?.text_snippet, "A real unassigned conversation");
  assert.deepEqual(result.records[0]?.tags, []);
  assert.deepEqual(result.records[0]?.attribution, []);
  assert.equal(result.records[0]?.tb_classification, null);
  assert.equal(result.records[0]?.sentiment, null);
  assert.equal(result.native.metric_denominator, 8);
  assert.equal(result.native.evidence_visible_total, 6);
  assert.equal(result.total_count, 6);
  assert.equal(result.native.withheld_evidence_count, 1);
  assert.equal(result.native.integrity_withheld_count, 1);
  assert.deepEqual(result.native.available_platforms, ["web", "x"]);
});

test("a valid uppercase focus UUID resolves the same canonical mention", async () => {
  const id = "abcdefab-cdef-abcd-efab-cdefabcdefab";
  const result = await loadNativeSignalMentionsV1(scope, new URLSearchParams(`mention=${id.toUpperCase()}`), {
    read: async args => {
      assert.equal(args.focus_mention_id, id);
      const value = page(); value.items[0]!.mention_id = id;
      return value;
    }
  });
  assert.equal(result?.record?.subject_id, id);
});

test("effective search count and cursor presentation never replace the metric denominator", () => {
  const source = page();
  source.filters.search_query = "conversation"; source.total_count = 2; source.page_offset = 1; source.next_cursor = null;
  const result = nativeMentionsViewDataV1(source, 1, undefined, undefined, undefined, undefined, true);
  assert.equal(result.total_count, 2); assert.equal(result.native.metric_denominator, 8);
  assert.equal(result.page.offset, 1); assert.equal(result.page.next_offset, null);
  assert.equal(result.filter.search_query, "conversation");
});

test("a direct page exposes its cursor for back navigation only after the reader validates it", async () => {
  const result = await loadNativeSignalMentionsV1(scope, new URLSearchParams("cursor=validated-current-page&limit=50"), {
    read: async args => {
      assert.equal(args.cursor, "validated-current-page");
      return { ...page(), page_offset: 50 };
    }
  });
  assert.equal(result?.page.offset, 50);
  assert.equal(result?.native.page_cursor, "validated-current-page");
  assert.equal(nativeMentionsViewDataV1(page(), 50).native.page_cursor, null);
  await assert.rejects(loadNativeSignalMentionsV1(scope, new URLSearchParams("cursor=unverified"), {
    read: async () => { throw Object.assign(new Error("cursor rejected"), { status: 409 }); }
  }), /cursor rejected/);
});

test("original mention links allow web URLs without turning imported content into executable links", () => {
  for (const url of ["javascript:alert(1)", "data:text/html,private", "/relative", "https://user:password@example.test/x"]) {
    const source = page(); source.items[0]!.url = url;
    assert.equal(nativeMentionsViewDataV1(source, 50).records[0]?.url, null);
  }
  const source = page(); source.items[0]!.url = "https://example.test/mention/123";
  assert.equal(nativeMentionsViewDataV1(source, 50).records[0]?.url, source.items[0]!.url);
});

test("a native invalid query is rejected after detection and cannot return an unfiltered page", async () => {
  const calls: unknown[] = [];
  await assert.rejects(loadNativeSignalMentionsV1(scope, new URLSearchParams("dimension.topic=one"), {
    read: async args => { calls.push(args); return page(); }
  }), /mention filters/);
  assert.deepEqual(calls, [{ ...scope, timezone: "UTC", limit: 1 }]);
});

test("native detection preserves the existing non-native branch without exposing a native fallback", async () => {
  assert.equal(await loadNativeSignalMentionsV1(scope, new URLSearchParams("dimension.topic=one"), { read: async () => null }), null);
  assert.equal(await loadNativeSignalMentionsV1(scope, new URLSearchParams("view=brand"), {
    read: async () => { throw new Error("not invoked"); }
  }), null);
});

test("denied, stale, changed scope and inaccessible focus never return retained records", async () => {
  for (const status of [401, 403, 404, 409]) {
    const error = Object.assign(new Error("private detail must not be returned"), { code: "workspace_mentions_scope_changed", status });
    await assert.rejects(loadNativeSignalMentionsV1(scope, new URLSearchParams(), { read: async () => { throw error; } }), error);
    const response = nativeMentionsErrorResponseV1(error);
    assert.equal(response.status, status);
    assert.equal(response.headers.get("Cache-Control"), "private, no-store");
    assert.equal(JSON.stringify(await response.json()).includes("private detail"), false);
  }
  await assert.rejects(loadNativeSignalMentionsV1(scope, new URLSearchParams(), { read: async () => ({ ...page(), workspace_id: "other" }) }), /changed/);
  assert.throws(() => nativeMentionsViewDataV1({ ...page(), items: [] }, 50, mention), /unavailable/);
});

test("unexpected storage errors become an unavailable response without internal messages", async () => {
  const response = nativeMentionsErrorResponseV1(new Error("private SQL and connection string"));
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: "workspace_mentions_unavailable",
    message: "Mentions could not be loaded. Refresh and try again." });
});


test("import-only evidence keeps pending classification and explicit server opt-in through paging", async () => {
  const imported: SignalWorkspaceImportedMentionsPageV1 = { ...page(), source: "workspace_imported",
    classification_state: "pending", generation_id: null, source_engine_execution_id: null,
    focused_item: null, items: page().items.map(item => ({ ...item, resolution_state: null, has_unresolved_topics: null })) };
  const result = await loadNativeSignalMentionsV1({ ...scope, imported_fallback: true }, new URLSearchParams(), {
    read: async args => { assert.equal(args.imported_fallback, true); return imported; }
  });
  assert.equal(result?.native.source, "workspace_imported");
  assert.equal(result?.native.classification_state, "pending");
  assert.equal(result?.native.generation_id, null);
  assert.equal(result?.records[0]?.sentiment, null);
  assert.equal(result?.page.next_cursor, "next");
  const revoked = Object.assign(new Error("Access revoked"), { code: "workspace_mentions_forbidden", status: 403 });
  await assert.rejects(loadNativeSignalMentionsV1({ ...scope, imported_fallback: true }, new URLSearchParams(), {
    read: async () => { throw revoked; }
  }), revoked);
});

test("mentions send visible conversation and the stable key without processing totals by default", async () => {
  const read = async () => ({ ...page(), is_processing: true });
  const result = await loadNativeSignalMentionsV1(scope, new URLSearchParams(), { read });
  assert.ok(result);
  assert.equal(result.total_count, 6);
  assert.equal(result.native.generation_id, "generation");
  assert.equal(JSON.parse(JSON.stringify(result)).native.collected_total,12);
  for (const field of ["metric_denominator", "evidence_visible_total", "withheld_evidence_count",
    "integrity_withheld_count", "is_processing", "source_engine_execution_id"]) {
    assert.equal(field in result.native, false, field);
  }
  const internal = await loadNativeSignalMentionsV1({ ...scope, team: true }, new URLSearchParams(), { read });
  assert.equal(internal?.native.is_processing, true);
  assert.equal(internal?.native.metric_denominator, 8);
});

test("advanced mention filters are literal, bounded, and independent of search", () => {
 const topic="t"+"b".repeat(32);
 const parsed=nativeMentionsQueryV1(new URLSearchParams({author:"  25%_  ",topic,language:"es-MX",q:"z"}));
 assert.equal(parsed.author,"25%_");
 assert.equal(parsed.language,"es-MX");
 assert.equal(parsed.topic,topic);
 assert.equal(parsed.search_query,"z");
 for(const value of ["author=","author="+ "a".repeat(121),"topic=unknown","language=%25","language=en&language=es"]) {
   assert.throws(()=>nativeMentionsQueryV1(new URLSearchParams(value)),{status:422});
 }
});

test("sentiment is a single closed choice on the native list", () => {
  for (const sentiment of ["positive", "negative", "neutral", "unclassified"]) {
    assert.equal(nativeMentionsQueryV1(new URLSearchParams({ sentiment })).sentiment, sentiment);
  }
  for (const invalid of ["sentiment=", "sentiment=constructor", "sentiment=positive&sentiment=negative"]) {
    assert.throws(() => nativeMentionsQueryV1(new URLSearchParams(invalid)), { status: 422 });
  }
});

test("only accept an opaque count version and forward it to the authorized reader", async () => {
  const version = "sha256:"+"a".repeat(64);
  const result = await loadNativeSignalMentionsV1(scope,new URLSearchParams({known_collected:version}),{
    read:async args=>{
      assert.equal(args.known_collected,version);
      return {...page(),collected_total:undefined,collected_version:version};
    }
  });
  assert.equal(result?.native.collected_version,version);
  assert.equal(result?.native.collected_total,undefined);
  await assert.rejects(loadNativeSignalMentionsV1(scope,new URLSearchParams("known_collected=42"),{
    read:async args=>{assert.equal(args.limit,1);assert.equal(args.known_collected,undefined);return page();}
  }),{status:422});
});

test("a download keeps the screen filters and cannot claim a role, a scope or another sort receipt", () => {
  const base = {locale:"es",format:"csv",source:"mentions",selection:"view=all_conversations&platform=Web&country=MX&scope_digest="+digest};
  const parse = (extra:Record<string,unknown>)=>exportSpec({...base,...extra},"UTC",false);
  const spec = parse({});
  assert.ok(spec.source==="mentions");
  assert.deepEqual(spec.filters.platforms,["Web"]);
  assert.deepEqual(spec.filters.countries,["MX"]);
  for(const extra of [{actor_id:actor},{audience:"team"},{workspace_id:workspace},{order:digest},
    {selection:base.selection+"&cursor=late"},{selection:base.selection+"&q=word"},{selection:"view=all_conversations"}])
    assert.throws(()=>parse(extra));
  const query = {source:"topics",selection:"desde=2026-01-01&hasta=2026-01-20&red=Web&pais=MX&paso=1"};
  const topics = parse(query);
  assert.ok(topics.source==="topics");
  assert.deepEqual(topics.filters.networks,["Web"]);
  assert.equal(topics.filters.passing,true);
  assert.throws(()=>parse({...query,selection:query.selection+"&preview=first"}));
});
