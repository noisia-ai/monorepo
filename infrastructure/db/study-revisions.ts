import {marketLanguage} from "./study-book/language";
import {pinnedThemeAllowed} from "./study-book/style-layers";
import {NOISIA_TEAM_ROLES_SQL_V1} from "./brand-common";
import {surveyComparison} from "./agent-survey-batches";
import {createHash} from "node:crypto";
import type {Pool,PoolClient} from "pg";
import {loadSignalWorkspaceCapabilitiesStoreV1} from "./signal-workspace-capabilities";
import {studyMapReady} from "./study-book/study-map";
import {businessFeature} from "./noisia-features";
import {signalContinuedCeilingMicroUsdV1} from "./signal-spend-ceiling";
import type {PublicationScope} from "./study-publication";

type Database=Pick<Pool,"connect">;
type Language="en-US"|"es-MX";
export async function authorized(db:PoolClient,s:PublicationScope,paid=false,lock=true){
  const rights=await loadSignalWorkspaceCapabilitiesStoreV1({queryable:db,workspace_id:s.workspace,
    actor_user_id:s.actor,lock_authority:lock});
  if(!rights.can_view || (paid && !rights.can_request_processing))return false;
  return !!(await db.query(`SELECT FROM signal_workspaces w
    JOIN brands b ON w.brand_id=b.id AND b.organization_id=w.organization_id
    JOIN organizations o ON o.id=w.organization_id AND o.status='active'
    JOIN users u ON u.id=$4 AND u.user_type=$5 AND u.status='active'
      AND (u.user_type='client' OR u.primary_role IN (${NOISIA_TEAM_ROLES_SQL_V1}))
    WHERE w.id=$1 AND w.brand_id=$2 AND w.organization_id=$3`,
    [s.workspace,s.brand,s.organization,s.actor,s.team?"noisia_internal":"client"])).rowCount;
}

const hash=(data:unknown)=>createHash("sha256").update(JSON.stringify(data)).digest("hex");
type Version={id:string;job_id:string;revision:number;document:unknown;manifest:Record<string,unknown>};
type Job={violations?:unknown;job:string;attempt:number;language:Language;source_digest:string;status:string};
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
  if(!row || !Array.isArray(row.questions) || !row.questions.length)return null;
  const current=(await db.query("SELECT map_id FROM signal_studio_maps WHERE workspace_id=$1",[s.workspace])).rows[0];
  if(!await studyMapReady(db,s.workspace,row.base_map_id,current?.map_id))return null;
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
  // Only the worker can bind a reading to a root. Legacy studies without
  // that binding remain readable but cannot establish a layer by substring.
  const layerPosts=(await db.query<{motive:string;layer:string;proof:string;text:string}>(`
    SELECT x.motive,x.layer,x.proof,m.text_clean AS text
    FROM signal_studies s
    CROSS JOIN LATERAL jsonb_to_recordset(s.state->'layer_sources') x(motive text,layer text,proof text,root_id uuid)
    JOIN mentions m ON m.workspace_id=s.workspace_id AND m.id=x.root_id
    JOIN signal_mass_labeling_items i ON i.workspace_id=s.workspace_id AND i.map_id=s.base_map_id AND i.root_id=x.root_id
    JOIN signal_studio_roots r ON r.workspace_id=s.workspace_id AND r.root_id=x.root_id
    WHERE s.workspace_id=$1 AND s.id=$2 AND r.metrics AND r.evidence AND r.llm AND r.text_valid
      AND m.id=m.canonical_mention_id AND strpos(m.text_clean,x.proof)>0 AND strpos(i.text,x.proof)>0
    ORDER BY x.motive,x.root_id,x.proof FOR SHARE OF m`,[s.workspace,study])).rows;
  const cut=hash([study,row,originals,layerPosts,collected.total]);
  return {cut,layerPosts,questions:row.questions,output:row.output,originals,collected:collected.total};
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
    return (await db.query<{id:string;name:string;published:boolean}>(`SELECT s.id,s.name,
      EXISTS(SELECT FROM study_example_publications pub
        WHERE pub.workspace_id=s.workspace_id AND pub.study_id=s.id AND pub.brand_id=e.brand_id
          AND pub.organization_id=$3 AND pub.withdrawn_at IS NULL) published
      ${candidates}
      ORDER BY s.completed_at DESC,s.id LIMIT 50`,[s.workspace,s.brand,s.organization])).rows;
  });
}

