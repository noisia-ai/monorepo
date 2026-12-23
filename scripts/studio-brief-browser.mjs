// From apps/studio use node --import tsx ../../scripts/studio-brief-browser.mjs.
// In-memory actors and journal. The UI, permissioned review commands and schemas are real.
import {createRequire} from "node:module";
import {resolve,join} from "node:path";
import {mkdir,readFile} from "node:fs/promises";
import assert from "node:assert/strict";
import {build} from "esbuild";
import {chromium,webkit} from "playwright";
const studio=process.cwd(),require=createRequire(join(studio,"package.json"));
const {briefSession,clientBrief}=require("./src/lib/agent-tools/brief-session.ts");
process.env.NOISIA_AGENT_ENABLED=process.env.NOISIA_AGENT_TOOLS_ENABLED=process.env.NOISIA_AGENT_BRIEF_ENABLED="true";
const out=resolve(process.env.RUNNER_TEMP || "../../.data","brief");
await mkdir(out,{recursive:true});
const origin="https://studio.example.test";
const css=(await Promise.all(["app/globals","app/signal-v2/signal-v2","app/workspace-shell","components/ui/tokens","components/ui/ui"].map(async n=>{
  const from=join(studio,"src",n+".css"),source=await readFile(from,"utf8");
  return n.endsWith("tokens")?(await require("postcss")([require("@tailwindcss/postcss")({base:studio})]).process(source,{from})).css:source;
}))).join("\n");
const bundle=await build({bundle:true,write:false,jsx:"automatic",tsconfig:join(studio,"tsconfig.json"),
  define:{"process.env.NODE_ENV":'"production"',"process.env":"{}"},
  plugins:[{name:"actions",setup(builder){
    builder.onResolve({filter:/^@\/app\/actions\/brief-review$/},()=>({path:"review",namespace:"local"}));
    builder.onLoad({filter:/.*/,namespace:"local"},()=>({contents:"export const reviewAction=(_,input)=>window.review(input);export const askSharedBrief=(_,input)=>window.ask(input);"}));
  }}],
  stdin:{resolveDir:studio,loader:"tsx",contents:`
    import {createRoot} from "react-dom/client";
    import {NextIntlClientProvider} from "next-intl";
    import messages from "./messages/es-MX.json";
    import {SharedBrief} from "./src/components/engagements/SharedBrief";
    createRoot(document.getElementById("root")).render(
      <NextIntlClientProvider messages={messages} locale="es-MX" timeZone="UTC"><SharedBrief engagement="demo" canAsk={window.agentEnabled}/></NextIntlClientProvider>);
  `}});
