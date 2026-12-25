import * as clientReader from "./client-reader";
import * as signalReader from "./signal-reader-payload";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import * as nav from "../navigation/app-navigation";
import * as preview from "../navigation/listening-preview";
import * as jsx from "react/jsx-runtime";
import * as monitoringReader from "./signal-consumer-signal-reader";
// These routes are tested here for authority and scope. The reader's cut of the consumers' signal has its own test;
// here the reader is the team, so an answer passes through as it was read.
const readerAsTeam = { readsConsumerSignalV1: () => true, overviewForReaderV1: (overview: unknown) => overview, bundleForReaderV1: (bundle: unknown) => bundle,
  monitoringOverviewForReaderV1: (overview: unknown) => overview, monitoringBundleForReaderV1: (bundle: unknown) => bundle };
import ts from "typescript";
function fixture(denied = 0, failure = false) {
  const calls: string[] = [];
  const dependencies: Record<string, unknown> = {
    "@/lib/data-os/signal-reader-payload": signalReader,
    "@/lib/data-os/signal-consumer-signal-reader": readerAsTeam,
    "../../../../topics/_lib": {
      loadSignalWorkspaceContextForTopics: async (id: string) => {
        assert.equal(id, "workspace"); calls.push("access");
        return denied ? { response: Response.json({ error: "denied" }, { status: denied }) }
          : { session: { appUser: { id: "authenticated-actor" } }, workspace: { timezone: "America/Mexico_City" } };
      },
      topicResponse: (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } }),
      topicError: (_error: unknown, code: string) => Response.json({ error: code }, { status: 503 }),
    },
    "@/lib/data-os/signal-workspace-topics-native": {
      loadNativeSignalTopicReadBundleV1: async (scope: unknown, term: string, params: URLSearchParams, kind: string) => {
        calls.push("bundle"); assert.deepEqual(scope, { workspace_id: "workspace", actor_user_id: "authenticated-actor", timezone: "America/Mexico_City" });
        assert.equal(term, "service"); assert.equal(kind, "topic"); assert.equal(params.get("scope_digest"), "sha256:current");
        assert.equal(params.get("cursor"), "root-keyset");
        if (failure) throw Error("private database detail");
        return { contract_version: "signal-workspace-topic-read-bundle-v1" };
      },
    },
  };
  const source = readFileSync(new URL("../../app/api/data-os/signal/[workspaceId]/topics-narratives/[kind]/[termKey]/inspection/route.ts", import.meta.url), "utf8");
  const exports: Record<string, unknown> = {};
  new Function("require", "exports", ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText)(
    (name: string) => { assert.ok(name in dependencies); return dependencies[name]; }, exports);
  const get = exports.GET as (request: Request, context: { params: Promise<{ workspaceId: string; kind: string; termKey: string }> }) => Promise<Response>;
  return { calls, read: (kind = "topic", view = "all_conversations") => get(new Request(`https://noisia.invalid/inspection?view=${view}&scope_digest=sha256:current&cursor=root-keyset`),
    { params: Promise.resolve({ workspaceId: "workspace", kind, termKey: "service" }) }) };
}
test("inspection preserves workspace authority before the one combined read and private no-store", async () => {
  const f = fixture(), response = await f.read(); assert.equal(response.status, 200);
  assert.equal(response.headers.get("Cache-Control"), "private, no-store"); assert.deepEqual(f.calls, ["access", "bundle"]);
});
test("inspection fails closed for revoked access, unsupported kind/view and sanitized read failures", async () => {
  for (const code of [401, 403, 404]) { const f = fixture(code); assert.equal((await f.read()).status, code); assert.deepEqual(f.calls, ["access"]); }
  for (const [kind, view] of [["noise", "all_conversations"], ["topic", "brand"]]) {
    const f = fixture(); assert.equal((await f.read(kind, view)).status, 404); assert.deepEqual(f.calls, []);
  }
  const f = fixture(0, true), response = await f.read(); assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: "workspace_topic_inspection_unavailable" });
});

