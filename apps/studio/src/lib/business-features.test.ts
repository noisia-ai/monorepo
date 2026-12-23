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

test("account actions answer not found before reading or writing for every non-admin",async()=>{
  const workspace="11111111-1111-4111-8111-111111111111",refused="22222222-2222-4222-8222-222222222222";
  const source=readFileSync(new URL("../app/(app)/settings/noisia/actions.ts",import.meta.url),"utf8");
  const js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const accesses:string[]=[];
  for(const primaryRole of ["client_admin","client_viewer","analyst","noisia_admin"]) {
    const exports={} as {switchStep:(x:unknown)=>Promise<unknown>;setStepCap:(x:unknown)=>Promise<unknown>;loadUsage:(page:number)=>Promise<unknown>;spending:(q:unknown)=>Promise<unknown>;loadSettings:()=>Promise<unknown>;saveSetting:(x:unknown)=>Promise<boolean>;saveBrandProcessing:(x:unknown)=>Promise<boolean>};
    const deps:Record<string,unknown>={
      zod,"next/navigation":{notFound:()=>{throw Error("404");}},
      "@/lib/db":{pool:{}},
      "@/lib/business-features":{...features,deployed:()=>({questions:true})},
      "@/lib/auth/app-guards":{requireAppUser:async()=>({appUser:{id:"actor",primaryRole,status:"active",
        userType:primaryRole.startsWith("client")?"client":"noisia_internal"}})},
      "@noisia/db/noisia-features":{featureKeys:featureKeys,
        readUsage:async()=>({rows:[]}),readBusinessSettings:async()=>{accesses.push("read");return {organizations:[],settings:[],receipts:[{amount:"234"}]};},
        changeBusinessFeature:async(_:unknown,actor:string)=>accesses.push(actor)},
      "@noisia/db/source-authority":{
        readSourceLimits:async()=>{accesses.push("source-caps");return [];},
        setSourceLimit:async(_:unknown,actor:string,organization:string,policy:string,cap:number)=>{
          accesses.push([actor,organization,policy,cap].join(":"));return true;}},
      "@noisia/db/signal-first-build-policy":{
        readStepSettings:async()=>{accesses.push("steps");return [];},
        readStepCaps:async()=>{accesses.push("caps");return [];},
        changeStep:async(_:unknown,actor:string,change:{cap?:number;enabled?:boolean})=>{
          accesses.push("step:"+actor+":"+(change.cap??change.enabled));return true;}},
      "@noisia/db/signal-automatic-processing":{
        readSignalAutomaticProcessingSwitchesV1:async()=>{accesses.push("brands");return [{workspace_id:workspace,organization_id:"o",name:"Brand",enabled:true}];},
        changeSignalAutomaticProcessingV1:async(_:unknown,change:{actor_user_id:string;workspace_id:string;enabled:boolean})=>{
          if(change.workspace_id===refused)throw Error("automatic_processing_workspace_required");
          accesses.push(`${change.actor_user_id}:${change.workspace_id===workspace}:${change.enabled}`);}}
    };
    new Function("require","exports",js)((key:string)=>deps[key],exports);
    const change={organization:null,feature:"questions",enabled:false};
    const step={organization:workspace,policy:refused,step:"listening_jev"};
    if(primaryRole!=="noisia_admin"){
      await assert.rejects(exports.spending({page:0}),/^Error: 404$/);
      await assert.rejects(exports.loadUsage(0),/^Error: 404$/);
      await assert.rejects(exports.loadSettings(),/^Error: 404$/);
      await assert.rejects(exports.saveSetting(change),/^Error: 404$/);
      await assert.rejects(exports.saveBrandProcessing({workspace,enabled:false}),/^Error: 404$/);
      await assert.rejects(exports.switchStep({...step,enabled:false}),/^Error: 404$/);
      await assert.rejects(exports.setStepCap({...step,amount:"1.25"}),/^Error: 404$/);
      await assert.rejects(exports.setStepCap({...step,step:"source_plan",amount:"1.25"}),/^Error: 404$/);
      assert.deepEqual(accesses,[]);
    }else{
      for(const q of [{page:-1},{page:1.5},{page:0,detail:{organization:null,month:"2026-13"}},{page:0,actor:"x"}])
        await assert.rejects(exports.spending(q));
      assert.doesNotMatch(JSON.stringify(await exports.loadSettings()),/234/);
      assert.match(JSON.stringify(await exports.loadUsage(0)),/234/);
      assert.equal(await exports.saveSetting({...change,actor:"other"}),false);
      assert.equal(await exports.saveSetting(change),true);
      assert.deepEqual(accesses,["read","steps","brands","caps","source-caps","read","actor"]);
      assert.equal(await exports.switchStep({...step,enabled:false}),true);
      assert.equal(await exports.setStepCap({...step,amount:"1.25"}),true);
      assert.deepEqual(accesses.slice(-2),["step:actor:false","step:actor:1250000"]);
      assert.equal(await exports.setStepCap({...step,step:"source_plan",amount:"1.25"}),true);
      assert.equal(accesses.at(-1),["actor",workspace,refused,1250000].join(":"));
      // The switch of a brand: the brands come with the settings, and only a whole, well formed change is written.
      assert.match(JSON.stringify(await exports.loadSettings()),/"brands":\[\{"workspace_id"/);
      for(const bad of [{workspace:"x",enabled:false},{workspace,enabled:"no"},{workspace},{workspace,enabled:false,actor:"other"}])
        assert.equal(await exports.saveBrandProcessing(bad),false);
      assert.equal(await exports.saveBrandProcessing({workspace:refused,enabled:false}),false);
      assert.equal(await exports.saveBrandProcessing({workspace,enabled:false}),true);
      assert.deepEqual(accesses.slice(-1),["actor:true:false"]);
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
  const load=(name:"action"|"scope",target:object)=>{
    const code=readFileSync(new URL(`./agent-tools/insights/${name}.ts`,import.meta.url),"utf8");
    const js=ts.transpileModule(code,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
    new Function("require","exports",js)((key:string)=>deps[key]??{},target);
  };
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
  load("scope",deps["./scope"]={});
  load("action",actions);
  assert.deepEqual(await actions.askBrand({organization:"other"}),{state:"unavailable",answer:undefined});
  assert.equal(await actions.publishedChapter("demo","a".repeat(64)),null);
  assert.deepEqual(reads,["questions/actual","questions/actual"]);
});

test("each organization shows a switch per brand for processing new mentions, and no amounts",async()=>{
  const React=await import("react");
  // The components are compiled with the classic runtime here: they read React from the scope.
  Object.assign(globalThis,{React});
  const createElement=React.createElement as (type:unknown,props:unknown,...children:unknown[])=>never;
  const {renderToStaticMarkup}=await import("react-dom/server");
  const {NextIntlClientProvider}=await import("next-intl");
  const {AccountFeatures,OrganizationProcessing}=await import("../components/team-pages/AccountFeatures");
  const available=Object.fromEntries(featureKeys.map(key=>[key,true])) as never;
  const initial={organizations:[{id:"o1",name:"Synthetic organization"},{id:"o2",name:"Another organization"}],settings:[],available,
    brands:[{workspace_id:"w1",organization_id:"o1",name:"Synthetic brand",enabled:true},{workspace_id:"w2",organization_id:"o1",name:"Paused brand",enabled:false}]};
  for(const [locale,words] of [["es-MX",/Procesa solas las menciones nuevas/u],["en-US",/Processes new mentions by itself/u]] as const){
    const messages=JSON.parse(readFileSync(new URL(`../../messages/${locale}.json`,import.meta.url),"utf8"));
    const html=renderToStaticMarkup(createElement(NextIntlClientProvider,{locale,messages,timeZone:"UTC"},
      createElement(React.Fragment,{},createElement(AccountFeatures,{initial,save:async()=>true,saveBrand:async()=>true}),
        createElement(OrganizationProcessing,{organization:"o1",brands:initial.brands,steps:[],pending:false,changeBrand:async()=>{}}))));
    assert.match(html,/Synthetic organization/);
    assert.doesNotMatch(html,/<details/);
    assert.match(html,words);
    // One switch per brand, named for a screen reader with the brand, on unless it was turned off.
    const switches=[...html.matchAll(/<input[^>]*aria-label="([^"]*(?:Synthetic brand|Paused brand)[^"]*)"[^>]*>/gu)];
    assert.deepEqual(switches.map(match=>/Synthetic brand|Paused brand/u.exec(match[1]!)![0]),["Synthetic brand","Paused brand"]);
    assert.deepEqual(switches.map(match=>/\schecked(?:=""|\s|>)/u.test(match[0])),[true,false]);
    assert.ok(switches.every(match=>/role="switch"/u.test(match[0])));
    assert.doesNotMatch(html,/USD|\$\d/u);
  }
  // A page loaded before the switches exist, or without the action, shows the rest as before.
  const messages=JSON.parse(readFileSync(new URL("../../messages/en-US.json",import.meta.url),"utf8"));
  const before=renderToStaticMarkup(createElement(NextIntlClientProvider,{locale:"en-US",messages,timeZone:"UTC"},
    createElement(AccountFeatures,{initial:{organizations:initial.organizations,settings:[],available},save:async()=>true})));
  assert.doesNotMatch(before,/Processes new mentions by itself/u);
});

test("usage displays two decimals in the limits table and keeps the editor closed",async()=>{
  const React=await import("react");
  Object.assign(globalThis,{React});
  const {renderToStaticMarkup}=await import("react-dom/server");
  const {NextIntlClientProvider}=await import("next-intl");
  const {StepLimits}=await import("../components/team-pages/AccountFeatures");
  for(const locale of ["es-MX","en-US"]){
    const messages=JSON.parse(readFileSync(new URL(`../../messages/${locale}.json`,import.meta.url),"utf8"));
    const html=renderToStaticMarkup(React.createElement(NextIntlClientProvider,{locale,messages,timeZone:"UTC"} as React.ComponentProps<typeof NextIntlClientProvider>,
      React.createElement(StepLimits,{organizations:[{id:"org",name:"Example"}],
        caps:[{organization:"org",step:"listening_jev",policy:"example",enabled:false,configured:true,cap:"9365236"}],
        save:async()=>null})));
    assert.match(html,/9\.37/);
    assert.doesNotMatch(html,/9\.365236|<details|<input/);
    assert.match(html,/Example/);
  }
});
