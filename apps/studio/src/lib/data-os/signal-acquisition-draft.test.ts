import assert from "node:assert/strict";
import test from "node:test";

test("draft discard takes the plan lock and compares the exact draft on the supplied transaction", async () => {
  const { discardAcquisitionDraft } = await import("@noisia/db/acquisition-draft");
  const input = { workspaceId: "workspace", actorId: "actor", version: 7, revision: 4, digest: "digest" };
  for (const changed of [false, true]) {
    const calls: { sql: string; params: unknown[] }[] = [];
    const tx = {
      async query(sql: string, params: unknown[]) {
        calls.push({ sql, params });
        return { rows: changed && calls.length === 2 ? [{ plan_version: input.version }] : [] };
      },
    };
    assert.equal(await discardAcquisitionDraft(tx, input), changed);
    assert.equal(calls.length, 2);
    assert.match(calls[0]!.sql, /pg_advisory_xact_lock/);
    assert.deepEqual(calls[0]!.params, ["signal-acquisition-plan:workspace"]);
    assert.deepEqual(calls[1]!.params, ["workspace", "actor", 7, 4, "digest"]);
    assert.match(calls[1]!.sql, /WHERE workspace_id=\$1 AND status='draft' AND plan_version=\$3 AND draft_revision=\$4 AND draft_digest=\$5/);
  }
});

test("discard keeps authorization, stale drafts and replay in the same product operation",async()=>{
  const {discardSignalAcquisitionPlanDraftV1:discard}=await import("./signal-acquisition-plan");
  type Args=Parameters<typeof discard>[0];
  let digest:unknown,stale=true,completed:unknown,updates=0,allowed=true;
  const tx={async query(sql:string,params:unknown[]=[]) {
    const rows=(...rows:unknown[])=>({rows,rowCount:rows.length});
    if (sql.includes("pg_advisory_xact_lock")) return rows();
    if (sql.includes("signal_data_governance_actor_is_valid")) return rows({allowed});
    if (sql.includes("INSERT INTO signal_governance_control_operations")) {
      digest??=params[3];
      return completed?rows():rows({id:"operation"});
    }
    if (sql.includes("FROM signal_governance_control_operations")) return rows({
      actor_user_id:"actor",action:"discard-acquisition-plan",request_digest:digest,
      semantic_context_decision_input_digest:null,status:completed?"completed":"in_progress",result:completed,
    });
    if (sql.includes("UPDATE signal_acquisition_plans")) {
      updates++;
      return stale?rows():rows({plan_version:3});
    }
    if (sql.includes("UPDATE signal_governance_control_operations")) {
      completed=JSON.parse(String(params[2]));
      return rows({});
    }
    throw Error("unexpected query");
  }};
  const args:Args={queryable:tx as Args["queryable"],
    workspace:{id:"workspace",organizationId:"org",subject:{type:"brand",id:"brand"},status:"active"} as Args["workspace"],
    actor:{id:"actor",userType:"noisia_internal"} as Args["actor"],idempotencyKey:"synthetic-replay",
    expectedDraftVersion:3,expectedDraftRevision:1,expectedDraftDigest:"digest"};
  await assert.rejects(discard({...args,actor:{...args.actor,userType:"client"}}),{status:403});
  assert.equal(updates,0);
  await assert.rejects(discard(args),{code:"draft_cas_conflict",status:409});
  assert.equal(completed,undefined);
  stale=false;
  const first=await discard(args);
  assert.deepEqual(first,{plan_version:3,status:"discarded"});
  assert.deepEqual(await discard(args),first);
  allowed=false;
  await assert.rejects(discard(args),/unauthorized/);
  assert.equal(updates,2);
});
