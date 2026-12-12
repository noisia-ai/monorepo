import assert from "node:assert/strict";
import test from "node:test";
import type { Pool } from "pg";

import { loadSignalWorkspaceCapabilitiesStoreV1, listSignalBrandWorkspaceEntriesStoreV1, resolveSignalWorkspaceCapabilitiesV1,
  type SignalWorkspaceCapabilityAuthorityV1 } from "./signal-workspace-capabilities";
import {signalWorkspaceFeatureEnabledV1} from "./signal-workspace-features";
import {beginSignalWorkspaceEngineV1} from "./signal-workspace-engine";

const client: SignalWorkspaceCapabilityAuthorityV1 = {
  workspace_status: "active", brand_status: "active", actor_status: "active", user_type: "client",
  primary_role: "client_admin", same_organization: true, brand_access_level: "comment",
  organization_status: "active", brand_same_organization: true
};

test("environment switches cannot enable MFP for a workspace without durable opt-in",async()=>{
  const queryable={async query<Row extends Record<string, unknown>>(_sql:string,_params?:unknown[]){
    return {rows:[{enabled:false}] as unknown as Row[]};
  }};
  const off={NOISIA_MENTION_FACETS_ENABLED:"false",NOISIA_CONCEPT_MEMBERSHIP_ENABLED:"false"};
  const on={NOISIA_MENTION_FACETS_ENABLED:"true",NOISIA_CONCEPT_MEMBERSHIP_ENABLED:"true"};
  for(const feature of ["mention_facets","concept_membership","mfp_discovery"] as const){
    assert.equal(await signalWorkspaceFeatureEnabledV1({queryable,workspace_id:"workspace-id",feature,env:off}),false);
    assert.equal(await signalWorkspaceFeatureEnabledV1({queryable,workspace_id:"workspace-id",feature,env:on}),false);
  }
});

test("without workspace opt-in, motor admission is identical with the MFP kill switch on or off",async()=>{
  const previous=process.env.NOISIA_MENTION_FACETS_ENABLED;
  try {
    for(const flag of ["false","true"]){
      process.env.NOISIA_MENTION_FACETS_ENABLED=flag;
      let writes=0;
      const query=async(sql:string)=>{
        if(sql.includes("FROM signal_workspace_features"))return {rows:[{enabled:false}]};
        if(sql.includes("workspace.status workspace_status"))return {rows:[{...client,brand_access_level:"admin"}]};
        if(/^(INSERT|UPDATE|DELETE)/u.test(sql.trim()))writes++;
        return {rows:[]};
      };
      const database={query,connect:async()=>({query,release(){}})} as unknown as Pick<Pool,"query"|"connect">;
      await assert.rejects(beginSignalWorkspaceEngineV1({database,workspace_id:"workspace-id",actor_user_id:"actor-id",
        idempotency_key:"legacy-request",embedding_run_id:"embedding-id",expected_context_digest:`sha256:${"a".repeat(64)}`,
        expected_catalog_digest:`sha256:${"b".repeat(64)}`,claude_cap_micro_usd:0,engine_config:{}}),
      /workspace_engine_forbidden/u);
      assert.equal(writes,0);
    }
  }finally{
    if(previous===undefined)delete process.env.NOISIA_MENTION_FACETS_ENABLED;
    else process.env.NOISIA_MENTION_FACETS_ENABLED=previous;
  }
});

test("a scoped client administrator can prepare interests and imports without processing authority", () => {
  assert.deepEqual(resolveSignalWorkspaceCapabilitiesV1(client), {
    can_view: true, can_edit_topics: true, can_import_mentions: true,
    can_execute_topics: false, can_adopt_topics: false, can_select_signal: true, can_request_processing: false
  });
  for (const alias of ["brand_manager", "client_owner"]) assert.equal(
    resolveSignalWorkspaceCapabilitiesV1({ ...client, primary_role: alias }).can_edit_topics, false);
});

test("manual topic editing requires an active organization and exact brand-workspace tenant", () => {
  for (const overrides of [{ organization_status: "inactive" }, { organization_status: null },
    { organization_status: undefined }, { brand_same_organization: false }, { brand_same_organization: undefined }]) {
    assert.equal(resolveSignalWorkspaceCapabilitiesV1({ ...client, ...overrides }).can_edit_topics, false);
  }
});

test("viewer roles and read-only grants never become writers", () => {
  for (const overrides of [
    { primary_role: "client_viewer", brand_access_level: "admin" },
    { primary_role: "agency_insights", brand_access_level: "comment" },
    { primary_role: "client_admin", brand_access_level: "read" }
  ]) {
    const capabilities = resolveSignalWorkspaceCapabilitiesV1({ ...client, ...overrides });
    assert.equal(capabilities.can_view, true);
    assert.equal(capabilities.can_edit_topics, false);
    assert.equal(capabilities.can_import_mentions, false);
    assert.equal(capabilities.can_execute_topics, false);
    assert.equal(capabilities.can_adopt_topics, false);
    assert.equal(capabilities.can_select_signal, false);
  }
});

