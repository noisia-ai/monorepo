import test from "node:test";
import {readFileSync,readdirSync} from "node:fs";
import assert from "node:assert/strict";
import {runtimeRequirements,validateRuntime,checkStartup} from "./runtime-environment.mjs";
const baseline=service=>Object.fromEntries(runtimeRequirements(service,{}).flatMap(({names})=>names.map(key=>[key,"synthetic"])));
const studio=baseline("studio"),worker=baseline("worker");

test("inactive providers require nothing and unrelated settings stay separate",()=>{
  validateRuntime("worker",{...worker,NOISIA_ENGINE_RUNTIME_ENABLED:"true",NOISIA_ENGINE_LLM_ENABLED:"true",ENGINE_DISABLE_LLM_CODING:"true"});
  assert.deepEqual(Object.keys(worker),["DATABASE_URL","REDIS_URL"]);
  validateRuntime("worker",{...worker,NOISIA_CONNECTOR_TRAFFIC_ENABLED:"true",NOISIA_ENGINE_LLM_ENABLED:"true"});
  validateRuntime("studio",{...studio,NOISIA_AGENT_ENABLED:"true",NOISIA_AGENT_BUDGET_CENTS:"bad",
    NOISIA_AGENT_BRIEF_ENABLED:"true",NOISIA_AGENT_SOURCES_ENABLED:"true",NOISIA_CONNECTORS_ENABLED:"true"});
  validateRuntime("studio",{...studio,NOISIA_AGENT_TOOLS_ENABLED:"true"});
  for(const service of ["studio","worker"])for(const name of Object.keys(baseline(service)))
    assert.throws(()=>validateRuntime(service,{...baseline(service),[name]:"  "}),new RegExp(name));
});

test("managed sessions require their identity, release, transport and valid automatic budget",()=>{
  const on={...studio,NOISIA_AGENT_ENABLED:"true",NOISIA_AGENT_TOOLS_ENABLED:"true"};
  assert.throws(()=>validateRuntime("studio",on),/ANTHROPIC_API_KEY.*NOISIA_AGENT_ENVIRONMENT_ID.*NOISIA_AGENT_BUDGET_CENTS.*NOISIA_AGENT_ALTA_ID.*NOISIA_AGENT_ALTA_VERSION/);
  const ready={...on,ANTHROPIC_API_KEY:"synthetic",NOISIA_AGENT_ALTA_ID:"test",NOISIA_AGENT_ENVIRONMENT_ID:"test",
    NOISIA_AGENT_ALTA_VERSION:"2",NOISIA_AGENT_BUDGET_CENTS:"10"};
  validateRuntime("studio",ready);
  const all={...ready,NOISIA_AGENT_INSIGHTS_ENABLED:"true",NOISIA_AGENT_STUDIES_ENABLED:"true",
    NOISIA_AGENT_BRIEF_ENABLED:"true",NOISIA_AGENT_SOURCES_ENABLED:"true",NOISIA_CONNECTORS_ENABLED:"true",
    ...Object.fromEntries(["ALTA","BRIEF","FUENTES","ANALISTA","ESTUDIO","CLIENTE","REDACTOR"].flatMap(name=>[
      ["NOISIA_AGENT_"+name+"_ID","fixture-"+name],["NOISIA_AGENT_"+name+"_VERSION","7"]]))};
  validateRuntime("studio",all);
  for (const profile of ["ALTA","BRIEF","FUENTES","ANALISTA","ESTUDIO","CLIENTE"]) {
    for (const suffix of ["ID","VERSION"]) {
      const name="NOISIA_AGENT_"+profile+"_"+suffix;
      assert.throws(()=>validateRuntime("studio",{...all,[name]:""}),new RegExp(name));
    }
  }
  assert.throws(()=>validateRuntime("studio",{...all,NOISIA_AGENT_CLIENTE_ID:"fixture-ANALISTA"}),/duplicate/);
  assert.throws(()=>validateRuntime("studio",{...all,NOISIA_AGENT_BUDGET_CENTS:"3"}),/invalid NOISIA_AGENT_BUDGET_CENTS/);
  validateRuntime("studio",{...ready,NOISIA_AGENT_MODEL:"unused",NOISIA_CONNECTORS_ENABLED:"true",NOISIA_CONNECTOR_TRAFFIC_ENABLED:"true"});
  for(const name of ["NOISIA_AGENT_ALTA_VERSION","NOISIA_AGENT_BUDGET_CENTS"])
    assert.throws(()=>validateRuntime("studio",{...ready,[name]:"10001.7"}),new RegExp(name));
});

