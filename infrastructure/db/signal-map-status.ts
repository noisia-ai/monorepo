import type { PoolClient } from "pg";

export type SignalMapStatus = "preparing" | "stopped" | "ready" | "none";

// For the three readers *inside* their authorized transaction. A readable catalog is still
// ready when a later attempt stops. The team home instead needs the latest attempt.
export async function mapStatusAfterAccess(client:Pick<PoolClient,"query">,workspace:string):Promise<SignalMapStatus> {
  const latest=await client.query<{status:string;served:boolean}>(`WITH recent AS (
    (SELECT status,queued_at AS at FROM signal_pipeline_stage_timings
      WHERE workspace_id=$1 AND stage IN ('preparation','vectors','map','classification','extension','listening')
      ORDER BY queued_at DESC LIMIT 1)
    UNION ALL
    (SELECT status,created_at AS at FROM signal_listening_cycles WHERE workspace_id=$1 ORDER BY created_at DESC LIMIT 1)
    UNION ALL
    (SELECT status,created_at AS at FROM signal_topic_catalog_executions
      WHERE workspace_id=$1 AND input_contract='workspace-topic-engine-v1' ORDER BY created_at DESC LIMIT 1)
  ) SELECT status,EXISTS (SELECT FROM signal_listening_cycles c JOIN signal_listening_rounds r ON r.cycle_id=c.id
    WHERE c.workspace_id=$1 AND c.status='completed') AS served
    FROM recent ORDER BY at DESC LIMIT 1`,[workspace]);
  const row=latest.rows[0];
  if(!row)return "none";
  if(["failed","canceled","cap_reached","stale","outcome_unknown","superseded"].includes(row.status))return "stopped";
  if(row.served && ["completed","ready"].includes(row.status))return "ready";
  return "preparing";
}
