import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import test from "node:test";
import {readFileSync} from "node:fs";
import ts from "typescript";
import {createHash} from "node:crypto";
import type { SignalWorkspaceTopicsOverviewV1 } from "@noisia/query-engine";
import { workspaceTopicsInterpretationCoverageV1 } from "@noisia/db";
import type { SignalWorkspaceTopicSelectionStatusV1, SignalWorkspaceCapabilitiesV1 } from "@noisia/db";
import { nativeTopicsQueryV1, nativeTopicsViewV1, nativeTopicSelectionViewV1 } from "./signal-workspace-topics-native";
import { bundleForReaderV1, monitoringBundleForReaderV1, monitoringOverviewForReaderV1, overviewForReaderV1, readsConsumerSignalV1 } from "./signal-consumer-signal-reader";

test("native dates are inclusive workspace-local inputs and unsupported filters cannot silently widen a query", () => {
  assert.deepEqual(nativeTopicsQueryV1(new URLSearchParams()), { category_focus: ["about", "undetermined"] });
  assert.deepEqual(nativeTopicsQueryV1(new URLSearchParams("start=2026-09-01&end=2026-09-08&timezone=UTC&compare=none&granularity=day")), { date_from: "2026-09-01", date_to: "2026-09-08", category_focus: ["about", "undetermined"] });
  assert.deepEqual(nativeTopicsQueryV1(new URLSearchParams("start=2026-09-01&end=2026-09-08&timezone=America/Mexico_City")), { date_from: "2026-09-01", date_to: "2026-09-08", category_focus: ["about", "undetermined"] });
  assert.deepEqual(nativeTopicsQueryV1(new URLSearchParams("start=2026-09-01&end=2026-09-08&timezone=Europe/London")),
    { date_from: "2026-09-01", date_to: "2026-09-08", category_focus: ["about", "undetermined"] }, "URL timezones are metadata only; the server workspace zone drives the query");
  for (const query of ["start=2026-09-01&start=2026-09-02", "q=delivery", "imported_fallback=true", "dimension.platform=web", "compare=previous_period", "date_from=2026-02-30", "start=", "start=2026-09-10&end=2026-09-01", "start=2026-09-01&date_from=2026-09-02"])
    assert.throws(() => nativeTopicsQueryV1(new URLSearchParams(query)), error => Boolean(error && typeof error === "object" && "status" in error && error.status === 422));
  assert.equal(nativeTopicsViewV1(new URLSearchParams("view=all_conversations")), true);
  assert.equal(nativeTopicsViewV1(new URLSearchParams("view=all-governed")), false);
  assert.equal(nativeTopicsViewV1(new URLSearchParams("view=brand")), false);
});
test("every reading of a page asks for the same country and relevance, and by default leaves out only what is in passing", () => {
  const query = (text: string) => nativeTopicsQueryV1(new URLSearchParams(text));
  // What has no label yet stays in the default, so a brand whose pass has not run still shows every mention.
  assert.deepEqual(query("conversation_segment=conversation"), { conversation_segment: "conversation", category_focus: ["about", "undetermined"] });
  assert.equal(query("focus=all").category_focus, undefined);
  for (const label of ["about", "passing", "other_sense", "undetermined"]) assert.deepEqual(query(`focus=${label}`).category_focus, [label]);
  assert.equal(query("").countries, undefined);
  assert.deepEqual(query("country=mx").countries, ["MX"]);
  assert.deepEqual(query("country=none&focus=all"), { countries: [""] });
  // The detail and the evidence of a topic carry the scope of the page they belong to: the filters are read the same way.
  assert.deepEqual(query(`scope_digest=sha256:${"a".repeat(64)}&limit=25&country=CL&focus=passing`), { countries: ["CL"], category_focus: ["passing"] });
  for (const bad of ["country=", "country=M", "country=MEXICO", "country=M1", "country=MX&country=CL", "focus=", "focus=todo", "focus=about&focus=passing"])
    assert.throws(() => query(bad), error => Boolean(error && typeof error === "object" && "status" in error && error.status === 422), bad);
});
const hash = `sha256:${"b".repeat(64)}`, scope = { workspace_id: "workspace", actor_user_id: "actor" };
const selection = { selected: true, definition_digest: hash, definition_revision: 1, generation_id: "old-generation",
  source_engine_execution_id: "engine", mapping_digest: hash, selected_by_user_id: "actor", selected_at: "2026-09-08T00:00:00.000000Z" };
