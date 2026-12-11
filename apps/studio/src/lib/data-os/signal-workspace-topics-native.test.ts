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
import { bundleForReaderV1, overviewForReaderV1, readsConsumerSignalV1 } from "./signal-consumer-signal-reader";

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
  for (const [file, cut] of [["route.ts", "overviewForReaderV1(native, readsConsumerSignalV1(scoped.session.appUser))"],
    ["page/route.ts", "bundleForReaderV1(bundle, readsConsumerSignalV1(scoped.session.appUser))"],
    ["[kind]/[termKey]/inspection/route.ts", "readsConsumerSignalV1(scoped.session.appUser)));"],
    ["monitoring/route.ts", "overviewForReaderV1(bundle.overview, readsConsumerSignalV1(scoped.session.appUser))"],
    ["consumers/evidence/route.ts", "if (!readsConsumerSignalV1(loaded.session.appUser)) return topicResponse({ error: \"consumer_evidence_unavailable\" }, 404);"]] as const)
    assert.ok((await readFile(new URL(`${root}/${file}`, import.meta.url), "utf8")).includes(cut), file);
  const page = await readFile(new URL("../../components/signal-v2/SignalV2WorkspacePage.tsx", import.meta.url), "utf8");
  assert.match(page, /const readerBundle = bundleForReaderV1\(bundle, readsConsumerSignalV1\(session\.appUser\)\);\n    const native = readerBundle\?\.overview;/);
  assert.match(page, /initialNativeTopicBundle=\{readerBundle\}/);
  assert.doesNotMatch(page, /initialNativeTopicBundle=\{bundle\}/);
});
