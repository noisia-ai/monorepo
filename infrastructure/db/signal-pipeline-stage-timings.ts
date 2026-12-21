import type { Pool } from "pg";
type Reader = Pick<Pool,"query">;

export type StageEvent = {
  id:string; workspace_id:string; run_id:string; stage:string; event:string;
  observed_at:Date; items:string; total:string|null; elapsed_ms:string; waiting_ms:string; cause:string|null;
};

export async function samplePipelineStages(db:Reader, _deliveryEnabled=true) {
  if (!(await db.query("SELECT to_regprocedure('public.signal_pipeline_sample_v1()') IS NOT NULL ready")).rows[0]?.ready) return;
  await db.query("SELECT public.signal_pipeline_sample_v1()");
  // Sampling and delivery can run on different replicas. Only acknowledgement
  // removes an event, even when this process has no delivery configuration.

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
  return (await db.query(`WITH recent AS MATERIALIZED (
    SELECT DISTINCT ON(stage) stage,run_id,status,items,total,
      (to_jsonb(t)->>'classified_count')::bigint classified_count,to_jsonb(t)->>'provider_stop' provider_stop,slow_samples,started_at,finished_at,provider_ms,database_ms,storage_ms,waiting_ms
    FROM public.signal_pipeline_stage_timings t WHERE workspace_id=$1 ORDER BY stage,queued_at DESC,run_id
  ), measured AS (
    SELECT r.stage,r.provider_stop, r.slow_samples,r.started_at,r.finished_at,r.provider_ms,r.database_ms,r.storage_ms,
      CASE WHEN r.finished_at IS NULL AND started_at IS NULL THEN 'queued' WHEN r.finished_at IS NULL THEN 'running'
        WHEN r.status IN ('completed','ready') THEN 'completed' ELSE 'stopped' END state,
      CASE WHEN stage='classification' THEN coalesce(r.classified_count,least(r.items,m.smoke_root_limit)) ELSE r.items END items,
      CASE WHEN stage='classification' THEN least(r.total,m.smoke_root_limit) ELSE r.total END total,
      CASE WHEN m.smoke_metrics->>'technical_failure'='false' THEN 'passed'
        WHEN m.smoke_metrics->>'technical_failure'='true' THEN 'failed'
        WHEN m.smoke_root_limit IS NOT NULL THEN 'testing' END trial,
      CASE WHEN stage='classification' AND r.finished_at IS NULL AND r.started_at IS NOT NULL
        AND win.seconds>=30 AND done.recent_count>0
        THEN done.recent_count*60.0/win.seconds END speed
    FROM recent r
    LEFT JOIN public.signal_mass_labeling_runs m ON r.stage='classification' AND m.workspace_id=$1 AND m.run_id=r.run_id
    CROSS JOIN LATERAL (SELECT least(300,extract(epoch FROM now()-r.started_at)) seconds) win
    LEFT JOIN LATERAL (
      SELECT count(*) recent_count
      FROM public.signal_mass_labeling_results d
      WHERE r.started_at IS NOT NULL AND r.finished_at IS NULL AND win.seconds>=30
        AND d.created_at>=now()-interval '5 minutes' AND d.created_at>=r.started_at
        AND d.workspace_id=$1 AND d.map_id=m.map_id AND d.run_id=r.run_id AND d.status IN ('labeled','abstained')
    ) done ON true
  ) SELECT stage,provider_stop,state status,trial,
    CASE WHEN state='stopped' AND items>=total THEN NULL ELSE items::float8 END items,
    total::float8 total,round(speed,1)::float8 rate,
    CASE WHEN speed>0 AND total>items THEN ceil((total-items)*60/speed)::float8 END remaining,
    CASE WHEN slow_samples>=3 AND finished_at IS NULL THEN
      CASE WHEN greatest(provider_ms,database_ms,storage_ms)=0 THEN 'waiting'
        WHEN provider_ms>=greatest(database_ms,storage_ms) THEN 'provider'
        WHEN database_ms>=storage_ms THEN 'database' ELSE 'storage' END END cause
    FROM measured ORDER BY array_position(ARRAY['import','preparation','vectors','map','extension','classification','listening','map_review','study'],stage)`,[workspaceId])).rows;
}
