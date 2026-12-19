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

const actions: Record<FirstBuildStage,string> = {
  import:"Revisa la importación y los permisos del equipo.",
  preparation:"Revisa el archivo de origen y reanuda la preparación.",
  vectors:"Revisa la disponibilidad y el límite de procesamiento antes de continuar los vectores.",
  map:"Revisa la categoría, el léxico y el límite antes de reanudar el mapa.",
  classification:"Revisa la prueba del mapa y su límite antes de reanudar la clasificación.",
  listening:"Revisa las preguntas y la selección del mapa antes de reanudar la escucha.",
  study:"Comprueba las respuestas de escucha antes de preparar el estudio."
};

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

// One lease per workspace. No transaction stays open while a service admits a job.
// The terminal trigger wakes only the matching receipt. Recheck after admission as the job may already be finished.
export async function advanceFirstBuild(database:Database, dispatch:FirstBuildDispatch):Promise<{stage:FirstBuildStage;stopped?:string}|null> {
  const row=(await database.query<FirstBuild & {status:string; finished:boolean; stale:boolean}>(`WITH candidate AS (
    SELECT workspace_id FROM signal_first_builds WHERE stopped IS NULL AND draft IS NULL
      AND due_at<=clock_timestamp() AND (lease IS NULL OR lease_until<clock_timestamp())
    ORDER BY due_at,workspace_id FOR UPDATE SKIP LOCKED LIMIT 1
  ) UPDATE signal_first_builds b SET lease=gen_random_uuid(),lease_until=clock_timestamp()+interval '10 minutes'
    FROM candidate c,signal_pipeline_stage_timings t
    WHERE b.workspace_id=c.workspace_id AND t.workspace_id=b.workspace_id AND t.stage=b.stage AND t.run_id=b.run_id
    RETURNING b.*,t.status,t.finished_at IS NOT NULL finished,
      t.finished_at<clock_timestamp()-interval '10 minutes' stale`)).rows[0];
  if(!row) return null;
  const key=[row.workspace_id,row.lease];
  const release = (delay:number) => database.query(`UPDATE signal_first_builds SET lease=NULL,lease_until=NULL,
    due_at=clock_timestamp()+$3*interval '1 second' WHERE workspace_id=$1 AND lease=$2`,[...key,delay]);
  const stop = async (reason:string) => {
    await database.query("UPDATE signal_first_builds SET stopped=$3,lease=NULL,lease_until=NULL WHERE workspace_id=$1 AND lease=$2",[...key,reason]);
    return {stage:row.stage,stopped:reason};
  }
  if(!row.finished) {
    // Do not overwrite a concurrent terminal wake with the safety poll.
    await database.query(`UPDATE signal_first_builds b SET lease=NULL,lease_until=NULL,
      due_at=CASE WHEN EXISTS(SELECT FROM signal_pipeline_stage_timings t WHERE t.workspace_id=b.workspace_id
        AND t.run_id=b.run_id AND t.stage=b.stage AND t.finished_at IS NOT NULL)
        THEN clock_timestamp() ELSE clock_timestamp()+interval '30 seconds' END
      WHERE workspace_id=$1 AND lease=$2`,key);
    return null;
  }
  if(!["ready","completed"].includes(row.status)) return stop(actions[row.stage]);
  const next=stages[stages.indexOf(row.stage)+1]!;
  const request={...row,next,idempotency_key:(next==="study"?"":"first-build-")+signalAutomaticRequestKeyV1("extension",row.workspace_id,`first/${row.batch_id}/${next}`)};
  try {
    if(!await authorized(database,row)) return stop("Revisa el procesamiento automático y los permisos de quien importó el archivo.");
    if(next==="study") await draft(database,request);
    else {
      const receipt=await dispatch(request);
      if(receipt==="materializing") {
        if(row.stale) return stop(actions[row.stage]);
        await release(1);
        return {stage:row.stage};
      }
      await database.query(`UPDATE signal_first_builds SET stage=$3,run_id=$4,map_id=coalesce($5,map_id),
        due_at=clock_timestamp(),since=clock_timestamp(),lease=NULL,lease_until=NULL WHERE workspace_id=$1 AND lease=$2`,
      [...key,next,receipt.run_id,receipt.map_id??null]);
    }
    return {stage:next};
  } catch {
    // Never retry an uncertain provider outcome or include a provider's text in a status.
    return stop(actions[next]);
  }
}
