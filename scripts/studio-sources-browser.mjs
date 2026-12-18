// From apps/studio run node --import tsx ../../scripts/studio-sources-browser.mjs
import {createRequire} from "node:module";
import {resolve,join} from "node:path";
import {mkdir,readFile} from "node:fs/promises";
import assert from "node:assert/strict";
import {build} from "esbuild";
import {chromium,webkit} from "playwright";
const studio=process.cwd(),require=createRequire(join(studio,"package.json"));

process.env.NOISIA_AGENT_ENABLED=process.env.NOISIA_AGENT_TOOLS_ENABLED=process.env.NOISIA_AGENT_BRIEF_ENABLED="true";
const out=resolve(process.env.RUNNER_TEMP || "../../.data","sources");
await mkdir(out,{recursive:true});
const origin="https://studio.example.test";
const css=(await Promise.all(["app/globals","app/signal-v2/signal-v2","app/workspace-shell","components/ui/tokens","components/ui/ui"].map(async n=>{
  const from=join(studio,"src",n+".css"),source=await readFile(from,"utf8");
  return n.endsWith("tokens")?(await require("postcss")([require("@tailwindcss/postcss")({base:studio})]).process(source,{from})).css:source;
}))).join("\n");
const {sourceQueries,planCapture}=require("./src/lib/agent-tools/source-plan.ts");
const {createSignalSentioneCsvIngester}=require("../../infrastructure/db/sentione-csv-ingest.ts");
const {createTypesafeJevClientV1,validateJevResponseV1}=require("../../services/workers/src/providers/typesafe-jev.ts");
const bundle=await build({bundle:true,write:false,jsx:"automatic",tsconfig:join(studio,"tsconfig.json"),
  define:{"process.env.NODE_ENV":'"production"',"process.env":"{}"},
  stdin:{resolveDir:studio,loader:"tsx",contents:`
    import {createRoot} from "react-dom/client";
    import {NextIntlClientProvider,useTranslations} from "next-intl";
    import {AppRouterContext} from "next/dist/shared/lib/app-router-context.shared-runtime";
    import messages from "./messages/es-MX.json";
    import {OnboardingConversation} from "./src/components/onboarding/OnboardingConversation";
    import {BriefEditor} from "./src/components/engagements/BriefEditor";
    import {currentBriefTemplate} from "./src/lib/engagements/brief";
    import {ConnectorStatus} from "./src/components/admin/ConnectorStatus";
    import {ImportForm} from "./src/components/admin/AcquisitionPlanManager";
    const root=createRoot(document.getElementById("root"));
    const initial={conversation:{locale:"es-MX",opened_by_user_id:"owner",id:"demo",last_seq:0,sheet:{},form_drafts:{},status:"open"},events:[]};
    let name,slots;
    const render=child=>root.render(<AppRouterContext.Provider value={{refresh(){},push(){}}}>
      <NextIntlClientProvider messages={messages} locale="es-MX" timeZone="UTC"><main>{child}</main></NextIntlClientProvider>
    </AppRouterContext.Provider>);
    function Sources(){
      const t=useTranslations("AdminWorkspace.data.acquisition");
      return <><ConnectorStatus workspace="demo"/><ImportForm simple connectors={[{source_key:"csv",name:"CSV"}]} queries={[]}
        readyForImport timezone="UTC" locale="es-MX" t={t} onSubmit={async form=>{
          window.classified=await window.classify(await form.get("file").text(),name);
        }}/></>;
    }
    Object.defineProperty(navigator,"clipboard",{configurable:true,value:{writeText:async value=>window.copied=value}});
    window.fetch=async(url,opts)=>{
      if(url.endsWith("/connectors"))return Response.json({slots});
      if(url.endsWith("/approve")){
        slots=await window.approve(name,JSON.parse(opts.body).revision);
        setTimeout(()=>render(<Sources/>),200);
        return Response.json({data:{approved_revision:1,status:"approved"}});
      }
      if(opts?.method==="POST"){
        name=JSON.parse(opts.body).text;
        setTimeout(()=>render(<BriefEditor brandId="demo" engagementId="study" revision={1} status="draft"
          title="Estudio" template={currentBriefTemplate("brand_study")} answers={{company:name}}
          fieldSources={{company:{by:"human"}}} approvedRevision={null}/>),100);
      }
      return Response.json({data:initial});
    };
    render(<OnboardingConversation initial={initial} agent/>);
  `}});