test("mass interpretation accepts the dedicated credential without enabling other calls",()=>{
  const env={...worker,NOISIA_WORKSPACE_INTERPRETATION_ENABLED:"true"};
  assert.throws(()=>validateRuntime("worker",env),/interpretation missing ANTHROPIC_API_KEY/);
  validateRuntime("worker",{...env,ANTHROPIC_API_KEY:"synthetic"});
  const mass={...env,NOISIA_MASS_LABELING_ANTHROPIC_API_KEY:"synthetic"};
  validateRuntime("worker",mass);
  assert.throws(()=>validateRuntime("worker",{...mass,NOISIA_ENGINE_RUNTIME_ENABLED:"true",NOISIA_ENGINE_LLM_ENABLED:"true"}),
    /engine missing ANTHROPIC_API_KEY/);
});

test("connector traffic requires the dedicated key and namespace only in workers",()=>{
  const capture={NOISIA_CONNECTORS_ENABLED:"true",NOISIA_CONNECTOR_TRAFFIC_ENABLED:"true",SENTIONE_API_KEY:"unused"};
  validateRuntime("studio",{...studio,...capture});
  assert.throws(()=>validateRuntime("worker",{...worker,...capture},["sentione"]),/NOISIA_CONNECTOR_QUEUE_NAMESPACE.*SENTIONE_FREE_API_KEY/);
  validateRuntime("worker",{...worker,...capture,SENTIONE_FREE_API_KEY:"test",NOISIA_CONNECTOR_QUEUE_NAMESPACE:"test"});
});

test("enabled services and partial configurations fail together without their values",()=>{
  const marker="synthetic-private";
  for(const service of ["studio","worker"]){
    const env={DATABASE_URL:marker,NOISIA_SIGNAL_LISTENING_ENABLED:"true",SUPABASE_URL:marker,NOISIA_WORKSPACE_EMBEDDINGS_PROVIDER_ENABLED:"true",
      NOISIA_STUDY_AUTHOR_INPUT_USD_PER_MTOK:"",NOISIA_STUDY_AUTHOR_OUTPUT_USD_PER_MTOK:marker};
    assert.throws(()=>checkStartup(service,env),error=>{
      assert.doesNotMatch(error.message,new RegExp(marker));
      for(const key of ["REDIS_URL","VOYAGE_API_KEY","SUPABASE_SERVICE_ROLE_KEY",
        "NOISIA_STUDY_AUTHOR_INPUT_USD_PER_MTOK","NOISIA_STUDY_AUTHOR_OUTPUT_USD_PER_MTOK"])
        assert.ok(error.message.includes(key));
      return true;
    });
  }
  assert.throws(()=>validateRuntime("studio",{...studio,KINDE_POST_LOGIN_ALLOWED_URL_REGEX:"["+marker}),/invalid KINDE_POST_LOGIN_ALLOWED_URL_REGEX$/);
  let report;
  const info=console.info;
  try{console.info=(...args)=>{report=args.join(" ");};checkStartup("worker",{...worker,DATABASE_URL:marker});}
  finally{console.info=info;}
  assert.match(report,/DATABASE_URL.*REDIS_URL/);
  assert.doesNotMatch(report,new RegExp(marker));
});

test("the worker build and runtime include the startup module and its declaration",()=>{
  const lines=file=>readFileSync(new URL("../../services/workers/"+file,import.meta.url),"utf8").split(/\r?\n/u);
  const context=lines("Dockerfile.dockerignore");
  const docker=lines("Dockerfile");
  const build=docker.indexOf("RUN pnpm --filter @noisia/workers build");
  for(const file of ["runtime-environment.mjs","runtime-environment.d.mts"]){
    const source="infrastructure/db/"+file;
    assert.ok(context.indexOf("!"+source)>context.lastIndexOf("**"),source+" must reach the build context");
    assert.ok(docker.slice(0,build).includes("COPY "+source+" /app/infrastructure/db/") && build>0,
      source+" must be available before workers typecheck");
    assert.ok(readFileSync(new URL(file,import.meta.url)).length);
  }
});

