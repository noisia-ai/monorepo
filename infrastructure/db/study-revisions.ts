import {createHash} from "node:crypto";
import type {Pool,PoolClient} from "pg";
import {loadSignalWorkspaceCapabilitiesStoreV1} from "./signal-workspace-capabilities";
import {studioMap} from "./signal-workspace-topics-serving";
import {businessFeature} from "./noisia-features";
import type {PublicationScope} from "./study-publication";

type Database=Pick<Pool,"connect">;
type Language="en-US"|"es-MX";
export async function authorized(db:PoolClient,s:PublicationScope,paid=false){
  const rights=await loadSignalWorkspaceCapabilitiesStoreV1({queryable:db,workspace_id:s.workspace,
    actor_user_id:s.actor,lock_authority:true});
  if(!rights.can_view || (paid && !rights.can_request_processing))return false;
  return !!(await db.query(`SELECT FROM signal_workspaces w
    JOIN brands b ON w.brand_id=b.id AND b.organization_id=w.organization_id
    JOIN organizations o ON o.id=w.organization_id AND o.status='active'
    JOIN users u ON u.id=$4 AND u.user_type=$5
    WHERE w.id=$1 AND w.brand_id=$2 AND w.organization_id=$3`,
    [s.workspace,s.brand,s.organization,s.actor,s.team?"noisia_internal":"client"])).rowCount;
}

const hash=(data:unknown)=>createHash("sha256").update(JSON.stringify(data)).digest("hex");
type Version={id:string;revision:number;document:unknown;manifest:Record<string,unknown>};
type Job={job:string;language:Language;source_digest:string;status:string};
type Original={url:string;text:string;platform:string;published_at:string};

// The exact brief revision that fed the guided book. Never use the most
// recent brief or another study just because it belongs to this workspace.
const candidates=`FROM signal_studies s
  JOIN brand_engagement_studies link ON link.study_id=s.id
  JOIN brand_engagements e ON e.id=link.engagement_id AND e.brand_id=$2 AND e.status<>'archived'
  JOIN brand_engagement_brief_revisions b ON b.engagement_id=e.id AND b.revision=link.brief_revision
  WHERE s.workspace_id=$1 AND s.status='completed' AND s.step='published'
    AND s.methodology ? 'author' AND s.output IS NOT NULL`;

async function material(db:PoolClient,s:PublicationScope,study:string){
  const row=(await db.query<{output:unknown;base_map_id:string;questions:string[];content_digest:string}>(`SELECT
    s.output,s.base_map_id,s.methodology#>'{author,brief,questions}' questions,b.content_digest
    ${candidates} AND s.id=$3 FOR SHARE OF s,b,e,link`,[s.workspace,s.brand,study])).rows[0];
  if(!row || !Array.isArray(row.questions) || !row.questions.length || !await studioMap(db,s.workspace,row.base_map_id))
    return null;
  // The measure is usable only while every root on this map can contribute
  // to client metrics. Check evidence, processing and source text separately.
  const collected=(await db.query<{total:number;allowed:number}>(`SELECT count(*)::int total,
    count(*) FILTER(WHERE r.metrics AND r.llm)::int allowed
    FROM signal_mass_labeling_items i LEFT JOIN signal_studio_roots r USING(workspace_id,root_id)
    WHERE i.workspace_id=$1 AND i.map_id=$2`,[s.workspace,row.base_map_id])).rows[0];
  if(!collected?.total || collected.allowed!==collected.total)return null;
  const originals=(await db.query<Original>(`WITH links AS (
      SELECT DISTINCT v->>'url' url FROM signal_studies s,
        jsonb_array_elements(s.output->'motives') m,jsonb_array_elements(m->'verbatims') v
      WHERE s.workspace_id=$1 AND s.id=$2
    ) SELECT m.url,m.text_clean AS text,m.platform,m.published_at::text
      FROM mentions m JOIN links l ON m.url=l.url
      JOIN signal_mass_labeling_items i ON i.workspace_id=m.workspace_id AND i.root_id=m.id AND i.map_id=$3
      JOIN signal_studio_roots r ON r.workspace_id=i.workspace_id AND r.root_id=i.root_id
      WHERE m.workspace_id=$1 AND r.metrics AND r.evidence AND r.llm AND r.text_valid
        AND m.text_clean IS NOT NULL AND m.platform IS NOT NULL AND m.published_at IS NOT NULL
        AND m.canonical_mention_id=m.id AND i.text=m.text_clean
      ORDER BY m.id LIMIT 256 FOR SHARE OF m`,[s.workspace,study,row.base_map_id])).rows;
  if(!originals.length)return null;
  const cut=hash([study,row,originals,collected.total]);
  return {cut,questions:row.questions,output:row.output,originals,collected:collected.total};
}

async function transaction<T>(pool:Database,s:PublicationScope,work:(db:PoolClient)=>Promise<T>){
  const db=await pool.connect();
  try{
    await db.query("BEGIN");
    await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))",["study-example:"+s.workspace]);
    const result=await work(db);
    await db.query("COMMIT");
    return result;
  }catch(error){
    await db.query("ROLLBACK");
    throw error;
  }finally{db.release();}
}