const state: SignalWorkspaceTopicSelectionStatusV1 = { contract_version: "signal-workspace-topic-selection-v1", workspace_id: "workspace",
  observed_at: "2026-09-08T00:00:00.000001Z", revision: 2, items: { delivery: selection }, request_receipt: null };
const overview = { workspace_id: "workspace", is_current: true, is_processing: false, selection_revision: 2, generation_id: "new-generation",
  terms: [{ term_key: "delivery", definition_digest: hash, definition_revision: 1, mention_count: 8 }] } as SignalWorkspaceTopicsOverviewV1;
const caps: SignalWorkspaceCapabilitiesV1 = { can_view: true, can_edit_topics: true, can_import_mentions: true,
  can_execute_topics: true, can_adopt_topics: true, can_select_signal: true, can_request_processing: false };
test("selection survives a newer compatible generation without becoming a paid action or model approval", () => {
  const result = nativeTopicSelectionViewV1(scope, "delivery", undefined, state, overview, caps);
  assert.equal(result.selected, true); assert.equal(result.is_current, true); assert.equal(result.generation_id, "new-generation"); assert.equal(result.mention_count, 8);
  assert.equal(nativeTopicSelectionViewV1(scope, "delivery", undefined, state, overview, { ...caps, can_execute_topics: false, can_adopt_topics: false }).can_select, true);
  assert.equal(nativeTopicSelectionViewV1(scope, "delivery", undefined, state, overview, { ...caps, can_select_signal: false }).can_select, false);
});
test("editorial revision stays current while changed meaning or stale generation does not", () => {
  const renamed = { ...overview, terms: [{ ...overview.terms[0]!, definition_revision: 2 }] };
  assert.equal(nativeTopicSelectionViewV1(scope, "delivery", undefined, state, renamed, caps).is_current, true);
  const changed = { ...overview, terms: [{ ...overview.terms[0]!, definition_revision: 2,
    definition_digest: `sha256:${"c".repeat(64)}` }] };
  const result = nativeTopicSelectionViewV1(scope, "delivery", undefined, state, changed, caps);
  assert.equal(result.selected, true); assert.equal(result.is_current, false);
  assert.equal(nativeTopicSelectionViewV1(scope, "delivery", undefined, state, null, caps).is_current, false);
});
test("torn CAS read, cross-tenant data and unrelated receipts do not confirm the wrong selection", () => {
  assert.throws(() => nativeTopicSelectionViewV1(scope, "delivery", undefined, state, { ...overview, selection_revision: 3 }, caps));
  assert.throws(() => nativeTopicSelectionViewV1(scope, "delivery", undefined, { ...state, workspace_id: "other" }, overview, caps));
  const result = nativeTopicSelectionViewV1(scope, "delivery", "request-key", { ...state, request_receipt: { operation_id: "operation", term_key: "other", revision: 2, selection } }, overview, caps);
  assert.equal(result.request_receipt, null);
});

test("editorial coverage is an exact projection snapshot; absent coverage is not invented completion", () => {
  const input = { interpreted_unit_count: 32, expected_unit_count: 357, complete: false,
    unit_digest: hash, expected_unit_digest: hash };
  assert.deepEqual(workspaceTopicsInterpretationCoverageV1(input), { interpreted_unit_count: 32, expected_unit_count: 357, complete: false });
  assert.equal(workspaceTopicsInterpretationCoverageV1(null), null);
  assert.equal(workspaceTopicsInterpretationCoverageV1(undefined), null);
  assert.deepEqual(workspaceTopicsInterpretationCoverageV1({ interpreted_unit_count: 0, expected_unit_count: 0, complete: true }),
    { interpreted_unit_count: 0, expected_unit_count: 0, complete: true });
  for (const patch of [{ interpreted_unit_count: -1 }, { interpreted_unit_count: 358 }, { interpreted_unit_count: "32" },
    { interpreted_unit_count: 1.2 }, { expected_unit_count: undefined }, { complete: true }, { complete: "false" }])
    assert.throws(() => workspaceTopicsInterpretationCoverageV1({ ...input, ...patch }), /coverage_invalid/);
});