test("page bundle route scopes the first detail and evidence before exposing a fresh snapshot", async () => {
  const source = readFileSync(new URL("../../app/api/data-os/signal/[workspaceId]/topics-narratives/page/route.ts", import.meta.url), "utf8");
  for (const deferred of [false,true]) for (const denied of [0, 401, 403, 404]) {
    const calls: string[] = [], exports: Record<string, unknown> = {};
    const dependencies: Record<string, unknown> = {
    "@/lib/data-os/signal-reader-payload": signalReader,
    "@/lib/data-os/signal-consumer-signal-reader": readerAsTeam,
      "@/lib/data-os/signal-imported-serving": { allowImportedSignalFallbackV1: () => true },
      "../../topics/_lib": {
        loadSignalWorkspaceContextForTopics: async () => { calls.push("access"); return denied ? { response: Response.json({}, { status: denied }) }
          : { session: { appUser: { id: "actor" } }, workspace: { timezone: "UTC" } }; },
        topicResponse: (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } }),
        topicError: () => Response.json({}, { status: 503 }),
      },
      "@/lib/data-os/signal-workspace-topics-native": { loadNativeSignalTopicsPageV1: async (scope: unknown,params:URLSearchParams) => {
        calls.push("page"); assert.equal(params.get("initial_inspection"),deferred?"deferred":null);assert.deepEqual(scope, { workspace_id: "workspace", actor_user_id: "actor", timezone: "UTC", imported_fallback: true });
        return { contract_version: "signal-workspace-topic-read-bundle-v1" };
      } },
    };
    new Function("require", "exports", ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText)(
      (name: string) => { assert.ok(name in dependencies); return dependencies[name]; }, exports);
    const get = exports.GET as (request: Request, context: { params: Promise<{ workspaceId: string }> }) => Promise<Response>;
    const response = await get(new Request(`https://noisia.invalid/page?view=all_conversations${deferred?"&initial_inspection=deferred":""}`), { params: Promise.resolve({ workspaceId: "workspace" }) });
    assert.equal(response.status, denied || 200); assert.deepEqual(calls, denied ? ["access"] : ["access", "page"]);
    if (!denied) assert.equal(response.headers.get("Cache-Control"), "private, no-store");
  }
});

function monitoringRouteFixture(denied = 0, failure = false, native = true, primaryRole = "analyst") {
  const calls: string[] = [];
  const nativeOverview = { contract_version: "signal-workspace-topics-serving-v1", workspace_id: "workspace", denominator: 3,
    monitoring: { summary: { mentions: 3, classified_sentiment: 2 }, source_coverage: { thread_id_known: 1, content_type_known: 3 } } };
  const dependencies: Record<string, unknown> = {
    "@/lib/data-os/signal-reader-payload": signalReader,
    "@/lib/data-os/signal-consumer-signal-reader": monitoringReader,
    "@/lib/data-os/signal-imported-serving": { allowImportedSignalFallbackV1: () => true },
    "@/lib/data-os/signal-workspace-topics-native": {
      nativeTopicsViewV1: (params: URLSearchParams) => !params.has("view") || params.get("view") === "all_conversations",
      loadNativeSignalTopicsPageV1: async (scope: unknown, params: URLSearchParams, options: unknown) => {
        calls.push("native");
        assert.deepEqual(scope, { workspace_id: "workspace", actor_user_id: "actor", timezone: "America/Mexico_City", imported_fallback: true });
        assert.deepEqual(options, { surface: "monitoring" });
        assert.equal(params.get("conversation_segment"), "conversation");
        if (failure) throw new Error("private database detail");
        return native ? { overview: nativeOverview } : null;
      }
    },
    "../../topics/_lib": {
      loadSignalWorkspaceContextForTopics: async () => {
        calls.push("access");
        return denied ? { response: Response.json({ error: "denied" }, { status: denied }) }
          : { workspace: { id: "workspace", timezone: "America/Mexico_City" }, session: { appUser: { id: "actor", primaryRole, userType: primaryRole === "analyst" ? "noisia_internal" : "client" } } };
      },
      topicResponse: (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } }),
      topicError: () => Response.json({ error: "workspace_monitoring_unavailable" }, { status: 503 })
    },
    "@/app/api/data-os/_lib/load": { loadSignalWorkspaceModuleContext: async () => {
      calls.push("legacy"); return { response: Response.json({ legacy: true }) };
    } },
    "@noisia/query-engine": {}, "next/server": {},
    "@/lib/data-os/signal-workspace-serving": {}, "@/lib/signal-v2/brand-monitoring": {},
    "@/lib/data-os/signal-operational-module-shadow": {}, "@/lib/data-os/signal-module-serving-scope": {}
  };
  const source = readFileSync(new URL("../../app/api/data-os/signal/[workspaceId]/topics-narratives/monitoring/route.ts", import.meta.url), "utf8");
  const exports: Record<string, unknown> = {};
  new Function("require", "exports", ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022
  } }).outputText)((name: string) => { assert.ok(name in dependencies, name); return dependencies[name]; }, exports);
  const get = exports.GET as (request: Request, context: { params: Promise<{ workspaceId: string }> }) => Promise<Response>;
  return { calls, nativeOverview, read: (view = "all_conversations", cookie = "") =>
    get(new Request(`https://noisia.invalid/monitoring?view=${view}`, {headers:{cookie}}),
    { params: Promise.resolve({ workspaceId: "workspace" }) }) };
}