for(const engine of [chromium,webkit]){
  const browser=await engine.launch();
  try{
    for(const width of [390,1440]){
      const page=await browser.newPage({viewport:{width,height:width===390?844:980},isMobile:width===390,hasTouch:width===390});
      const errors=[];
      page.on("pageerror",e=>errors.push(e.message));
      page.setDefaultTimeout(6000);
      await page.exposeFunction("approve",async(name,revision)=>{
        assert.equal(name,"Faro Nueve");assert.equal(revision,1);
        const files=sourceQueries({name,aliases:[],competitors:[],categories:[]},
          ["primary_brand","competitor","category"].map((scope,i)=>({scope,label:["Brand","Rival","Servicios"][i],
            desired_state:"active",slot_key:String(i)})));
        const waiting=await planCapture(files,true,async key=>key==="1");
        return files.map(f=>({id:f.slot,label:f.label,query:f.query,version:1,records:null,delivered:null,
          status:waiting.includes(f)?"upload":"queued",coverage:null,quote:null}));
      });
      await page.exposeFunction("classify",async(csv,name)=>{
        const scan=await createSignalSentioneCsvIngester({query(){throw Error("unexpected SQL");}})
          .inspectSentioneCsvStream({stream:new Response(csv).body,sourceTimezone:"UTC"});
        assert.equal(scan.validationError,null);
        const state=csv.split("\n")[1].split(",")[1];
        assert.ok(state.includes(name));
        const request={model:"jev-1.13.0",state,questions:{support:{type:"noul",instructions:"Support?"}}};
        const provider=createTypesafeJevClientV1({api_key:"synthetic",enabled:true,fetch:async()=>Response.json({
          model:request.model,usage:{input_tokens:10,output_tokens:1},answers:{support:{type:"noul",noul:0.95}}})});
        return validateJevResponseV1(request,await provider.evaluate(request)).answers.support.noul;
      });
      await page.route("**/*",async route=>{
        const url=new URL(route.request().url());
        if(url.origin!==origin)return route.abort();
        if(url.pathname==="/")return route.fulfill({contentType:"text/html",body:'<!doctype html><html lang="es-MX"><meta name="viewport" content="width=device-width,initial-scale=1"><style>'+css+'</style><div id="root"></div><script src="/fixture.js"></script></html>'});
        if(url.pathname==="/fixture.js")return route.fulfill({contentType:"application/javascript",body:bundle.outputFiles[0].text});
        if(/^\/fonts\/[\w-]+\.(woff2|ttf)$/.test(url.pathname))return route.fulfill({path:join(studio,"public",url.pathname)});
        return route.abort();
      });
      const click=element=>width===390?element.tap():element.click();
      const shot=async state=>{
        await page.waitForTimeout(220);
        await page.screenshot({path:join(out,engine.name()+"-"+width+"-"+state+".png")});
        assert.deepEqual(errors,[]);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
      };
      await page.goto(origin);
      await page.locator("#onboarding-reply").fill("Faro Nueve");await shot("name");
      await click(page.getByRole("button",{name:"Enviar",exact:true}));
      const approve=page.getByRole("button",{name:"Marcar como aprobado",exact:true});
      await approve.waitFor();await shot("brief");await click(approve);
      await page.getByText(/Rival · En cola/).waitFor();
      await click(page.locator("summary").filter({hasText:"Faro Nueve"}));await shot("queries");
      await click(page.getByRole("button",{name:"Copiar consulta",exact:true}).first());
      assert.equal(await page.evaluate(()=>window.copied),'"Faro Nueve"');
      await page.locator('input[type="file"]').setInputFiles({name:"synthetic.csv",mimeType:"text/csv",
        buffer:Buffer.from("id,Content of posts,Created,Platform\n1,Synthetic support experience for Faro Nueve,2026-12-01T12:00:00Z,forum\n")});
      await page.waitForFunction(()=>["period_start","period_end"].every(
        key=>document.querySelector('[name="'+key+'"]')?.value==="2026-12-01"));
      await page.locator('form button[type="submit"]').last().scrollIntoViewIfNeeded();await shot("upload");
      await click(page.locator('form button[type="submit"]').last());
      await page.waitForFunction(()=>window.classified===0.95);
      assert.deepEqual(errors,[]);console.log(engine.name(),width,"ok");await page.close();
    }
  }finally{await browser.close();}
}
