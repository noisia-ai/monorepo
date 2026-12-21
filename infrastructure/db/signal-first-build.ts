import type { Pool } from "pg";
import { signalAutomaticProcessingEnabledV1, signalAutomaticRequestKeyV1 } from "./signal-automatic-processing";
import { loadSignalWorkspaceCapabilitiesStoreV1 } from "./signal-workspace-capabilities";

type Database = Pick<Pool, "connect" | "query">;
const stages = ["import","preparation","vectors","map","classification","listening","study"] as const;
export type FirstBuildStage = typeof stages[number];
export type FirstBuild = {
  workspace_id: string; actor_user_id: string; batch_id: string; lease: string;
  run_id: string; map_id: string | null; stage: FirstBuildStage;
};
export type FirstBuildRequest = FirstBuild & { next: FirstBuildStage; idempotency_key: string };
export type FirstBuildDispatch = (request: FirstBuildRequest) =>
  Promise<{ run_id: string; map_id?: string } | "materializing">;

type Stop = "policy" | "quote" | "ceiling" | "expired" | "failed" | "changed" | "clock_missing" |
  "attempts_exhausted" | "provider_balance" | "provider_access";

// Service errors are projected to closed codes. Infrastructure errors (including
// timeouts, a missing provider on one replica and lease conflicts) stay retryable.
export function dispatchStop(error: unknown): Stop | null {
  const code = error instanceof Error ? String("code" in error ? error.code : error.message) : "";
  if(/_http_402$/.test(code))return "provider_balance";
  if(/_http_40[13]$/.test(code)||code==="jev_configuration_invalid")return "provider_access";
  if(/^first_build_.*_changed$/.test(code))return "changed";
  if(["first_build_map_failed","first_build_smoke_failed"].includes(code))return "failed";
  if (/lease|timeout|unavailable|run_active|busy|in_progress/.test(code)) return null;
  if (/_(cap|budget|ceiling)(_|$)/.test(code)) return "ceiling";
  if (/policy|forbidden|not_allowed|permissions_required|unauthorized/.test(code)) return "policy";
  if (/quote|idempotency_conflict/.test(code)) return "quote";
  return null;
}

// Team-only, unpublished draft. Freeze the exact run's evidence, never answers from a later configuration.
async function draft(database: Database, row: FirstBuildRequest) {
  const result = await database.query(`WITH started AS MATERIALIZED (SELECT clock_timestamp() AS at),
    answers AS (
      SELECT q.label, coalesce(a.choice,CASE WHEN a.probability>=0.5 THEN 'yes' ELSE 'no' END) AS answer,
        count(*) AS roots FROM signal_listening_answers a
      JOIN signal_listening_questions q ON q.id=a.question_id AND q.workspace_id=a.workspace_id
      JOIN signal_listening_runs r ON r.id=a.run_id AND r.workspace_id=a.workspace_id
      WHERE a.workspace_id=$1 AND a.run_id=$3 AND r.status='completed' AND r.kind='listening'
        AND r.plan->>'map_id'=$4::text
      GROUP BY q.id,q.label,2
    ), saved AS (
      UPDATE signal_first_builds b SET stage='study',run_id=$5,draft=jsonb_build_object(
        'version',1,'listening_run_id',$3::uuid,'sections',
        (SELECT jsonb_agg(answers ORDER BY label,roots DESC,answer) FROM answers)),
        lease=NULL,lease_until=NULL
      FROM started WHERE workspace_id=$1 AND lease=$2 AND stage='listening' AND run_id=$3
        AND EXISTS(SELECT FROM answers)
      RETURNING b.workspace_id,started.at
    ) INSERT INTO signal_pipeline_stage_timings(workspace_id,stage,run_id,status,queued_at,started_at,finished_at,items)
      SELECT workspace_id,'study',$5,'completed',at,at,clock_timestamp(),(SELECT count(*) FROM answers) FROM saved`,
  [row.workspace_id,row.lease,row.run_id,row.map_id,row.idempotency_key]);
  if(!result.rowCount) throw new Error("missing_listening_answers");
}

async function authorized(database: Database, row: FirstBuild) {
  const caps = await loadSignalWorkspaceCapabilitiesStoreV1({queryable:database,...row});
  return caps.can_request_processing && caps.can_edit_topics &&
    await signalAutomaticProcessingEnabledV1(database,row.workspace_id) &&
    Boolean((await database.query(`SELECT 1 FROM users u JOIN signal_workspace_features f ON f.workspace_id=$1
      WHERE u.id=$2 AND u.status='active' AND u.user_type='noisia_internal' AND f.feature='mass_labeling'`,
    [row.workspace_id,row.actor_user_id])).rowCount);
}