test("native monitoring revalidates authority and requests its own complete overview", async () => {
  const f = monitoringRouteFixture(), response = await f.read();
  assert.deepEqual(f.calls, ["access", "native"]);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Cache-Control"), "private, no-store");
  assert.deepEqual(await response.json(), f.nativeOverview);
});

test("preview uses exactly the client response in this workspace and still checks access", async () => {
  const cookie = "noisia-listening-preview-workspace=1";
  const team = monitoringRouteFixture();
  const client = monitoringRouteFixture(0, false, true, "client_viewer");
  assert.deepEqual(await (await team.read(undefined, cookie)).json(), await (await client.read()).json());
  assert.deepEqual(await (await team.read(undefined, "noisia-listening-preview-other=1")).json(), team.nativeOverview);
  assert.equal((await monitoringRouteFixture(403).read(undefined, cookie)).status, 403);
  assert.deepEqual(await (await client.read(undefined, "noisia-listening-preview-workspace=0")).json(),
    await (await client.read()).json());
});

test("the monitoring GET keeps source counts off the wire for both client roles", async () => {
  for (const role of ["client_admin", "client_viewer"]) {
    const result = await monitoringRouteFixture(0, false, true, role).read("all_conversations&team=true");
    assert.equal(result.status, 200);
    const payload = await result.json();
    assert.doesNotMatch(JSON.stringify(payload), /source_coverage|thread_id_known|content_type_known|classified_sentiment/);
    assert.equal(payload.monitoring.availability.threads, true);
    assert.equal(payload.monitoring.summary.mentions, 3);
  }
});

test("native monitoring fails closed on revoked authority and sanitizes read errors", async () => {
  for (const status of [401, 403, 404]) {
    const f = monitoringRouteFixture(status);
    assert.equal((await f.read()).status, status);
    assert.deepEqual(f.calls, ["access"]);
  }
  const f = monitoringRouteFixture(0, true), response = await f.read();
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: "workspace_monitoring_unavailable" });
});

test("native monitoring has an explicit route and requires the native view", async () => {
  const absent = monitoringRouteFixture(0, false, false);
  assert.equal((await absent.read()).status, 404);
  assert.deepEqual(absent.calls, ["access", "native"]);
  const governed = monitoringRouteFixture();
  assert.equal((await governed.read("brand")).status, 404);
  assert.deepEqual(governed.calls, []);
});

