// Run from apps/studio with node --import tsx ../../scripts/studio-questions-browser.mjs
import {createRequire} from "node:module";
import {resolve,join} from "node:path";
import {mkdir,readFile} from "node:fs/promises";
import assert from "node:assert/strict";
import {build} from "esbuild";
import {chromium,webkit} from "playwright";

const studio=process.cwd(), require=createRequire(join(studio,"package.json"));
const out=resolve(process.env.RUNNER_TEMP || "../../.data","questions");
await mkdir(out,{recursive:true});
const origin="https://studio.example.test";
const css=(await Promise.all(["app/globals","app/signal-v2/signal-v2","app/workspace-shell","components/ui/tokens","components/ui/ui"].map(async n=>{
  const from=join(studio,"src",n+".css"),source=await readFile(from,"utf8");
  return n.endsWith("tokens")?(await require("postcss")([require("@tailwindcss/postcss")({base:studio})]).process(source,{from})).css:source;
}))).join("\n");
process.env.NOISIA_AGENT_TOOLS_ENABLED=process.env.NOISIA_AGENT_INSIGHTS_ENABLED="true";
const {ask}=require("./src/lib/agent-tools/insights/service.ts");
const {localPlan}=require("./src/lib/agent-tools/insights/plan.ts");
const bundle=await build({bundle:true,write:false,jsx:"automatic",tsconfig:join(studio,"tsconfig.json"),
  define:{"process.env.NODE_ENV":'"production"',"process.env":"{}"},
  stdin:{resolveDir:studio,loader:"tsx",contents:`
    import {createRoot} from "react-dom/client";
    import {NextIntlClientProvider} from "next-intl";
    import messages from "./messages/es-MX.json";
    import {BrandQuestions} from "./src/components/signal-v2/BrandQuestions";
    import {AppRouterContext} from "next/dist/shared/lib/app-router-context.shared-runtime";
    import {UiTopbar} from "./src/components/ui/UiNavigation";
    const filters={slug:"demo",start:"2026-12-01",end:"2026-12-04",country:"",segment:"conversation",focus:"default"};
    createRoot(document.getElementById("root")).render(<NextIntlClientProvider messages={messages} locale="es-MX" timeZone="UTC">
      <AppRouterContext.Provider value={{push(){throw Error("unexpected navigation")}}}><UiTopbar person="A" home="/" navigation={{audience:"client",questionsEnabled:true,
        global:[],brand:{slug:"demo",name:"Demo",items:[{key:"knowledge",href:"/brands/demo/listening"}]}}}/>
      </AppRouterContext.Provider><main className="workspace-shell__main"><BrandQuestions filters={filters} ask={window.ask}/></main>
    </NextIntlClientProvider>);
  `}});
