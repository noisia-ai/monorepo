import assert from "node:assert/strict";
import test from "node:test";
import {readFileSync} from "node:fs";
import ts from "typescript";
import * as zod from "zod";
import * as features from "./business-features";
import {featureKeys} from "@noisia/db/noisia-features";
import {byMonth} from "../components/team-pages/AccountFeatures";

test("deployment, account and organization never grant a disabled capability",async()=>{
  const env={NOISIA_WORKSPACE_EMBEDDINGS_PROVIDER_ENABLED:"true",VOYAGE_API_KEY:"fake",NOISIA_AGENT_ENABLED:"true",NOISIA_CONVERSATIONAL_ONBOARDING:"true",NOISIA_AGENT_TOOLS_ENABLED:"true",
    NOISIA_AGENT_INSIGHTS_ENABLED:"true",NOISIA_CONNECTORS_ENABLED:"true",NOISIA_SIGNAL_LISTENING_ENABLED:"true"};
  for(const key of featureKeys){
    assert.equal(await features.featureEnabled(key,"a",async()=>assert.fail("must not read"),{}),false);
    for(const enabled of [true,false])assert.equal(await features.featureEnabled(key,"a",async(f,org)=>{
      assert.equal(f,key);assert.equal(org,"a");return enabled;
    },env),enabled);
  }
  assert.equal(features.deployed({...env,NOISIA_AGENT_TOOLS_ENABLED:"false"}).questions,false);
});

test("both account actions answer not found before reading or writing for every non-admin",async()=>{
  const source=readFileSync(new URL("../app/(app)/settings/noisia/actions.ts",import.meta.url),"utf8");
  const js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const accesses:string[]=[];
  for(const primaryRole of ["client_admin","client_viewer","analyst","noisia_admin"]) {
    const exports={} as {loadUsage:(page:number)=>Promise<unknown>;spending:(q:unknown)=>Promise<unknown>;loadSettings:()=>Promise<unknown>;saveSetting:(x:unknown)=>Promise<boolean>};
    const deps:Record<string,unknown>={
      zod,"next/navigation":{notFound:()=>{throw Error("404");}},
      "@/lib/db":{pool:{}},
      "@/lib/business-features":{...features,deployed:()=>({questions:true})},
      "@/lib/auth/app-guards":{requireAppUser:async()=>({appUser:{id:"actor",primaryRole,status:"active",
        userType:primaryRole.startsWith("client")?"client":"noisia_internal"}})},
      "@noisia/db/noisia-features":{featureKeys:featureKeys,
        readUsage:async()=>({rows:[]}),readBusinessSettings:async()=>{accesses.push("read");return {organizations:[],settings:[],receipts:[{amount:"234"}]};},
        changeBusinessFeature:async(_:unknown,actor:string)=>accesses.push(actor)}
    };
    new Function("require","exports",js)((key:string)=>deps[key],exports);
    const change={organization:null,feature:"questions",enabled:false};
    if(primaryRole!=="noisia_admin"){
      await assert.rejects(exports.spending({page:0}),/^Error: 404$/);
      await assert.rejects(exports.loadUsage(0),/^Error: 404$/);
      await assert.rejects(exports.loadSettings(),/^Error: 404$/);
      await assert.rejects(exports.saveSetting(change),/^Error: 404$/);
      assert.deepEqual(accesses,[]);
    }else{
      for(const q of [{page:-1},{page:1.5},{page:0,detail:{organization:null,month:"2026-13"}},{page:0,actor:"x"}])
        await assert.rejects(exports.spending(q));
      assert.doesNotMatch(JSON.stringify(await exports.loadSettings()),/234/);
      assert.match(JSON.stringify(await exports.loadUsage(0)),/234/);
      assert.equal(await exports.saveSetting({...change,actor:"other"}),false);
      assert.equal(await exports.saveSetting(change),true);
      assert.deepEqual(accesses,["read","read","actor"]);
    }
  }
});

test("receipt months stay separate and sum integer microdollars",()=>{
  const row={organization:"a",at:"2026-01-01",feature:"studies" as const,amount:"1000001"};
  const groups=byMonth([row,{...row,amount:"2"},{...row,organization:"b"},{...row,at:"2025-12-31"}]);
  assert.deepEqual(groups.map(group=>group.total),[1000003n,1000001n,1000001n]);
});

test("a stale admin session cannot write a switch or its audit entry",async()=>{
  const {changeBusinessFeature}=await import("@noisia/db/noisia-features");
  const calls:string[]=[];
  const client={query:async(sql:string)=>{calls.push(sql.split(" ")[0]!);return {rows:[]};},release:()=>calls.push("release")};
  await assert.rejects(changeBusinessFeature({connect:async()=>client} as never,"stale",
    {organization:null,feature:"questions",enabled:false}),/feature_forbidden/);
  assert.deepEqual(calls,["BEGIN","SELECT","SELECT","ROLLBACK","release"]);
});

test("a disabled brand cannot ask from a direct server action or open a chapter",async()=>{
  const code=readFileSync(new URL("./agent-tools/insights/action.ts",import.meta.url),"utf8");
  const js=ts.transpileModule(code,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const actions={} as {askBrand:(r:unknown)=>Promise<unknown>;publishedChapter:(s:string,h:string)=>Promise<unknown>};
  const reads:string[]=[];
  const deps:Record<string,unknown>={
    "@/lib/auth/session":{getAuthenticatedAppUser:async()=>({appUser:{status:"active"}})},
    "@/lib/navigation/app-navigation":{appSessionAudience:()=>"team"},
    "@/lib/data/app-brand":{loadAppBrandForUser:async()=>({workspace:{id:"w"},organizationId:"actual"})},
    "@/lib/business-features":{featureEnabled:async(key:string,org:string)=>{reads.push(key+"/"+org);return false;}},
    "./tools":{enabled:()=>true},
    "./service":{ask:(_:unknown,d:{resolve:(slug:string)=>Promise<unknown>})=>d.resolve("demo").then(value=>value??{state:"unavailable"})},
    "@/lib/data-os/signal-workspace":{resolveSignalWorkspaceForUser:()=>assert.fail("disabled workspace access")}
  };
  new Function("require","exports",js)((key:string)=>deps[key]??{},actions);
  assert.deepEqual(await actions.askBrand({organization:"other"}),{state:"unavailable",answer:undefined});
  assert.equal(await actions.publishedChapter("demo","a".repeat(64)),null);
  assert.deepEqual(reads,["questions/actual","questions/actual"]);
});
