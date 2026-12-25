import {require as tsRequire} from "tsx/cjs/api";
import {readFile} from "node:fs/promises";
import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { readdirSync } from "node:fs";
import { build } from "esbuild";
import { densityChecks } from "./studio-density.mjs";

async function homeBundle(studio) {
  const mocks={
    "@/app/actions/locale":"export async function setUserLocaleAction(){}",
    "next-intl/server":'import {createTranslator} from "next-intl";import messages from "./messages/es-MX.json";export async function getLocale(){return "es-MX"};export async function getTranslations(namespace){return createTranslator({locale:"es-MX",messages,namespace})}',
    "@/lib/auth/guards":'export const requireStudioUser=async()=>({appUser:{id:"actor",primaryRole:"noisia_admin",userType:"noisia_internal"}})',
    "@/lib/db":"export const pool={}",
    "@noisia/db":`export const listBrandEngagementsV1=async()=>[{id:"brief",status:"approved",revision:2}],
      listeningBounds=async()=>({date_to:"2026-12-11"}),
      brandProgress=async()=>({slots:18,received:3,waiting:0,files:14,published:2,latest:"2026-12-08",collected:150234})`,
    "@/lib/data/admin-workspace":'export const getAdminBrandWorkspaceIdentity=async()=>({workspaceId:"workspace",timezone:"UTC"})',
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
    if(e.matches(block)) {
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
  densityChecks({browser,appBundle,studio,output,origin,css,measure});
  const home=homeBundle(studio);
  const listening=["listening","listening/topics","listening/mentions"];
  test("Listening checks cover every workspace page with its real filter bar",()=>{
    const root=join(studio,"src/app/(app-workspace)/brands/[slug]/listening");
    const pages=readdirSync(root,{recursive:true}).filter(file=>file.endsWith("page.tsx"))
      .map(file=>join("listening",file.slice(0,-"page.tsx".length)).replace(/\/$/u,""));
    assert.deepEqual(pages.sort(),[...listening].sort());
  });
  async function fixture(t,path,width){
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
        if(url.protocol==="blob:")return route.continue();
        if(url.origin!==origin) return route.abort();
        if(url.pathname===entry) return route.fulfill({contentType:"text/html",
          body:`<!doctype html><html lang="${url.searchParams.has("english") ? "en-US" : "es-MX"}"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style><body class="ui-studio"><div id="root"></div><script src="/mobile.js"></script></body></html>`});
        if(url.pathname==="/mobile.js") return route.fulfill({contentType:"text/javascript",
          body:bundle.outputFiles[0].text.replaceAll("__toESM(require_image(), 1)","require_image()")});
        if(/^\/(fonts\/[\w-]+\.(ttf|woff2)|assets\/logos\/logo_black\.svg)$/.test(url.pathname))
          return route.fulfill({path:join(studio,"public",url.pathname)});
        return route.abort();
      });
      return {page,entry,errors};
  }
  for(const source of ["mentions","topics"])for(const width of [390,1440]){
    test(`Filtered download ${source} ${width}`,{timeout:45000},async t=>{
      const {page,entry,errors}=await fixture(t,"listening/"+source,width);
      const {conversationFile}=tsRequire(join(studio,"../../services/workers/src/workers/conversation-file.ts"),import.meta.url);
      const ticket="a".repeat(48),signature="b".repeat(64);
      let command;
      await page.route("**/conversation-exports*",async route=>{
        const req=route.request(),params=new URL(req.url()).searchParams;
        if(req.method()==="POST"){
          command=req.postDataJSON();
          return route.fulfill({json:{ticket},status:202});
        }
        assert.equal(params.get("ticket"),ticket);
        if(!params.has("signature"))return route.fulfill({json:{status:"ready",signature,until:123}});
        if(params.get("ticket")!==ticket||params.get("signature")!==signature)return route.abort();
        const file=conversationFile("team",command);
        file.emit({kind:"mention",published:"",body:"Synthetic row",platform:"Web",country:"MX",focus:"about",topics:["Delivery"],direction:"trigger"});
        return route.fulfill({body:file.finish(),headers:{"content-disposition":'attachment; filename="conversation.'+command.format+'"',"content-type":"application/octet-stream"}});
      });
      await page.goto(origin+entry+"?team");
      const click=locator=>width===390?locator.tap():locator.click();
      const button=name=>page.getByRole("button",{name,exact:true}).filter({visible:true}).first();
      for(const ext of ["csv","xlsx"]){
        await click(button("Exportar datos"));
        await button("CSV").waitFor();
        await page.waitForTimeout(320);
        await page.screenshot({path:join(output,`download-${source}-${width}-${ext}.png`)});
        const [download]=await Promise.all([page.waitForEvent("download",{timeout:12000}),click(button(ext.toUpperCase()))]);
        assert.equal(command.source,source);
        assert.match(command.selection,source==="mentions"?/scope_digest=/:/desde=/);
        assert.equal(download.suggestedFilename(),"conversation."+ext);
        const bytes=await readFile(await download.path());
        if(ext==="csv")assert.match(bytes.toString(),/Synthetic row/);
        else {
          const {unzipSync}=tsRequire(join(studio,"../../services/workers/node_modules/fflate"),import.meta.url);
          const sheet=Buffer.from(unzipSync(bytes)["xl/worksheets/sheet1.xml"]);
          assert.match(sheet.toString(),/Synthetic row/u);
        }
        await page.getByRole("dialog").waitFor({state:"hidden"});
      }
      assert.deepEqual(errors,[]);
      assert.deepEqual(await page.evaluate(measure),[]);
    });
  }
  for (const role of ["team","client"]) for (const width of [375,1440,390]) {
    test(`Source spaces ${role} ${width}`,{timeout:45000},async t=>{
      const {page,entry,errors}=await fixture(t,"sources/searches",width);
      await page.goto(origin+entry+"?spaces&"+role);
      const main=page.locator(".workspace-shell__main");
      await main.waitFor();
      const press=locator=>width<768?locator.tap():locator.click();
      const capture=async name=>{
        // The background is inert while a sheet is open. Scroll its own viewport.
        const panel=page.getByRole("dialog").last();
        const viewport=await panel.count()?await panel.evaluateHandle(el=>{
          for(const node of [el,...el.querySelectorAll("*")]){
            if(/auto|scroll/.test(getComputedStyle(node).overflowY) && node.scrollHeight>node.clientHeight)return node;
          }
          return el;
        }):await main.elementHandle();
        await viewport.evaluate(el=>el.scrollTop=0);
        for(let i=0;i<40;i++){
          await page.waitForTimeout(120);
          assert.deepEqual(await page.evaluate(measure),[]);
          await page.screenshot({path:join(output,`spaces-${role}-${width}-${name}-${i}.png`)});
          if(await viewport.evaluate(el=>el.scrollTop+el.clientHeight>=el.scrollHeight-1))break;
          await viewport.evaluate(el=>el.scrollBy(0,Math.floor(el.clientHeight*.85)));
        }
        assert.ok(await viewport.evaluate(el=>el.scrollTop+el.clientHeight>=el.scrollHeight-1));
        assert.deepEqual(errors,[]);
      };
      if(role==="client"){
        assert.doesNotMatch(await main.innerHTML(),/Ejemplo|slot0|micro_usd|receipt|coverage|prompt|query_text/);
        await capture("hidden");
        return;
      }
      await main.getByText("13 sin consulta").waitFor();
      assert.doesNotMatch(await main.innerText(),/Plan de adquisición|lineage|queries|v2 ·/);
      const cells=main.locator(".ui-table__row").first().locator("td:visible");
      const first=main.locator(".ui-table__row").first();
      assert.equal(await first.locator("th:visible").count(),1);
      assert.equal(await cells.count(),2,"period and status stay visible at every width");
      await main.getByText("Fuente · CSV",{exact:true}).waitFor();
      assert.ok((await first.innerText()).includes("15"));
      if(width>=980)assert.equal(await main.getByRole("columnheader",{name:"Sobre",exact:true}).count()>0,true);
      assert.equal(await first.locator("button:visible, a:visible").count(),1);
      if(width<980){
        assert.deepEqual(await first.locator(".ui-table__label:visible").allTextContents(),["Periodo"]);
        assert.ok((await first.getByRole("button").boundingBox()).height>=44);
      }
      const references=main.getByRole("table",{name:"Marcas de referencia"});
      assert.match(await references.innerText(),/Referencia Norte/);
      await capture("groups");
      for(const [label,field] of [["Configurar búsquedas","objective"],["Proponer búsquedas","suggest"],["Publicar","apply"],["Descartar","discard"],["Decidir","evidence"]]){
        await press(main.getByRole("button",{name:label,exact:true}));
        const sheet=page.getByRole("dialog").last();
        await sheet.waitFor();
        if(field!=="evidence"){
          assert.ok((await sheet.innerText()).includes(label));
          assert.doesNotMatch(await sheet.innerText(),/brief de adquisición|plan de adquisición|queries|activar el plan|no activa el plan/i);
        }
        if(field==="apply")await sheet.locator('textarea[name="evidence"][required]').waitFor();
        if(field==="discard")await sheet.getByRole("button",{name:"Descartar borrador",exact:true}).waitFor();
        if(field==="objective"||field==="evidence")await sheet.locator("textarea[name="+field+"]").fill("Prueba");
        await capture(field);
        await page.keyboard.press("Escape");
        await page.getByRole("dialog").waitFor({state:"hidden"});
      }
      const pendingSearches=main.locator("summary").filter({hasText:"13 sin consulta"});
      assert.equal(await pendingSearches.count(),1);
      assert.equal(await pendingSearches.evaluate(node=>node.parentElement.open),false);
      await press(pendingSearches);
      assert.equal(await main.getByRole("button",{name:"Escribir consulta",exact:true}).count(),13);
      await capture("empty");
      await press(pendingSearches);
      await press(main.getByText("Espacio 0",{exact:true}));
      const panel=page.getByRole("dialog");
      await panel.getByText("Ejemplo.csv").waitFor();
      await press(panel.getByRole("button",{name:"Versión 1"}));
      const literal=panel.locator("[data-literal]").last();
      await literal.waitFor({state:"attached"});
      assert.ok(!await literal.isVisible());
      await press(literal.locator("xpath=ancestor::details[1]/summary"));
      assert.deepEqual(await literal.evaluate(el=>{
        const style=getComputedStyle(el);
        return [style.fontVariantLigatures,style.fontFamily.includes("monospace")];
      }),["none",true]);
      await capture("detail");
      await page.keyboard.press("Escape");
      await panel.waitFor({state:"hidden"});
      await press(references.getByRole("button",{name:"Referencia Norte"}));
      await panel.waitFor();
      const review=panel.getByRole("button",{name:"Revisar",exact:true});
      if(await review.count())await press(review);
      else{
        await page.keyboard.press("Escape");
        await panel.waitFor({state:"hidden"});
        await press(references.getByRole("button",{name:"Revisar",exact:true}));
      }
      const save=panel.getByRole("button",{name:"Guardar decisión"});
      await save.waitFor();
      assert.equal(await panel.locator("[name=evidence]").count(),0);
      await press(save);
      await references.getByText("Aprobada",{exact:true}).waitFor();
      await page.goto(origin+entry+"?spaces&team&english");
      assert.match(await main.getByRole("table",{name:"Reference brands"}).innerText(),/Referencia Norte/);
      for(const label of ["Set up searches","Suggest searches","Publish","Discard"]){
        await press(main.getByRole("button",{name:label,exact:true}));
        const sheet=page.getByRole("dialog").last();
        assert.ok((await sheet.innerText()).includes(label));
        assert.doesNotMatch(await sheet.innerText(),/acquisition (plan|brief|queries)|activate the plan/i);
        await capture(label.replaceAll(" ","-"));
        await page.keyboard.press("Escape");
        await sheet.waitFor({state:"hidden"});
      }
    });
  }
  test("Account features save on change, inherit and link to private usage",async t=>{
    const width=Number(process.env.STUDIO_CAPTURE_WIDTH||375);
    const {page,entry,errors}=await fixture(t,"settings/noisia",width);
    await page.goto(origin+entry+"?team");
    const press=locator=>width<768?locator.tap():locator.click();
    const main=page.locator("main");
    await main.getByText("Aún no disponible").first().waitFor().catch(async error=>{
      assert.deepEqual(errors,[]);
      throw Error(error.message+" "+(await page.locator("body").innerText()).slice(0,200));
    });
    assert.equal(await main.getByRole("switch").count(),4);
    const semantic=main.getByRole("switch",{name:"Búsqueda semántica"});
    assert.equal(await semantic.isChecked(),true);
    await press(semantic.locator(".."));
    await main.getByText("Guardado").waitFor();
    assert.deepEqual(await page.evaluate(()=>window.savedChange),{organization:null,feature:"search",enabled:false});
    await page.evaluate(()=>document.fonts.ready);
    await page.waitForTimeout(500);
    const ends=await main.getByRole("switch").evaluateAll(nodes=>nodes.map(node=>node.closest("label").getBoundingClientRect().right));
    assert.ok(ends.every(right=>right<=width),JSON.stringify(ends));
    await page.screenshot({path:join(output,"settings-account.png")});
    await press(main.getByRole("switch",{name:"Ask Noisia"}).locator(".."));
    await main.getByText("Guardado").waitFor();
    assert.deepEqual(await page.evaluate(()=>window.savedChange),{organization:null,feature:"questions",enabled:false});
    await main.getByLabel("Buscar organización").fill("Uno");
    const organization=main.getByRole("row").filter({has:page.getByText("Demo Uno",{exact:true})});
    await press(organization.getByRole("button",{name:"Editar",exact:true}));
    const editor=page.getByRole("dialog",{name:"Demo Uno",exact:true});
    const askChoice=editor.getByRole("radiogroup",{name:"Ask Noisia"});
    await press(askChoice.getByRole("radio",{name:"Encendido",exact:true}));
    await askChoice.getByRole("radio",{name:"Encendido",checked:true}).waitFor();
    await editor.getByText("Guardado",{exact:true}).waitFor();
    assert.deepEqual(await page.evaluate(()=>window.savedChange),{organization:"a",feature:"questions",enabled:true});
    assert.doesNotMatch(await editor.innerHTML(),/USD|0\.45|2026-01-04/);
    await page.screenshot({path:join(output,"settings-organization.png")});
    await press(editor.getByRole("button",{name:"Cerrar",exact:true}));
    await editor.waitFor({state:"hidden"});
    assert.equal(await main.getByRole("link",{name:"Consumo",exact:true}).getAttribute("href"),"/settings/noisia/usage");
    assert.doesNotMatch(await main.innerHTML(),/USD|0\.45|2026-01-04/);
    assert.deepEqual(errors,[]);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  });
  test("Usage history opens the monthly receipts and pages in both directions",async t=>{
    const width=Number(process.env.STUDIO_CAPTURE_WIDTH||375);
    const {page,entry,errors}=await fixture(t,"settings/noisia/usage",width);
    await page.goto(origin+entry+"?team");
    const main=page.locator("main");
    const press=locator=>width<768?locator.tap():locator.click();
    if(width<980)for(const control of await main.locator("button:visible,a:visible").all()){
      assert.ok((await control.boundingBox()).height>=40,await control.innerText());
    }
    await press(main.getByRole("button",{name:"Demo Uno",exact:true}).last());
    await main.getByText("4 ene 2026, 05:20",{exact:true}).waitFor();
    await page.screenshot({path:join(output,"settings-receipts.png")});
    await press(main.getByRole("button",{name:"Siguiente",exact:true}));
    await main.getByText("1 ene 2026, 04:20",{exact:true}).waitFor();
    assert.doesNotMatch(await main.innerText(),/2026-01-0[14]T/);
    await press(main.getByRole("button",{name:"Anterior",exact:true}));
    await main.getByText("4 ene 2026, 05:20",{exact:true}).waitFor();
    assert.deepEqual(errors,[]);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  });
  test("Leaving listening survives late reads in the old tree",{timeout:45000},async t=>{
    const width=Number(process.env.STUDIO_CAPTURE_WIDTH || 375);
    await Promise.all(listening.map(async path=>{
      const {page,entry,errors}=await fixture(t,path,width);
      await page.goto(origin+entry+"?team&late&view=all_conversations&start=2026-08-31&end=2026-11-29");
      await page.waitForFunction(()=>window.releaseRead && window.inFlight);
      const target="/brands/demo/"+(path.endsWith("/topics")?"briefs":"studies");
      // The router commits the new URL while the previous segment is still mounted.
      const link=page.locator(`a[href="${target}"]:visible`).first();
      if(width<768 && target.endsWith("/briefs")) await page.locator(".ui-nav-dock").getByRole("button",{name:"Más"}).tap();
      if(width<768)await link.tap(); else await link.click();
      await page.waitForURL(origin+target);
      await page.waitForTimeout(250);
      await page.evaluate(()=>window.releaseRead());
      await page.waitForTimeout(10000);
      assert.equal(page.url(),origin+target,path);
      assert.equal(await page.evaluate(()=>history.state?.destination),true);
      assert.equal(await page.evaluate(()=>window.inFlight.aborted),true,path);
      assert.deepEqual(errors,[]);
    }));
  });
  for(const audience of ["client","team"]) for(const path of [...listening,"studies",...(audience==="team"?["home"]:[])]) {
    const widths=process.env.STUDIO_CAPTURE_WIDTH?[Number(process.env.STUDIO_CAPTURE_WIDTH)]
      :path.startsWith("listening")?[375,1440]:[375];
    for(const width of widths){
    const name=audience+"-"+path.replace("/","-")+(width===375?"":"-"+width);
    test("Phone "+name,{timeout:60000},async t=>{
      const {page,entry,errors}=await fixture(t,path,width);
      const main=page.locator(".workspace-shell__main");
      let pendingColumns;
      const columns=locator=>locator.evaluate(grid=>{
        const children=Array.from(grid.children);
        const top=children[0].getBoundingClientRect().top;
        return children.filter(child=>Math.abs(child.getBoundingClientRect().top-top)<1).length;
      });
      if (path.startsWith("listening") || path==="studies") {
        await page.goto(origin+entry+"?"+audience+"&frame");
        await main.locator(".ui-skeleton:visible").first().waitFor();
        await page.locator(".ui-frame-top:visible").getByText("Tienda de prueba",{exact:true}).waitFor();
        if(width<768)await page.locator(".ui-nav-dock:visible").waitFor();
        await main.evaluate(async e=>{
          await document.fonts.ready;
          await Promise.allSettled(e.getAnimations().map(animation=>animation.finished));
        });
        await page.screenshot({path:join(output,name+"-frame.png")});
        assert.deepEqual(await page.evaluate(measure),[]);
      }
      if (path.startsWith("listening")) {
        await page.goto(origin+entry+"?"+audience+"&pending");
        await main.locator(".ui-skeleton:visible,[aria-busy=true]:visible").first().waitFor();
        await page.evaluate(()=>document.fonts.ready);
        await page.waitForTimeout(500);
        await main.getByRole("status").filter({hasText:/Cargando/}).first().waitFor();
        const skeleton=main.locator("[data-ui-skeleton]").first();
        await skeleton.waitFor();
        assert.equal(await skeleton.locator(".tw\\:sr-only").count(),1);
        if(!path.endsWith("mentions")) pendingColumns=await columns(skeleton.locator(":scope > div").first());
        else assert.equal(await skeleton.locator(".ui-mention-gallery > *").count(),9);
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
      if(pendingColumns)assert.equal(pendingColumns,await columns(main.locator(multi?"[data-summary]":".ui-figures").first()));
      const issues=new Set();
      const bar = page.locator(".ui-frame-top");
      await bar.getByText("Tienda de prueba", {exact:true}).waitFor();
      const search = bar.getByRole("button",{name:"Buscar",exact:true});
      await search.waitFor();
      if (path === "listening") {
        if (width < 768) await search.tap(); else await search.click();
        const find = page.getByRole("dialog");
        const field=find.getByRole("combobox");
        await field.waitFor();
        await page.waitForFunction(()=>document.activeElement?.getAttribute("role")==="combobox");
        await field.fill("Pregunta de ejemplo");
        const ask=find.getByRole("option",{name:"Pregunta a Noisia",exact:true});
        await ask.waitFor();
        await page.screenshot({path:join(output,name+"-ask.png")});
        if(width<768)await ask.tap();else await ask.click();
        await find.waitFor({state:"hidden"});
        assert.deepEqual(await page.evaluate(()=>window.asked),{slug:"demo",query:"Pregunta de ejemplo"});
        assert.equal(page.url().includes("Pregunta"),false);
        if(width<768)await search.tap();else await search.click();
        await field.fill("menc");
        await field.press("ArrowDown");
        await find.getByRole("option",{name:"Menciones",exact:true}).waitFor();
        assert.ok(await field.getAttribute("aria-activedescendant"));
        await page.waitForTimeout(420);
        await page.screenshot({path:join(output,name+"-search.png")});
        await field.press("Enter");
        await page.waitForFunction(()=>window.calls.includes("push:/brands/demo/listening/mentions"));
        await find.waitFor({state:"hidden"});
      }
      if (width < 768 && audience === "client" && (multi || path === "listening")) {
        await page.locator(".ui-nav-dock").getByRole("button",{name:"Más"}).tap();
        const menu = page.getByRole("dialog");
        await menu.getByText("Synthetic operator", {exact:true}).waitFor();
        await menu.getByText("demo@example.invalid", {exact:true}).waitFor();
        await menu.getByText("Idioma", {exact:true}).waitFor();
        assert.deepEqual(await menu.getByRole("link").allTextContents(),
          ["Briefs","Menciones","Tableros", ...(multi?["Cambiar de marca"]:[]),"Cerrar sesión"]);
        assert.match(await menu.innerText(), /Menciones[\s\S]*Idioma[\s\S]*Cerrar sesión/u);
        assert.equal(await menu.getByRole("link",{name:"Menciones"}).getAttribute("href"),"/brands/demo/listening/mentions");
        assert.equal(await menu.getByRole("link",{name:"Tableros"}).getAttribute("href"),"/brands/demo/boards");
        await page.waitForTimeout(420);
        await page.screenshot({path:join(output,name+"-more.png")});
        await page.keyboard.press("Escape");
        await menu.waitFor({state:"hidden"});
      }
      if(path==="studies"){
        await main.locator('.ui-list a[href*="/studies/sample-"]').first().waitFor();
        assert.equal(await main.locator("input:visible,textarea:visible").count(),0);
        assert.equal(await main.locator('a[href$="/studies/runs"]').count(),audience==="team"?1:0);
        if(audience==="team"){
          const create=main.getByRole("button",{name:"Nuevo estudio"});
          if(width<768)await create.tap();else await create.click();
          const dialog=page.getByRole("dialog");
          await dialog.getByRole("button",{name:"Crear estudio",exact:true}).waitFor();
          assert.doesNotMatch(await dialog.innerHTML(),/3\.00|USD|micro_usd/);
          await page.waitForTimeout(350);
          await page.screenshot({path:join(output,name+"-new.png")});
          const press=button=>width<768?button.tap():button.click();
          const close=async()=>{await page.keyboard.press("Escape");await dialog.waitFor({state:"hidden"});};
          await page.evaluate(()=>{
            const original=window.fetch;
            window.creations=[];
            window.fetch=async(url,opts)=>{
              if(opts?.method!=="POST"||!url.endsWith("/studies"))return original(url,opts);
              window.creations.push(JSON.parse(opts.body));
              return new Promise(resolve=>{window.interrupt=()=>resolve(Response.json({error:"retry"},{status:503}));});
            };
          });
          for(const label of ["Nombre del estudio","Sujeto exacto del estudio","Categoría","Marca propia"])
            await dialog.getByRole("textbox",{name:label,exact:true}).fill("Ejemplo sintético");
          await press(dialog.getByRole("button",{name:"Crear estudio",exact:true}));
          await page.waitForFunction(()=>window.creations.length===1);
          await close();
          await press(create);
          await dialog.getByRole("button",{name:"Creando…"}).waitFor();
          await page.evaluate(()=>window.interrupt());
          const retry=dialog.getByRole("button",{name:"Reintentar",exact:true});
          await retry.waitFor();
          await close();
          await press(create);
          await press(retry);
          await page.waitForFunction(()=>window.creations.length===2);
          const [first,second]=await page.evaluate(()=>window.creations);
          assert.ok(first.idempotency_key);
          assert.equal(Object.hasOwn(first,"guided"),false);
          assert.equal(Object.hasOwn(first,"book_estimate"),false);
          assert.deepEqual(second,first);
          await close();
        }
        if(audience==="client")assert.doesNotMatch(await main.innerHTML(),/micro_usd|USD|kappa|prompt|run_id|coverage|estimate|sample_size/);
      }
      if(path.startsWith("listening")){
        // Require the real system bar on every Listening screen, including the phone sheet trigger.
        // Chart menus use UiFilterBar too. Count only the page audience bar on Panorama.
        const controls=main.locator(path==="listening"?'[data-ui-filter-bar="audience"]:visible, [data-ui-filter-bar].ui-filter-grid:visible' :"[data-ui-filter-bar]:visible");
        assert.equal(await controls.count(),1);
        await controls.getByRole("button").first().waitFor();
        assert.equal(await main.locator(".signal-v2-filter:visible, .signal-v2-attribute-filters:visible").count(),0);
        assert.equal(await controls.evaluate(el=>el.scrollWidth>el.clientWidth+1),false);
      }
      if(path==="home"){
        assert.equal(await main.locator(".ui-process-step").count(),4);
        const destinations=await main.locator("a[href]").evaluateAll(links=>links.map(link=>link.getAttribute("href")));
        assert.equal(destinations.length,4);
        assert.equal(new Set(destinations).size,destinations.length);
        assert.doesNotMatch(await main.innerText(),/De los datos a Signal|From data to Signal/);
        const tops=await main.locator(".ui-process-step").evaluateAll(els=>els.map(e=>e.offsetTop));
        assert.equal(new Set(tops).size,width>=1280?1:4);
        assert.match(await main.innerText(),/150,234/u);
      }
      if(path.endsWith("/mentions")){
        assert.match(await main.innerText(),/131/u);
        const columns=main.getByRole("button",{name:/^Columnas/});
        if(width<768){
          const first=main.locator("[data-mention-row]").first();
          await page.screenshot({path:join(output,name+"-cards.png")});
          const box=await first.boundingBox();
          assert.ok(box && box.y<300,"first mention above 300 px: "+JSON.stringify(box));
          assert.equal(await columns.count(),0);
          await main.getByRole("button",{name:"Ver completa",exact:true}).first().tap();
          const collapse=main.getByRole("button",{name:"Ver menos",exact:true}).first();
          const bounds=await collapse.boundingBox();
          assert.ok(bounds && bounds.x>=0 && bounds.x+bounds.width<=width,JSON.stringify(bounds));
          await page.screenshot({path:join(output,name+"-expanded.png")});
          await collapse.tap();
          await main.getByRole("button",{name:"Seleccionar enlaces",exact:true}).tap();
          await main.getByRole("button",{name:"Listo",exact:true}).tap();
          await main.getByRole("button",{name:"Siguiente",exact:true}).tap();
          await main.getByText(/51–52 de 52/).waitFor();
          assert.ok(await page.evaluate(()=>window.calls.some(url=>url.includes("cursor=more")&&url.includes("known_collected="))));
          assert.match(await main.innerText(),/131/u);
          assert.ok(!new URL(page.url()).searchParams.has("known_collected"));
          await main.getByRole("button",{name:"Página anterior",exact:true}).tap();
          await first.waitFor();
          await main.evaluate(el=>el.scrollTop=0);
        } else {
          await main.locator(".ui-mention-gallery [data-mention-row]").first().waitFor();
          if(audience==="client"){
            await page.clock.install();
            await page.goto(origin+entry+"?client&incoming");
            await main.locator(".ui-mention-gallery [data-mention-row]").first().waitFor();
            await page.waitForTimeout(400);
            await page.clock.fastForward(61000);
            await page.waitForFunction(()=>window.polls===1);
            await page.clock.fastForward(61000);
            assert.equal(await page.evaluate(()=>window.polls),1);
            await page.clock.fastForward(61000);
            const incoming=main.getByRole("button",{name:"3 nuevas · Ver"});
            await incoming.waitFor();
            await page.screenshot({path:join(output,name+"-incoming.png")});
            await incoming.click();
            await incoming.waitFor({state:"hidden"});
          }
          assert.equal(await columns.count(),0);
          assert.equal(await main.locator(".ui-mention-gallery").evaluate(el=>getComputedStyle(el).columnCount),
            width>=1920?"4":width>=1440?"3":width>=1024?"2":"auto");
          await page.screenshot({path:join(output,name+"-cards.png")});
          await main.getByText("Mostrar tabla",{exact:true}).click();
          assert.equal(await columns.count(),audience==="team"?1:0);
          assert.ok(await main.locator(".ui-compact-table").evaluate(el=>el.scrollWidth<=el.clientWidth+2));
          const sort=main.locator("thead button");
          assert.equal(await sort.count(),1);
          await sort.click();
          await page.waitForURL(url=>url.searchParams.get("direction")==="asc");
          await main.locator('thead th[aria-sort="ascending"]').waitFor();
          await page.screenshot({path:join(output,name+"-table.png")});
          if(audience==="team"){
            await columns.click();
            const dlg=page.getByRole("dialog");
            const grip=dlg.locator("[draggable=true]").first();
            await grip.focus();
            await grip.press("ArrowDown");
            await page.screenshot({path:join(output,name+"-columns.png")});
            await page.keyboard.press("Escape");
            await dlg.waitFor({state:"hidden"});
          }
        }
      }
      async function checkSearchCommand(press){
        await page.locator(".ui-chip").getByRole("img",{name:/Instagram/i}).waitFor();
        await page.keyboard.press("Meta+k");
        const command=page.getByRole("dialog").last();
        await command.getByRole("combobox").fill("café OR té");
        const link=command.getByRole("option",{name:/café OR té/});
        await link.waitFor();
        await page.screenshot({path:join(output,name+"-search-command.png")});
        await press(link);
        await page.waitForFunction(()=>window.calls.some(value=>value.startsWith("push:") && value.includes("caf%C3%A9")));
        const href=new URL((await page.evaluate(()=>window.calls.filter(value=>value.startsWith("push:")).at(-1))).slice(5),origin);
        assert.equal(href.searchParams.get("q"),"café OR té");
        assert.equal(href.searchParams.get("author"),"ejemplo");

        await command.waitFor({state:"hidden"});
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
          if(path==="listening"){
            for(const label of ["Red","Idioma","Autor"]){
              await field(label);
              if(label==="Idioma"){
                await dialog.getByText("FR",{exact:true}).waitFor();
                assert.equal(await dialog.getByText("PT",{exact:true}).count(),0);
              }
              await press(dialog.getByRole("button",{name:"Filtros",exact:true}));
            }
          }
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
          await main.getByRole("button",{name:/Limpiar Colombia/}).waitFor();
          await main.getByText("52 con filtros",{exact:true}).waitFor();
          await checkSearchCommand(press);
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
          await press(more);
          await dialog.getByRole("button",{name:/^Datos:/}).click();
          await page.getByText(/Menciones que puedes abrir/).first().waitFor();
          await page.keyboard.press("Escape");
          await page.keyboard.press("Escape");
          await dialog.waitFor({state:"hidden"});
          await openFilter(/^Periodo/,"period");
          await press(dialog.getByRole("button",{name:"Últimos 7 días"}));
          await press(dialog.getByRole("button",{name:"Aplicar",exact:true}));
          await dialog.waitFor({state:"hidden"});
          await page.waitForURL(u=>u.searchParams.has("start"));
          await openFilter(/^País/,"country");
          await press(dialog.getByRole("checkbox",{name:/Colombia/}));
          await press(dialog.getByRole("button",{name:"Aplicar",exact:true}));
          await dialog.waitFor({state:"hidden"});
          await page.waitForURL(u=>u.searchParams.get("country")==="CO");
          await openFilter(/^Comparar con/,"comparison");
          await press(dialog.getByRole("button",{name:"Periodo anterior",exact:true}));
          await dialog.waitFor({state:"hidden"});
          await page.waitForFunction(()=>window.calls.some(url=>url.includes("&limit=1")));
        }
        await openFilter(/^Red/,"network");
        await press(dialog.getByRole("checkbox",{name:/Instagram/i}));
        await press(dialog.getByRole("button",{name:"Aplicar",exact:true}));
        await dialog.waitFor({state:"hidden"});
        await page.waitForURL(u=>u.searchParams.get("platform")==="instagram");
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
        if(audience==="client"){
          await press(dialog.getByRole("combobox",{name:"Relevancia"}));
          await press(page.getByRole("option",{name:"Sólo lo de paso"}));
        }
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
        await checkSearchCommand(press);
        await press(more);
        await press(dialog.getByRole("button",{name:"Limpiar",exact:true}));
        await press(apply);
        await dialog.waitFor({state:"hidden"});
        await page.waitForURL(u=>!u.searchParams.has("q"));
        const cleared=new URL(page.url()).searchParams;
        assert.equal(cleared.get("direction"),"desc");
        if(audience==="client"){
          assert.equal(params.get("focus"),"passing");
          assert.equal(cleared.get("country"),null);
          assert.equal(cleared.get("focus"),null);
          assert.equal(cleared.get("start"),"2026-12-03");
          assert.equal(cleared.get("end"),"2026-12-09");
        }
        for(const key of ["platform","language","author","sentiment","topic"])assert.ok(!new URL(page.url()).searchParams.has(key));
        await main.evaluate(e=>e.scrollTop=0);
      }
      if (path==="listening") {
        await main.getByText(/My parcel arrived/).first().waitFor();
        await main.getByText("@sample",{exact:true}).first().waitFor();
        const withoutAuthor = main.getByText(/Still waiting on the delivery window/).first();
        await withoutAuthor.waitFor();
        assert.equal(await withoutAuthor.evaluate(el => el.parentElement.querySelector("strong")?.innerText ?? ""), "");
        assert.equal(await main.locator(".ui-figures .ui-kpi").count(),6);
        assert.equal(await main.locator(".signal-v2-topics-card,.signal-v2-data-footer").count(),0);
        const questions=main.getByRole("region",{name:"Preguntas de la marca"});
        await questions.getByText("145",{exact:true}).waitFor();
        assert.equal(await questions.getByRole("table").count(),0);
        assert.ok(await questions.evaluate(box=>box.scrollWidth<=box.clientWidth+1),"question and percentages fit their column");
        // Only delivery has a known topic volume (1,200). Other client rows keep counts.
        assert.equal(await questions.locator('[data-plot="stacked"]').count(),audience === "team" ? 3 : 1);
        if (audience === "client") assert.match(await questions.innerText(), /3[.,]3\s?%/);
        assert.equal(await questions.locator('[data-plot="line"]').count(),1);
        // Same 145 mentions, two authorized bases. The client sees the collected
        // cut (34,802). The internal question table can use its 200 answers.
        const distribution = await questions.innerText();
        if (audience === "team") {
          assert.match(distribution, /145\s+72[.,]5\s?%/);
          assert.match(distribution, /200 menciones respondidas/);
          assert.doesNotMatch(distribution, /Sin señal clara/);
        } else {
          assert.match(distribution, /145\s+0[.,]4\s?%/);
          assert.match(distribution, /Sin señal clara/);
          assert.doesNotMatch(distribution, /72[.,]5\s?%|menciones respondidas/);
        }
        await questions.getByRole("button",{name:/Which delivery/}).click();
        await page.getByRole("dialog").getByRole("button",{name:/What was/}).click();
        await questions.getByText("140",{exact:true}).waitFor();
        assert.match(await questions.innerText(), audience === "team" ? /140\s+70\s?%/ : /140\s+0[.,]4\s?%/);
        assert.doesNotMatch(await main.innerText(), /Sin comparación|Zona horaria del workspace/);
        const tabs=main.getByRole("tablist").first();
        for (const tab of await tabs.getByRole("tab").all()) {
          await tab.click();
          assert.equal(await tab.getAttribute("aria-selected"),"true");
        }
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
        if (width >= 768) {
          await page.goto(origin+entry+"?client&nomap");
          const bar = main.locator("[data-ui-filter-bar]:visible").first();
          await bar.getByRole("button",{name:/^Periodo/}).waitFor();
          assert.equal(await bar.getByRole("button",{name:/^(Red|Más filtros|Idioma|Autor|País)/}).count(),0);
          await bar.locator(".ui-tag").first().waitFor();
          await page.screenshot({path:join(output,name+"-nomap.png")});
        }
        await page.goto(origin+entry+"?client&english");
        await main.getByText(/My parcel arrived/).first().waitFor();
        await main.getByText("@sample",{exact:true}).first().waitFor();
        const withoutAuthor = main.getByText(/Still waiting on the delivery window/).first();
        await withoutAuthor.waitFor();
        assert.equal(await withoutAuthor.evaluate(el => el.parentElement.querySelector("strong")?.innerText ?? ""), "");
        assert.equal(await main.locator(".ui-figures .ui-kpi").count(),6);
        assert.doesNotMatch(await main.innerText(), /No comparison|Live evidence|Workspace timezone|Reparto local/i);
        await main.getByText(/My parcel arrived/).first().scrollIntoViewIfNeeded();
        await page.screenshot({path:join(output,name+"-original-en.png")});
      }
      if (multi || (path === "studies" && audience === "client")) {
        if (width < 768) assert.equal(await bar.locator(".ui-account-trigger:visible").count(), 0);
        if (width < 768) await search.tap(); else await search.click();
        const dialog = page.getByRole("dialog");
        const option = dialog.getByRole("group").last().getByRole("option").nth(2);
        const label = await option.locator("span[title]").innerText();
        if (multi) {
          assert.equal(label, "Cambios de domicilio");
          await option.getByText("1,363 menciones", {exact:true}).waitFor();
        }
        if (width < 768) await option.tap(); else await option.click();
        await dialog.waitFor({state:"hidden"});
        await page.waitForFunction(isTopic => {
          const key = new URLSearchParams(location.search).get(isTopic ? "topico" : "study");
          return key && window.calls.some(url => !url.startsWith("push:") && (isTopic
            ? new URL(url, location.origin).searchParams.get("detail") === key
            : url.endsWith("/studies/" + key)));
        }, multi);
        await main.getByText(label,{exact:true}).last().waitFor();
        await page.waitForTimeout(450);
        await page.screenshot({path:join(output,name+"-selected.png")});
      }
      assert.deepEqual([...errors,...issues],[]);
    });
  }
  }
}