export async function readFirstBuildForTeam(database: Database, workspace_id:string, actor_user_id:string) {
  const caps=await loadSignalWorkspaceCapabilitiesStoreV1({queryable:database,workspace_id,actor_user_id});
  if(!caps.can_request_processing || !caps.can_edit_topics) return null;
  return (await database.query(`SELECT stage,stopped,draft FROM signal_first_builds
    WHERE workspace_id=$1 AND EXISTS(SELECT FROM users WHERE id=$2 AND user_type='noisia_internal' AND status='active')`,
  [workspace_id,actor_user_id])).rows[0] ?? null;
}

export async function readBuildPause(db: Pick<Pool,"query">, workspace: string) {
  if (!(await db.query("SELECT to_regclass('public.signal_first_builds') IS NOT NULL ready")).rows[0]?.ready) return null;
  return (await db.query<{stage:FirstBuildStage;code:Stop}>(`SELECT stopped_stage AS stage,stopped AS code
    FROM public.signal_first_builds WHERE workspace_id=$1 AND stopped IS NOT NULL`,[workspace])).rows[0] ?? null;
}

export async function resumeFirstBuild(database:Database,workspace_id:string,actor_user_id:string) {
  const client=await database.connect();
  try {
    await client.query("BEGIN");
    const caps=await loadSignalWorkspaceCapabilitiesStoreV1({queryable:client,workspace_id,actor_user_id,lock_authority:true});
    if(!caps.can_request_processing || !caps.can_edit_topics) {
      await client.query("ROLLBACK");
      return false;
    }
    // Keep the original run and request key. A failed provider receipt cannot be
    // retried by this button: its native stage must reconcile it first.
    const result=await client.query(`UPDATE public.signal_first_builds b
      SET actor_user_id=$2,stopped=NULL,stopped_stage=NULL,since=clock_timestamp(),attempts=0,
        dispatch_failures=0,due_at=clock_timestamp()
      WHERE workspace_id=$1 AND stopped IN ('policy','quote','ceiling','expired','attempts_exhausted')
        AND NOT superseded AND draft IS NULL AND lease IS NULL
        AND EXISTS(SELECT 1 FROM users WHERE id=$2 AND status='active' AND user_type='noisia_internal')
        AND NOT EXISTS(SELECT 1 FROM signal_pipeline_stage_timings t WHERE t.workspace_id=b.workspace_id
          AND t.stage=b.stage AND t.run_id=b.run_id AND t.finished_at IS NOT NULL AND t.status NOT IN ('completed','ready'))`,
    [workspace_id,actor_user_id]);
    await client.query("COMMIT");
    return result.rowCount===1;
  } catch(error) {
    await client.query("ROLLBACK").catch(()=>undefined);
    throw error;
  } finally {client.release();}
}

type Clock = {dispatch_failures:number;failure:string|null;status:string|null;finished:boolean;expired:boolean;items:string|null};
type Outcome = {stage:FirstBuildStage;stopped?:Stop;waiting?:true};

