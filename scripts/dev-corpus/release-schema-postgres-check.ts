import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {checkStartup,checkConnectorStartup} from "../../infrastructure/db/runtime-environment.mjs";
import {main,openDatabase} from "./guard.mjs";

await main(async()=>{
  assert.equal(process.env.NOISIA_MFP_PG_CI,"true");
  const sql=await readFile(new URL("../release/schema-fingerprints.sql",import.meta.url),"utf8");
  const pool=await openDatabase();
  const db=await pool.connect();
  try{
    await db.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    await db.query("SET LOCAL search_path=pg_catalog, public, agent_read, extensions");
    const {rows}=await db.query(sql);
    assert.deepEqual((await db.query(sql)).rows,rows);
    for(const section of ["relations","columns","constraints","indexes","routines","triggers","extensions"]){
      assert.ok(rows.some((row:{section:string;objects:string;sha256:string})=>row.section===section && Number(row.objects)>0 && /^[a-f0-9]{64}$/u.test(row.sha256)));
    }
    console.log("Stable schema fingerprint groups",rows.length);
    // Use names only. These values never initialize an adapter or a connection.
    const fixture=(names:string[])=>Object.fromEntries(names.map(name=>[name,"synthetic-"+name]));
    const common=["DATABASE_URL","REDIS_URL"];
    checkStartup("studio",fixture([...common,"KINDE_CLIENT_ID","KINDE_CLIENT_SECRET","KINDE_ISSUER_URL",
      "KINDE_SITE_URL","KINDE_POST_LOGIN_REDIRECT_URL","KINDE_POST_LOGOUT_REDIRECT_URL"]));
    const worker={...fixture([...common,"NOISIA_CONNECTOR_QUEUE_NAMESPACE","MONID_API_KEY","SENTIONE_FREE_API_KEY"]),
      NOISIA_CONNECTORS_ENABLED:"true",NOISIA_CONNECTOR_TRAFFIC_ENABLED:"true"};
    checkStartup("worker",worker);
    assert.equal(await checkConnectorStartup(worker,db),true);
    console.log("Migrated schema startup checks: studio and worker passed");
  }finally{
    await db.query("ROLLBACK");
    db.release();
    await pool.end();
  }
});
