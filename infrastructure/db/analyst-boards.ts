import { randomBytes } from "node:crypto";
import type { Pool } from "pg";
import { loadSignalWorkspaceCapabilitiesStoreV1 } from "./signal-workspace-capabilities";

type Scope={actor:string;brand:string;organization:string;workspace:string};
type Visibility="team"|"brand";
type Placement={key:string;version:number};
type Card={title:string;wide:boolean;definition:unknown};
export type BoardCommand=
  | {op:"list"}
  | {op:"read";key:string}
  | {op:"create";title:string;visibility:Visibility;card?:{title:string;definition:unknown}}
  | {op:"add";key:string;title:string;definition:unknown}
  | (Placement & ({op:"edit";visibility:Visibility;period:number;title:string}
     | {op:"delete"} | {op:"resize"|"remove";index:number}
     | {op:"rename";index:number;title:string} | {op:"move";index:number;delta:1|-1}));
type Item={key:string;title:string;editable:boolean;visibility:Visibility;period:number;version:number};
export type BoardSet={team:boolean;canCreate:boolean;items:Item[];board?:Item & {cards:Card[]}};
function requireBoard(ok:unknown):asserts ok {if(!ok)throw Error("board_unavailable");}

// Lock the user's actual authority through the commit. The request never chooses
// an owner, organization, or role. Card positions are relative to a locked version.
export async function boards(pool:Pool,s:Scope,cmd:BoardCommand):Promise<BoardSet>{
  const db=await pool.connect();
  try{
    await db.query("BEGIN");
    const caps=await loadSignalWorkspaceCapabilitiesStoreV1({queryable:db,actor_user_id:s.actor,
      workspace_id:s.workspace,lock_authority:true});
    const scope=[s.workspace,s.organization,s.brand,s.actor];
    const actor=(await db.query<{team:boolean;admin:boolean}>(`SELECT u.user_type='noisia_internal' team,
      u.user_type='client' AND u.primary_role='client_admin' admin
      FROM signal_workspaces w JOIN brands b ON b.id=w.brand_id AND b.organization_id=w.organization_id
      JOIN organizations o ON o.id=b.organization_id AND o.status='active'
      JOIN users u ON u.id=$4 AND u.status='active' AND (u.user_type='noisia_internal' OR u.organization_id=o.id)
      WHERE w.id=$1 AND w.organization_id=$2 AND b.id=$3`,scope)).rows[0];
    requireBoard(caps.can_view && actor);
    const team=actor.team, canCreate=team || (actor.admin && caps.can_edit_topics);
    const visibility=(v:Visibility)=>requireBoard(v==="brand" || (team && v==="team"));
    const items=async()=> (await db.query<Item>(`SELECT public_key AS key,title,visibility,period_days AS period,version,
      ($5::boolean OR (owner_id=$4 AND $6::boolean)) editable FROM analyst_boards
      WHERE workspace_id=$1 AND organization_id=$2 AND brand_id=$3 AND deleted_at IS NULL
        AND ($5 OR visibility='brand') ORDER BY updated_at DESC,public_key`,[...scope,team,canCreate])).rows;
    if(cmd.op==="list"){
      const result={team,canCreate,items:await items()};
      await db.query("COMMIT");
      return result;
    }
    requireBoard(cmd.op==="read" || canCreate);
    const key=cmd.op==="create"?randomBytes(15).toString("base64url"):cmd.key;
    if(cmd.op==="create"){
      visibility(cmd.visibility);
      await db.query(`INSERT INTO analyst_boards(workspace_id,organization_id,brand_id,owner_id,public_key,title,visibility)
        VALUES ($1,$2,$3,$4,$5,$6,$7)`,[...scope,key,cmd.title,cmd.visibility]);
    }
    const row=(await db.query<{id:string;editable:boolean;version:number}>(`SELECT id,version,($5::boolean OR (owner_id=$4 AND $6::boolean)) editable
      FROM analyst_boards WHERE workspace_id=$1 AND organization_id=$2 AND brand_id=$3 AND deleted_at IS NULL
      AND ($5 OR visibility='brand') AND public_key=$7 FOR UPDATE`,[...scope,team,canCreate,key])).rows[0];
    requireBoard(row && (cmd.op==="read" || row.editable));
    if ("version" in cmd)requireBoard(cmd.version===row.version);
    const id=row.id;
    const cards=async()=> (await db.query<Card>(`SELECT title,wide,definition FROM analyst_cards
      WHERE board_id=$1 AND deleted_at IS NULL ORDER BY position`,[id])).rows;
    const card=cmd.op==="add"?cmd:cmd.op==="create"?cmd.card:undefined;
    if(card){
      requireBoard(Buffer.byteLength(JSON.stringify(card.definition),"utf8")<=32768);
      await db.query(`INSERT INTO analyst_cards(board_id,position,title,definition)
        SELECT $1,count(*)::int,$2,$3 FROM analyst_cards WHERE board_id=$1 AND deleted_at IS NULL`,[id,card.title,card.definition]);
    }else if(cmd.op==="edit"){
      visibility(cmd.visibility);
      await db.query("UPDATE analyst_boards SET title=$2,visibility=$3,period_days=$4 WHERE id=$1",[id,cmd.title,cmd.visibility,cmd.period]);
    }else if(cmd.op==="delete"){
      await db.query("UPDATE analyst_cards SET position=NULL,deleted_at=now() WHERE board_id=$1 AND deleted_at IS NULL",[id]);
      await db.query("UPDATE analyst_boards SET deleted_at=now() WHERE id=$1",[id]);
    }else if("index" in cmd){
      const args=[id,cmd.index];
      if(cmd.op==="move"){
        requireBoard(cmd.delta===1 || cmd.delta===-1);
        requireBoard((await db.query(`UPDATE analyst_cards SET position=CASE WHEN position=$2 THEN $3 ELSE $2 END
          WHERE board_id=$1 AND position IN ($2,$3) AND deleted_at IS NULL`,[...args,cmd.index+cmd.delta])).rowCount===2);
      }else if(cmd.op==="remove"){
        requireBoard((await db.query("UPDATE analyst_cards SET position=NULL,deleted_at=now() WHERE board_id=$1 AND position=$2 AND deleted_at IS NULL",args)).rowCount);
        await db.query("UPDATE analyst_cards SET position=position-1 WHERE board_id=$1 AND position>$2 AND deleted_at IS NULL",args);
      }else if(cmd.op==="rename"){
        requireBoard((await db.query("UPDATE analyst_cards SET title=$3 WHERE board_id=$1 AND position=$2 AND deleted_at IS NULL",[...args,cmd.title])).rowCount);
      }else{
        requireBoard((await db.query("UPDATE analyst_cards SET wide=NOT wide WHERE board_id=$1 AND position=$2 AND deleted_at IS NULL",args)).rowCount);
      }
    }
    if(cmd.op!=="read" && cmd.op!=="create")await db.query("UPDATE analyst_boards SET version=version+1,updated_at=now() WHERE id=$1",[id]);
    const all=await items(), item=all.find(b=>b.key===key);
    const board=item && {...item,cards:await cards()};
    await db.query("COMMIT");
    return {team,canCreate,items:all,board};
  }catch(error){await db.query("ROLLBACK");throw error;}
  finally{db.release();}
}