async function load(db:PoolClient,s:PublicationScope,study:string){
  const source=await material(db,s,study);
  if(!source)return null;
  // Resolve the editorial default outside material(): changing a brand's market
  // must not invalidate the evidence digest or translate a saved revision.
  const context=(await db.query<Budget & {countries:unknown;language?:Language}>(`SELECT
    st.spent_micro_usd::float8 spent,st.cap_micro_usd::float8 cap,
    st.cut->>'language' language,coalesce(st.cut#>'{market,countries}',to_jsonb(b.countries)) countries
    FROM signal_studies st JOIN brands b ON b.id=$3 AND b.organization_id=$4
    WHERE st.workspace_id=$1 AND st.id=$2`,[s.workspace,study,s.brand,s.organization])).rows[0];
  if(!context)return null;
  const {countries,language,...budget}=context;
  const defaultLanguage:Language=language??marketLanguage(countries);
  const job=(await db.query<Job>(`SELECT id job,attempt,language,source_digest,status,
    CASE WHEN status='rejected' THEN receipt->'violations' END AS violations FROM study_writing_jobs
    WHERE workspace_id=$1 AND study_id=$2 ORDER BY attempt DESC LIMIT 1`,[s.workspace,study])).rows[0];
  if(job && job.status!=="rejected" && job.source_digest!==source.cut)return null;
  const version=(await db.query<Version>(`SELECT id,job_id,revision,document,manifest FROM study_revisions
    WHERE workspace_id=$1 AND study_id=$2 ORDER BY revision DESC LIMIT 1`,[s.workspace,study])).rows[0];
  return {source,job,version,budget,defaultLanguage};
}

export function readStudyDraft(pool:Database,s:PublicationScope,study:string){
  return transaction(pool,s,async db=>{
    if(!s.team || !await authorized(db,s))return null;
    return load(db,s,study);
  });
}

type Budget={spent:number;cap:number};
type Reservation={study:string;language:Language;cut:string;estimate:number;pricing:{model:string;cap:number};
  previous?:string;resume?:boolean;parent?:string};

// Neither ceiling is a browser field. Continuing grants one server-sized
// tranche, bounded by the absolute study limit, in the same commit as :sent:.
export function writingBudget(budget:Budget,estimate:number,recipeLimit:number){
  const paused=estimate>recipeLimit || estimate>budget.cap-budget.spent;
  const cap=paused?Math.max(budget.cap,signalContinuedCeilingMicroUsdV1({
    spent_micro_usd:budget.spent,estimated_micro_usd:estimate,remaining_micro_usd:estimate
  })):budget.cap;
  return {paused,cap,possible:estimate<=cap-budget.spent};
}

export function reserveWriting(pool:Database,s:PublicationScope,args:Reservation){
  return transaction(pool,s,async db=>{
    if(!s.team || !await authorized(db,s,true) || !await businessFeature(db,"studies",s.organization))return null;
    const current=await load(db,s,args.study);
    if(!current || current.version?.id!==args.parent || current.job?.job!==args.previous || current.source.cut!==args.cut ||
      (current.job && current.job.status!=="rejected" && !(args.parent && current.job.status==="written")))return null;
    const budget=writingBudget(current.budget,args.estimate,args.pricing.cap);
    if(!budget.possible || budget.paused!==Boolean(args.resume))return null;
    const attempt=(current.job?.attempt??0)+1;
    return dispatchWriting(db,s,args,attempt,budget.cap);
  });
}

async function dispatchWriting(db:PoolClient,s:PublicationScope,args:Reservation,attempt:number,cap:number){
    const id=(await db.query<{id:string}>(`INSERT INTO study_writing_jobs
      (workspace_id,study_id,actor_id,language,model,pricing,reserved_micro_usd,cap_micro_usd,source_digest,attempt)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT DO NOTHING RETURNING id`,
      [s.workspace,args.study,s.actor,args.language,args.pricing.model,{...args.pricing,parent:args.parent},args.estimate,cap,args.cut,attempt])).rows[0]?.id;
    if(!id)throw Error('study_receipt_conflict');
    const marker={status:"dispatch",model:args.pricing.model,attempt,reserve:args.estimate,price:args.pricing,cost_micro_usd:0};
    const saved=await db.query(`UPDATE signal_studies SET cap_micro_usd=$3,updated_at=now(),
      state=jsonb_set(jsonb_set(state,'{answers}',COALESCE(state->'answers','{}'::jsonb)),ARRAY['answers',$4::text],$5::jsonb)
      WHERE workspace_id=$1 AND id=$2 AND status='completed' AND spent_micro_usd+$6<=$3
        AND NOT COALESCE(state->'answers','{}'::jsonb) ? $4::text`,
      [s.workspace,args.study,cap,"edition_xl:sent:"+attempt,marker,args.estimate]);
    if(saved.rowCount!==1)throw Error("study_receipt_conflict");
    return id;
}

