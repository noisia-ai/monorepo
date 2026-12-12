import assert from "node:assert/strict";
import test from "node:test";
import { SIGNAL_WORKSPACE_EMBEDDING_PROFILE_V1 } from "@noisia/query-engine";
import { provisionSignalBrandContextPolicyV1 } from "./signal-brand-context-policy-provisioning";

const id = (n: number) => `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const env = {
  NOISIA_BRAND_CONTEXT_POLICY_CREATOR_USER_ID: id(6),
  NOISIA_BRAND_CONTEXT_POLICY_DAILY_CAP_MICRO_USD: "1100000",
  NOISIA_BRAND_CONTEXT_POLICY_VALID_UNTIL: "2099-01-01T00:00:00Z",
  NOISIA_SEMANTIC_CONTEXT_MODEL: "claude-sonnet-4-6", NOISIA_SEMANTIC_CONTEXT_MODEL_VERSION: "claude-sonnet-4-6",
  NOISIA_SEMANTIC_CONTEXT_PRICING_VERSION: "synthetic-v1", NOISIA_SEMANTIC_CONTEXT_MAX_INPUT_TOKENS: "20000",
  NOISIA_SEMANTIC_CONTEXT_MAX_OUTPUT_TOKENS: "64000", NOISIA_SEMANTIC_CONTEXT_INPUT_USD_PER_MILLION_TOKENS: "3",
  NOISIA_SEMANTIC_CONTEXT_OUTPUT_USD_PER_MILLION_TOKENS: "15", NOISIA_SEMANTIC_CONTEXT_HARD_CAP_MICRO_USD: "1000000",
  NOISIA_WORKSPACE_EMBEDDINGS_MAX_COST_MICRO_USD: "100000"
};
type Options = { role?: string; userType?: string; actorActive?: boolean; scopeValid?: boolean; sameOrganization?: boolean; sealedCreatorMatches?: boolean;
  grantLevel?: string; grantRevoked?: boolean; creatorType?: string; creatorRole?: string; creatorActive?: boolean; creatorMissing?: boolean;
  history?: string[]; activeActions?: string[]; deadlineValid?: boolean; timezoneValid?: boolean; configurationValid?: boolean; failActions?: boolean; mfpEnabled?: boolean; massEnabled?: boolean };
function fixture(options: Options = {}) {
  const calls: Array<{ sql: string; values: unknown[] }> = [];
  let state = [...(options.history ?? [])], previous = [...state], releases = 0;
  let mfpEnabled=options.mfpEnabled===true;
  const activeActions=new Set(options.activeActions ?? (state.includes("active") ? ["brand_context_proposal","topic_prototype_embeddings"] : []));
  const database = { async connect() { return { async query(sql: string, values: unknown[] = []) {
    calls.push({ sql, values });
    assert.doesNotMatch(sql, /(?:INSERT INTO|UPDATE|DELETE FROM)\s+(?:signal_processing_admissions|proposal_runs|budget_reservations|outbox|embedding_calls)/iu);
    assert.doesNotMatch(sql, /(?:INSERT INTO|UPDATE|DELETE FROM) user_brand_access/iu);
    if (sql.startsWith("BEGIN")) previous = [...state];
    if (sql === "ROLLBACK") state = previous;
    if (sql.includes("SELECT organization_id")) return { rows: [{ organization_id: id(3) }] };
    if (sql.includes("FOR SHARE OF w,b,o,u")) {
      assert.match(sql, /w\.organization_id=\$4::uuid/u);
      assert.match(sql, /b\.organization_id=w\.organization_id/u);
      assert.match(sql, /w\.metadata->>'created_by_user_id'=u\.id::text/u);
      assert.match(sql, /w\.status='active' AND b\.status='active' AND o\.status='active' AND u\.status='active'/u);
      assert.match(sql, /FOR SHARE OF w,b,o,u NOWAIT/u);
      assert.deepEqual(values, [id(1), id(2), id(4), id(3)]);
      assert.match(sql, /u\.user_type='client' AND u\.primary_role='client_admin' AND u\.organization_id=w\.organization_id/u);
      const userType = options.userType ?? "client";
      const allowed = options.scopeValid !== false && options.actorActive !== false && options.sealedCreatorMatches !== false
        && (userType === "noisia_internal"
          ? ["noisia_admin", "founder", "admin", "analyst", "kam", "insights_manager", "ux_data_specialist"].includes(options.role ?? "noisia_admin")
          : userType === "client" && (options.role ?? "client_admin") === "client_admin" && options.sameOrganization !== false);
      return { rows: allowed ? [{ timezone: "Asia/Tokyo", user_type: userType }] : [] };
    }
    if (sql.includes("FROM user_brand_access")) {
      assert.match(sql, /access_level='admin' AND revoked_at IS NULL/u);
      assert.match(sql, /FOR SHARE NOWAIT/u); assert.deepEqual(values, [id(2), id(4)]);
      return { rows: options.grantRevoked || (options.grantLevel ?? "admin") !== "admin" ? [] : [{ id: id(7) }] };
    }
    if (sql.includes("SELECT id FROM users")) {
      assert.match(sql, /status='active' AND user_type='noisia_internal'/u);
      assert.match(sql, /primary_role IN\('noisia_admin','founder','admin'\)/u);
      assert.match(sql, /FOR SHARE NOWAIT/u); assert.deepEqual(values, [id(6)]);
      const valid = !options.creatorMissing && options.creatorActive !== false && (options.creatorType ?? "noisia_internal") === "noisia_internal"
        && ["noisia_admin", "founder", "admin"].includes(options.creatorRole ?? "noisia_admin");
      return { rows: valid ? [{ id: id(6) }] : [] };
    }
    if (sql.includes("FROM signal_processing_policy_versions") && sql.startsWith("SELECT")) return { rows: state.map((status,index) => ({
      id:id(5+index),status,version:index+1,valid_until:"2099-01-01T00:00:00Z",budget_timezone:"Asia/Tokyo",
      daily_cap_micro_usd:"1100000" })) };
    if (sql.includes("FROM signal_processing_policy_actions") && sql.startsWith("SELECT")) return { rows: [...activeActions].map(action=>({
      action,max_execution_micro_usd:action==="brand_context_proposal"?"1000000":action==="topic_prototype_embeddings"?"100000":null
    })) };
    if (sql.includes("FROM signal_processing_admissions") && sql.startsWith("SELECT")) return {rows:[{pending:false}]};
    if (sql.includes("FROM signal_workspace_features")) return {rows:[{enabled:values[1]==="mass_labeling"?options.massEnabled===true:mfpEnabled}]};
    if (sql.includes("pg_timezone_names")) return { rows: [{ deadline_valid: options.deadlineValid ?? true,
      timezone_valid: options.timezoneValid ?? true, configuration_valid: options.configurationValid ?? true }] };
    if (sql.startsWith("INSERT INTO signal_processing_policy_versions")) { state.push("draft"); return { rows: [{ id: id(5) }] }; }
    if (sql.startsWith("INSERT INTO signal_processing_policy_actions")) {
      if (options.failActions) throw new Error("synthetic_action_failure");
      if (typeof values[1]==="string" && !uuidLike(values[1])) activeActions.add(values[1]);
      for(const action of ["corpus_preparation","topic_fit_incremental","topic_consolidation_numeric","topic_interpretation","topic_consolidation","mass_labeling_jev"])
        if(sql.includes(`'${action}'`)) activeActions.add(action);
    }
    if (sql.startsWith("UPDATE signal_processing_policy_versions")) { state = ["active"]; return { rows: [{ id: id(5) }] }; }
    return { rows: [] };
  }, release() { releases++; } }; } } as unknown as Parameters<typeof provisionSignalBrandContextPolicyV1>[0]["database"];
  return { database, calls, get state() { return state; }, get releases() { return releases; },
    get activeActions(){return [...activeActions];}, setMfpEnabled(value:boolean){mfpEnabled=value;} };
}
const uuidLike=(value:unknown)=>typeof value==="string"&&/^[0-9a-f]{8}-/u.test(value);
const request = { workspace_id: id(1), initiator_user_id: id(2), brand_id: id(4), env };

test("client-admin creation provisions exact policy with the configured system creator and no grant/admission/work mutation", async () => {
  const f = fixture();
  assert.equal((await provisionSignalBrandContextPolicyV1({ ...request, database: f.database })).status, "provisioned");
  const lock = f.calls.findIndex(call => call.sql.includes("pg_advisory_xact_lock"));
  assert.ok(lock > 0 && lock < f.calls.findIndex(call => call.sql.includes("FOR SHARE OF")));
  assert.deepEqual(f.calls[lock]!.values, [id(3)]);
  const policy = f.calls.find(call => call.sql.startsWith("INSERT INTO signal_processing_policy_versions"))!;
  assert.deepEqual(policy.values, [id(3), env.NOISIA_BRAND_CONTEXT_POLICY_VALID_UNTIL, "Asia/Tokyo", "1100000", id(6),1,"infinity"]);
  assert.notEqual(policy.values[4], request.initiator_user_id);
  assert.ok(f.calls.findIndex(call => call.sql.includes("FROM user_brand_access")) < f.calls.indexOf(policy));
  const actions = f.calls.filter(call => call.sql.startsWith("INSERT INTO signal_processing_policy_actions"));
  assert.equal(actions.length, 2);
  assert.deepEqual(actions.map(call => [call.values[1], call.values[5], call.values[6]]), [
    ["brand_context_proposal", "1000000", false], ["topic_prototype_embeddings", "100000", true]
  ]);
  const semantic = JSON.parse(actions[0]!.values[4] as string);
  assert.deepEqual(Object.keys(semantic).sort(), ["provider", "model", "model_version", "pricing_version", "max_input_tokens",
    "max_output_tokens", "input_usd_per_million_tokens", "output_usd_per_million_tokens"].sort());
  assert.equal(semantic.model, "claude-sonnet-4-6");
  assert.deepEqual(JSON.parse(actions[1]!.values[4] as string), SIGNAL_WORKSPACE_EMBEDDING_PROFILE_V1);
  assert.equal(f.calls.at(-1)?.sql, "COMMIT"); assert.equal(f.releases, 1);
});

test("brand without MFP opt-in provisions the same legacy actions with both MFP flags enabled",async()=>{
  const off=fixture(),on=fixture();
  assert.equal((await provisionSignalBrandContextPolicyV1({...request,database:off.database})).status,"provisioned");
  assert.equal((await provisionSignalBrandContextPolicyV1({...request,database:on.database,env:{...env,
    NOISIA_MENTION_FACETS_ENABLED:"true",NOISIA_CONCEPT_MEMBERSHIP_ENABLED:"true"}})).status,"provisioned");
  const actions=(f:ReturnType<typeof fixture>)=>f.calls.filter(call=>call.sql.startsWith("INSERT INTO signal_processing_policy_actions"))
    .map(call=>[call.values[1],call.values[5],call.values[6]]);
  assert.deepEqual(actions(on),actions(off));
});

test("same creation replay can recover a missing policy, and subsequent calls preserve every existing policy", async () => {
  const f = fixture();
  await provisionSignalBrandContextPolicyV1({ ...request, database: f.database });
  f.calls.length = 0;
  assert.equal((await provisionSignalBrandContextPolicyV1({ ...request, database: f.database, env: {} })).status, "existing_policy");
  assert.ok(f.calls.every(call => !/^(INSERT|UPDATE|DELETE)/u.test(call.sql)));
  for (const history of [["active"], ["draft"], ["revoked"]]) {
    const existing = fixture({ history });
    assert.equal((await provisionSignalBrandContextPolicyV1({ ...request, database: existing.database })).status,
      history[0] === "active" ? "existing_policy" : "configuration_required");
    assert.deepEqual(existing.state, history);
    assert.ok(existing.calls.every(call => !/^(INSERT|UPDATE|DELETE)/u.test(call.sql)));
  }
});

test("foreign/revoked initiators, wrong roles and missing or downgraded admin grants cannot bootstrap policy", async () => {
  for (const options of [{ role: "client_viewer" }, { role: "client_owner" }, { role: "brand_manager" },
    { actorActive: false }, { scopeValid: false }, { sameOrganization: false }, { sealedCreatorMatches: false },
    { userType: "unknown" }, { userType: "noisia_internal", role: "client_admin" },
    { grantRevoked: true }, { grantRevoked: true, history: ["active"] }, { grantLevel: "comment" }, { grantLevel: "read" }]) {
    const f = fixture(options);
    assert.equal((await provisionSignalBrandContextPolicyV1({ ...request, database: f.database })).status, "not_eligible");
    assert.ok(f.calls.every(call => !/^(INSERT|UPDATE|DELETE)/u.test(call.sql)));
  }
});

test("authorized internal initiators use the same configured creator without acquiring any brand grant", async () => {
  for (const role of ["noisia_admin", "analyst"]) {
    const f = fixture({ userType: "noisia_internal", role });
    assert.equal((await provisionSignalBrandContextPolicyV1({ ...request, database: f.database })).status, "provisioned");
    assert.ok(f.calls.every(call => !call.sql.includes("FROM user_brand_access")));
    assert.equal(f.calls.find(call => call.sql.startsWith("INSERT INTO signal_processing_policy_versions"))?.values[4], id(6));
  }
});

test("missing, client, revoked or non-administrative configured creators leave configuration required", async () => {
  for (const options of [{ creatorMissing: true }, { creatorType: "client" }, { creatorRole: "analyst" }, { creatorActive: false }]) {
    const f = fixture(options);
    assert.equal((await provisionSignalBrandContextPolicyV1({ ...request, database: f.database })).status, "configuration_required");
    assert.ok(f.calls.every(call => !/^(INSERT|UPDATE|DELETE)/u.test(call.sql)));
  }
});

test("missing, insufficient or malformed explicit budget/window/config leaves no policy", async () => {
  for (const changed of [{}, { ...env, NOISIA_BRAND_CONTEXT_POLICY_CREATOR_USER_ID: "" },
    { ...env, NOISIA_BRAND_CONTEXT_POLICY_CREATOR_USER_ID: "not-an-actor" },
    { ...env, NOISIA_BRAND_CONTEXT_POLICY_DAILY_CAP_MICRO_USD: "1099999" },
    { ...env, NOISIA_BRAND_CONTEXT_POLICY_DAILY_CAP_MICRO_USD: "1.1" },
    { ...env, NOISIA_BRAND_CONTEXT_POLICY_VALID_UNTIL: "" },
    { ...env, NOISIA_BRAND_CONTEXT_POLICY_VALID_UNTIL: "tomorrow" },
    { ...env, NOISIA_BRAND_CONTEXT_POLICY_VALID_UNTIL: "2099-02-30T00:00:00Z" },
    { ...env, NOISIA_SEMANTIC_CONTEXT_MODEL: "other-model" },
    { ...env, NOISIA_WORKSPACE_EMBEDDINGS_MAX_COST_MICRO_USD: "0" }]) {
    const f = fixture();
    assert.equal((await provisionSignalBrandContextPolicyV1({ ...request, database: f.database, env: changed })).status, "configuration_required");
    assert.deepEqual(f.state, []); assert.ok(f.calls.every(call => !/^(INSERT|UPDATE|DELETE)/u.test(call.sql)));
  }
  for (const options of [{ deadlineValid: false }, { timezoneValid: false }, { configurationValid: false }]) {
    const f = fixture(options);
    assert.equal((await provisionSignalBrandContextPolicyV1({ ...request, database: f.database })).status, "configuration_required");
    assert.deepEqual(f.state, []);
  }
});

test("a partial action failure rolls back the draft and remains retryable", async () => {
  const f = fixture({ failActions: true });
  await assert.rejects(provisionSignalBrandContextPolicyV1({ ...request, database: f.database }), /synthetic_action_failure/u);
  assert.deepEqual(f.state, []); assert.equal(f.calls.at(-1)?.sql, "ROLLBACK"); assert.equal(f.releases, 1);
});

test("MFP brand bootstrap defaults to no strict daily/discovery cap and preserves an explicit daily maximum",async()=>{
 for(const daily of [undefined,"1","2000000"]){
  const f=fixture({mfpEnabled:true});
  const configured={...env,NOISIA_MENTION_FACETS_ENABLED:"true",NOISIA_MFP_PROCESSING_DAILY_CAP_MICRO_USD:daily};
  const response=await provisionSignalBrandContextPolicyV1({database:f.database,workspace_id:id(1),brand_id:id(4),initiator_user_id:id(2),env:configured});
  assert.equal(response.status,"provisioned");
  const policy=f.calls.find(call=>call.sql.startsWith("INSERT INTO signal_processing_policy_versions"))!;
  assert.equal(policy.values[1],"infinity");assert.equal(policy.values[3],daily??null);
  const actions=f.calls.filter(call=>call.sql.startsWith("INSERT INTO signal_processing_policy_actions"));
  assert.equal(actions.length,7);
  assert.match(actions[4]!.sql,/'topic_consolidation_numeric','free'/u);
  assert.match(actions[4]!.sql,/signal_topic_consolidation_numeric_configuration_v1/u);
  assert.match(actions[4]!.sql,/,0,false/u);
  assert.match(actions[5]!.sql,/'topic_interpretation'/u);
  assert.match(actions[6]!.sql,/'topic_consolidation'/u);assert.match(actions[6]!.sql,/NULL,false/u);
 }
});


test("MFP brand creation needs only a server-owned creator, not a legacy semantic pack or default prototype budget",async()=>{
 for(const cap of [undefined,"123"]){
  const f=fixture({mfpEnabled:true});
  const response=await provisionSignalBrandContextPolicyV1({...request,database:f.database,env:{
   NOISIA_MENTION_FACETS_ENABLED:"true",NOISIA_BRAND_CONTEXT_POLICY_CREATOR_USER_ID:id(6),
   NOISIA_WORKSPACE_EMBEDDINGS_MAX_COST_MICRO_USD:cap
  }});
  assert.equal(response.status,"provisioned");
  const actions=f.calls.filter(call=>call.sql.startsWith("INSERT INTO signal_processing_policy_actions"));
  assert.deepEqual(actions.slice(0,3).map(call=>[call.values[1],call.values[5]]),[
   ["corpus_embeddings",cap??null],["mention_facets",null],["concept_membership",null]
  ]);
  assert.match(actions[3]!.sql,/corpus_preparation/u);
  assert.match(actions[3]!.sql,/topic_fit_incremental/u);
  assert.ok(!actions.some(call=>["brand_context_proposal","topic_prototype_embeddings"].includes(String(call.values[1]))));
 }
 for(const patch of [{NOISIA_BRAND_CONTEXT_POLICY_CREATOR_USER_ID:undefined},
  {NOISIA_MFP_PROCESSING_DAILY_CAP_MICRO_USD:"0"},{NOISIA_WORKSPACE_EMBEDDINGS_MAX_COST_MICRO_USD:"garbage"}]){
  const f=fixture({mfpEnabled:true});
  assert.equal((await provisionSignalBrandContextPolicyV1({...request,database:f.database,env:{
   NOISIA_MENTION_FACETS_ENABLED:"true",NOISIA_BRAND_CONTEXT_POLICY_CREATOR_USER_ID:id(6),...patch
  }})).status,"configuration_required");
  assert.deepEqual(f.state,[]);
 }
});

test("an MFP opt-in succeeds an active organization policy without removing its actions or strict cap",async()=>{
  const f=fixture({history:["active"],mfpEnabled:true});
  const response=await provisionSignalBrandContextPolicyV1({...request,database:f.database,env:{...env,
    NOISIA_MENTION_FACETS_ENABLED:"true",NOISIA_MFP_PROCESSING_DAILY_CAP_MICRO_USD:undefined}});
  assert.equal(response.status,"provisioned");
  assert.ok(f.calls.some(call=>call.sql.includes("FROM signal_processing_policy_actions WHERE policy_version_id=")),
    "the successor must copy all prior actions");
  for(const action of ["brand_context_proposal","topic_prototype_embeddings","corpus_preparation","corpus_embeddings",
    "topic_fit_incremental","topic_interpretation","topic_consolidation_numeric","topic_consolidation","mention_facets","concept_membership"])
    assert.ok(f.activeActions.includes(action),`missing preserved or new action: ${action}`);
  const draft=f.calls.find(call=>call.sql.startsWith("INSERT INTO signal_processing_policy_versions"))!;
  assert.equal(draft.values[3],"1100000","the existing strict daily maximum remains binding");
  assert.ok(f.calls.some(call=>call.sql.includes("SET status='revoked'")));
});

test("an explicitly lowered MFP daily cap is applied when it covers inherited actions",async()=>{
  const f=fixture({history:["active"],mfpEnabled:true,activeActions:["corpus_preparation","corpus_embeddings",
    "topic_fit_incremental","topic_interpretation","topic_consolidation_numeric","topic_consolidation",
    "mention_facets","concept_membership"]});
  const response=await provisionSignalBrandContextPolicyV1({...request,database:f.database,env:{...env,
    NOISIA_MENTION_FACETS_ENABLED:"true",NOISIA_MFP_PROCESSING_DAILY_CAP_MICRO_USD:"1000000"}});
  assert.equal(response.status,"provisioned");
  const draft=f.calls.find(call=>call.sql.startsWith("INSERT INTO signal_processing_policy_versions"))!;
  assert.equal(draft.values[3],"1000000");
});

test("an MFP cap cannot strand Brand Context actions used by sibling workspaces",async()=>{
  const f=fixture({history:["active"],mfpEnabled:true});
  const response=await provisionSignalBrandContextPolicyV1({...request,database:f.database,env:{...env,
    NOISIA_MENTION_FACETS_ENABLED:"true",NOISIA_MFP_PROCESSING_DAILY_CAP_MICRO_USD:"1099999"}});
  assert.equal(response.status,"configuration_required");
  assert.ok(f.calls.every(call=>!call.sql.startsWith("INSERT INTO signal_processing_policy_versions")));
  assert.deepEqual(f.state,["active"]);
});

test("a later ordinary brand leaves an MFP-first organization policy unchanged",async()=>{
  const f=fixture({mfpEnabled:true});
  assert.equal((await provisionSignalBrandContextPolicyV1({...request,database:f.database,env:{...env,
    NOISIA_MENTION_FACETS_ENABLED:"true"}})).status,"provisioned");
  f.setMfpEnabled(false);
  assert.equal((await provisionSignalBrandContextPolicyV1({...request,database:f.database,env})).status,"existing_policy");
  assert.equal(f.calls.filter(call=>call.sql.startsWith("INSERT INTO signal_processing_policy_versions")).length,1);
  assert.ok(f.activeActions.includes("mention_facets"));
  assert.ok(f.activeActions.includes("concept_membership"));
});

test("ordinary product creation provisions the pinned unified actions for a client without an extra opt-in", async () => {
  const f = fixture({ massEnabled: true });
  const configured = { NOISIA_BRAND_CONTEXT_POLICY_CREATOR_USER_ID: id(6) };
  assert.equal((await provisionSignalBrandContextPolicyV1({ ...request, env: configured, database: f.database })).status, "provisioned");
  const editorial = f.calls.find(call => call.sql.startsWith("INSERT INTO signal_processing_policy_actions") && call.sql.includes("'topic_interpretation'"));
  assert.equal(JSON.parse(String(editorial?.values[2])).category_lexicon_contract_version, "mass-labeling-category-lexicon-v1");
  const unified = f.calls.find(call => call.sql.includes("VALUES($1::uuid,'mass_labeling_jev'"));
  assert.equal(JSON.parse(String(unified?.values[1])).contract_version, "mass-labeling-jev-v2");
  assert.ok(!f.activeActions.includes("mention_facets"));
});

test("internal mass-labeling creation also installs the bounded Brand OS pair without spending", async () => {
  for (const prior of [false, true]) {
    const f = fixture({ massEnabled: true, userType: "noisia_internal", history: prior ? ["active"] : [],
      activeActions: prior ? ["corpus_preparation", "corpus_embeddings", "topic_interpretation", "mass_labeling_jev"] : [] });
    assert.equal((await provisionSignalBrandContextPolicyV1({ ...request, database: f.database })).status, "provisioned");
    const action = (name: string) => f.calls.find(call => call.values[1] === name)?.values;
    assert.deepEqual(action("brand_context_proposal")?.slice(5), ["1000000", false]);
    assert.deepEqual(action("topic_prototype_embeddings")?.slice(5), ["100000", true]);
    assert.ok(f.activeActions.includes("corpus_embeddings"));
    assert.equal((await provisionSignalBrandContextPolicyV1({ ...request, database: f.database })).status, "existing_policy");
  }
});

test("mass-labeling preparation derives a server ceiling from token limits when there is no stricter cap", async () => {
  const f = fixture({ massEnabled: true, userType: "noisia_internal" });
  const configured = { ...env, NOISIA_SEMANTIC_CONTEXT_HARD_CAP_MICRO_USD: undefined };
  assert.equal((await provisionSignalBrandContextPolicyV1({ ...request, env: configured, database: f.database })).status, "provisioned");
  assert.equal(f.calls.find(call => call.values[1] === "brand_context_proposal")?.values[5], "1020000");
});

test("a stopped policy, a client creation or missing pricing never expands paid Brand OS actions", async () => {
  for (const [options, config] of [
    [{ userType: "noisia_internal", history: ["revoked"] }, env],
    [{ userType: "client" }, env],
    [{ userType: "noisia_internal" }, { ...env, NOISIA_SEMANTIC_CONTEXT_PRICING_VERSION: "" }]
  ] as const) {
    const f = fixture({ massEnabled: true, userType: options.userType,
      history: "history" in options ? [...options.history] : [] });
    await provisionSignalBrandContextPolicyV1({ ...request, database: f.database, env: config });
    assert.ok(!f.calls.some(call => ["brand_context_proposal", "topic_prototype_embeddings"].includes(String(call.values[1]))));
  }
});

test("completing Brand OS never raises an existing or configured daily limit", async () => {
  for (const prior of [true, false]) {
    const f = fixture({ massEnabled: true, userType: "noisia_internal", history: prior ? ["active"] : [], activeActions: [] });
    const config = { ...env, NOISIA_MFP_PROCESSING_DAILY_CAP_MICRO_USD: prior ? "2000000" : "1099999",
      NOISIA_WORKSPACE_EMBEDDINGS_MAX_COST_MICRO_USD: prior ? "100001" : "100000" };
    assert.equal((await provisionSignalBrandContextPolicyV1({ ...request, database: f.database, env: config })).status, "configuration_required");
    assert.equal(f.calls.some(call => call.sql.startsWith("INSERT INTO signal_processing_policy")), false);
  }
});
