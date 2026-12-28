import type { PoolClient } from "pg";

type Client = Pick<PoolClient, "query">;

// Only use a derivative backed by the very same source schema. A missing
// lens or a partial installation keeps the live segment fence in place.
export async function overviewZone(client: Client, workspace: string) {
  const zone = await client.query<{zone:string}>(`SELECT w.timezone zone FROM signal_workspaces w
    JOIN pg_class facts ON facts.oid='signal_topic_facts'::regclass
    JOIN pg_class bins ON bins.oid=to_regclass('signal_topic_day_bins') AND bins.relnamespace=facts.relnamespace
    JOIN pg_class lens ON lens.oid=to_regclass('signal_mass_labeling_root_segments') AND lens.relnamespace=facts.relnamespace
    WHERE w.id=$1`, [workspace]);
  return zone.rows[0]?.zone;
}

// Retain the whole membership set. Summing one count per label would
// double-count roots in a group and change both of the comparison periods.
export async function moveOverview(client: Client, workspace:string, slot:string, zone:string,
  roots:string[] | null, subtract:boolean) {
  if (roots?.length===0) return;
  const grouped=`WITH grouped AS (
    SELECT jsonb_build_array(day,platform,country,lang,category_focus,names_category,topic_keys) cell,n,amount
    FROM (
      SELECT ((published_at AT TIME ZONE $3)::date-date '2000-01-01') AS day,platform,country,lang,
        category_focus,names_category,topic_keys,count(*) n,sum(amount) amount
      FROM signal_topic_facts WHERE workspace_id=$1 AND map_id=$2 AND metrics AND conversation
        AND published_at IS NOT NULL ${roots?"AND root_id=ANY($4::uuid[])":""}
      GROUP BY 1,2,3,4,5,6,7
    ) counted
  )`;
  const params=[workspace,slot,zone,...(roots?[roots]:[])];
  if(subtract) {
    const moved=await client.query(`${grouped}, changed AS (
      UPDATE signal_topic_day_bins b SET mentions=b.mentions-g.n,amount=b.amount-g.amount
      FROM grouped g WHERE b.workspace_id=$1 AND b.map_id=$2 AND md5(b.cell::text)=md5(g.cell::text) AND b.cell=g.cell
      RETURNING b.mentions,b.cell
    ) SELECT count(*)=(SELECT count(*) FROM grouped) complete,
        array_agg(md5(cell::text)) FILTER(WHERE mentions=0) empty FROM changed`,params);
    if (!moved.rows[0].complete) throw new Error("topic_day_bins_incomplete");
    if (moved.rows[0].empty) await client.query(`DELETE FROM signal_topic_day_bins WHERE workspace_id=$1
      AND map_id=$2 AND mentions=0 AND md5(cell::text)=ANY($3::text[])`,[workspace,slot,moved.rows[0].empty]);
    return;
  }
  // The hash bounds the index width. A collision must abort publication.
  await client.query(`${grouped} INSERT INTO signal_topic_day_bins AS b(workspace_id,map_id,cell,mentions,amount)
    SELECT $1,$2,cell,n,amount FROM grouped
    ON CONFLICT(workspace_id,map_id,(md5(cell::text))) DO UPDATE SET
      mentions=CASE WHEN b.cell=excluded.cell THEN b.mentions+excluded.mentions END,amount=b.amount+excluded.amount`,params);
}

export const dayBins = `(SELECT date '2000-01-01'+(cell->>0)::int AS day,cell->>1 platform,cell->>2 country,
    cell->>3 lang,cell->>4 category_focus,(cell->>5)::boolean names_category,
    ARRAY(SELECT jsonb_array_elements_text(cell->6)) topic_keys,b.mentions,b.amount
  FROM signal_topic_day_bins b JOIN signal_topic_fact_states s USING(workspace_id,map_id)
  WHERE b.workspace_id=$1 AND (s.dependencies->>'published')::uuid=$2 AND s.dependencies->>'zone'=$8::text)`;
