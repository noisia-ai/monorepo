import {isDeepStrictEqual} from "node:util";
import {createHash,randomBytes} from "node:crypto";
import type {Pool,PoolClient} from "pg";
import {authorized,versionForPublication} from "./study-revisions";

export type Edition={manifest:Record<string,unknown>;snapshot:Buffer;fingerprint:string};
export type PublicationScope={actor:string;workspace:string;brand:string;organization:string;team:boolean};
type Spec={id:string;study:string;resolved:{page:unknown;stories?:unknown};pdf:Buffer;pptx:Buffer};
type Selection={
  study?:string;expectedRevision?:string;published?:{study:string;number:number};
  storyId?:string;clipSource?:string;
};
type Command={op:"publish";edition:Edition;spec?:Spec;version?:{id:string;pdf:Buffer;pptx:Buffer|null;source:string}}|{op:"share"|"revoke";email:string;clip?:string}|{op:"withdraw"}|{op:"read";token?:string;includeStories?:boolean;download?:"pdf"|"pptx"|"clip"};
export type ClipState="idle"|"rendering"|"failed"|"ready";
export type PublicationResult= {kind:"empty";ambiguous?:true}|{kind:"done"}|{kind:"reader";edition:Edition;legacyStudy?:string;spec?:{page:unknown;stories?:unknown;has_stories:boolean;study:string;revision:string};hasPresentation?:true;file?:Buffer;clip?:{source:string;state:ClipState;voiceUsed:boolean}}|{kind:"link";token:string};
const digest=(token:string)=>createHash("sha256").update(token).digest("hex");

// Re-evaluate the recipient and the original grant, including after a revoke/regrant.
async function access(db:PoolClient,s:PublicationScope,email:string){
  const rows=(await db.query<{id:string;grant_id:string;granted:string}>(`SELECT u.id,a.id grant_id,a.granted_at::text granted FROM users u
    JOIN user_brand_access a ON a.user_id=u.id AND a.brand_id=$2 AND a.revoked_at IS NULL
    WHERE lower(u.email)=lower($1) AND u.organization_id=$3 AND u.user_type='client'
    AND a.access_level IN ('read','comment','admin') FOR SHARE OF u,a`,[email,s.brand,s.organization])).rows;
  const match=rows[0];
  return rows.length===1 && match && await authorized(db,{...s,actor:match.id,team:false}) ? match : null;
}

async function withdraw(db:PoolClient,id:string){
  await db.query("UPDATE study_example_publications SET withdrawn_at=now() WHERE id=$1 AND withdrawn_at IS NULL",[id]);
  await db.query("UPDATE study_example_links SET revoked_at=now() WHERE publication_id=$1 AND revoked_at IS NULL",[id]);
}

// Called under the workspace advisory lock after validating the new revision.
// Retrying the same publication must not invalidate links already sent.
async function alreadyPublished(db:PoolClient,s:PublicationScope,study:string,revision:string){
  const old=(await db.query(`SELECT id,COALESCE(spec_revision_id,revision_id) revision
    FROM study_example_publications WHERE workspace_id=$1 AND brand_id=$2 AND organization_id=$3
      AND study_id=$4 AND withdrawn_at IS NULL`,[s.workspace,s.brand,s.organization,study])).rows[0];
  if(!old)return false;
  if(old.revision===revision)return true;
  await withdraw(db,old.id);
  return false;
}