for(const engine of [chromium,webkit]){
  const browser=await engine.launch();
  try{
    for(const width of [1440,390])for(const team of [false,true]){
      const page=await browser.newPage({viewport:{width,height:850},hasTouch:width===390});
      const label=[engine.name(),width,team?"team":"client"].join("-");
      const errors=[];
      page.on("pageerror",e=>errors.push(e.message));
      page.setDefaultTimeout(7000);
      const actor={id:"operator",organizationId:"org",primaryRole:team?"noisia_admin":"client_viewer",userType:team?"noisia_internal":"client",status:"active"};
      const account={spent:99000,limit:100000,calls:{}};
      let calls=0;
      const topic={key:"t"+"a".repeat(32),name:{es:"Atención",en:"Help"},current:{mentions:15},previous:{mentions:8}};
      const source={timezone:"UTC",topics:async()=>({groups:[{topics:[topic]}],last:"2026-12-04",
        current:{mentions:25},previous:{mentions:14},preview:{topic,mentions:[{text:"Ejemplo de atención.",platform:"Canal",published:"2026-12-02"}]}}),
        overview:async()=>({denominator:14,series:[{date:"2026-12-03",mention_count:14}],is_current:true}),
        mentions:async()=>({total_count:3,records:[{text_snippet:"Ejemplo de precio.",occurred_at:"2026-12-03",platform:"Canal"}]})};
      await page.exposeFunction("ask",async r=>{
        const result=await ask(r,{
        resolve:async()=>({slug:"demo",actor,organization:"org",brand:"demo",workspace:"space",visible:true,mayProcess:team,today:"2026-12-04",source}),
        journal:async(_,run)=>run(account),transport:async body=>{
          calls++;
          return {id:"hidden",stop_reason:"end_turn",usage:{input_tokens:500,output_tokens:100},
            content:[{type:"text",text:JSON.stringify(localPlan(JSON.parse(body.messages[0].content).question))}]};
        }});
        if(!team)assert.doesNotMatch(JSON.stringify(result),/receipt|billing|estimate|hidden|coverage/u);
        return result;
      });
      await page.route("**/*",route=>route.request().url()===origin+"/"?route.fulfill({contentType:"text/html",body:'<!doctype html><html lang="es"><meta name="viewport" content="width=device-width"><div id="root"></div></html>'}):route.abort());
      await page.goto(origin);
      await page.addStyleTag({content:css});
      await page.addScriptTag({content:bundle.outputFiles[0].text});
      const tap=locator=>width===390?locator.tap():locator.click();
      const button=name=>page.getByRole("button",{name,exact:true});
      const snap=async name=>{
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),label);
        await page.waitForTimeout(650);
        await page.screenshot({path:join(out,label+"-"+name+".png"),fullPage:true});
      };
      await page.waitForTimeout(350);
      await page.keyboard.press("Meta+k");
      await page.getByRole("dialog").getByRole("combobox").fill("Mi pregunta");
      await tap(page.getByRole("option",{name:"Pregunta a Noisia"}));
      await page.getByText("Tu pregunta",{exact:true}).waitFor();
      await page.waitForTimeout(350);
      assert.equal(await page.getByLabel("Tu pregunta").inputValue(),"Mi pregunta");
      assert.equal(calls,0);
      assert.doesNotMatch(await page.locator("main").innerHTML(),/USD |Estimación por pregunta/u);
      await snap("open");
      await tap(button("¿Qué tópicos crecieron este mes?"));
      await tap(button("Preguntar"));
      {
        await button("Continuar").waitFor();
        await snap("pause");
        await tap(button("Continuar"));
      }
      await page.getByText(/Tópicos registró 25/).waitFor();
      await tap(page.getByText("Ver cifras",{exact:true}));
      await page.getByText(/Atención · 15/).waitFor();
      await snap("topics");
      await page.getByLabel("Tu pregunta").fill("¿Qué dicen de precio en México?");
      await tap(button("Preguntar"));
      await page.getByText(/Encontré 3 menciones/).waitFor();
      assert.match(await page.getByRole("link",{name:"Abrir en Studio"}).getAttribute("href"),/country=MX.*q=precio/u);
      await snap("mentions");
      const labels=[1,2,3,4].map(i=>({...topic,key:"t"+String(i).repeat(32),name:{es:"Postura "+i,en:"Stance "+i}}));
      source.position=[0,2].map(i=>({label:i===0?"Primera":"Segunda",support:labels[i].key,opposition:labels[i+1].key}));
      source.topics=async q=>{
        const selected=Array.isArray(q.preview)?labels.find(x=>q.preview.includes(x.key)):topic;
        return {options:{networks:["TikTok"]},groups:[{topics:[topic,...labels]}],last:"2026-12-04",current:{mentions:25},previous:{mentions:14},
        preview:{topic:selected,mentions:[{text:selected===topic?"Ajeno al análisis":"Ejemplo comparado",platform:"TikTok",published:"2026-12-02"}]}};
      };
      await page.getByLabel("Tu pregunta").fill("Compara la postura en TikTok");
      await tap(button("Preguntar"));
      await page.getByText(/Ejemplo comparado/).waitFor();
      const link=new URL(await page.getByRole("link",{name:"Abrir en Studio"}).getAttribute("href"),origin);
      assert.equal(link.searchParams.get("red"),"TikTok");
      assert.equal(link.searchParams.get("topico"),labels[0].key);
      assert.doesNotMatch(await page.locator("main").innerText(),/Ajeno al análisis/);
      assert.doesNotMatch(await page.locator("main").innerText(),/Periodo anterior/u);
      await snap("stance");
      assert.equal(calls,3);
      if(!team)assert.doesNotMatch(await page.locator("main").innerHTML(),/USD |hidden-receipt|Estimación por pregunta/u);
      assert.deepEqual(errors,[]);
      await page.close();
      console.log("PASS",label);
    }
  }finally{await browser.close();}
}
