import {isDeepStrictEqual} from "node:util";
import {createHash,randomBytes} from "node:crypto";
import type {Pool,PoolClient} from "pg";
import {authorized,versionForDelivery} from "./study-revisions";

export type Edition={manifest:Record<string,unknown>;snapshot:Buffer;fingerprint:string};
export type PublicationScope={actor:string;workspace:string;brand:string;organization:string;team:boolean};
type Command={op:"publish";edition:Edition;version?:{id:string;pdf:Buffer}}|{op:"share"|"revoke";email:string}|{op:"withdraw"}|{op:"read";token?:string;download?:boolean};
export type PublicationResult={kind:"empty"|"done"}|{kind:"reader";edition:Edition;pdf?:Buffer}|{kind:"link";token:string};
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

async function run(db:PoolClient,s:PublicationScope,cmd:Command):Promise<PublicationResult|null>{
  if(!s.team && (cmd.op!=="read" || !cmd.token))return null;
  await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))",["study-example:"+s.workspace]);
  if(!await authorized(db,s))return null;
  const scope=[s.workspace,s.brand,s.organization];
  if(cmd.op==="publish"){
    const {manifest,snapshot,fingerprint}=cmd.edition;
    const version=cmd.version;
    if(version){
      if(!isDeepStrictEqual(await versionForDelivery(db,s,version.id,true),manifest) ||
         !version.pdf.subarray(0,5).equals(Buffer.from("%PDF-")) ||
         createHash("sha256").update(snapshot).digest("hex")!==fingerprint)return null;
    }else if(manifest.version===2)return null;
    await db.query(`INSERT INTO study_example_publications
      (workspace_id,brand_id,organization_id,published_by,manifest,snapshot,fingerprint,revision_id,pdf,pdf_sha256)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,encode(sha256($9::bytea),'hex'))`,
      [...scope,s.actor,manifest,snapshot,fingerprint,version?.id??null,version?.pdf??null]);
    return {kind:"done"};
  }
  const publication=(await db.query<{id:string;revision_id:string|null}>(`SELECT id,revision_id FROM study_example_publications
    WHERE workspace_id=$1 AND brand_id=$2 AND organization_id=$3 AND withdrawn_at IS NULL`,scope)).rows[0];
  if(!publication)return s.team && cmd.op==="read"?{kind:"empty"}:null;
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
    const pinned=publication.revision_id?await versionForDelivery(db,s,publication.revision_id):null;
    if(publication.revision_id && !pinned)return null;
    const edition=(await db.query<Edition>("SELECT manifest,snapshot,fingerprint FROM study_example_publications WHERE id=$1",[id])).rows[0];
    if(!edition || (pinned && !isDeepStrictEqual(pinned,edition.manifest)))return null;
    if(cmd.download){
      if(!pinned)return null;
      const file=(await db.query<{pdf:Buffer}>(`SELECT pdf FROM study_example_publications WHERE id=$1
        AND withdrawn_at IS NULL AND encode(sha256(pdf),'hex')=pdf_sha256`,[id])).rows[0];
      return file?{kind:"reader",edition,pdf:file.pdf}:null;
    }
    return {kind:"reader",edition};
  }
  if(cmd.op==="withdraw"){
    await db.query("UPDATE study_example_publications SET withdrawn_at=now() WHERE id=$1",[id]);
    await db.query("UPDATE study_example_links SET revoked_at=now() WHERE publication_id=$1 AND revoked_at IS NULL",[id]);
    return {kind:"done"};
  }
  if(cmd.op==="share" && publication.revision_id && !await versionForDelivery(db,s,publication.revision_id))return null;
  const person=await access(db,s,cmd.email);
  if(!person)return null;
  await db.query("UPDATE study_example_links SET revoked_at=now() WHERE publication_id=$1 AND recipient_id=$2 AND revoked_at IS NULL",[id,person.id]);
  if(cmd.op==="revoke")return {kind:"done"};
  const token=randomBytes(32).toString("base64url");
  await db.query(`INSERT INTO study_example_links(digest,publication_id,recipient_id,access_id,shared_by,granted_at,expires_at)
    VALUES($1,$2,$3,$4,$5,$6,now()+interval '7 days')`,[digest(token),id,person.id,person.grant_id,s.actor,person.granted]);
  return {kind:"link",token};
}

export async function studyPublication(pool:Pick<Pool,"connect">,scope:PublicationScope,cmd:Command){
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
