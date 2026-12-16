import {createHash,randomBytes} from "node:crypto";
import type {Pool,PoolClient} from "pg";
import {loadSignalWorkspaceCapabilitiesStoreV1} from "./signal-workspace-capabilities";

export type Edition={manifest:Record<string,unknown>;snapshot:Buffer;fingerprint:string};
export type PublicationScope={actor:string;workspace:string;brand:string;organization:string;team:boolean};
type Command={op:"publish";edition:Edition}|{op:"share"|"revoke";email:string}|{op:"withdraw"}|{op:"read";token?:string};
export type PublicationResult={kind:"empty"|"done"}|{kind:"reader";edition:Edition}|{kind:"link";token:string};
const digest=(token:string)=>createHash("sha256").update(token).digest("hex");

async function authorized(db:PoolClient,s:PublicationScope){
  const rights=await loadSignalWorkspaceCapabilitiesStoreV1({queryable:db,workspace_id:s.workspace,
    actor_user_id:s.actor,lock_authority:true});
  if(!rights.can_view)return false;
  return !!(await db.query(`SELECT FROM signal_workspaces w
    JOIN brands b ON w.brand_id=b.id AND b.organization_id=w.organization_id
    JOIN organizations o ON o.id=w.organization_id AND o.status='active'
    JOIN users u ON u.id=$4 AND u.user_type=$5
    WHERE w.id=$1 AND w.brand_id=$2 AND w.organization_id=$3`,
    [s.workspace,s.brand,s.organization,s.actor,s.team?"noisia_internal":"client"])).rowCount;
}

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
    await db.query(`INSERT INTO study_example_publications
      (workspace_id,brand_id,organization_id,published_by,manifest,snapshot,fingerprint)
      VALUES($1,$2,$3,$4,$5,$6,$7)`,[...scope,s.actor,manifest,snapshot,fingerprint]);
    return {kind:"done"};
  }
  const publication=(await db.query<{id:string}>(`SELECT id FROM study_example_publications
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
    const edition=(await db.query<Edition>("SELECT manifest,snapshot,fingerprint FROM study_example_publications WHERE id=$1",[id])).rows[0];
    return edition?{kind:"reader",edition}:null;
  }
  if(cmd.op==="withdraw"){
    await db.query("UPDATE study_example_publications SET withdrawn_at=now() WHERE id=$1",[id]);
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