// Claim first, then join the clock. A missing clock cannot monopolize the head of the queue.
export async function advanceFirstBuild(database:Database,dispatch:FirstBuildDispatch):Promise<Outcome|null> {
  const row=(await database.query<FirstBuild & Clock>(`WITH candidate AS (
    SELECT workspace_id FROM signal_first_builds WHERE NOT superseded AND stopped IS NULL AND draft IS NULL
      AND due_at<=clock_timestamp() AND (lease IS NULL OR lease_until<clock_timestamp())
    ORDER BY due_at,workspace_id FOR UPDATE SKIP LOCKED LIMIT 1
  ), claimed AS (
    UPDATE signal_first_builds b SET lease=gen_random_uuid(),lease_until=clock_timestamp()+interval '10 minutes'
    FROM candidate c WHERE b.workspace_id=c.workspace_id RETURNING b.*
  ) SELECT b.*,t.status,t.items,t.finished_at IS NOT NULL finished,
    CASE WHEN b.stage='classification' THEN (SELECT error_code FROM signal_labeling_runs WHERE workspace_id=b.workspace_id AND id=b.run_id)
         WHEN b.stage='listening' THEN (SELECT error_code FROM signal_listening_runs WHERE workspace_id=b.workspace_id AND id=b.run_id)
    END failure,
    CASE WHEN b.since>=clock_timestamp()-interval '2 hours' THEN false
      WHEN t.run_id IS NULL THEN true
      WHEN b.stage='classification' THEN NOT EXISTS(
        SELECT FROM signal_mass_labeling_results d WHERE d.workspace_id=b.workspace_id
          AND d.map_id=b.map_id AND d.run_id=b.run_id AND d.status IN ('labeled','abstained')
          AND d.created_at>=clock_timestamp()-interval '2 hours')
      ELSE b.last_items IS NULL OR b.last_items=t.items END expired
    FROM claimed b LEFT JOIN signal_pipeline_stage_timings t
      ON t.workspace_id=b.workspace_id AND t.stage=b.stage AND t.run_id=b.run_id`)).rows[0];
  if(!row) return null;
  const key=[row.workspace_id,row.lease];
  const wait = async (clock=false,failed=false):Promise<Outcome> => {
    if(failed && row.dispatch_failures>=5)return stop(stages[stages.indexOf(row.stage)+1]!,"attempts_exhausted");
    await database.query(`UPDATE signal_first_builds b SET lease=NULL,lease_until=NULL,
      since=CASE WHEN $3 AND last_items IS DISTINCT FROM $4::bigint THEN clock_timestamp() ELSE since END,
      last_items=CASE WHEN $3 THEN $4::bigint ELSE last_items END,
      dispatch_failures=CASE WHEN $5 THEN dispatch_failures+1 ELSE 0 END,
      attempts=least(9,attempts+1),due_at=CASE WHEN $3 AND EXISTS(
        SELECT FROM signal_pipeline_stage_timings t WHERE t.workspace_id=b.workspace_id
        AND t.run_id=b.run_id AND t.stage=b.stage AND t.finished_at IS NOT NULL)
        THEN clock_timestamp() ELSE clock_timestamp()+least(300,power(2,attempts))*interval '1 second' END
      WHERE workspace_id=$1 AND lease=$2`,[...key,clock,row.items,failed]);
    return {stage:row.stage,waiting:true};
  };
  const stop = async (stage:FirstBuildStage,reason:Stop):Promise<Outcome> => {
    await database.query(`UPDATE signal_first_builds SET stopped=$3,stopped_stage=$4,lease=NULL,lease_until=NULL
      WHERE workspace_id=$1 AND lease=$2`,[...key,reason,stage]);
    return {stage,stopped:reason};
  };
  if(!row.finished) return row.expired ? stop(row.stage,row.status?"expired":"clock_missing") : wait(true);
  const provider=dispatchStop(new Error(row.failure??""));
  if(provider==="provider_balance"||provider==="provider_access")return stop(row.stage,provider);
  if(!["ready","completed"].includes(row.status!)) return stop(row.stage,row.status==="cap_reached"?"ceiling":"failed");
  const next=stages[stages.indexOf(row.stage)+1]!;
  const request={...row,next,idempotency_key:(next==="study"?"":"first-build-")+signalAutomaticRequestKeyV1("extension",row.workspace_id,`first/${row.batch_id}/${next}`)};
  let receipt:Awaited<ReturnType<FirstBuildDispatch>>;
  try {
    if(!await authorized(database,row)) return stop(next,"policy");
    if(next==="study") {
      await draft(database,request);
      return {stage:next};
    }
    if(next==="classification" && !(await database.query(
      "UPDATE signal_first_builds SET dispatch_key=$3 WHERE workspace_id=$1 AND lease=$2 AND lease_until>clock_timestamp()",
      [...key,request.idempotency_key])).rowCount) return null;
    receipt=await dispatch(request);
  } catch (error) {
    const reason=dispatchStop(error);
    return reason ? stop(next,reason) : wait(false,true);
  }
  if(receipt==="materializing") return wait();
  try {
    const saved=await database.query(`UPDATE signal_first_builds SET stage=$3,run_id=$4,dispatch_key=NULL,map_id=coalesce($5,map_id),
      due_at=clock_timestamp(),since=clock_timestamp(),dispatch_failures=0,attempts=0,last_items=NULL,lease=NULL,lease_until=NULL
      WHERE workspace_id=$1 AND lease=$2`,[...key,next,receipt.run_id,receipt.map_id??null]);
    return saved.rowCount ? {stage:next} : null;
  } catch {
    // A lost acknowledgement is never a provider rejection. If COMMIT succeeded
    // the lease fence makes this a no-op. Otherwise replay the same key.
    return wait(false,true);
  }
}