test("optional email and dormant study authoring cannot prevent startup",()=>{
  const noMail={...studio};
  delete noMail.RESEND_API_KEY;
  delete noMail.RESEND_FROM_EMAIL;
  validateRuntime("studio",noMail);
  validateRuntime("studio",{...noMail,RESEND_API_KEY:"synthetic"});
  for (const service of ["studio","worker"]) {
    const env={...baseline(service),NOISIA_STUDY_AUTHOR_INPUT_USD_PER_MTOK:"",NOISIA_STUDY_AUTHOR_OUTPUT_USD_PER_MTOK:" "};
    validateRuntime(service,env);
    assert.throws(()=>validateRuntime(service,{...env,NOISIA_SIGNAL_LISTENING_ENABLED:"true"}),/study-author invalid/);
  }
});

test("the isolated Studio build includes the server configuration dependency",()=>{
  const lines=suffix=>readFileSync(new URL("../../apps/studio/Dockerfile.mfp-dev-test"+suffix,import.meta.url),"utf8").split(/\r?\n/u);
  const docker=lines(""), context=lines(".dockerignore");
  const build=docker.findIndex(line=>line.includes("studio build"));
  const source="infrastructure/db/runtime-environment.mjs";
  assert.ok(context.indexOf("!"+source)>context.lastIndexOf("**"));
  assert.ok(build>0 && docker.slice(0,build).includes("COPY "+source+" infrastructure/db/"));
});

test("release inventory matches the complete ordered SQL directory",()=>{
  const inventory=readFileSync(new URL("../../docs/product/80_MIGRATIONS_2026-12.txt",import.meta.url),"utf8");
  const files=readdirSync(new URL("./migrations/",import.meta.url)).filter(file=>/^\d{4}_.+\.sql$/.test(file)).sort();
  assert.deepEqual(inventory.trimEnd().split("\n"),files);
});

const synthetic=names=>Object.fromEntries(names.map(name=>[name,"fixture-"+name]));
const traffic={...synthetic(["DATABASE_URL","REDIS_URL","NOISIA_CONNECTOR_QUEUE_NAMESPACE"]),
  NOISIA_CONNECTORS_ENABLED:"true",NOISIA_CONNECTOR_TRAFFIC_ENABLED:"true"};

test("Studio starts with the deployed identity names and no optional redirect pattern",()=>{
  checkStartup("studio",synthetic(["DATABASE_URL","REDIS_URL","KINDE_CLIENT_ID","KINDE_CLIENT_SECRET",
    "KINDE_ISSUER_URL","KINDE_SITE_URL","KINDE_POST_LOGIN_REDIRECT_URL","KINDE_POST_LOGOUT_REDIRECT_URL"]));
});

test("the active Monid connector starts with its own key alone",()=>{
  const env={...traffic,...synthetic(["MONID_API_KEY"])};
  checkStartup("worker",env);
  validateRuntime("worker",env,["monid"]);
  assert.throws(()=>validateRuntime("worker",traffic,["monid"]),/MONID_API_KEY/);
});

test("worker preflight checks only active providers before starting consumers",async()=>{
  const {checkConnectorStartup}=await import("./runtime-environment.mjs");
  const accounts=(...providers)=>({query:async()=>({rows:providers.map(provider=>({provider}))})});
  assert.equal(await checkConnectorStartup(worker,{query:assert.fail}),false);
  assert.equal(await checkConnectorStartup(traffic,accounts()),false);
  const env={...traffic,...synthetic(["MONID_API_KEY"])};
  assert.equal(await checkConnectorStartup(env,accounts("monid")),true);
  await assert.rejects(checkConnectorStartup(env,accounts("monid","sentione")),/SENTIONE_FREE_API_KEY/);
  await assert.rejects(checkConnectorStartup({...traffic,...synthetic(["SENTIONE_FREE_API_KEY"])},accounts("monid")),/MONID_API_KEY/);
  assert.equal(await checkConnectorStartup({...env,...synthetic(["SENTIONE_FREE_API_KEY"])},accounts("monid","sentione")),true);
  await assert.rejects(checkConnectorStartup(env,{query:async()=>{throw Error("fixture-private")}}),
    {message:"Cannot check active connector providers"});
});

test("connector traffic never requires queue configuration or provider keys in Studio",()=>{
  const env={...studio,NOISIA_CONNECTORS_ENABLED:"true",NOISIA_CONNECTOR_TRAFFIC_ENABLED:"true"};
  const names=validateRuntime("studio",env,["sentione","monid"]).flatMap(group=>group.names);
  assert.deepEqual(names,Object.keys(studio));
  assert.throws(()=>validateRuntime("worker",env,["monid"]),/NOISIA_CONNECTOR_QUEUE_NAMESPACE.*MONID_API_KEY/);
});
