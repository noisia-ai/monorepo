import type {Pool} from "pg";

import {defaultEnabled,type Feature} from "./feature-keys";
export {featureKeys,type Feature} from "./feature-keys";
export type Change = {organization:string|null;feature:Feature;enabled:boolean|null};
export type Receipt = {organization:string|null;at:string;feature:Feature;amount:string};
type Reader = Pick<Pool,"query">;

export async function searchOrganization(db:Reader,workspace:string) {
  const {rows}=await db.query<{organization_id:string}>(
    "SELECT organization_id FROM signal_workspaces WHERE id=$1",[workspace]);
  return rows[0]?.organization_id;
}

export async function businessFeature(db:Reader, feature:Feature, organization:string|null) {
  const result = await db.query<{enabled:boolean}>(`SELECT enabled FROM noisia_features
    WHERE feature=$1 AND (organization_id=$2 OR organization_id IS NULL)
    ORDER BY organization_id NULLS LAST LIMIT 1`,[feature,organization]);
  return result.rows[0]?.enabled ?? defaultEnabled(feature);
}

export async function changeBusinessFeature(pool:Pool, actor:string, input:Change) {
  const {organization,feature,enabled}=input;
  if (organization===null && enabled===null) throw Error("invalid_default");
  const db=await pool.connect();
  try {
    await db.query("BEGIN");
    await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))",["feature:"+feature+":"+organization]);
    // Recheck after waiting on the switch. Hold the actor row until commit
    // so a concurrent suspension or role change cannot overtake the write.
    const admin=await db.query(`SELECT id FROM users WHERE id=$1 AND status='active'
      AND user_type='noisia_internal' AND primary_role='noisia_admin' FOR SHARE`,[actor]);
    if(!admin.rows.length)throw Error("feature_forbidden");
    const current=(await db.query<{enabled:boolean}>(`SELECT enabled FROM noisia_features
      WHERE feature=$1 AND organization_id IS NOT DISTINCT FROM $2 FOR UPDATE`,[feature,organization])).rows[0];
    const previous=current?.enabled ?? (organization===null ? defaultEnabled(feature) : null);
    if (previous!==enabled) {
      if(enabled===null) await db.query("DELETE FROM noisia_features WHERE feature=$1 AND organization_id=$2",[feature,organization]);
      else await db.query(`INSERT INTO noisia_features (feature,organization_id,enabled) VALUES ($1,$2,$3)
        ON CONFLICT (organization_id,feature) DO UPDATE SET enabled=excluded.enabled`,[feature,organization,enabled]);
      await db.query(`INSERT INTO noisia_feature_changes (actor_id,organization_id,feature,previous_value,next_value)
        VALUES ($1,$2,$3,$4,$5)`,[actor,organization,feature,previous,enabled]);
    }
    await db.query("COMMIT");
  } catch(error) {
    await db.query("ROLLBACK");
    throw error;
  } finally { db.release(); }
}

export async function readBusinessSettings(db:Reader) {
  const organizations=(await db.query<{id:string;name:string}>(`SELECT id,coalesce(display_name,legal_name) AS name
    FROM organizations ORDER BY name,id`)).rows;
  const settings=(await db.query<Change>("SELECT organization_id AS organization,feature,enabled FROM noisia_features")).rows;
  return {organizations,settings,...await readSpending(db,{page:0})};
}

export type SpendingRequest={page:number;detail?:{organization:string|null;month:string}};
export type Spending={receipts:Receipt[];more:boolean};