for(const engine of [chromium,webkit]){
  const browser=await engine.launch();
  try{
    for(const width of [375,390,1440]){
      const row={actor:{id:"owner",primaryRole:"noisia_admin",userType:"noisia_internal",status:"active",organizationId:null},
        brand:"brand",organization:"org",engagement:"brief",owner:"owner",kind:"brand_study",version:1,revision:1,
        workspace:{id:"space",name:"Demo",slug:"demo",timezone:"UTC"},
        people:[{id:"client",email:"user@example.test",role:"client_admin",epoch:"1",editable:true}],
        answers:{company:"Estudio de entrega",methodology:"PRIVATE_NOTE",needed_by:"TRANSCRIPT"},
        sources:{needed_by:{by:"agent",quote:"TRANSCRIPT"}},pending:[{campo:"decision",valor:"Elegir canal",origen:"web",template:"brand_study",referencia:"ref"}]};
      const errors=[];
      let token;
      async function open(client, agentEnabled=true){
        const page=await browser.newPage({viewport:{width,height:width<768?812:960},isMobile:width<768,hasTouch:width<768});
        await page.addInitScript(value=>{window.agentEnabled=value;},agentEnabled);
        page.on("pageerror",e=>errors.push(e.message));
        page.setDefaultTimeout(5500);
        await page.exposeFunction("ask",async input=>{
          if(!client || input.resume || input.text!=="¿Qué decisión?")return null;
          const actor={id:"client",primaryRole:"client_admin",userType:"client",status:"active",organizationId:"org"};
          const {answers}=await clientBrief({...row,actor},"#"+input.token,String);
          return {text:answers.decision,steps:[]};
        });
        await page.exposeFunction("review",async input=>{
          const actor=client?{id:"client",primaryRole:"client_admin",userType:"client",status:"active",organizationId:"org"}:row.actor;
          try{
            const update=await briefSession({...row,actor},input);
            if(update.state)row.state=update.state;
            if(update.change){row.answers[update.change.field]=update.change.value;row.revision++;}
            if(update.result.team?.url)token=update.result.team.url;
            if(client)assert.doesNotMatch(JSON.stringify(update.result),/PRIVATE_NOTE|TRANSCRIPT|owner/);
            return {result:update.result};
          }catch{return {error:"failure"};}
        });
        await page.route("**/*",route=>{
          const url=new URL(route.request().url());
          if(url.origin!==origin)return route.abort();
          if(url.pathname==="/bundle.js")return route.fulfill({contentType:"text/javascript",body:bundle.outputFiles[0].text});
          if(url.pathname==="/demo")return route.fulfill({contentType:"text/html",body:`<html lang="es-MX"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style><body class="ui-studio"><div id="root"></div><script src="/bundle.js"></script></body></html>`});
          if(/^\/fonts\/[\w-]+\.(ttf|woff2)$/.test(url.pathname))return route.fulfill({path:join(studio,"public",url.pathname)});
          return route.abort();
        });
        await page.goto(origin+"/demo"+(client?token:""));
        return page;
      }
      const press=locator=>width<768?locator.tap():locator.click();
      const button=(page,name)=>page.getByRole("button",{name,exact:true}).first();
      const snap=async(page,state)=>{
        await page.evaluate(()=>document.fonts.ready);
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
        await page.screenshot({path:join(out,engine.name()+"-"+width+"-"+state+".png")});
      };
      const team=await open(false);
      await button(team,"Aceptar").waitFor();
      await snap(team,"proposal");
      await press(button(team,"Aceptar"));
      await team.getByText("Revisión 2",{exact:true}).first().waitFor();
      await press(team.getByRole("combobox",{name:"Destinatario"}));
      await press(team.getByRole("option",{name:"user@example.test"}));
      await press(team.getByText("Permitir propuestas",{exact:true}));
      await press(button(team,"Crear enlace"));
      await button(team,"Revocar").waitFor();
      await snap(team,"share");
      const disabled=await open(true,false);
      await disabled.getByText(/Elegir canal/).first().waitFor();
      assert.equal(await disabled.locator("#study-message").count(),0,"disabled chat");
      await disabled.close();
      const client=await open(true);
      await client.getByText(/Elegir canal/).first().waitFor();
      assert.doesNotMatch(await client.content(),/PRIVATE_NOTE|TRANSCRIPT/);
      await client.locator("#study-message").fill("¿Qué decisión?");
      await press(button(client,"Enviar mensaje"));
      await client.locator(".ui-message--prose").getByText("Elegir canal",{exact:true}).waitFor();
      await snap(client,"client");
      await press(client.getByRole("button",{name:/^Editar · .*decisión/}));
      await client.locator("textarea:not(#study-message),input[type=text]:not(#study-message)").first().fill("Nueva decisión");
      await press(button(client,"Proponer cambio"));
      await client.getByText("Propuesta enviada").waitFor();
      await snap(client,"suggestion");
      await press(button(team,"Revocar"));
      await button(team,"Revocar").waitFor({state:"hidden"});
      await client.reload();
      await client.getByText(/Esta revisión no está disponible/).waitFor();
      assert.doesNotMatch(await client.content(),/PRIVATE_NOTE|TRANSCRIPT|Elegir canal|Nueva decisión/);
      assert.equal(await client.locator("#study-message").count(),0);
      await snap(client,"revoked");
      assert.deepEqual(errors,[]);
      await team.close();await client.close();
      console.log(engine.name(),width,"ok");
    }
  }finally{await browser.close();}
}
