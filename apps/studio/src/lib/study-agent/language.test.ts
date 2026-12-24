import assert from "node:assert/strict";
import test from "node:test";
import { runtime } from "./compose";
import { session, type StudyDataContext } from "../study-data/scope";
import { marketLanguage } from "@noisia/db/study-book/language";
import { studyBriefLanguage, studyCreateInputSchemaV1 } from "../data-os/signal-study-api";

test("single-choice answers override the market, bilingual briefs leave it in place",()=>{
  const resolve=(answer:unknown,countries:string[])=>studyBriefLanguage({deliverable_language:answer})??marketLanguage(countries);
  assert.equal(resolve(["english"],["MX"]),"en-US");
  assert.equal(resolve("spanish",["US"]),"es-MX");
  assert.equal(resolve(["both"],["MX"]),"es-MX");
  assert.equal(resolve(undefined,["CO"]),"es-MX");
  assert.equal(resolve([],["US"]),"en-US");
});

test("Nuevo estudio accepts only a supported edition language",()=>{
  const input={name:"Demo",idempotency_key:"synthetic-retry",subject:{kind:"own_brand",name:"Demo",
    own_brand:"Demo",category:"Water",competitors:[],alternatives:[]}};
  for (const language of ["es-MX","en-US"])
    assert.equal(studyCreateInputSchemaV1.safeParse({...input,language}).success,true);
  assert.equal(studyCreateInputSchemaV1.safeParse({...input,language:"invalid"}).success,false);
});

test("the same unit session and edition survive a handoff between opposite UI languages",async t=>{
  for (const flag of ["NOISIA_STUDY_AGENT_ENABLED","NOISIA_AGENT_ENABLED","NOISIA_AGENT_STUDIES_ENABLED"]){
    const previous=process.env[flag];
    process.env[flag]="true";
    t.after(()=>{if(previous===undefined) delete process.env[flag];else process.env[flag]=previous;});
  }
  for (const language of ["es-MX","en-US"] as const) {
    const db={release(){},async query(sql:string){
      if (sql.includes("workspace.status workspace_status"))return {rows:[{workspace_status:"active",brand_status:"active",
        actor_status:"active",user_type:"noisia_internal",primary_role:"analyst"}]};
      if (sql.includes("JOIN users u ON u.id"))return {rowCount:1};
      if (sql.includes("st.cut->>"))return {rows:[{language,countries:["MX"],today:"2026-12-21",
        map:"map",currentMap:"map",start:"2026-01-01",end:"2026-12-01"}]};
      if (sql.includes("s.projection,s.interests"))return {rows:[{interests:[]}]};
      if (sql.includes("bool_and"))return {rows:[{ok:true}]};
      if (/^(?:BEGIN|COMMIT|ROLLBACK|SET LOCAL)/.test(sql))return {rows:[]};
      throw Error("unexpected query");
    }};
    for (const locale of ["en-US","es-MX"] as const) {
      const actorId="editor-"+locale;
      const ctx:StudyDataContext={database:{connect:async()=>db} as unknown as StudyDataContext["database"],locale,
        actor:{id:actorId,userType:"noisia_internal",primaryRole:"analyst",status:"active",organizationId:null},
        scope:{actorId,organizationId:"team",brandId:"brand",workspaceId:"workspace",studyId:"study"}};
      assert.equal((await runtime(ctx)).edition.language,language);
      assert.equal((await session(ctx)).locale,language);
    }
  }
});
