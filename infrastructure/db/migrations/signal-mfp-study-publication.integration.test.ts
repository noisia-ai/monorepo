import assert from "node:assert/strict";
import test from "node:test";
import type { Pool, PoolClient } from "pg";

import { createHash } from "node:crypto";
import { studyJournal } from "../study-agent";
import { availableStudies, reserveWriting, readStudyDraft, editStudyDraft } from "../study-revisions";
import { studyPublication } from "../study-publication";
import { createProcessingPolicyIdentitiesV1 } from "./signal-processing-policy.fixture";

/**
 * Lets the functions under test open "their own" transaction on the test's
 * connection: each becomes a savepoint, so the invented rows are visible to
 * them and everything is rolled back at the end.
 */
function nested(scoped: PoolClient): Pick<Pool, "connect"> {
  let depth = 0;
  const client = {
    query: async (text: unknown, values?: unknown[]) => {
      if (text === "BEGIN") return scoped.query(`SAVEPOINT brand_engagement_${++depth}`);
      if (text === "COMMIT") return scoped.query(`RELEASE SAVEPOINT brand_engagement_${depth--}`);
      if (text === "ROLLBACK") return depth > 0 ? scoped.query(`ROLLBACK TO SAVEPOINT brand_engagement_${depth--}`) : undefined;
      return scoped.query(text as string, values as unknown[]);
    },
    release: () => undefined
  };
  return { connect: (async () => client) as unknown as Pool["connect"] };
}

test("only the intended live grant reads the frozen edition", {
  skip: process.env.NOISIA_MFP_PG_CI !== "true"
}, async () => {
  // Never a shared database: only a disposable PostgreSQL on this machine.
  assert.ok(["127.0.0.1", "localhost"].includes(new URL(process.env.DATABASE_URL ?? "postgresql://unset").hostname),
    "this test only runs against a local disposable PostgreSQL");
  const { openDatabase } = await import(new URL("../../../scripts/dev-corpus/guard.mjs", import.meta.url).href);
  const pool: Pool = await openDatabase(), scoped = await pool.connect();
  try {
    await scoped.query("BEGIN");
    const ids = await createProcessingPolicyIdentitiesV1({ database: pool, scoped });
    const database = nested(scoped);
    const scope={workspace:ids.first.workspace_id,brand:ids.first.brand_id,organization:ids.first.organization_id};
    const team={...scope,actor:ids.actors.internal,team:true};
    const reader={...scope,actor:ids.actors.viewer,team:false};
    const edition={manifest:{theme:{},kit:"test",recipe:[],html:"test",document:"test",language:"en-US"},
      snapshot:Buffer.from("demo"),fingerprint:"a".repeat(64)};
    const email=reader.actor+"@processing-policy.example.test";
    const share=async()=>{
      const result=await studyPublication(database,team,{op:"share",email});
      assert.ok(result?.kind==="link");
      return {op:"read" as const,token:result.token};
    };
    assert.equal(await studyPublication(database,{...reader,team:true},{op:"publish",edition}),null);
    assert.deepEqual(await studyPublication(database,team,{op:"publish",edition}),{kind:"done"});
    assert.equal(await studyPublication(database,reader,{op:"read"}),null);
    assert.equal(await studyPublication(database,reader,{op:"withdraw"}),null);
    assert.equal(await studyPublication(database,team,{op:"share",email:ids.actors.foreignAdmin+"@processing-policy.example.test"}),null);
    const one=await share();
    const db={...database,query:scoped.query.bind(scoped) as Pool["query"]};
    const thread="b".repeat(64);
    const journal=studyJournal(db,team,thread);
    const linkDigest=createHash("sha256").update(one.token).digest("hex");
    const visitor=studyJournal(db,{...reader,linkDigest},thread);
    assert.equal(await journal.save("0",{paid:false},null),"1");
    await assert.rejects(journal.save("0",{paid:true},null),/study_session_changed/);
    assert.deepEqual((await journal.read()).data,{paid:false});
    assert.equal((await visitor.read()).revision,"0");
    await assert.rejects(studyJournal(db,{...team,brand:ids.second.brand_id},thread).read(),/forbidden/);
    await assert.rejects(studyJournal(db,{...reader,linkDigest:"0".repeat(64)},thread).read(),/forbidden/);
    assert.equal(await studyPublication(database,team,{op:"share",email,expectedRevision:ids.second.brand_id}),null);
    assert.equal(await studyPublication(database,reader,{...one,download:"pptx"}),null);
    assert.equal(await studyPublication(database,reader,{...one,download:"pdf"}),null,"no file on historical examples");
    const inaccessible={study:ids.second.brand_id,cut:"0".repeat(64),estimate:100,language:"en-US" as const,
      pricing:{model:"synthetic",cap:150}};
    for(const scope of [reader,{...reader,team:true},{...team,organization:ids.second.organization_id}]){
      assert.deepEqual(await availableStudies(database,scope),[]);
      assert.equal(await readStudyDraft(database,scope,inaccessible.study),null);
      assert.equal(await reserveWriting(database,scope,inaccessible),null);
      assert.equal(await editStudyDraft(database,scope,inaccessible.study,ids.first.brand_id,{document:{},manifest:{}}),false);
    }
    assert.equal(await readStudyDraft(database,team,inaccessible.study),null);
    assert.equal(await reserveWriting(database,team,inaccessible),null);
    assert.equal(await studyPublication(database,team,{op:"publish",edition,version:{id:ids.second.brand_id,pdf:Buffer.from("%PDF-"),pptx:Buffer.from([80,75,3,4]),source:edition.fingerprint}}),null);
    assert.deepEqual(await studyPublication(database,reader,one),{kind:"reader",edition});
    assert.equal(await studyPublication(database,{...reader,actor:ids.actors.firstAdmin},one),null);
    assert.equal(await studyPublication(database,{...reader,brand:ids.second.brand_id},one),null);
    assert.equal(await studyPublication(database,reader,{...one,token:"wrong"}),null);
    const link=(await scoped.query("SELECT * FROM study_example_links WHERE recipient_id=$1",[reader.actor])).rows[0];
    assert.ok(link && !JSON.stringify(link).includes(one.token));
    await studyPublication(database,team,{op:"revoke",email});
    assert.equal(await studyPublication(database,reader,one),null);
    await assert.rejects(visitor.read(),/forbidden/);
    const two=await share();
    await scoped.query("UPDATE study_example_links SET issued_at=now()-interval '2 days',expires_at=now()-interval '1 day' WHERE recipient_id=$1",[reader.actor]);
    assert.equal(await studyPublication(database,reader,two),null);
    const three=await share();
    await scoped.query("UPDATE user_brand_access SET granted_at=now()-interval '1 day' WHERE user_id=$1",[reader.actor]);
    assert.equal(await studyPublication(database,reader,three),null);
    const four=await share();
    await scoped.query("UPDATE user_brand_access SET revoked_at=now() WHERE user_id=$1",[reader.actor]);
    assert.equal(await studyPublication(database,reader,four),null);
    await studyPublication(database,team,{op:"withdraw"});
    assert.equal((await scoped.query("SELECT 1 FROM study_example_links WHERE recipient_id=$1 AND revoked_at IS NULL",[reader.actor])).rowCount,0);
    await studyPublication(database,team,{op:"publish",edition});
    await scoped.query("UPDATE user_brand_access SET revoked_at=NULL WHERE user_id=$1",[reader.actor]);
    assert.equal(await studyPublication(database,reader,four),null);
  }finally{
    await scoped.query("ROLLBACK");
    scoped.release();
    await pool.end();
  }
});