test("Studio page options explicitly defer only mass inspection while default callers retain a full bundle",async()=>{
  const calls:Array<Record<string,unknown>>=[];
  const dependencies:Record<string,unknown>={
    "node:crypto":{createHash},"@/lib/db":{pool:{fixture:true}},
    "@noisia/db":{loadSignalWorkspaceTopicsPageV1:async(args:Record<string,unknown>)=>{calls.push(args);return {overview:{workspace_id:"workspace"}};}}
  };
  const source=readFileSync(new URL("./signal-workspace-topics-native.ts",import.meta.url),"utf8"),exports:Record<string,unknown>={};
  new Function("require","exports",ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(
    (name:string)=>{assert.ok(name in dependencies,name);return dependencies[name];},exports);
  const read=exports.loadNativeSignalTopicsPageV1 as (actorScope:typeof scope,params?:URLSearchParams,options?:{defer_mass_inspection?:boolean})=>Promise<unknown>;
  await read(scope);assert.equal(calls.at(-1)!.defer_mass_inspection,false);
  await read(scope,new URLSearchParams(),{defer_mass_inspection:true});assert.equal(calls.at(-1)!.defer_mass_inspection,true);
  await read(scope,new URLSearchParams("initial_inspection=deferred&conversation_segment=conversation"));
  assert.equal(calls.at(-1)!.defer_mass_inspection,true);assert.equal(calls.at(-1)!.conversation_segment,"conversation");
  assert.equal(calls.at(-1)!.workspace_id,"workspace");assert.equal(calls.at(-1)!.actor_user_id,"actor");
  for(const value of ["initial_inspection=unknown","initial_inspection=","initial_inspection=deferred&initial_inspection=complete"])
    await assert.rejects(read(scope,new URLSearchParams(value)),(error:unknown)=>(error as {status:number}).status===422);
});

test("the consumers' signal leaves the server only for the team", async () => {
  // Team means an internal Noisia role held by an internal account; anyone else, or a mismatch, is not the team.
  assert.equal(readsConsumerSignalV1({ primaryRole: "noisia_admin", userType: "noisia_internal" }), true);
  assert.equal(readsConsumerSignalV1({ primaryRole: "client_admin", userType: "client" }), false);
  assert.equal(readsConsumerSignalV1({ primaryRole: "noisia_admin", userType: "client" }), false);
  assert.equal(readsConsumerSignalV1({ primaryRole: "unknown", userType: "noisia_internal" }), false);
  const request = new Request("https://example.test", { headers: { cookie: "other=1; noisia-listening-preview-one=1" } });
  const team = { primaryRole: "noisia_admin", userType: "noisia_internal" };
  assert.equal(readsConsumerSignalV1(team, request, "one"), false);
  assert.equal(readsConsumerSignalV1(team, request, "two"), true);
  assert.equal(readsConsumerSignalV1({ primaryRole: "client_viewer", userType: "client" }, request, "two"), false);
  const overview = { denominator: 3, population_segments: { all: 3 }, consumer_indicators: { trigger: 1, barrier: 2 } };
  assert.equal(overviewForReaderV1(overview, true), overview, "the team reads it as it came");
  assert.deepEqual(overviewForReaderV1(overview, false), { denominator: 3, population_segments: { all: 3 } });
  assert.equal(overviewForReaderV1(null, false), null);
  const plain = { denominator: 3 };
  assert.equal(overviewForReaderV1(plain, false), plain, "an overview without the box is not rebuilt");
  const bundle = { contract_version: "bundle", overview, detail: null, evidence: null };
  assert.deepEqual(bundleForReaderV1(bundle, false), { contract_version: "bundle", overview: { denominator: 3, population_segments: { all: 3 } }, detail: null, evidence: null });
  assert.equal(bundleForReaderV1(bundle, true).overview, overview);
  assert.equal(bundleForReaderV1(null, false), null);
  // Every way a page's overview reaches a browser goes through the reader's cut, and the examples of consumers are the team's.
  const root = "../../app/api/data-os/signal/[workspaceId]/topics-narratives";
  for (const [file, cut] of [["route.ts", "overviewForReaderV1(native, readsConsumerSignalV1(scoped.session.appUser, request, workspaceId))"],
    ["page/route.ts", "bundleForReaderV1(bundle, readsConsumerSignalV1(scoped.session.appUser, request, workspaceId))"],
    ["[kind]/[termKey]/inspection/route.ts", "readsConsumerSignalV1(scoped.session.appUser, request, workspaceId)));"],
    ["monitoring/route.ts", "monitoringOverviewForReaderV1(bundle.overview, readsConsumerSignalV1(scoped.session.appUser, request, workspaceId))"],
    ["consumers/evidence/route.ts", "if (!readsConsumerSignalV1(loaded.session.appUser, request, workspaceId)) return topicResponse({ error: \"consumer_evidence_unavailable\" }, 404);"]] as const)
    assert.ok((await readFile(new URL(`${root}/${file}`, import.meta.url), "utf8")).includes(cut), file);
  const page = await readFile(new URL("../../components/signal-v2/SignalV2WorkspacePage.tsx", import.meta.url), "utf8");
  assert.match(page, /const readerBundle = \(activeModule === "monitoring" && !activeReportKey \? monitoringBundleForReaderV1 : bundleForReaderV1\)\(bundle, !preview && readsConsumerSignalV1\(session\.appUser\)\);\n    const native = readerBundle\?\.overview;/);
  assert.match(page, /initialNativeTopicBundle=\{readerBundle\}/);
  assert.doesNotMatch(page, /initialNativeTopicBundle=\{bundle\}/);
});

test("the Monitoring page's answer reaches a client with the collected conversation and no count of what was processed", () => {
  const answer = { contract_version: "signal-workspace-topics-serving-v1", denominator: 82_013, available_dates: { date_from: "2026-08-31", date_to: "2026-11-29" },
    population_segments: { all: 89_509, conversation: 82_013, advertising: 6_200, hashtags: 1_296 },
    consumer_indicators: { eligible: 52_703, processed: 16_803, trigger: 27, barrier: 3_632, none: 8_595, intermediate: 4_549, unresolved: 0 },
    coverage: { processed: 81_990, assigned_unique: 44_120, abstained: 0, noise: null, unresolved: 37_870, withheld: 12 },
    membership_population: { relevant: 60_000, unrelated: 1_000, spam: 13, unknown: 21_000, without_concept: 37_870 },
    interpretation_coverage: { interpreted_unit_count: 10, expected_unit_count: 12, complete: false },
    terms: [{ term_key: "water", label: "Water", mention_count: 5_000, share_of_corpus: 0.06 }],
    series: [{ date: "2026-11-28", mention_count: 900, assigned_unique: 480 }, { date: "2026-11-29", mention_count: 700, assigned_unique: 350 }],
    monitoring: { denominator: 82_013, sentiment: { positive: 816, neutral: 75_334, negative: 13_282, unclassified: 77 }, series: [{ date: "2026-11-29", mentions: 700 }] },
    limitations: ["current_rights_withhold_mentions"] };
  // A client: the role of a client held by a client's account. Anyone who is not the team reads the same.
  const client = readsConsumerSignalV1({ primaryRole: "client_viewer", userType: "client" });
  assert.equal(client, false);
  const read = monitoringOverviewForReaderV1(answer, client);
  // Nothing of what was processed travels: not the consumers' box, not how many were classified or put in a topic, not the groups of the map.
  assert.equal("consumer_indicators" in read, false);
  assert.equal("membership_population" in read, false);
  assert.deepEqual(read.coverage, { processed: null, assigned_unique: null, abstained: null, noise: null, unresolved: null, withheld: null });
  assert.equal(read.interpretation_coverage, null);
  assert.deepEqual(read.series, [{ date: "2026-11-28", mention_count: 900, assigned_unique: null }, { date: "2026-11-29", mention_count: 700, assigned_unique: null }]);
  const travelled = JSON.stringify(read);
  for (const figure of [16_803, 81_990, 44_120, 37_870, 60_000, 21_000, 480, 350, 3_632, 8_595]) assert.equal(travelled.includes(String(figure)), false, `${figure} stays on the server`);
  // The collected conversation stays whole: how many mentions, of which days and segments, the page's own aggregates and the names of the topics.
  assert.equal(read.denominator, 82_013);
  assert.deepEqual(read.population_segments, answer.population_segments);
  assert.deepEqual(read.available_dates, answer.available_dates);
  assert.deepEqual(read.monitoring, {
    ...answer.monitoring,
    sentiment: { positive: 816, neutral: 75_334, negative: 13_282 },
    availability: { roles: false, threads: false, sentiment: false, emotions: false, interactions: false, views: false }
  });
  assert.equal("unclassified" in read.monitoring.sentiment, false);
  assert.equal(read.terms, answer.terms);
  assert.deepEqual(read.limitations, answer.limitations);
  // The answer keeps its shape, so a screen that reads it finds every key it knows. What the counts told a screen about
  // the kind of map travels in words: this one has memberships and was not consolidated by an editor.
  assert.deepEqual(Object.keys(read).sort(), [...Object.keys(answer).filter(key => key !== "consumer_indicators" && key !== "membership_population"), "reader_cut"].sort());
  assert.deepEqual((read as { reader_cut?: unknown }).reader_cut, { membership: true, consolidated: false });
  const edited = monitoringOverviewForReaderV1({ ...answer, membership_population: undefined, coverage: { ...answer.coverage, noise: 40 } }, client);
  assert.deepEqual((edited as { reader_cut?: unknown }).reader_cut, { membership: false, consolidated: true });
  assert.equal(JSON.stringify(edited).includes("40,") || JSON.stringify(edited.coverage).includes("40"), false);
  // The team reads it as it came, and so does the same person's bundle.
  assert.equal(monitoringOverviewForReaderV1(answer, readsConsumerSignalV1({ primaryRole: "noisia_admin", userType: "noisia_internal" })), answer);
  assert.equal(monitoringOverviewForReaderV1(null, false), null);
  const bundle = { contract_version: "bundle", overview: answer, detail: null, evidence: null };
  assert.equal(monitoringBundleForReaderV1(bundle, true).overview, answer);
  assert.deepEqual(monitoringBundleForReaderV1(bundle, false).overview, read);
  assert.equal(monitoringBundleForReaderV1(null, false), null);
  // Every page's answer leaves the same way: the Topics page, its bundle and the inspection of a topic go through this cut too.
  assert.deepEqual(overviewForReaderV1(answer, client), read);
  assert.deepEqual(bundleForReaderV1(bundle, client).overview, read);
  assert.equal(overviewForReaderV1(answer, true), answer);
  // An answer for a brand that is not served from a map has fewer keys: the cut does not invent any.
  assert.deepEqual(monitoringOverviewForReaderV1({ denominator: 3 }, false), { denominator: 3 });
});

test("a kept Monitoring view leaves for a client the same way a computed one does: with no count of what was processed", async () => {
  // What the server keeps is the whole answer of the page, as the team reads it, and it comes back out of the database as
  // plain JSON with the reader's own scope digest put back. The reader's cut is applied in the route to whatever the
  // loader returned, kept or computed.
  const computed = { contract_version: "signal-workspace-topics-serving-v1", workspace_id: "workspace", scope_digest: "sha256:reader", observed_at: "2026-12-12T02:00:00.000000Z",
    denominator: 82_013, available_dates: { date_from: "2026-08-31", date_to: "2026-11-29" }, filters: { date_from: null, date_to: null, timezone: "America/Mexico_City",
      conversation_segment: "conversation", category_focus: ["about", "undetermined"] },
    population_segments: { all: 89_509, conversation: 82_013, advertising: 6_200, hashtags: 1_296 },
    consumer_indicators: { eligible: 52_703, category_matched: 16_803, processed: 16_803, trigger: 27, barrier: 3_632, none: 8_595, intermediate: 4_549, unresolved: 0 },
    coverage: { processed: 81_990, assigned_unique: 44_120, abstained: 0, noise: null, unresolved: 37_870, withheld: 12 },
    membership_population: { relevant: 60_000, unrelated: 1_000, spam: 13, unknown: 21_000, without_concept: 37_870 },
    interpretation_coverage: null, terms: [{ term_key: "water", label: "Water", mention_count: 5_000, share_of_corpus: 0.06 }],
    series: [{ date: "2026-11-29", mention_count: 700, assigned_unique: 350 }],
    monitoring: { scope_digest: "sha256:reader", denominator: 82_013, sentiment: { positive: 816, neutral: 75_334, negative: 13_282, unclassified: 77 } }, limitations: [] };
  const kept = JSON.parse(JSON.stringify(computed)) as typeof computed;
  const client = readsConsumerSignalV1({ primaryRole: "client_viewer", userType: "client" });
  const read = monitoringOverviewForReaderV1(kept, client);
  assert.equal("consumer_indicators" in read, false);
  assert.equal("membership_population" in read, false);
  assert.deepEqual(read.coverage, { processed: null, assigned_unique: null, abstained: null, noise: null, unresolved: null, withheld: null });
  assert.deepEqual(read.series, [{ date: "2026-11-29", mention_count: 700, assigned_unique: null }]);
  const travelled = JSON.stringify(read);
  for (const figure of [16_803, 81_990, 44_120, 37_870, 60_000, 21_000, 350, 3_632, 8_595, 52_703]) assert.equal(travelled.includes(String(figure)), false, `${figure} stays on the server`);
  // A kept answer and a computed one are the same to the cut, and what is collected is whole in both.
  assert.deepEqual(read, monitoringOverviewForReaderV1(computed, client));
  assert.equal(read.denominator, 82_013);
  assert.deepEqual(read.monitoring, {
    ...computed.monitoring,
    sentiment: { positive: 816, neutral: 75_334, negative: 13_282 },
    availability: { roles: false, threads: false, sentiment: false, emotions: false, interactions: false, views: false }
  });
  assert.equal("unclassified" in read.monitoring.sentiment, false);
  // The team reads the kept answer as it was kept.
  assert.equal(monitoringOverviewForReaderV1(kept, true), kept);
  // The route cuts what the loader gave it, and the loader is the one place that reads a kept row: there is no other way out.
  const route = await readFile(new URL("../../app/api/data-os/signal/[workspaceId]/topics-narratives/monitoring/route.ts", import.meta.url), "utf8");
  assert.match(route, /const bundle = await loadNativeSignalTopicsPageV1\([\s\S]*?\{ surface: "monitoring" \}\);\s+return bundle \? signalReaderResponse\(request, scoped, "GET topics-narratives\/monitoring", monitoringOverviewForReaderV1\(bundle\.overview, readsConsumerSignalV1\(scoped\.session\.appUser, request, workspaceId\)\)\)/u);
  const serving = await readFile(new URL("../../../../../infrastructure/db/signal-workspace-topics-serving.ts", import.meta.url), "utf8");
  assert.equal((serving.match(/FROM signal_workspace_monitoring_aggregates/gu) ?? []).length >= 1, true);
  assert.equal((serving.match(/SELECT payload\b/gu) ?? []).length, 1, "a kept row is read in one place");
  assert.match(serving, /SELECT payload,state_key,[^`]*?FROM signal_workspace_monitoring_aggregates\s+WHERE map_id=\$1::uuid/u);
  // Served while it is computed again, a kept view carries one thing more, which is no count of what was processed.
  const meanwhile = monitoringOverviewForReaderV1({ ...kept, kept_view: { updating: true, computed_at: "2026-12-12T06:42:00.000Z" } }, client);
  assert.deepEqual((meanwhile as { kept_view?: unknown }).kept_view, { updating: true, computed_at: "2026-12-12T06:42:00.000Z" });
  assert.equal("consumer_indicators" in meanwhile, false);
});

test("monitoring dimensions are bounded and are never ignored by unsupported readers",()=>{
  const valid=new URLSearchParams("network=community&network=news&language=pt&author=demo");
  assert.deepEqual(nativeTopicsQueryV1(valid,true).audience,{networks:["community","news"],language:"pt",author:"demo"});
  assert.throws(()=>nativeTopicsQueryV1(valid));
  for(const args of ["author=a&author=b","language=bad%00","network=","author="+"x".repeat(121),"network=n&".repeat(21)])
    assert.throws(()=>nativeTopicsQueryV1(new URLSearchParams(args),true));
});

test("questions follow the applied civil period, networks, author, language and relevance", async () => {
  const { listeningCut } = await import("../../components/signal-v2/signal-mention-attribute-choice");
  const cut = listeningCut(19, { start:"2026-11-01", end:"2026-11-30" }, {
    countries:["US"], category_focus:["about"], conversation_segment:"conversation",
    audience:{networks:["Forum","News"],language:"es",author:"A & B"}
  });
  assert.deepEqual(nativeTopicsQueryV1(new URLSearchParams(cut.query),true), {
    countries:["US"], category_focus:["about"], conversation_segment:"conversation",
    date_from:"2026-11-01",date_to:"2026-11-30",
    audience:{networks:["Forum","News"],language:"es",author:"A & B"}
  });
});
