import {createHash} from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { loadSignalWorkspaceCapabilitiesStoreV1 } from "./signal-workspace-capabilities";

export type SurveyScope = {
  organization: string; brand: string; workspace: string; actor: string; batch: string;
};
export type SurveyBatch = { state: "withdrawn" } | {
  state: "staged" | "importing" | "ready";
  fingerprint: string; headers: string[]; pending: string[][];
  mapping?: { texto: string; puntuacion?: string };
  parts: { receipt: string; answers: { text: string; score?: number }[] }[];
};
export type SurveyStore = {
  transact<T>(scope: SurveyScope, operation: "read" | "write" | "classify",
    run: (current: SurveyBatch | undefined) => { result: T; save?: SurveyBatch }): Promise<T>;
};

// Caller owns the transaction. The lock covers the first insert as well as subsequent checkpoints.
export async function surveyTransaction<T>(client: PoolClient, scope: SurveyScope,
  operation: "read" | "write" | "classify", run: (current: SurveyBatch | undefined) => { result: T; save?: SurveyBatch }) {
  if (process.env.NOISIA_AGENT_TOOLS_ENABLED !== "true") throw Error("disabled");
  const params = [scope.organization, scope.brand, scope.workspace, scope.batch];
  await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [params.join("/")]);
  const caps = await loadSignalWorkspaceCapabilitiesStoreV1({
    queryable: client, actor_user_id: scope.actor, workspace_id: scope.workspace, lock_authority: true
  });
  const match = await client.query(
    `SELECT 1 FROM public.signal_workspaces w
      JOIN public.brands b ON b.id=w.brand_id AND b.organization_id=w.organization_id
      JOIN public.organizations o ON o.id=w.organization_id AND o.status='active'
      WHERE w.organization_id=$1 AND w.brand_id=$2 AND w.id=$3`, params.slice(0, 3));
  if (!match.rowCount || !caps.can_view || !caps.can_import_mentions ||
      (operation === "classify" && !caps.can_request_processing)) throw Error("denied");
  const row = await client.query<{ payload: SurveyBatch }>(
    `SELECT payload FROM public.agent_survey_batches
      WHERE organization_id=$1 AND brand_id=$2 AND workspace_id=$3 AND batch_key=$4 FOR UPDATE`, params);
  const { result, save } = run(row.rows[0]?.payload);
  if (save) {
    if (operation !== "write") throw Error("read_only");
    await client.query(
      `INSERT INTO public.agent_survey_batches(organization_id,brand_id,workspace_id,batch_key,payload)
        VALUES($1,$2,$3,$4,$5::jsonb)
        ON CONFLICT (organization_id,brand_id,workspace_id,batch_key)
        DO UPDATE SET payload=excluded.payload,updated_at=clock_timestamp()`, [...params, JSON.stringify(save)]);
  }
  return result;
}

export function surveyStore(pool: Pool): SurveyStore {
  return {
    async transact(scope, operation, run) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const result = await surveyTransaction(client, scope, operation, run);
        await client.query("COMMIT");
        return result;
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally { client.release(); }
    }
  };
}

export async function surveyComparison(db:PoolClient,s:Omit<SurveyScope,"batch">,key:string){
    return surveyTransaction(db,{actor:s.actor,workspace:s.workspace,brand:s.brand,organization:s.organization,batch:key},"read",row=>{
      if(row?.state!=="ready" || !row.mapping?.puntuacion)throw Error("survey_unavailable");
      const marks=row.parts.flatMap(part=>part.answers.flatMap(a=>a.score===undefined?[]:[a.score]));
      if(!marks.length || marks.some(v=>!Number.isInteger(v)||v<0||v>10))throw Error("survey_invalid");
      const counts=[marks.filter(v=>v>=9).length,marks.filter(v=>v>=7&&v<9).length,marks.filter(v=>v<7).length];
      const source=createHash("sha256").update(JSON.stringify([key,row.fingerprint,row.mapping,counts])).digest("hex");
      return {result:{batch:key,source,percent:counts.map(n=>Math.round(100*n/marks.length))}};
    });
}
