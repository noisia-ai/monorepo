import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { readdirSync } from "node:fs";
import { build } from "esbuild";

async function homeBundle(studio) {
  const mocks={
    "@/app/actions/locale":"export async function setUserLocaleAction(){}",
    "next-intl/server":'import {createTranslator} from "next-intl";import messages from "./messages/es-MX.json";export async function getLocale(){return "es-MX"};export async function getTranslations(namespace){return createTranslator({locale:"es-MX",messages,namespace})}',
    "@/lib/auth/guards":'export const requireStudioUser=async()=>({appUser:{id:"actor",primaryRole:"noisia_admin",userType:"noisia_internal"}})',
    "@/lib/data-os/signal-workspace-analysis":"export const loadOverviewAnalysis=async()=>null",
    "@/lib/data/admin-workspace":`export const getAdminBrandWorkspace=async()=>({
      summary:{brandId:"brand",brandName:"Tienda de prueba",industry:"Comercio",workspaceSlug:"demo",workspaceId:"workspace",
        workspaceStatus:"active",organizationName:"Organización sintética",staleSources:3,failedSources:0,pendingImports:2,
        reportsNeedingReview:3,corpus:{state:"received",measurement_state:"complete",
        coverage:{state:"observed",from:"2026-01-02",through:"2026-12-11"},accepted_files:14,records_read:173275,received_unique_roots:150234}},
      profiles:[],reports:[],sources:[],resources:{aliases:0,competitors:0,knowledge:0}
    })`,
  };
  return build({
    entryPoints:["scripts/studio-home.fixture.tsx"],bundle:true,write:false,platform:"browser",jsx:"automatic",
    tsconfig:join(studio,"tsconfig.json"),nodePaths:[join(studio,"node_modules")],
    define:{"process.env.NODE_ENV":'"production"',"process.env":"{}"},
    plugins:[{name:"offline-team-home",setup(builder){
      builder.onResolve({filter:/./},({path})=>Object.hasOwn(mocks,path)?{path,namespace:"fixture"}:undefined);
      builder.onLoad({filter:/.*/,namespace:"fixture"},({path})=>({contents:mocks[path],resolveDir:studio}));
    }}],
  });
}

function measure() {
  const root=document.querySelector(".workspace-shell__main");
  const errors=new Set();
  const label=e=>e.tagName+"."+String(e.className).slice(0,60);
  const block="section, article, .signal-v2-card, .ui-sheet, .ui-section, .signal-v2-module-content";
  if(document.documentElement.scrollWidth!==innerWidth || root.scrollWidth>root.clientWidth+1) errors.add("page overflow");
  for(const e of root.querySelectorAll("*")) {
    const rect=e.getBoundingClientRect();
    if(!rect.width || !rect.height || e.closest("svg, [hidden]") || getComputedStyle(e).visibility==="hidden") continue;
    if(innerWidth<768 && e.matches(block)) {
      if(rect.width<160) errors.add("narrow "+label(e)+" "+rect.width);
      if(getComputedStyle(e).overflowY==="visible" && e.scrollHeight>e.clientHeight+2 && e.nextElementSibling)
        errors.add("overlap "+label(e)+" "+e.clientHeight+"/"+e.scrollHeight);
      for(let n=e.nextElementSibling;n;n=n.nextElementSibling) {
        if(!n.matches(block)) continue;
        const b=n.getBoundingClientRect();
        if(Math.min(b.right,rect.right)-Math.max(b.left,rect.left)>1 && Math.min(b.bottom,rect.bottom)-Math.max(b.top,rect.top)>1)
          errors.add("overlap "+label(e)+" / "+label(n));
      }
    }
    if(rect.right<=innerWidth+1) continue;
    let parent=e.parentElement;
    while(parent && parent!==root && getComputedStyle(parent).overflowX==="visible") parent=parent.parentElement;
    if(!parent || parent===root || !["auto","scroll"].includes(getComputedStyle(parent).overflowX))
      errors.add("right "+label(e)+" "+Math.ceil(rect.right));
  }
  return [...errors];
}

