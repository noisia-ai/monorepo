// Run from the repo root. Next owns the browser history, route chunks and server renders.
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, writeFile, symlink, rm, readFile } from "node:fs/promises";
import { resolve, join, dirname } from "node:path";
import { createServer } from "node:net";
import { createRequire } from "node:module";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { test } from "node:test";
import assert from "node:assert/strict";
import { chromium, webkit } from "playwright";
import { loadNativeSignalMentionsV1, loadNativeSignalTopicsPageV1 } from "./studio-navigation.fixture.mjs";

const studio=resolve("apps/studio");
const require=createRequire(join(studio,"package.json"));
const output=resolve(process.env.RUNNER_TEMP||".data","studio-ui");
const root=resolve("scripts");
const from="/brands/demo/listening";
const messages=JSON.parse(await readFile(join(studio,"messages/es-MX.json"),"utf8"));
const marks=messages.App.nav.brand;
const routes=[["listening","knowledge"],["listening/mentions","knowledge-mentions"],
  ["listening/topics","knowledge-topics"],["briefs","briefs"],["studies","deliverables"]];

async function prepare(dir) {
  const write=async(path,text)=>{
    await mkdir(dirname(join(dir,path)),{recursive:true});
    await writeFile(join(dir,path),text);
  };
  await symlink(join(studio,"node_modules"),join(dir,"node_modules"),"dir");
  await symlink(join(studio,"public"),join(dir,"public"),"dir");
  await write("package.json",'{"private":true}');
  await write("app/layout.jsx",`import { NextIntlClientProvider } from 'next-intl';
    import messages from 'studio/messages/es-MX.json';
    import 'studio/src/app/globals.css';
    import 'studio/src/app/workspace-shell.css';
    import 'studio/src/components/ui/tokens.css';
    import 'studio/src/components/ui/ui.css';
    export default function Root({children}) {
      return <html lang="es-MX"><body className="ui-studio">
        <NextIntlClientProvider messages={messages} locale="es-MX" timeZone="UTC">{children}</NextIntlClientProvider>
      </body></html>
    }`);
  await write("i18n/request.js",`import {getRequestConfig} from "next-intl/server";
    import messages from "studio/messages/es-MX.json";
    export default getRequestConfig(async()=>({locale:"es-MX",messages,timeZone:"UTC"}));`);
  for(const [path] of routes){
    const file=(path==="briefs"?"(app-brand)":"(app-workspace)")+"/brands/[slug]/"+path+"/page";
    await write("app/"+file+".jsx",`export {default} from "studio/src/app/${file}";`);
  }
  const layout="(app-brand)/brands/[slug]/layout";
  await write("app/"+layout+".jsx",`export {default} from "studio/src/app/${layout}";`);
  await write("postcss.config.mjs",'export default {plugins:{"@tailwindcss/postcss":{}}}');
  const mocks=["@noisia/db","@noisia/query-engine","@/lib/auth/guards","@/lib/auth/app-guards","@/lib/db",
    "@/lib/data/signal","@/lib/signal-v2/initial-monitoring","@/app/actions/locale",
    ...["signal-imported-serving","workspace-management-entry","signal-workspace-home",
    "signal-operational-read-scope","signal-module-serving-scope","signal-workspace-serving",
    "signal-workspace","signal-strategic-releases","signal-triggers-barriers-serving",
    "signal-topics-narratives-serving","signal-client-settings","signal-workspace-topics-native",
    "signal-workspace-mentions-native"].map(name=>"@/lib/data-os/"+name)];
  const aliases={studio,...Object.fromEntries(mocks.map(name=>[name+"$",join(root,"studio-navigation.fixture.mjs")])),"@":join(studio,"src")};
  await write("next.config.mjs",`import createNextIntlPlugin from "next-intl/plugin";
    export default createNextIntlPlugin("./i18n/request.js")({
      devIndicators:false,webpack(config){
        config.resolve.alias={...config.resolve.alias,...${JSON.stringify(aliases)}};
        config.cache=false;
        return config;
      }
    });`);
}

