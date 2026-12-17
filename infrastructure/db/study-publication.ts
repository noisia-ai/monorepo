import {isDeepStrictEqual} from "node:util";
import {createHash,randomBytes} from "node:crypto";
import type {Pool,PoolClient} from "pg";
import {authorized,versionForPublication} from "./study-revisions";

export type Edition={manifest:Record<string,unknown>;snapshot:Buffer;fingerprint:string};
export type PublicationScope={actor:string;workspace:string;brand:string;organization:string;team:boolean};
type Command={op:"publish";edition:Edition;version?:{id:string;pdf:Buffer;pptx:Buffer|null;source:string}}|{op:"share"|"revoke";email:string}|{op:"withdraw"}|{op:"read";token?:string;download?:"pdf"|"pptx"};
export type PublicationResult={kind:"empty"|"done"}|{kind:"reader";edition:Edition;hasPresentation?:true;file?:Buffer}|{kind:"link";token:string};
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

async function run(db:PoolClient,s:PublicationScope,cmd:Command & {expectedRevision?:string;published?:{study:string;number:number}}):Promise<PublicationResult|null>{
  if(!s.team && (cmd.op!=="read" || !cmd.token))return null;
  await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))",["study-example:"+s.workspace]);
  if(!await authorized(db,s))return null;
  const scope=[s.workspace,s.brand,s.organization];
  if(cmd.op==="publish"){
    const {manifest,snapshot,fingerprint}=cmd.edition;
    const version=cmd.version;
    if(version){
      if(!isDeepStrictEqual(await versionForPublication(db,s,version.id),manifest) ||
         version.source!==fingerprint || (version.pptx!==null && (version.pptx.length<4 || version.pptx.readUInt32LE(0)!==0x04034b50)) ||
         !version.pdf.subarray(0,5).equals(Buffer.from("%PDF-")) ||
         createHash("sha256").update(snapshot).digest("hex")!==fingerprint)return null;
    }else if(manifest.version===2)return null;
    await db.query(`INSERT INTO study_example_publications
      (workspace_id,brand_id,organization_id,published_by,manifest,snapshot,fingerprint,revision_id,pdf,pdf_sha256,pptx,pptx_sha256,pptx_source)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,encode(sha256($9::bytea),'hex'),$10,encode(sha256($10::bytea),'hex'),$11)`,
      [...scope,s.actor,manifest,snapshot,fingerprint,version?.id??null,version?.pdf??null,version?.pptx??null,version?.pptx?version.source:null]);
    return {kind:"done"};
  }
  const publication=(await db.query<{id:string;revision_id:string|null;has_pptx:boolean}>(`SELECT id,revision_id,pptx_sha256 IS NOT NULL has_pptx FROM study_example_publications
    WHERE workspace_id=$1 AND brand_id=$2 AND organization_id=$3 AND withdrawn_at IS NULL`,scope)).rows[0];
  if(!publication)return s.team && cmd.op==="read"?{kind:"empty"}:null;
  if(cmd.expectedRevision && cmd.expectedRevision!==publication.revision_id)return null;
  if(cmd.published && !(await db.query(`SELECT FROM study_revisions WHERE id=$1 AND study_id=$2
    AND workspace_id=$3 AND revision=$4`,[publication.revision_id,cmd.published.study,s.workspace,cmd.published.number])).rowCount)return null;
  const id=publication.id;
  if(cmd.op==="read"){
    if(!s.team){
      const link=await db.query(`SELECT FROM study_example_links l
        JOIN user_brand_access a ON a.id=l.access_id AND a.user_id=l.recipient_id
          AND a.revoked_at IS NULL AND a.granted_at=l.granted_at AND a.brand_id=$4
        WHERE l.publication_id=$1 AND l.recipient_id=$2 AND l.digest=$3
          AND l.revoked_at IS NULL AND l.expires_at>clock_timestamp()`,[id,s.actor,digest(cmd.token!),s.brand]);
      if(!link.rowCount)return null;
    }
    // The locked publication is immutable. Neither a download nor a share
    // depends on the existence of the transient serving projection.
    const edition=(await db.query<Edition>("SELECT manifest,snapshot,fingerprint FROM study_example_publications WHERE id=$1",[id])).rows[0];
    if(!edition)return null;
    if(cmd.download){
      if(!publication.revision_id)return null;
      const sql=cmd.download==="pptx"
        ? `SELECT pptx AS file FROM study_example_publications WHERE id=$1 AND withdrawn_at IS NULL
             AND pptx_source=fingerprint AND encode(sha256(pptx),'hex')=pptx_sha256`
        : `SELECT pdf AS file FROM study_example_publications WHERE id=$1 AND withdrawn_at IS NULL
             AND encode(sha256(pdf),'hex')=pdf_sha256`;
      const file=(await db.query<{file:Buffer}>(sql,[id])).rows[0]?.file;
      return file?{kind:"reader",edition,file}:null;
    }
    return {kind:"reader",edition,...(publication.has_pptx?{hasPresentation:true as const}:{})};
  }
  if(cmd.op==="withdraw"){
    await db.query("UPDATE study_example_publications SET withdrawn_at=now(),pdf=NULL,pptx=NULL WHERE id=$1",[id]);
    await db.query("UPDATE study_example_links SET revoked_at=now() WHERE publication_id=$1 AND revoked_at IS NULL",[id]);
    return {kind:"done"};
  }
  const person=await access(db,s,cmd.email);
  if(!person)return null;
  await db.query("UPDATE study_example_links SET revoked_at=now() WHERE publication_id=$1 AND recipient_id=$2 AND revoked_at IS NULL",[id,person.id]);
  if(cmd.op==="revoke")return {kind:"done"};
  const token=randomBytes(32).toString("base64url");
  await db.query(`INSERT INTO study_example_links(digest,publication_id,recipient_id,access_id,shared_by,granted_at,expires_at)
    VALUES($1,$2,$3,$4,$5,$6,now()+interval '7 days')`,[digest(token),id,person.id,person.grant_id,s.actor,person.granted]);
  return {kind:"link",token};
}

export async function studyPublication(pool:Pick<Pool,"connect">,scope:PublicationScope,cmd:Command & {expectedRevision?:string;published?:{study:string;number:number}}){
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