test("standard brand-monitoring keeps its module scope for requests with no view and all_conversations", async () => {
  for (const query of ["", "?view=all_conversations"]) {
    const calls: string[] = [], exports: Record<string, unknown> = {};
    const source = readFileSync(new URL("../../app/api/data-os/signal/[workspaceId]/brand-monitoring/route.ts", import.meta.url), "utf8");
    const dependencies: Record<string, unknown> = {
      "@/lib/data-os/signal-reader-payload": signalReader,
      "@/lib/data-os/signal-consumer-signal-reader": readerAsTeam,
      "@/lib/data-os/legacy-listening-reader": await import("./legacy-listening-reader"),
      "@/app/api/data-os/_lib/load": { loadSignalWorkspaceModuleContext: async (id: string, module: string) => {
        calls.push("module-scope"); assert.equal(id, "workspace"); assert.equal(module, "brand-monitoring");
        return { response: Response.json({ contract_version: "signal-brand-monitoring-v1" }) };
      } },
      "@noisia/query-engine": {}, "next/server": {}, "@/lib/data-os/signal-workspace-serving": {},
      "@/lib/signal-v2/brand-monitoring": {}, "@/lib/data-os/signal-operational-module-shadow": {},
      "@/lib/data-os/signal-module-serving-scope": {}
    };
    new Function("require", "exports", ts.transpileModule(source, { compilerOptions: {
      module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022
    } }).outputText)((name: string) => { assert.ok(name in dependencies, name); return dependencies[name]; }, exports);
    const get = exports.GET as (request: Request, context: { params: Promise<{ workspaceId: string }> }) => Promise<Response>;
    const response = await get(new Request(`https://noisia.invalid/brand-monitoring${query}`),
      { params: Promise.resolve({ workspaceId: "workspace" }) });
    assert.deepEqual(await response.json(), { contract_version: "signal-brand-monitoring-v1" });
    assert.deepEqual(calls, ["module-scope"]);
  }
});

