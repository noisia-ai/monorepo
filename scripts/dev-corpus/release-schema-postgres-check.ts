import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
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
  }finally{
    await db.query("ROLLBACK");
    db.release();
    await pool.end();
  }
});