async function run(db:PoolClient,s:PublicationScope,cmd:Command & Selection):Promise<PublicationResult|null>{
  if(!s.team && (cmd.op!=="read" || !cmd.token))return null;
  await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))",["study-example:"+s.workspace]);
  if(!await authorized(db,s))return null;
  const scope=[s.workspace,s.brand,s.organization];
  const enabled=process.env.NOISIA_STUDY_AGENT_ENABLED==="true" && process.env.NOISIA_AGENT_ENABLED==="true" &&
    process.env.NOISIA_AGENT_STUDIES_ENABLED==="true";
  if(cmd.op==="publish"){
    const {manifest,snapshot,fingerprint}=cmd.edition;
    const version=cmd.version;
    if(cmd.spec){
      const {id,study,resolved,pdf,pptx}=cmd.spec;
      if(!enabled || version || !s.team || !await authorized(db,s,true) ||
         !pdf.subarray(0,5).equals(Buffer.from("%PDF-")) || pptx.length<4 || pptx.readUInt32LE(0)!==0x04034b50 ||
         createHash("sha256").update(snapshot).digest("hex")!==fingerprint)return null;
      await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))",["composition:"+study]);
      const latest=(await db.query(`SELECT r.id FROM study_spec_revisions r JOIN signal_studies st
        ON st.id=r.study_id AND st.workspace_id=r.workspace_id WHERE r.workspace_id=$1 AND r.study_id=$2
        AND st.status='completed' AND st.step='published' AND NOT st.receipt ? 'discarded'
        ORDER BY r.revision DESC LIMIT 1`,[s.workspace,study])).rows[0];
      if(latest?.id!==id)return null;
      if(await alreadyPublished(db,s,study,id))return {kind:"done"};
      await db.query(`INSERT INTO study_example_publications
        (workspace_id,brand_id,organization_id,published_by,manifest,snapshot,fingerprint,spec_revision_id,
         resolved,spec_pdf,spec_pptx,spec_pdf_sha,spec_pptx_sha)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,sha256($10::bytea),sha256($11::bytea))`,
        [...scope,s.actor,manifest,snapshot,fingerprint,id,resolved,pdf,pptx]);
      return {kind:"done"};
    }
    if(version){
      const verified=await versionForPublication(db,s,version.id);
      if(!verified || !isDeepStrictEqual(verified.manifest,manifest) ||
         version.source!==fingerprint || (version.pptx!==null && (version.pptx.length<4 || version.pptx.readUInt32LE(0)!==0x04034b50)) ||
         !version.pdf.subarray(0,5).equals(Buffer.from("%PDF-")) ||
         createHash("sha256").update(snapshot).digest("hex")!==fingerprint)return null;
      if(await alreadyPublished(db,s,verified.study,version.id))return {kind:"done"};
    }else if(manifest.version===2 || manifest.version===3)return null;
    await db.query(`INSERT INTO study_example_publications
      (workspace_id,brand_id,organization_id,published_by,manifest,snapshot,fingerprint,revision_id,pdf,pdf_sha256,pptx,pptx_sha256,pptx_source)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,encode(sha256($9::bytea),'hex'),$10,encode(sha256($10::bytea),'hex'),$11)`,
      [...scope,s.actor,manifest,snapshot,fingerprint,version?.id??null,version?.pdf??null,version?.pptx??null,version?.pptx?version.source:null]);
    return {kind:"done"};
  }
  // Old links carry only a token. Resolve that exact grant before loading
  // the snapshot. An unqualified, ambiguous read opens the team catalog.
  const study=cmd.study??cmd.published?.study;
  const inputToken=cmd.op==="read"?cmd.token:undefined;
  const matches=(await db.query<{id:string;study_id:string|null;revision_id:string|null;spec:string|null;has_pptx:boolean}>(`
    SELECT p.id,p.study_id,p.revision_id,p.spec_revision_id spec,p.pptx_sha256 IS NOT NULL has_pptx
    FROM study_example_publications p
    WHERE p.workspace_id=$1 AND p.brand_id=$2 AND p.organization_id=$3 AND p.withdrawn_at IS NULL
      AND ($4::uuid IS NULL OR p.study_id=$4)
      AND ($5::uuid IS NULL OR COALESCE(p.spec_revision_id,p.revision_id)=$5)
      AND ($6::text IS NULL OR EXISTS (SELECT FROM study_example_links l WHERE l.publication_id=p.id
        AND l.digest=$6 AND l.recipient_id=$7 AND l.revoked_at IS NULL AND l.expires_at>clock_timestamp()))
      AND ($8::text IS NULL OR left(encode(sha256(convert_to('["story","'||p.study_id::text||'"]','UTF8')),'hex'),32)=$8)
      AND ($9::text IS NULL OR encode(sha256(convert_to(p.id::text,'UTF8')),'hex')=$9)
    LIMIT 2`,[...scope,study,cmd.expectedRevision,inputToken===undefined?null:digest(inputToken),s.actor,cmd.storyId,cmd.clipSource])).rows;
  const publication=matches.length===1?matches[0]:undefined;
  if(!publication)return s.team && cmd.op==="read" && !cmd.expectedRevision && !cmd.published && !inputToken &&
    !cmd.storyId && !cmd.clipSource && !study?{kind:"empty",...(matches.length>1?{ambiguous:true as const}:{})}:null;
  if(publication.spec && !enabled)return null;
  if(cmd.published && !(await db.query(`SELECT FROM ${publication.spec?"study_spec_revisions":"study_revisions"} WHERE id=$1 AND study_id=$2
    AND workspace_id=$3 AND revision=$4`,[publication.spec??publication.revision_id,cmd.published.study,s.workspace,cmd.published.number])).rowCount)return null;
  const id=publication.id;
  const clip=publication.revision_id?(await db.query<{state:ClipState;voice:boolean}>(`SELECT
      CASE WHEN state='rendering' AND started_at<clock_timestamp()-interval '8 minutes' THEN 'failed' ELSE state END state,
      voice_receipt IS NOT NULL voice FROM study_publication_clips c
      JOIN study_example_publications p ON p.id=c.publication_id AND p.fingerprint=c.source
      WHERE p.id=$1`,[id])).rows[0]:undefined;
  if(cmd.op==="read"){
    let allowed=s.team;
    if(!s.team){
      const link=await db.query<{include_clip:boolean}>(`SELECT l.include_clip FROM study_example_links l
        JOIN user_brand_access a ON a.id=l.access_id AND a.user_id=l.recipient_id
          AND a.revoked_at IS NULL AND a.granted_at=l.granted_at AND a.brand_id=$4
        WHERE l.publication_id=$1 AND l.recipient_id=$2 AND l.digest=$3
          AND l.revoked_at IS NULL AND l.expires_at>clock_timestamp()`,[id,s.actor,digest(cmd.token!),s.brand]);
      if(!link.rowCount)return null;
      allowed=!!link.rows[0]?.include_clip;
    }
    // The locked publication is immutable. Neither a download nor a share
    // depends on the existence of the transient serving projection.
    const edition=(await db.query<Edition>("SELECT manifest,snapshot,fingerprint FROM study_example_publications WHERE id=$1",[id])).rows[0];
    if(!edition)return null;
    if(publication.spec){
      if(cmd.download==="clip")return null;
      if(cmd.download){
        const fileSql=cmd.download==="pdf"?"spec_pdf":"spec_pptx";
        const file=(await db.query<{file:Buffer}>(`SELECT ${fileSql} AS file FROM study_example_publications
          WHERE id=$1 AND withdrawn_at IS NULL AND sha256(${fileSql})=${fileSql}_sha`,[id])).rows[0]?.file;
        return file?{kind:"reader",edition,file}:null;
      }
      const record=(await db.query(`SELECT p.resolved->'page' AS page,r.study_id AS study,r.id AS revision,
        CASE WHEN jsonb_typeof(p.resolved->'stories'->'stories')='array'
          THEN jsonb_array_length(p.resolved->'stories'->'stories') > 0 ELSE false END AS has_stories,
        CASE WHEN $2::boolean THEN p.resolved->'stories' END AS stories
        FROM study_example_publications p JOIN study_spec_revisions r ON r.id=p.spec_revision_id
        WHERE p.id=$1 AND p.withdrawn_at IS NULL`,[id,!!cmd.includeStories])).rows[0];
      if(!record)return null;
      return {kind:"reader",edition,spec:record,hasPresentation:true};
    }
    if(edition.manifest.version===3)return null;
    if(cmd.download){
      if(!publication.revision_id)return null;
      if(cmd.download==="clip" && (!allowed || clip?.state!=="ready"))return null;
      const sql=cmd.download==="clip"
        ? `SELECT mp4 AS file FROM study_publication_clips WHERE publication_id=$1 AND state='ready'
             AND encode(sha256(mp4),'hex')=checksum`
        :cmd.download==="pptx"
        ? `SELECT pptx AS file FROM study_example_publications WHERE id=$1 AND withdrawn_at IS NULL
             AND pptx_source=fingerprint AND encode(sha256(pptx),'hex')=pptx_sha256`
        : `SELECT pdf AS file FROM study_example_publications WHERE id=$1 AND withdrawn_at IS NULL
             AND encode(sha256(pdf),'hex')=pdf_sha256`;
      const file=(await db.query<{file:Buffer}>(sql,[id])).rows[0]?.file;
      return file?{kind:"reader",edition,file}:null;
    }
    const legacyStudy=s.team?publication.study_id:undefined;
    return {kind:"reader",edition,...(legacyStudy?{legacyStudy}:{}),...(publication.revision_id && allowed && (s.team || clip?.state==="ready")?
       {clip:{source:s.team?digest(id):"",state:clip?.state??"idle",voiceUsed:s.team && !!clip?.voice}}:{}),...(publication.has_pptx?{hasPresentation:true as const}:{})};
  }
  if(cmd.op==="withdraw"){
    await withdraw(db,id);
    return {kind:"done"};
  }
  if(cmd.op==="share" && cmd.clip!==undefined && (clip?.state!=="ready" || cmd.clip!==digest(id)))return null;
  const person=await access(db,s,cmd.email);
  if(!person)return null;
  await db.query("UPDATE study_example_links SET revoked_at=now() WHERE publication_id=$1 AND recipient_id=$2 AND revoked_at IS NULL",[id,person.id]);
  if(cmd.op==="revoke")return {kind:"done"};
  const token=randomBytes(32).toString("base64url");
  await db.query(`INSERT INTO study_example_links(digest,publication_id,recipient_id,access_id,shared_by,granted_at,expires_at,include_clip)
    VALUES($1,$2,$3,$4,$5,$6,now()+interval '7 days',$7)`,[digest(token),id,person.id,person.grant_id,s.actor,person.granted,cmd.clip!==undefined]);
  return {kind:"link",token};
}