export function availableStudies(pool:Database,s:PublicationScope){
  return transaction(pool,s,async db=>{
    if(!s.team || !await authorized(db,s))return [];
    return (await db.query<{id:string;name:string}>(`SELECT s.id,s.name ${candidates}
      ORDER BY s.completed_at DESC,s.id LIMIT 50`,[s.workspace,s.brand])).rows;
  });
}

async function load(db:PoolClient,s:PublicationScope,study:string){
  const source=await material(db,s,study);
  if(!source)return null;
  const job=(await db.query<Job>(`SELECT id job,language,source_digest,status FROM study_writing_jobs
    WHERE workspace_id=$1 AND study_id=$2`,[s.workspace,study])).rows[0];
  if(job && job.source_digest!==source.cut)return null;
  const version=(await db.query<Version>(`SELECT id,revision,document,manifest FROM study_revisions
    WHERE workspace_id=$1 AND study_id=$2 ORDER BY revision DESC LIMIT 1`,[s.workspace,study])).rows[0];
  return {source,job,version};
}

export function readStudyDraft(pool:Database,s:PublicationScope,study:string){
  return transaction(pool,s,async db=>{
    if(!s.team || !await authorized(db,s))return null;
    return load(db,s,study);
  });
}

type Reservation={study:string;language:Language;cut:string;estimate:number;pricing:{model:string;cap:number}};
// Commit the reservation before sending. Losing the reply must never
// authorize a second paid call, even from another tab or with a fresh key.
export function reserveWriting(pool:Database,s:PublicationScope,args:Reservation){
  return transaction(pool,s,async db=>{
    if(!s.team || !await authorized(db,s,true) || !await businessFeature(db,"studies",s.organization))return null;
    const current=await load(db,s,args.study);
    if(!current || current.job || current.source.cut!==args.cut || args.estimate>args.pricing.cap)return null;
    return (await db.query<{id:string}>(`INSERT INTO study_writing_jobs
      (workspace_id,study_id,actor_id,language,model,pricing,reserved_micro_usd,cap_micro_usd,source_digest)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT DO NOTHING RETURNING id`,
      [s.workspace,args.study,s.actor,args.language,args.pricing.model,args.pricing,args.estimate,args.pricing.cap,args.cut])).rows[0]?.id??null;
  });
}

type Saved={document:unknown;manifest:Record<string,unknown>};
async function append(db:PoolClient,s:PublicationScope,study:string,job:string,parent:number,version:Saved){
  if(version.manifest.revision!==parent+1)throw Error("revision_conflict");
  await db.query(`INSERT INTO study_revisions(workspace_id,study_id,job_id,revision,parent,editor,document,manifest)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,[s.workspace,study,job,parent+1,parent||null,s.actor,version.document,version.manifest]);
}

// Settle even if rights were revoked in flight. Store no new content without
// a second authority and provenance check. Unknown deliveries stay reserved.
export function settleWriting(pool:Database,s:PublicationScope,study:string,job:string,
  receipt:({charge:number;model:string}&Record<string,unknown>)|null,version:Saved|null){
  return transaction(pool,s,async db=>{
    const held=(await db.query<{source_digest:string;reserved:number;model:string}>(`SELECT source_digest,reserved_micro_usd::int reserved,model
      FROM study_writing_jobs WHERE workspace_id=$1 AND study_id=$2 AND actor_id=$3 AND id=$4 AND status='dispatched' FOR UPDATE`,
      [s.workspace,study,s.actor,job])).rows[0];
    if(!held)return false;
    const allowed=version && receipt && held.model===receipt.model && receipt.charge<=held.reserved &&
      s.team && await authorized(db,s,true) && await businessFeature(db,"studies",s.organization) &&
      (await material(db,s,study))?.cut===held.source_digest;
    await db.query(`UPDATE study_writing_jobs SET status=$2,spent_micro_usd=$3,receipt=$4,settled_at=clock_timestamp()
      WHERE id=$1`,[job,allowed?"written":receipt?"rejected":"unknown",receipt?.charge??null,receipt]);
    if(!allowed || !version)return false;
    await append(db,s,study,job,0,version);
    return true;
  });
}

export function editStudyDraft(pool:Database,s:PublicationScope,study:string,parent:string,version:Saved){
  return transaction(pool,s,async db=>{
    if(!s.team || !await authorized(db,s))return false;
    const current=await load(db,s,study);
    if(!current?.version || current.version.id!==parent || current.job?.status!=="written")return false;
    await append(db,s,study,current.job.job,current.version.revision,version);
    return true;
  });
}

// Called only after the recipient/grant check. A published parent stays
// pinned if an editor later creates a private child.
export async function versionForDelivery(db:PoolClient,s:PublicationScope,id:string,publishing=false){
  const revision=(await db.query<{study_id:string;source_digest:string;manifest:Record<string,unknown>}>(`SELECT
    v.study_id,j.source_digest,v.manifest FROM study_revisions v
    JOIN study_writing_jobs j ON j.id=v.job_id AND j.status='written'
    WHERE v.workspace_id=$1 AND v.id=$2 AND (NOT $3::boolean OR NOT EXISTS(
      SELECT FROM study_revisions child WHERE child.workspace_id=v.workspace_id
        AND child.study_id=v.study_id AND child.revision>v.revision))`,[s.workspace,id,publishing])).rows[0];
  if(!revision || (await material(db,s,revision.study_id))?.cut!==revision.source_digest)return null;
  return revision.manifest;
}