test("tenant, active identity, live brand grant and known role are all required", () => {
  for (const overrides of [
    { same_organization: false }, { brand_access_level: null }, { brand_access_level: "owner" },
    { actor_status: "suspended" }, { actor_status: "invited" }, { workspace_status: "archived" },
    { brand_status: "archived" }, { brand_status: null }, { primary_role: "unknown" },
    { user_type: "noisia_internal" }, { user_type: "unknown" }
  ]) assert.equal(Object.values(resolveSignalWorkspaceCapabilitiesV1({ ...client, ...overrides }))
    .some(Boolean), false, JSON.stringify(overrides));
  assert.equal(Object.values(resolveSignalWorkspaceCapabilitiesV1(null)).some(Boolean), false);
});

test("internal operator privilege needs a compatible internal role and active identity", () => {
  for (const primary_role of ["noisia_admin", "analyst"]) assert.equal(
    resolveSignalWorkspaceCapabilitiesV1({ ...client, primary_role, user_type: "noisia_internal",
      same_organization: false, brand_access_level: null }).can_execute_topics, true);
  for (const primary_role of ["noisia_admin", "founder", "admin"]) assert.equal(
    resolveSignalWorkspaceCapabilitiesV1({ ...client, primary_role, user_type: "noisia_internal",
      same_organization: false, brand_access_level: null }).can_request_processing, true);
  for (const primary_role of ["analyst", "kam", "insights_manager", "ux_data_specialist"]) assert.equal(
    resolveSignalWorkspaceCapabilitiesV1({ ...client, primary_role, user_type: "noisia_internal",
      same_organization: false, brand_access_level: null }).can_request_processing, false);
  for (const override of [{ organization_status: "inactive" }, { brand_same_organization: false },
    { actor_status: "suspended" }]) assert.equal(resolveSignalWorkspaceCapabilitiesV1({ ...client,
      ...override, primary_role: "noisia_admin", user_type: "noisia_internal",
      same_organization: false, brand_access_level: null }).can_request_processing, false);
  assert.equal(resolveSignalWorkspaceCapabilitiesV1({ ...client, primary_role: "noisia_admin" })
    .can_execute_topics, false);
});

test("the store reads the actor and live grant from DB using the requested workspace boundary", async () => {
  let queried = false;
  const queryable = { query: async (sql: string, values: unknown[]) => {
    queried = true;
    assert.deepEqual(values, ["workspace-id", "actor-id"]);
    assert.match(sql, /actor\.id=\$2::uuid/u);
    assert.match(sql, /workspace\.id=\$1::uuid/u);
    assert.match(sql, /access\.brand_id=workspace\.brand_id/u);
    assert.match(sql, /access\.revoked_at IS NULL/u);
    assert.match(sql, /organization\.status organization_status/u);
    assert.match(sql, /brand\.organization_id=workspace\.organization_id/u);
    return { rows: [client] };
  } } as unknown as Pick<Pool, "query">;
  assert.equal((await loadSignalWorkspaceCapabilitiesStoreV1({ queryable, workspace_id: "workspace-id",
    actor_user_id: "actor-id" })).can_import_mentions, true);
  assert.equal(queried, true);
});


test("selection does not grant execution and adoption requires the exact editorial role", () => {
  for (const primary_role of ["client_admin", "brand_manager", "client_owner"])
    for (const brand_access_level of ["comment", "admin"]) {
      const caps = resolveSignalWorkspaceCapabilitiesV1({ ...client, primary_role, brand_access_level });
      assert.equal(caps.can_select_signal, true);
      assert.equal(caps.can_execute_topics, false);
      assert.equal(caps.can_adopt_topics, false);
      assert.equal(resolveSignalWorkspaceCapabilitiesV1({ ...client, primary_role, brand_access_level },true).can_adopt_topics,
        primary_role === "client_admin");
    }
  const internal = resolveSignalWorkspaceCapabilitiesV1({ ...client, user_type: "noisia_internal", primary_role: "analyst" });
  assert.equal(internal.can_select_signal, true);
});