export async function studyPublication(pool:Pick<Pool,"connect">,scope:PublicationScope,cmd:Command & Selection){
  const db=await pool.connect();
  try{
    await db.query("BEGIN");
    const result=await run(db,scope,cmd);
    await db.query("COMMIT");
    return result;
  }catch(error){
    await db.query("ROLLBACK");
    throw error;
  }finally{db.release();}
}

type ClipStep={op:"claim";voice:boolean}|{op:"save";lease:string;file:Buffer|null}
 | {op:"voice";lease:string;receipt:{reserved:number;requests:string[];status:"dispatched"|"complete"|"unknown"}};

// Reauthorize each transition, including between individual voice requests.
// Never hold the transaction open for a renderer or external service.
export async function clipStep(pool:Pick<Pool,"connect">,s:PublicationScope,source:string,step:ClipStep){
 if(!s.team)return null;
 const db=await pool.connect();
 try{
  await db.query("BEGIN");
  const current=await run(db,s,{op:"read",clipSource:source});
  if(current?.kind!=="reader" || current.clip?.source!==source ||
     ((step.op==="voice" || (step.op==="claim" && step.voice)) && !await authorized(db,s,true))){
    await db.query("ROLLBACK");return null;
  }
  const args=[s.workspace,s.actor,current.edition.fingerprint];
  if(step.op==="claim"){
   if(step.voice && current.clip.voiceUsed){await db.query("ROLLBACK");return null;}
   const row=(await db.query<{lease:string}>(`INSERT INTO study_publication_clips (publication_id,actor_id,source,state)
    SELECT id,$2,$3,'rendering' FROM study_example_publications
    WHERE workspace_id=$1 AND withdrawn_at IS NULL AND revision_id IS NOT NULL AND fingerprint=$3
      AND encode(sha256(convert_to(id::text,'UTF8')),'hex')=$4
    ON CONFLICT(publication_id) DO UPDATE SET actor_id=excluded.actor_id,lease=gen_random_uuid(),
      started_at=clock_timestamp(),state='rendering'
    WHERE study_publication_clips.state='failed' OR (study_publication_clips.state='rendering'
      AND study_publication_clips.started_at<clock_timestamp()-interval '8 minutes') RETURNING lease`,[...args,source])).rows[0];
   await db.query("COMMIT");
   return row?.lease??null;
  }
  const update=step.op==="voice"?"voice_receipt=$5::jsonb":
     "state=CASE WHEN $5::bytea IS NULL THEN 'failed' ELSE 'ready' END,mp4=$5::bytea,checksum=encode(sha256($5::bytea),'hex')";
  const changed=await db.query(`UPDATE study_publication_clips c SET ${update} FROM study_example_publications p
    WHERE c.publication_id=p.id AND p.workspace_id=$1 AND p.withdrawn_at IS NULL AND c.actor_id=$2
    AND c.source=$3 AND c.lease=$4 AND c.state='rendering'
    AND encode(sha256(convert_to(p.id::text,'UTF8')),'hex')=$6`,[...args,step.lease,step.op==="voice"?step.receipt:step.file,source]);
  await db.query("COMMIT");
  return changed.rowCount?step.lease:null;
 }catch(error){await db.query("ROLLBACK");throw error;}finally{db.release();}
}