export async function readSpending(db:Reader,{page,detail}:SpendingRequest):Promise<Spending>{
  if(!Number.isSafeInteger(page)||page<0||page>1_000_000)throw Error("invalid_page");
  // Only settled amounts. A managed session reports cumulative cents, never sum its intermediate snapshots.
  const {questions,search,chats,settled}=(await db.query(`SELECT
    to_regclass('public.study_agent_sessions') IS NOT NULL AS chats,
    to_regclass('public.study_agent_receipts') IS NOT NULL AS settled,
    to_regclass('public.brand_question_receipts') IS NOT NULL AS questions,
    to_regclass('public.mention_query_receipts') IS NOT NULL AS search`)).rows[0];
  const charges=`WITH charges AS (
      SELECT w.organization_id AS organization,'connectors' AS feature,r.micro_usd AS amount,r.received_at AS stamp
        FROM signal_connector_receipts r JOIN signal_connector_attempts a ON a.id=r.attempt_id
        JOIN signal_workspaces w ON w.id=a.workspace_id
      UNION ALL
      SELECT w.organization_id,'studies',s.spent_micro_usd,coalesce(s.completed_at,s.updated_at)
        FROM signal_studies s JOIN signal_workspaces w ON w.id=s.workspace_id
        WHERE s.status IN ('completed','failed','canceled') AND s.spent_micro_usd>0
      UNION ALL
      SELECT b.organization_id,'onboarding',charge.cents*10000,j.updated_at
        FROM onboarding_agent_sessions j JOIN brand_onboarding_conversations c ON c.id=j.conversation_id
        LEFT JOIN brands b ON b.id=c.brand_id
        CROSS JOIN LATERAL (SELECT max(v::numeric) cents FROM jsonb_each_text(j.journal->'receipts') AS x(k,v)
          WHERE v ~ '^[0-9]+$') charge WHERE charge.cents IS NOT NULL
      ${chats ? `UNION ALL SELECT j.organization_id,j.feature,coalesce(charge.cents,0)*10000+coalesce((j.journal->>'reviewSpent')::numeric,0),j.updated_at
        FROM study_agent_sessions j CROSS JOIN LATERAL (
          SELECT max(v::numeric) cents FROM jsonb_each_text(j.journal->'receipts') AS x(k,v)
          WHERE v ~ '^[0-9]+$') charge WHERE charge.cents IS NOT NULL OR (j.journal->>'reviewSpent')::numeric>0` : ""}
      ${settled ? `UNION ALL SELECT organization_id,feature,trim_scale(cents*10000),settled_at FROM study_agent_receipts` : ""}
      ${search ? `UNION ALL SELECT w.organization_id,'search',r.micro_usd,r.created_at
        FROM public.mention_query_receipts r JOIN signal_workspaces w ON w.id=r.workspace_id
        WHERE r.state='done' AND r.micro_usd IS NOT NULL` : ""}
      ${questions ? `UNION ALL SELECT w.organization_id,'questions',r.amount_micro_usd,r.updated_at
        FROM brand_question_receipts r JOIN brand_question_accounts a USING(scope_hash)
        JOIN signal_workspaces w ON w.id=a.workspace_id WHERE r.state IN ('done','invalid')` : ""}
    ) `;
  const stamp=`to_char(stamp AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"')`;
  if(detail){
    const size=25;
    const {rows}=await db.query<Receipt>(charges+`SELECT organization,feature,amount::text,${stamp} AS at
      FROM charges WHERE organization IS NOT DISTINCT FROM $1::uuid
        AND stamp>=($2::date::timestamp AT TIME ZONE 'UTC')
        AND stamp<(($2::date+interval '1 month') AT TIME ZONE 'UTC')
      ORDER BY stamp DESC,feature,amount LIMIT $3 OFFSET $4`,
      [detail.organization,detail.month+"-01",size+1,page*size]);
    return {receipts:rows.slice(0,size),more:rows.length>size};
  }
  // Page complete month/organization groups, never individual transactions.
  const size=20;
  const {rows}=await db.query<Receipt & {position:string}>(charges+`, totals AS (
    SELECT organization,to_char(stamp AT TIME ZONE 'UTC','YYYY-MM') AS at,feature,sum(amount)::text AS amount
    FROM charges GROUP BY 1,2,3
  ), ranked AS (
    SELECT *,dense_rank() OVER(ORDER BY at DESC, organization NULLS LAST) AS position FROM totals
  ) SELECT * FROM ranked WHERE position>$1 AND position<=$2 ORDER BY position,feature`,
    [page*size,(page+1)*size+1]);
  return {receipts:rows.filter(row=>Number(row.position)<=(page+1)*size),
    more:rows.some(row=>Number(row.position)>(page+1)*size)};
}

export type Usage = {
  id:string; observed_at:Date; feature:string; profile:string|null; profile_version:number|null;
  model:string|null; actor_id:string|null; organization_id:string|null; brand_id:string|null; workspace_id:string|null;
  estimated_cents:string|null; actual_cents:string|null; paused:boolean;
};

export async function leaseUsage(db:Reader){
  return (await db.query<Usage>(`UPDATE noisia_usage_events SET retry_at=now()+interval '2 minutes'
    WHERE id IN (SELECT id FROM noisia_usage_events WHERE sent_at IS NULL
      AND retry_at<=now() ORDER BY retry_at,id LIMIT 25 FOR UPDATE SKIP LOCKED)
    RETURNING id,observed_at,feature,profile,profile_version,model,actor_id,organization_id,brand_id,
      workspace_id,estimated_cents,actual_cents,paused`)).rows;
}

export async function sentUsage(db:Reader,id:string){
  await db.query("UPDATE noisia_usage_events SET sent_at=now() WHERE id=$1 AND sent_at IS NULL",[id]);
}

// Estimates are per-step upper bounds. A balance can cover several operations,
// so adding these reservations would overstate the monthly cost.
export async function readUsage(db:Reader,page:number){
  if(!Number.isSafeInteger(page)||page<0||page>1_000_000)throw Error("invalid_page");
  const {rows}=await db.query<{month:string;organization_id:string|null;organization:string|null;brand:string|null;feature:string;
    actual:string|null;pauses:string;pending:string}>(`
    WITH totals AS (
      SELECT to_char(observed_at AT TIME ZONE 'UTC','YYYY-MM') AS month,organization_id,brand_id,feature,
        sum(actual_cents)::text actual,
        count(DISTINCT session_digest) FILTER(WHERE paused) pauses,count(*) FILTER(WHERE actual_cents IS NULL) pending
      FROM noisia_usage_events GROUP BY 1,2,3,4
      ORDER BY 1 DESC,2,3,4 LIMIT 51 OFFSET $1
    )
    SELECT t.*,coalesce(o.display_name,o.legal_name) organization,b.name brand
    FROM totals t LEFT JOIN organizations o ON o.id=t.organization_id
    LEFT JOIN brands b ON b.id=t.brand_id AND b.organization_id=t.organization_id
    ORDER BY t.month DESC,t.organization_id,t.brand_id,t.feature`,[page*50]);
  return {rows:rows.slice(0,50),more:rows.length>50};
}