test("Listening hands non-listening links to the real App Router", {timeout:420000}, async t=>{
  await mkdir(resolve(".data"),{recursive:true});
  const dir=await mkdtemp(join(resolve(".data"),"navigation-"));
  let server, browser;
  t.after(async()=>{
    await browser?.close();
    if(server && server.exitCode === null){
      server.kill();
      await Promise.race([once(server,"exit"),delay(4000,undefined,{ref:false})]);
    }
    await rm(dir,{recursive:true,force:true,maxRetries:3});
  });
  await mkdir(output,{recursive:true});
  await prepare(dir);
  const socket=createServer().listen(0,"127.0.0.1");
  await once(socket,"listening");
  const {port}=socket.address();
  await new Promise(done=>socket.close(done));
  const origin="http://127.0.0.1:"+port;
  server=spawn(process.execPath,[require.resolve("next/dist/bin/next"),"dev","--hostname","127.0.0.1","--port",String(port)],
    {cwd:dir,env:{PATH:process.env.PATH,HOME:dir,NEXT_TELEMETRY_DISABLED:"1",NODE_ENV:"development"},stdio:"inherit"});
  for(let i=0;i<100;i++){
    try {await fetch(origin+"/favicon.ico"); break;}catch{if(i===99||server.exitCode!==null)throw Error("Next did not start");await delay(300);}
  }
  for(const [path] of routes){
    const response=await fetch(origin+"/brands/demo/"+path);
    await response.text();
    assert.equal(response.status,200,path);
  }
  for (const engine of process.env.STUDIO_BROWSER==="both"?[chromium,webkit]:[process.env.STUDIO_BROWSER==="webkit"?webkit:chromium]){
  browser=await engine.launch();
  for(const width of [390,1440]) {
    const phone=width<768;
    const runs=[["/mentions","studies"],["","studies"],["/topics","briefs"],["/mentions","studies","palette"],["/mentions","listening","failure"],["","studies","history"]];
    if(phone) runs.push(["","listening","tabs"]);
    await Promise.all(runs.map(async ([source,target,mode],i)=>{
      const page=await browser.newPage({viewport:{width,height:phone?844:900},isMobile:phone,hasTouch:phone,serviceWorkers:"block"});
      const errors=[],legacy=[],reloads=[];
      page.on("pageerror",error=>errors.push(error.message));
      await page.route("**/*",async route=>{
        const url=new URL(route.request().url());
        if(url.origin!==origin)return route.abort();
        if(!url.pathname.startsWith("/api/"))return route.continue();
        // The destination layout loads the internal actor's dictionary after navigation.
        if(url.pathname==="/api/team/messages" && url.searchParams.get("locale")==="es-MX")
          return route.fulfill({json:messages});
        if(url.pathname.endsWith("/triggers-barriers"))legacy.push(url.pathname);
        if(url.pathname.endsWith("/mentions"))return route.fulfill({json:await loadNativeSignalMentionsV1()});
        if(mode==="failure" && url.pathname.endsWith("/topics-narratives/monitoring"))return route.fulfill({status:404,json:{}});
        if(url.pathname.endsWith("/topics-narratives/monitoring"))return route.fulfill({json:(await loadNativeSignalTopicsPageV1()).overview});
        if(url.pathname.endsWith("/listening"))return route.fulfill({json:{configuration:{questions:[]}}});
        if(url.pathname.endsWith("/engagements"))return route.fulfill({json:{data:[]}});
        if(url.pathname.endsWith("/studies"))return route.fulfill({json:{contract_version:"signal-studies-v1",workspace_id:"workspace",studies:[],promotions:[],can_edit:false,can_run:false}});
        return route.fulfill({status:404,json:{}});
      });
      const press=locator=>phone?locator.tap():locator.click();
      const path="/brands/demo/"+target, name=target==="studies"?marks.deliverables:target==="listening"?marks.knowledge:marks.briefs;
      const capture=state=>page.screenshot({path:join(output,`next-${engine.name()}-${width}-${i}-${state}.png`)});
      page.setDefaultTimeout(20000);
      await page.goto(origin+from+source+"?start=2026-08-31&end=2026-11-29&view=all_conversations");
      const heading=page.locator("main h1:visible");
      await heading.first().waitFor();
      await page.locator("main [aria-busy=true]:visible").first().waitFor({state:"hidden"});
      await page.waitForTimeout(650);
      await capture("source");
      if(mode==="history"||mode==="tabs"){
        if(phone)await press(page.locator(".ui-nav-dock").getByRole("button",{name:"Escucha"}));
        const listening=phone?page.getByRole("dialog"):page;
        await press(listening.locator('a[href="/brands/demo/listening/mentions"]:visible').first());
        await page.waitForURL(url=>url.pathname===from+"/mentions");
        await heading.filter({hasText:marks["knowledge-mentions"]}).first().waitFor();
        await capture("mentions");
      }
      if(mode==="tabs"){
        page.on("request",request=>{
          if(new URL(request.url()).pathname===path && (request.isNavigationRequest()||request.headers().rsc)) reloads.push(path);
        });
        await press(page.locator(`.ui-brand-tabs a[href="${path}"]:visible`));
      }else if(mode==="palette"){
        await page.keyboard.press("Meta+k");
        const dialog=page.getByRole("dialog");
        await press(dialog.getByText(name,{exact:true}).first());
      }else{
        if(phone&&target==="listening")await press(page.locator(".ui-nav-dock").getByRole("button",{name:"Escucha"}));
        if(phone&&target==="briefs")await press(page.locator(".ui-nav-dock").getByRole("button",{name:"Más"}));
        // The current section's tabs remain mounted behind the mobile menu.
        const menu=phone&&(target==="listening"||target==="briefs") ? page.getByRole("dialog") : page;
        await press(menu.locator(`a[href="${path}"]:visible`).first());
      }
      await page.waitForURL(url=>url.pathname===path);
      await page.waitForTimeout(10000);
      await capture("settled");
      const actual={path:new URL(page.url()).pathname,titles:await heading.allTextContents(),legacy,errors};
      console.log("Route",width,i,JSON.stringify(actual));
      assert.equal(await page.locator("main [role=alert]:visible").count(),mode==="failure"?1:0);
      if(mode==="tabs"){
        assert.deepEqual(reloads,[],"sibling tabs must reuse the mounted workspace");
        assert.equal(await page.locator('.ui-brand-tabs [aria-current="page"]').getAttribute("href"),path);
      }
      if(mode==="history"||mode==="tabs"){
        for(const [direction,expected,title] of [["back",from+"/mentions",marks["knowledge-mentions"]],["forward",path,name]]){
          if(direction==="back")await page.goBack();else await page.goForward();
          await page.waitForTimeout(10000);
          await capture(direction);
          if(mode==="tabs") assert.equal(await page.locator('.ui-brand-tabs [aria-current="page"]').getAttribute("href"),expected);
          assert.deepEqual({path:new URL(page.url()).pathname,titles:await heading.allTextContents(),errors,legacy},
            {path:expected,titles:[title],errors:[],legacy:[]},direction);
        }
      }
      await page.close();
      assert.deepEqual(actual,{path,titles:[name],legacy:[],errors:[]},`${width} ${source} → ${target} ${mode||"menu"}: ${JSON.stringify(actual)}`);
    }));
    console.log("Verified",runs.length,"routes after 10 s each at",width,engine.name());
  }
  await browser.close();
  }
});