type Saved={document:unknown;manifest:Record<string,unknown>};
async function append(db:PoolClient,s:PublicationScope,study:string,job:string,parent:number,version:Saved){
  if(version.manifest.revision!==parent+1)throw Error("revision_conflict");
  await db.query(`INSERT INTO study_revisions(workspace_id,study_id,job_id,revision,parent,editor,document,manifest)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,[s.workspace,study,job,parent+1,parent||null,s.actor,version.document,version.manifest]);
}

type WritingReceipt={charge:number;model:string;unused?:boolean}&Record<string,unknown>;
// Settle even if rights were revoked in flight. Store no new content without
// a second authority and provenance check. Unknown deliveries stay reserved.
export function settleWriting(pool:Database,s:PublicationScope,study:string,job:string,
  receipt:WritingReceipt|null,version:Saved|null){
  return transaction(pool,s,db=>settleIn(db,s,study,job,receipt,version));
}

// Close the first dispatch and transfer only its unused allowance in one
// transaction. Replays cannot claim an already settled or second dispatch.
export function correctWriting(pool:Database,s:PublicationScope,study:string,job:string,
  receipt:WritingReceipt,reserve:number){
  return transaction(pool,s,async db=>{
    const first=(await db.query<{attempt:number;language:Language;source_digest:string;model:string;
      reserved:number;cap:number;pricing:Reservation["pricing"] & {parent?:string;correction_of?:string}}>(`SELECT
      attempt,language,source_digest,model,reserved_micro_usd::float8 reserved,cap_micro_usd::float8 cap,pricing
      FROM study_writing_jobs WHERE workspace_id=$1 AND study_id=$2 AND actor_id=$3 AND id=$4 AND status='dispatched'
      FOR UPDATE`,[s.workspace,study,s.actor,job])).rows[0];
    if(!first||first.pricing.correction_of)return null;
    await settleIn(db,s,study,job,receipt,null);
    if(!s.team || receipt.unused || receipt.model!==first.model || !Number.isSafeInteger(receipt.charge) ||
      receipt.charge<0 || !Number.isSafeInteger(reserve) || reserve<1 || reserve>first.reserved-receipt.charge ||
      !await authorized(db,s,true) || !await businessFeature(db,"studies",s.organization))return null;
    const current=await load(db,s,study);
    if(!current || current.job?.job!==job || current.job.status!=="rejected" ||
      current.source.cut!==first.source_digest || current.version?.id!==first.pricing.parent ||
      current.budget.cap!==first.cap || current.budget.spent+reserve>first.cap)return null;
    const pricing={...first.pricing,correction_of:job};
    return dispatchWriting(db,s,{study,cut:first.source_digest,language:first.language,pricing,
      estimate:reserve,parent:first.pricing.parent},first.attempt+1,first.cap);
  });
}

async function settleIn(db:PoolClient,s:PublicationScope,study:string,job:string,
  receipt:WritingReceipt|null,version:Saved|null){
    const held=(await db.query<{source_digest:string;attempt:number;model:string;parent:string|null}>(`SELECT source_digest,attempt,model,pricing->>'parent' AS parent
      FROM study_writing_jobs WHERE workspace_id=$1 AND study_id=$2 AND actor_id=$3 AND id=$4 AND status='dispatched' FOR UPDATE`,
      [s.workspace,study,s.actor,job])).rows[0];
    if(!held)return false;
    // Settle even when a newer edit wins. Never overwrite it with a late rewrite.
    const parent=(await db.query<{id:string;revision:number}>(`SELECT id,revision FROM study_revisions
      WHERE workspace_id=$1 AND study_id=$2 ORDER BY revision DESC LIMIT 1`,[s.workspace,study])).rows[0];
    const allowed=(parent?.id??null)===held.parent && version && receipt && !receipt.unused && held.model===receipt.model &&
      s.team && await authorized(db,s,true) && await businessFeature(db,"studies",s.organization) &&
      (await material(db,s,study))?.cut===held.source_digest && await pinnedThemeAllowed(db,s,study,version);
    const status=allowed?"written":receipt?"rejected":"unknown";
    const suffix=!receipt?"unknown":receipt.unused?"unused":"billed";
    const key="edition_xl:"+suffix+":"+held.attempt;
    const marker={...receipt,status,attempt:held.attempt,cost_micro_usd:receipt?.charge??null};
    const charged=await db.query(`UPDATE signal_studies SET updated_at=now(),
      state=jsonb_set(state,ARRAY['answers',$3::text],$4::jsonb),spent_micro_usd=spent_micro_usd+$5,
      error_code=CASE WHEN $6 THEN 'study_author_delivery_unknown' ELSE NULL END
      WHERE workspace_id=$1 AND id=$2 AND state->'answers' ? $7::text AND NOT (state->'answers' ? $3::text)`,
      [s.workspace,study,key,marker,receipt?.charge??0,!receipt,"edition_xl:sent:"+held.attempt]);
    if(charged.rowCount!==1)throw Error("study_receipt_conflict");
    await db.query(`UPDATE study_writing_jobs SET status=$2,spent_micro_usd=$3,receipt=$4,
      settled_at=CASE WHEN $2='unknown' THEN NULL ELSE clock_timestamp() END WHERE id=$1`,
      [job,status,receipt?.charge??null,receipt]);
    if(!allowed || !version)return false;
    await append(db,s,study,job,parent?.revision??0,version);
    return true;
}

export function editStudyDraft(pool:Database,s:PublicationScope,study:string,parent:string,version:Saved){
  return transaction(pool,s,async db=>{
    if(!s.team || !await authorized(db,s))return false;
    const current=await load(db,s,study);
    if(!current?.version || current.version.id!==parent || !await pinnedThemeAllowed(db,s,study,version))return false;
    await append(db,s,study,current.version.job_id,current.version.revision,version);
    return true;
  });
}

// Only publication checks material and whether the revision is still current.
export async function versionForPublication(db:PoolClient,s:PublicationScope,id:string){
  const revision=(await db.query<{study_id:string;source_digest:string;survey:{batch:string;source:string;percent:number[]}|null;manifest:Record<string,unknown>}>(`SELECT
    v.study_id,j.source_digest,v.document->'survey' survey,v.manifest FROM study_revisions v
    JOIN study_writing_jobs j ON j.id=v.job_id AND j.status='written'
    WHERE v.workspace_id=$1 AND v.id=$2 AND NOT EXISTS(
      SELECT FROM study_revisions child WHERE child.workspace_id=v.workspace_id
        AND child.study_id=v.study_id AND child.revision>v.revision)`,[s.workspace,id])).rows[0];
  if(!revision || (await material(db,s,revision.study_id))?.cut!==revision.source_digest)return null;
  if(revision.survey){
    const active=await surveyComparison(db,s,revision.survey.batch).catch((e:unknown)=>{
      if(e instanceof Error && ["disabled","denied","survey_unavailable","survey_invalid"].includes(e.message))return null;
      throw e;
    });
    if(!active)return null;
    if(active.source!==revision.survey.source || hash(active.percent)!==hash(revision.survey.percent))return null;
  }
  return {study:revision.study_id, manifest:revision.manifest};
}

// Called only after the workspace guard and the actor-scoped study read.
// Completion is independent from publication. Both editors can issue an
// edition and withdrawing either one immediately removes it from the list.
export async function publishedStudyRows<T extends { id: string; status: string }>(
  db: Pick<Pool, "query">,
  scope: { workspace: string; organization: string; brand: string | null },
  studies: readonly T[],
) {
  const candidates = studies.filter(row => row.status === "completed");
  if (!scope.brand || !candidates.length) return [];
  const result = await db.query<{ study: string }>(
    `SELECT COALESCE(spec.study_id, legacy.study_id) AS study
       FROM study_example_publications p
       LEFT JOIN study_spec_revisions spec ON spec.id=p.spec_revision_id AND spec.workspace_id=p.workspace_id
       LEFT JOIN study_revisions legacy ON legacy.id=p.revision_id AND legacy.workspace_id=p.workspace_id
      WHERE p.workspace_id=$1 AND p.organization_id=$2 AND p.brand_id=$3 AND p.withdrawn_at IS NULL
        AND COALESCE(spec.study_id, legacy.study_id)=ANY($4::uuid[])`,
    [scope.workspace, scope.organization, scope.brand, candidates.map(row => row.id)]
  );
  const ids = new Set(result.rows.map(row => row.study));
  return candidates.filter(row => ids.has(row.id));
}