test("the mounted workspace carries team help regardless of the initial module, never for clients", async () => {
  const source = readFileSync(new URL("../../components/signal-v2/SignalV2WorkspacePage.tsx", import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, { fileName: "SignalV2WorkspacePage.tsx", compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX
  } }).outputText;
  for (const primaryRole of ["analyst", "client_viewer", "client_admin"]) {
    const team = primaryRole === "analyst";
    let requested = false, canEdit = false, entryWorkspace = "w", entryBrand = "b";
    let userType = team ? "noisia_internal" : "client";
    const dependencies: Record<string, unknown> = {
      "react/jsx-runtime": jsx,
      "@/components/signal-v2/SignalAppShellContext": {SignalAppShellProvider: () => null},
      "@/lib/navigation/app-navigation": nav,
      "@/lib/navigation/listening-preview": preview,
      "next/headers": { cookies: async () => ({ get: (key: string) =>
        requested && key === preview.previewCookie("w") ? { value:"1" } : undefined }) },
      "next-intl/server": { getLocale: async () => "es-MX" },
      "@/lib/auth/guards": { requirePortalUser: async () => ({
        appUser: { primaryRole, userType }
      }) },
      "@/lib/data-os/signal-workspace": {
        resolveSignalWorkspaceForUser: async () => ({ id: "w", status: "active", subject: { id: "b", type: "brand" } }),
        listSignalWorkspaceOptionsForUser: async () => [{label:"operator-only"}]
      },
      "@/lib/data-os/workspace-management-entry": { loadClientBrandWorkspaceEntryV1: async () => ({ workspaceId:entryWorkspace, brandId:entryBrand, navigation:{topicsHref:"/signal/demo/manage/topics"}, capabilities:{ can_edit_topics:canEdit } }) },
      "@/lib/data-os/signal-strategic-releases": { loadSignalStrategicReleasesV1: async () => ({ history: [] }) },
      "@/lib/signal-v2/brand-monitoring": { buildEmptySignalBrandMonitoringV1: () => ({}) },
      "@/lib/signal-v2/workspace-navigation": { buildSignalStrategicStudyNavigation: () => [] },
      "@/components/signal-v2/SignalV2BrandMonitoring": { SignalV2BrandMonitoring: () => null },
      "@/lib/navigation/listening-period": await import("../navigation/listening-period"),
      "@/lib/data-os/signal-imported-serving": {allowImportedSignalFallbackV1:()=>false},
      "@/lib/db": {pool:{}},
      "@noisia/db": {listeningBounds:async()=>{throw Object.assign(Error(),{code:"workspace_topics_rebuilding",status:503});}},
      "@/lib/data-os/signal-reader-payload": signalReader,
      "@/lib/data-os/signal-consumer-signal-reader": monitoringReader
    };
    const exports: Record<string, unknown> = {};
    new Function("require", "exports", compiled)((name: string) => dependencies[name] ?? {}, exports);
    const render = exports.SignalV2WorkspacePage as (params: object) => Promise<{ props: Record<string, unknown> }>;
    for (const activeModule of ["topics", "mentions", "monitoring"]) {
      const page = await render({ activeModule, workspaceId: "w", searchParams: Promise.resolve({ view: "all_conversations" }) });
      assert.equal(page.props.activeModule, activeModule);
      assert.deepEqual(page.props.coverageHelp, monitoringReader.monitoringHelpForReaderV1("es-MX", team));
      for (requested of [false, true, false]) {
        const navigation = nav.buildAppNavigation({role:primaryRole,brand:{slug:"demo", name:"Demo"}});
        const shell = await render({ activeModule, workspaceId:"w", app:{brandSlug:"demo", navigation},
          searchParams:Promise.resolve({view:"all_conversations", mention:""}) });
        const {value, children} = shell.props as {
          value:{clientPreview?:boolean; navigation:{audience:string}};
          children:{props:Record<string,unknown>};
        };
        assert.equal(value.navigation.audience, team && !requested ? "team" : "client");
        assert.equal(value.clientPreview, team ? requested : undefined);
        if(team && requested){
          assert.deepEqual(children.props.workspaceOptions,[]);
          assert.deepEqual(children.props.strategicStudies,[]);
          assert.equal(children.props.askBrand,undefined);
        }
        assert.deepEqual(children.props.coverageHelp, monitoringReader.monitoringHelpForReaderV1("es-MX", team && !requested));
        if (!team || requested) {
          assert.equal(children.props.manageTopicsHref,null);
          assert.equal(JSON.stringify(shell).includes("coverageHelp"),false);
        }
      }
    }
    const navigation = nav.buildAppNavigation({role:primaryRole,brand:{slug:"demo", name:"Demo"}});
    canEdit = true;
    requested = false;
    if (!team) {
      const shell = await render({ activeModule:"topics", workspaceId:"w", app:{brandSlug:"demo",navigation},
        searchParams:Promise.resolve({view:"all_conversations",mention:""}) });
      const child = shell.props.children as {props: Record<string, unknown>};
      assert.equal(child.props.manageTopicsHref, primaryRole === "client_admin" ? "/brands/demo/listening/topics?map=edit" : null);
    }
    if (primaryRole === "client_admin") {
      for (const [edit, workspace, brand, type] of [
        [false,"w","b","client"], [true,"other","b","client"], [true,"w","other","client"],
        [true,"w","b","noisia_internal"]
      ] as const) {
        canEdit = edit;
        entryWorkspace = workspace;
        entryBrand = brand;
        userType = type;
        const shell = await render({ activeModule:"topics", workspaceId:"w", app:{brandSlug:"demo",navigation},
          searchParams:Promise.resolve({view:"all_conversations",mention:""}) });
        const child = shell.props.children as {props: Record<string, unknown>};
        assert.equal(child.props.manageTopicsHref, null, JSON.stringify({edit,workspace,brand,type}));
      }
      userType = "client";
    }
    canEdit = false;
    const openMentions = () => render({activeModule:"mentions",app:{brandSlug:"demo",navigation},workspaceId:"w",
      searchParams:Promise.resolve({view:"all_conversations"})});
    const view = await openMentions();
    const child = view.props.children as {props:Record<string,unknown>};
    assert.equal(child.props.calendar,null);
    assert.equal(child.props.initialNativeMentionsUnavailable,true);
    assert.equal(child.props.deferredInitialModule,undefined);
    const bounds = {date_from:"2026-01-01",date_to:"2026-12-15"};
    dependencies["@noisia/db"] = { listeningBounds:async()=>bounds };
    const loaded = (await openMentions()).props.children as {props:Record<string,unknown>};
    assert.deepEqual(loaded.props.calendar,bounds);
    assert.equal(loaded.props.deferredInitialModule,"mentions");
  }
});

