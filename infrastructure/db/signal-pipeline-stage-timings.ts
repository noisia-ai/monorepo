import type { Pool } from "pg";
type Reader = Pick<Pool,"query">;

export type StageEvent = {
  id:string; workspace_id:string; run_id:string; stage:string; event:string;
  observed_at:Date; items:string; total:string|null; elapsed_ms:string; waiting_ms:string; cause:string|null;
};

export async function samplePipelineStages(db:Reader, deliveryEnabled=true) {
  if (!(await db.query("SELECT to_regprocedure('public.signal_pipeline_sample_v1()') IS NOT NULL ready")).rows[0]?.ready) return;
  await db.query("SELECT public.signal_pipeline_sample_v1()");
  // Only transient pipeline telemetry. The usage ledger is required for cost reconciliation.
  if (!deliveryEnabled) {
    await db.query(`DELETE FROM public.signal_pipeline_stage_events WHERE id IN (
      SELECT id FROM public.signal_pipeline_stage_events WHERE available_at<=statement_timestamp()
      ORDER BY available_at LIMIT 1000 FOR UPDATE SKIP LOCKED
    )`);
  }
}

export async function leasePipelineEvents(db:Reader) {
  return (await db.query<StageEvent>(`WITH due AS (
    SELECT id FROM public.signal_pipeline_stage_events WHERE available_at<=clock_timestamp()
      ORDER BY available_at,id LIMIT 25 FOR UPDATE SKIP LOCKED
    )
    UPDATE public.signal_pipeline_stage_events e SET available_at=clock_timestamp()+interval '90 seconds'
      FROM due WHERE e.id=due.id RETURNING e.id,e.workspace_id,e.run_id,e.stage,e.event,
        e.observed_at,e.items,e.total,e.elapsed_ms,e.waiting_ms,e.cause`)).rows;
}
export async function acknowledgePipelineEvent(db:Reader,eventId:string) {
  await db.query("DELETE FROM public.signal_pipeline_stage_events WHERE id=$1",[eventId]);
}

// Caller resolves team and processing capabilities. Only stage aggregates are projected.
export async function readPipelineSteps(db:Reader,workspaceId:string) {
  if (!(await db.query("SELECT to_regclass('public.signal_pipeline_stage_timings') IS NOT NULL ready")).rows[0]?.ready) return [];
  return (await db.query(`WITH recent AS (
    SELECT DISTINCT ON(stage) stage,status,items,total,slow_samples,started_at,finished_at,provider_ms,database_ms,storage_ms,waiting_ms,
      extract(epoch FROM coalesce(finished_at,now())-started_at) seconds
    FROM public.signal_pipeline_stage_timings WHERE workspace_id=$1 ORDER BY stage,queued_at DESC
  ), measured AS (
    SELECT *,status IN ('running','processing') AND started_at IS NOT NULL AND finished_at IS NULL
      AND stage NOT IN ('extension','study') AND items>0 AND total>items AS measurable FROM recent
  ) SELECT stage,
    CASE WHEN finished_at IS NULL AND started_at IS NULL THEN 'queued' WHEN finished_at IS NULL THEN 'running'
      WHEN status IN ('completed','ready') THEN 'completed' ELSE 'stopped' END status,
    items::float8 items,total::float8 total,round(items*60/nullif(seconds,0))::float8 rate,
    CASE WHEN measurable THEN ceil(seconds*(total-items)/items)::float8 END remaining,
    CASE WHEN slow_samples>=3 AND measurable THEN
      CASE greatest(provider_ms,database_ms,storage_ms,waiting_ms)
        WHEN provider_ms THEN 'provider' WHEN database_ms THEN 'database' WHEN storage_ms THEN 'storage' ELSE 'waiting' END END cause
    FROM measured ORDER BY array_position(ARRAY['import','preparation','vectors','map','extension','classification','listening','study'],stage)`,[workspaceId])).rows;
}