export function mobileChecks({browser,appBundle,studio,output,origin,css}) {
  const home=homeBundle(studio);
  const listening=["listening","listening/topics","listening/mentions"];
  test("Listening checks cover every workspace page with its real filter bar",()=>{
    const root=join(studio,"src/app/(app-workspace)/brands/[slug]/listening");
    const pages=readdirSync(root,{recursive:true}).filter(file=>file.endsWith("page.tsx"))
      .map(file=>join("listening",file.slice(0,-"page.tsx".length)).replace(/\/$/u,""));
    assert.deepEqual(pages.sort(),[...listening].sort());
  });
  for(const audience of ["client","team"]) for(const path of [...listening,"studies",...(audience==="team"?["home"]:[])]) {
    const name=audience+"-"+path.replace("/","-");
    test("Phone "+name,{timeout:45000},async t=>{
      const width=Number(process.env.STUDIO_CAPTURE_WIDTH || 375);
      const context=await browser.newContext({viewport:{width,height:width<768?812:980},isMobile:width<768,hasTouch:width<768,serviceWorkers:"block"});
      t.after(()=>context.close());
      const page=await context.newPage();
      const errors=[];
      page.on("pageerror",e=>errors.push(e.message));
      page.setDefaultTimeout(6500);
      const bundle=path==="home"?await home:appBundle;
      const entry="/brands/demo"+(path==="home"?"":"/"+path);
      await page.route("**/*",route=>{
        const url=new URL(route.request().url());
        if(url.origin!==origin) return route.abort();
        if(url.pathname===entry) return route.fulfill({contentType:"text/html",
          body:`<!doctype html><html lang="${url.searchParams.has("english") ? "en-US" : "es-MX"}"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style><body class="ui-studio"><div id="root"></div><script src="/mobile.js"></script></body></html>`});
        if(url.pathname==="/mobile.js") return route.fulfill({contentType:"text/javascript",
          body:bundle.outputFiles[0].text.replaceAll("__toESM(require_image(), 1)","require_image()")});
        if(/^\/(fonts\/[\w-]+\.(ttf|woff2)|assets\/logos\/logo_black\.svg)$/.test(url.pathname))
          return route.fulfill({path:join(studio,"public",url.pathname)});
        return route.abort();
      });
      const main=page.locator(".workspace-shell__main");
      if (path.startsWith("listening")) {
        await page.goto(origin+entry+"?"+audience+"&pending");
        await main.locator(".ui-skeleton:visible,[aria-busy=true]:visible").first().waitFor();
        await page.evaluate(()=>document.fonts.ready);
        await page.waitForTimeout(500);
        await main.getByRole("status").filter({hasText:/Cargando/}).first().waitFor();
        assert.equal(await page.locator(".ui-frame-top .ui-skeleton,.ui-nav-dock .ui-skeleton").count(),0);
        await page.screenshot({path:join(output,name+"-loading.png")});
        assert.deepEqual(await page.evaluate(measure),[]);
      }
      const multi = path === "listening/topics";
      await page.goto(origin+entry+"?"+audience+(multi?"&multi":""));
      await main.waitFor();
      await page.evaluate(()=>document.fonts.ready);
      if(path.endsWith("topics")) await page.locator("[data-plot=momentum] canvas").first().waitFor();
      await page.waitForTimeout(550);
      await main.locator(".ui-skeleton:visible,[aria-busy=true]:visible").first().waitFor({state:"hidden"});
      const issues=new Set();
      const bar = page.locator(".ui-frame-top");
      await bar.getByText("Tienda de prueba", {exact:true}).waitFor();
      const search = bar.getByRole("button",{name:"Buscar",exact:true});
      await search.waitFor();
      if (path === "listening") {
        if (width < 768) await search.tap(); else await search.click();
        const find = page.getByRole("dialog");
        await find.getByRole("textbox").fill("menc");
        await find.getByRole("link",{name:"Menciones",exact:true}).waitFor();
        await page.waitForTimeout(420);
        await page.screenshot({path:join(output,name+"-search.png")});
        await page.keyboard.press("Escape");
        await find.waitFor({state:"hidden"});
      }
      if (width < 768 && audience === "client" && (multi || path === "listening")) {
        await page.locator(".ui-nav-dock").getByRole("button",{name:"Más"}).tap();
        const menu = page.getByRole("dialog");
        await menu.getByText("Idioma", {exact:true}).waitFor();
        assert.deepEqual(await menu.getByRole("link").allTextContents(),
          ["Menciones", ...(multi?["Cambiar de marca"]:[]),"Cerrar sesión"]);
        assert.match(await menu.innerText(), /Menciones[\s\S]*Idioma[\s\S]*Cerrar sesión/u);
        assert.equal(await menu.getByRole("link",{name:"Menciones"}).getAttribute("href"),"/brands/demo/listening/mentions");
        await page.waitForTimeout(420);
        await page.screenshot({path:join(output,name+"-more.png")});
        await page.keyboard.press("Escape");
        await menu.waitFor({state:"hidden"});
      }
      if(path==="studies" && audience==="team") await main.locator("tbody tr").first().waitFor();
      if(path.startsWith("listening")){
        // Require the real system bar on every Listening screen, including the phone sheet trigger.
        const controls=main.locator("[data-ui-filter-bar]:visible").first();
        await controls.getByRole("button").first().waitFor();
        assert.equal(await main.locator(".signal-v2-filter:visible, .signal-v2-attribute-filters:visible").count(),0);
        assert.equal(await controls.evaluate(el=>el.scrollWidth>el.clientWidth+1),false);
      }
      if(width<768 && path.startsWith("listening")){
        assert.equal(await bar.locator(".workspace-shell__account:visible").count(),0);
        for(const button of [search,bar.getByRole("button",{name:/^Filtros/})]){
          const box=await button.boundingBox();
          assert.ok(box && box.width>=44 && box.height>=44);
        }
        const open=bar.getByRole("button",{name:/^Filtros/});
        const dialog=page.getByRole("dialog").last();
        const press=async locator=>{await locator.tap();};
        const field=async label=>{await press(dialog.getByRole("button",{name:new RegExp("^"+label)}).first());};
        const apply=()=>press(dialog.getByRole("button",{name:"Aplicar",exact:true}));
        await press(open);
        await dialog.waitFor();
        await page.waitForTimeout(380);
        await page.screenshot({path:join(output,name+"-filters.png")});
        await field("Periodo");
        await press(dialog.getByRole("button",{name:"Filtros",exact:true}));
        if(!path.endsWith("/mentions")){
          await field("Relevancia");
          await press(dialog.getByRole("button",{name:"Filtros",exact:true}));
          await page.keyboard.press("Escape");
          await dialog.waitFor({state:"hidden"});
        }else{
          assert.equal(await main.locator("table:visible").count(),0);
          assert.doesNotMatch(await main.innerText(),/Evidencia viva|Live evidence/);
          await field("Periodo");
          await field("Últimos 7 días");
          await apply();
          await field("Comparar con");
          await field("Periodo anterior");
          await field("Red");
          await press(dialog.getByRole("checkbox",{name:/Instagram/i}));
          await apply();
          await field("País");
          await press(dialog.getByRole("checkbox",{name:"Colombia"}));
          await apply();
          await field("Relevancia");
          await field("Todo, también");
          await field("Idioma");
          await field("ES$");
          await field("Autor");
          await dialog.getByRole("textbox",{name:"Autor"}).fill("ejemplo");
          await apply();
          await field("Buscar menciones");
          await dialog.getByRole("textbox",{name:"Buscar menciones"}).fill("entrega");
          await apply();
          await field("Sentimiento");
          await field("Positivo");
          await field("Tópico");
          await field("Entregas");
          await field("Ordenar menciones");
          await field("Más antiguas primero");
          await apply();
          await dialog.waitFor({state:"hidden"});
          await page.waitForURL(u=>u.searchParams.get("q")==="entrega");
          await page.waitForFunction(()=>window.calls.some(url=>url.includes("limit=1")));
          const params=new URL(page.url()).searchParams;
          for(const [k,v] of Object.entries({direction:"asc",platform:"instagram",author:"ejemplo",
              language:"es",sentiment:"positive",topic:"t"+"1".repeat(32),country:"CO",focus:"all",
              start:"2026-12-03",end:"2026-12-09"}))assert.equal(params.get(k),v,k);
          await page.screenshot({path:join(output,name+"-applied.png")});
          await press(open);
          await field("Limpiar");
          await apply();
          await dialog.waitFor({state:"hidden"});
          await page.waitForURL(u=>!u.searchParams.has("q"));
          for(const key of ["platform","language","author","sentiment","topic","country","focus"])
            assert.ok(!new URL(page.url()).searchParams.has(key),key);
        }
      }
      if(width>=768 && path.endsWith("/mentions")){
        if(width<768) assert.equal(await main.locator("table:visible").count(),0);
        const press=locator=>width<768?locator.tap():locator.click();
        const filters=main.locator("[data-ui-filter-bar]");
        const more=filters.getByRole("button",{name:/Más filtros/});
        assert.doesNotMatch(await main.innerText(), /Evidencia viva|Live evidence/);
        await page.screenshot({path:join(output,name+"-bar.png")});
        const dialog=page.getByRole("dialog").last();
        const openFilter=async (label,shot)=>{
          await press(filters.getByRole("button",{name:label}));
          await dialog.waitFor();
          await page.waitForTimeout(380);
          await page.screenshot({path:join(output,`${name}-${shot}.png`)});
        };
        if(audience==="client"){
          await openFilter(/^Datos:/,"scope");
          await dialog.getByText(/Menciones que puedes abrir/).waitFor();
          await page.keyboard.press("Escape");
          await dialog.waitFor({state:"hidden"});
          await openFilter(/^Periodo/,"period");
          await press(dialog.getByRole("button",{name:"Últimos 7 días"}));
          await press(dialog.getByRole("button",{name:"Aplicar",exact:true}));
          await dialog.waitFor({state:"hidden"});
          await page.waitForURL(u=>u.searchParams.has("start"));
          await openFilter(/^País/,"country");
          await press(dialog.getByRole("button",{name:"Colombia",exact:true}));
          await dialog.waitFor({state:"hidden"});
          await page.waitForURL(u=>u.searchParams.get("country")==="CO");
          await openFilter(/^Relevancia/,"focus");
          await press(dialog.getByRole("button",{name:"Sólo lo de paso",exact:true}));
          await dialog.waitFor({state:"hidden"});
          await page.waitForURL(u=>u.searchParams.get("focus")==="passing");
          await openFilter(/^Comparar con/,"comparison");
          await press(dialog.getByRole("button",{name:"Periodo anterior",exact:true}));
          await dialog.waitFor({state:"hidden"});
          await page.waitForFunction(()=>window.calls.some(url=>url.includes("&limit=1")));
        }
        await press(more);
        await dialog.waitFor();
        await page.waitForTimeout(420);
        for(const issue of await page.evaluate(measure)) issues.add(issue);
        await page.screenshot({path:join(output,name+"-filters.png")});
        await dialog.getByRole("textbox",{name:"Buscar menciones"}).fill("entrega");
        await press(dialog.getByRole("combobox",{name:"Sentimiento"}));
        await press(page.getByRole("option",{name:"Positivo"}));
        const topic=dialog.getByRole("combobox",{name:"Tópico"});
        await topic.fill("Entrega");
        await press(page.getByRole("option",{name:/Entregas/}));
        await press(dialog.getByRole("checkbox",{name:/Instagram/i}));
        await press(dialog.getByRole("combobox",{name:"Idioma"}));
        await press(page.getByRole("option",{name:"ES",exact:true}));
        await dialog.getByRole("textbox",{name:"Autor"}).fill("ejemplo");
        await press(dialog.getByRole("combobox",{name:"Ordenar menciones"}));
        await press(page.getByRole("option",{name:"Más antiguas primero"}));
        const apply=dialog.getByRole("button",{name:"Aplicar",exact:true});
        await apply.scrollIntoViewIfNeeded();
        await page.screenshot({path:join(output,name+"-selected.png")});
        await press(apply);
        await dialog.waitFor({state:"hidden"});
        await page.waitForURL(u=>u.searchParams.get("q")==="entrega");
        const params=new URL(page.url()).searchParams;
        for(const [key,value] of Object.entries({direction:"asc",platform:"instagram",author:"ejemplo",language:"es",sentiment:"positive",topic:"t"+"1".repeat(32)})){
          assert.equal(params.get(key),value,key);
        }
        await page.waitForTimeout(360);
        await page.screenshot({path:join(output,name+"-applied.png")});
        await press(more);
        await press(dialog.getByRole("button",{name:"Limpiar",exact:true}));
        await press(apply);
        await dialog.waitFor({state:"hidden"});
        await page.waitForURL(u=>!u.searchParams.has("q"));
        const cleared=new URL(page.url()).searchParams;
        assert.equal(cleared.get("direction"),"desc");
        if(audience==="client"){
          assert.equal(cleared.get("country"),"CO");
          assert.equal(cleared.get("focus"),"passing");
          assert.equal(cleared.get("start"),"2026-12-03");
          assert.equal(cleared.get("end"),"2026-12-09");
        }
        for(const key of ["platform","language","author","sentiment","topic"])assert.ok(!new URL(page.url()).searchParams.has(key));
        await main.evaluate(e=>e.scrollTop=0);
      }
      if (path==="listening") {
        assert.ok(await main.locator("article.signal-v2-card:visible").count()>=6);
        const table=main.getByRole("table").filter({hasText:"Reparto local"});
        await table.waitFor();
        assert.equal(await table.getByRole("columnheader",{name:"Tipo",exact:true}).count(),0);
        assert.doesNotMatch(await main.innerText(), /Sin comparación|Zona horaria del workspace/);
        await table.getByRole("button").first().click();
        await page.getByText("Entrega local",{exact:true}).first().waitFor();
        await page.waitForTimeout(400);
        await page.screenshot({path:join(output,name+"-original.png")});
        await page.keyboard.press("Escape");
        await page.waitForTimeout(350);
        await main.evaluate(e=>e.scrollTop=0);
      }
      for(let i=0;i<60;i++) {
        await page.waitForTimeout(100);
        for(const issue of await page.evaluate(measure)) issues.add(issue);
        const bottom=await main.evaluate(e=>e.scrollTop+e.clientHeight>=e.scrollHeight-1);
        if(i===0 || bottom || process.env.STUDIO_CAPTURE_SCROLL)
          await page.screenshot({path:join(output,name+"-"+i+".png")});
        if(bottom) break;
        await main.evaluate(e=>e.scrollBy(0,Math.floor(e.clientHeight*0.85)));
      }
      assert.ok(await main.evaluate(e=>e.scrollTop+e.clientHeight>=e.scrollHeight-1),"reached end of main");
      if (audience === "client" && path === "listening") {
        await page.goto(origin+entry+"?client&english");
        const table = main.getByRole("table").filter({hasText:"Local delivery"});
        await table.waitFor();
        assert.equal(await table.getByRole("columnheader",{name:"Type",exact:true}).count(),0);
        assert.doesNotMatch(await main.innerText(), /No comparison|Live evidence|Workspace timezone|Reparto local/i);
        await table.getByRole("button").first().click();
        await page.getByText("Entrega local",{exact:true}).first().waitFor();
        await page.waitForTimeout(400);
        await page.screenshot({path:join(output,name+"-original-en.png")});
      }
      assert.deepEqual([...errors,...issues],[]);
    });
  }
}