test("brand entry inventory makes one actor-scoped query without requiring reports or corpus", async () => {
  let queries = 0;
  const entry = { workspace_id: "workspace-a", workspace_slug: "brand-a", name: "Brand A",
    brand_id: "brand-a", organization_id: "org-a", timezone: "America/Mexico_City" };
  const rows = [{ ...entry, ...client }, { ...entry, ...client, workspace_id: "read", primary_role: "client_viewer" },
    { ...entry, ...client, workspace_id: "foreign", same_organization: false },
    { ...entry, ...client, workspace_id: "revoked", brand_access_level: null },
    { ...entry, ...client, workspace_id: "suspended", actor_status: "suspended" },
    { ...entry, ...client, workspace_id: "unknown", user_type: "noisia_internal", primary_role: "unknown" }];
  const queryable = { query: async (sql: string, values: unknown[]) => {
    queries++; assert.deepEqual(values, ["actor-id", null]);
    assert.match(sql, /actor\.id=\$1::uuid/u); assert.match(sql, /actor\.status='active'/u);
    assert.match(sql, /brand\.organization_id=workspace\.organization_id/u);
    assert.match(sql, /access\.revoked_at IS NULL/u); assert.match(sql, /workspace\.status='active' AND brand\.status='active'/u);
    assert.doesNotMatch(sql, /published_outputs|corpus_roots|signal_classification_assignments/u);
    return { rows };
  } } as unknown as Pick<Pool, "query">;
  const entries = await listSignalBrandWorkspaceEntriesStoreV1({ queryable, actor_user_id: "actor-id" });
  assert.equal(queries, 1); assert.deepEqual(entries.map(row => row.workspace_id), ["workspace-a", "read"]);
  assert.equal(entries[0]!.capabilities.can_select_signal, true); assert.equal(entries[1]!.capabilities.can_select_signal, false);
  assert.deepEqual(Object.keys(entries[0]!).sort(), [...Object.keys(entry), "capabilities"].sort());
});


test("a scoped entry lookup passes the canonical slug into the bulk query", async () => {
  let queries = 0;
  const queryable = { query: async (sql: string, values: unknown[]) => {
    queries++; assert.deepEqual(values, ["actor-id", "brand-a"]);
    assert.match(sql, /\$2::text IS NULL OR workspace\.slug=\$2/u); return { rows: [] };
  } } as unknown as Pick<Pool, "query">;
  assert.deepEqual(await listSignalBrandWorkspaceEntriesStoreV1({ queryable, actor_user_id: "actor-id", workspace_slug: "brand-a" }), []);
  assert.equal(queries, 1);
  assert.deepEqual(await listSignalBrandWorkspaceEntriesStoreV1({ queryable, actor_user_id: "actor-id", workspace_slug: "Brand A" }), []);
  assert.equal(queries, 1);
});


test("processing requests require a financial internal operator even with an admin brand grant", () => {
  const admitted = { ...client, brand_access_level: "admin" };
  assert.equal(resolveSignalWorkspaceCapabilitiesV1(admitted).can_request_processing, false);
  assert.equal(resolveSignalWorkspaceCapabilitiesV1(admitted).can_execute_topics, false);
  assert.equal(resolveSignalWorkspaceCapabilitiesV1(admitted).can_adopt_topics, false);
  assert.equal(resolveSignalWorkspaceCapabilitiesV1(admitted,true).can_adopt_topics, true);
  for (const override of [{ brand_access_level: "comment" }, { brand_access_level: null },
    { primary_role: "brand_manager" }, { primary_role: "client_owner" }, { primary_role: "client_viewer" },
    { organization_status: "suspended" }, { brand_same_organization: false }, { same_organization: false },
    { actor_status: "suspended" }, { user_type: "noisia_internal", primary_role: "analyst" }]) {
    assert.equal(resolveSignalWorkspaceCapabilitiesV1({ ...admitted, ...override }).can_request_processing, false);
  }
  assert.equal(resolveSignalWorkspaceCapabilitiesV1({ ...admitted, user_type: "noisia_internal",
    primary_role: "noisia_admin" }).can_request_processing, true);
});


test("discovery adoption has exactly the tenant-scoped manual editing authority",()=>{
 for(const brand_access_level of ["comment","admin"])assert.equal(resolveSignalWorkspaceCapabilitiesV1({...client,brand_access_level},true).can_adopt_topics,true);
 for(const overrides of [{organization_status:"inactive"},{organization_status:undefined},{brand_same_organization:false},
  {same_organization:false},{actor_status:"suspended"},{brand_access_level:null},{brand_access_level:"read"},
  {primary_role:"brand_manager"},{primary_role:"client_owner"},{primary_role:"client_viewer"}]) {
  const caps=resolveSignalWorkspaceCapabilitiesV1({...client,...overrides},true);
  assert.equal(caps.can_adopt_topics,false,JSON.stringify(overrides));
  assert.equal(caps.can_adopt_topics,caps.can_edit_topics);
 }
});

test("product mass labeling defaults on for a durable new workspace and respects explicit disabling", async () => {
  let durable = true;
  const queryable = { async query<Row extends Record<string, unknown>>() { return { rows: [{ enabled: durable }] as unknown as Row[] }; } };
  const args = { queryable, workspace_id: "workspace-id", feature: "mass_labeling" as const };
  assert.equal(await signalWorkspaceFeatureEnabledV1({ ...args, env: {} }), true);
  assert.equal(await signalWorkspaceFeatureEnabledV1({ ...args, env: { NOISIA_MASS_LABELING_ENABLED: "false" } }), false);
  durable = false;
  assert.equal(await signalWorkspaceFeatureEnabledV1({ ...args, env: {} }), false);
});
