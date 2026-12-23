import { randomUUID } from "node:crypto";
import test from "node:test";
import assert from "node:assert/strict";
import type { Pool } from "pg";
import { seed } from "../migrations/signal-import-finalization.synthetic.fixture";

test("Analyst boards on the migrated schema",{
  skip:process.env.NOISIA_MFP_PG_CI!=="true" || process.env.GITHUB_ACTIONS!=="true",timeout:90000,
},async t=>{
  const url=new URL(process.env.DATABASE_URL!);
  assert.ok(["127.0.0.1","localhost"].includes(url.hostname));
  assert.equal(url.pathname,"/noisia_mfp_ci");
  const {openDatabase}=await import(new URL("../../../scripts/dev-corpus/guard.mjs",import.meta.url).href);
  const db:Pool=await openDatabase(),c=await db.connect();
  try{
    const s=await seed(c),other=await seed(c);
    await t.test("both tables deny the public API",async()=>{
      const tables=await c.query(`select relrowsecurity,has_table_privilege('anon',oid,'select,insert,update,delete') a,
        has_table_privilege('authenticated',oid,'select,insert,update,delete') b
        from pg_class where relnamespace='public'::regnamespace and relname in ('analyst_boards','analyst_cards')`);
      assert.deepEqual(tables.rows,Array(2).fill({relrowsecurity:true,a:false,b:false}));
    });
    const {boards}=await import("../analyst-boards");
    async function member(role:string,org=s.organization){
      const actor=randomUUID();
      await c.query("insert into users(id,email,user_type,primary_role,organization_id,status) values($1,$2,'client',$3,$4,'active')",[actor,actor+"@example.invalid",role,org]);
      await c.query("insert into user_brand_access(user_id,brand_id,access_level,granted_by_user_id) values($1,$2,$3,$4)",[actor,s.brand,role==="client_admin"?"admin":"read",s.actor]);
      return {...s,actor};
    }
    const admin=await member("client_admin"),viewer=await member("client_viewer"),alien=await member("client_admin",other.organization);
    const create={op:"create" as const,title:"Customer voice",visibility:"team" as const};
    const own=await boards(db,s,create);
    const key=own.board!.key;
    const read={op:"read" as const,key};
    const list={op:"list" as const};
    const definition={plan:{intent:"summary",period:"screen",country:"MX",network:"",term:"",chart:"line"},
      filters:{start:"2026-12-01",end:"2026-12-12",country:"MX",segment:"conversation",focus:"default"}};
    await t.test("private by default, owner and fresh organization and brand grants",async()=>{
      assert.equal(own.board!.period,30);
      assert.deepEqual((await boards(db,admin,list)).items,[]);
      await assert.rejects(boards(db,viewer,read));
      await assert.rejects(boards(db,admin,create));
      await assert.rejects(boards(db,viewer,{...create,visibility:"brand"}));
      await assert.rejects(boards(db,{...s,organization:other.organization},read));
      await assert.rejects(boards(db,{...s,brand:other.brand},list));
      await assert.rejects(boards(db,other,read));
      await assert.rejects(boards(db,alien,list));
    });
    await t.test("a second brand in this organization needs its own grant even for an administrator",async()=>{
      const brand=randomUUID();
      await c.query(`INSERT INTO brands(id,organization_id,slug,name,display_name,countries,status)
        VALUES($1,$2,$3,'Second','Second',ARRAY['MX']::char(2)[],'active')`,[brand,s.organization,"second-"+brand]);
      const workspace=(await c.query("select id from signal_workspaces where brand_id=$1",[brand])).rows[0].id;
      const second={...s,brand,workspace},client={...admin,brand,workspace};
      const secondKey=(await boards(db,second,{...create,visibility:"brand"})).board!.key;
      await assert.rejects(boards(db,client,{...read,key:secondKey}));
      await assert.rejects(boards(db,admin,{...read,key:secondKey}));
      await c.query("insert into user_brand_access(user_id,brand_id,access_level,granted_by_user_id) values($1,$2,'read',$3)",[admin.actor,brand,s.actor]);
      const allowed=await boards(db,client,list);
      assert.deepEqual(allowed.items.map(x=>x.key),[secondKey]);
      assert.equal(allowed.canCreate,false);
      await assert.rejects(boards(db,client,{...create,visibility:"brand"}));
      await assert.rejects(boards(db,client,read));
    });
    const add={op:"add" as const,key,title:"Daily",definition};
    await t.test("ordered definitions only, resize, move and reject stale layout changes",async()=>{
      for(const title of ["Daily","Topics","Networks"])await boards(db,s,{...add,title});
      const before=(await boards(db,s,read)).board!;
      assert.deepEqual(before.cards.map(v=>v.title),["Daily","Topics","Networks"]);
      assert.deepEqual(before.cards[0]!.definition,definition);
      const move={op:"move" as const,key,version:before.version,index:1,delta:-1 as const};
      const moved=(await boards(db,s,move)).board!;
      await assert.rejects(boards(db,s,move));
      const wide=(await boards(db,s,{op:"resize",key,version:moved.version,index:0})).board!;
      assert.deepEqual(wide.cards.map(v=>v.title),["Topics","Daily","Networks"]);
      assert.equal(wide.cards[0]!.wide,true);
      const changed=await boards(db,s,{op:"edit",version:wide.version,key,period:0,title:"Shared",visibility:"brand"});
      assert.equal(changed.board!.period,0);
    });
    await t.test("brand viewers read, admins create for the brand, cross-owner edits and revocation fail",async()=>{
      const board=(await boards(db,viewer,read)).board!;
      assert.equal(board.editable,false);
      assert.equal(board.cards.length,3);
      await assert.rejects(boards(db,viewer,add));
      await assert.rejects(boards(db,admin,add));
      const shared=(await boards(db,admin,{...create,visibility:"brand"})).board!;
      assert.equal(shared.editable,true);
      assert.equal((await boards(db,s,list)).items.length,2);
      assert.equal((await boards(db,viewer,list)).items.length,2);
      await assert.rejects(boards(db,admin,{op:"edit",key:shared.key,version:shared.version,visibility:"team",period:7,title:"Private"}));
      await c.query("update user_brand_access set revoked_at=now() where user_id=$1",[admin.actor]);
      await assert.rejects(boards(db,admin,{...read,key:shared.key}));
      await assert.rejects(boards(db,admin,{...add,key:shared.key}));
    });
    await t.test("two connections cannot overwrite the same version",async()=>{
      const current=(await boards(db,s,read)).board!;
      const writes=await Promise.allSettled(["A","B"].map(title=>boards(db,s,{op:"rename",key,version:current.version,index:0,title})));
      assert.equal(writes.filter(x=>x.status==="fulfilled").length,1);
      assert.equal((await boards(db,s,read)).board!.version,current.version+1);
    });
    await t.test("owner lookups are indexed",async()=>{
      assert.ok((await c.query(`SELECT FROM pg_indexes WHERE schemaname='public' AND tablename='analyst_boards'
        AND indexdef LIKE '%(owner_id)%'`)).rowCount);
    });
    await t.test("a position cannot be reused until its card is removed",async()=>{
      const duplicate=()=>c.query(`INSERT INTO analyst_cards(board_id,position,title,definition)
        SELECT id,0,'Duplicate',$2 FROM analyst_boards WHERE public_key=$1`,[key,definition]);
      await assert.rejects(duplicate(),{code:"23505"});
    });
    await t.test("the server caps UTF-8 definitions before inserting even the first card",async()=>{
      const huge={...definition,filters:{term:"ñ".repeat(17000)}};
      await assert.rejects(boards(db,s,{...add,definition:huge}),/board_unavailable/);
      await assert.rejects(boards(db,s,{...create,card:{title:"Bad",definition:huge}}),/board_unavailable/);
      await assert.rejects(c.query(`INSERT INTO analyst_cards(board_id,position,title,definition)
        SELECT id,30,'Bad',$2 FROM analyst_boards WHERE public_key=$1`,[key,huge]),{code:"23514"});
    });
    await t.test("soft deletion removes a card then its board from every reader",async()=>{
      const current=(await boards(db,s,read)).board!;
      const next=(await boards(db,s,{op:"remove",key,index:0,version:current.version})).board!;
      assert.equal(next.cards.length,2);
      const appended=(await boards(db,s,add)).board!;
      assert.equal(appended.cards.length,3);
      await boards(db,s,{op:"delete",key,version:appended.version});
      await assert.rejects(boards(db,s,read));
      await assert.rejects(boards(db,viewer,read));
      assert.equal((await c.query("select count(*)::int n from analyst_cards c join analyst_boards b on b.id=c.board_id where b.public_key=$1 and b.deleted_at is not null and c.deleted_at is not null",[key])).rows[0].n,4);
    });
  }finally{c.release();await db.end();}
});