test("all eight module GETs pass the preview audience to their reader", async () => {
  const read = (file:string, dependencies:Record<string,unknown>)=>{
    const code=readFileSync(new URL("../../app/api/data-os/"+file,import.meta.url),"utf8");
    const js=ts.transpileModule(code,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
    const exports:Record<string,unknown>={};
    new Function("require","exports",js)((key:string)=>key==="@/lib/navigation/listening-preview"?preview:dependencies,exports);
    return exports;
  };
  const {z}=await import("zod");
  const identity=(value:unknown)=>value;
  const scope=async()=>({readScope:{},view_key:"brand",rollout_mode:"legacy"});
  let team=true;
  const deps={
    z,signalClientServingViewFromRequestV1:()=>"brand",resolveSignalTopicCatalogServingScopeV1:scope,
    resolveSignalModuleServingScopeV1:scope,parseSignalApiFilterV1:()=>({}),canonicalSignalDimension:identity,
    signalTaxonomyComparisonRangeV1:()=>null,signalTaxonomyKindV1:identity,
    loadSignalWorkspaceContextWithDependencies:async(id:string)=>({
      workspace:{id,timezone:"UTC"},session:{appUser:{id:"actor",primaryRole:"analyst",userType:"noisia_internal"}},isInternalUser:team
    }),
  };
  const shared=read("_lib/load.ts",deps);
  // End the test at the real reader boundary, before any database operation.
  const stop=Error("reader reached");
  let audience:unknown;
  const receive=(internal:unknown)=>{audience=internal;throw stop;};
  const reader=(args:{isInternalUser:boolean})=>receive(args.isInternalUser);
  const routes={...deps,...shared,...clientReader,readsConsumerSignalV1:monitoringReader.readsConsumerSignalV1,signalBackendErrorResponse:(error:unknown)=>{assert.equal(error,stop);return new Response();},
    loadSignalWorkspaceHomeV1:(_:unknown,internal:boolean)=>receive(internal),
    loadSignalTaxonomyInsightsV1:(_:unknown,args:{includeInternalContextRefs:boolean})=>receive(args.includeInternalContextRefs),
    loadSignalTaxonomyEvidenceV1:reader,loadSignalTaxonomyTermDetailV1:reader,loadSignalFacetsV1:reader,
    loadSignalComparisonV1:reader,loadSignalSeriesV1:reader,loadSignalBreakdownV1:reader};
  const detail="topics-narratives/[kind]/[termKey]/";
  const params=Promise.resolve({workspaceId:"one",kind:"topic",termKey:"demo"});
  for(const path of ["","facets/","breakdowns/","series/","comparison/","topics-narratives/insights/",detail,detail+"evidence/"]){
    const get=read("signal/[workspaceId]/"+path+"route.ts",routes).GET as (req:Request,ctx:{params:typeof params})=>Promise<Response>;
    for(const internal of [true,false]) for(const key of ["one","other"]){
      team=internal;
      audience=undefined;
      const url="https://example.invalid/?metric_key=volume&dimension=platform&comparison_start=2026-01-01&comparison_end=2026-01-02";
      await get(new Request(url,{headers:{cookie:preview.previewCookie(key)+"=1"}}),{params});
      assert.equal(audience,internal && key!=="one",path||"workspace");
    }
  }
});
