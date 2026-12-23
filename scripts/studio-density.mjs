import assert from "node:assert/strict";
import { test } from "node:test";
import { join } from "node:path";

// Measure the actual line breaks. A CSS width in ch alone cannot ensure readable lines.
function longestLine(element) {
  const lines=new Map();
  const range=document.createRange();
  const walker=document.createTreeWalker(element,NodeFilter.SHOW_TEXT);
  for(let node=walker.nextNode();node;node=walker.nextNode()){
    const cell=node.parentElement.closest(".ui-cell-preview");
    const bounds=cell && node.parentElement.getBoundingClientRect();
    for(let i=0;i<node.length;i++){
      range.setStart(node,i);
      range.setEnd(node,i+1);
      const glyph=range.getBoundingClientRect();
      // A single-line table preview clips the overflowing glyphs. Measure
      // only the visible part there and the entire quote in the reader.
      if(!glyph.width || !glyph.height || (bounds && (glyph.right>bounds.right || glyph.left<bounds.left)))continue;
      const row=Math.round(glyph.top);
      lines.set(row,(lines.get(row)??0)+1);
    }
  }
  return Math.max(0,...lines.values());
}

async function checkDetailBreakpoint(page,origin){
  const labels=[];
  for(const brand of [true,false]){
    for(const width of [1280,1440]){
      await page.setViewportSize({width,height:900});
      const path=brand?"/brands/demo/listening/mentions":"/signal/synthetic/mentions";
      await page.goto(origin+path+"?team&density");
      if(brand)await page.getByText("Mostrar tabla",{exact:true}).click();
      const headings=page.locator(".ui-compact-table thead th");
      await headings.first().waitFor();
      const initial=await headings.allInnerTexts();
      const aside=page.locator(".ui-reading-list > aside");
      const automatic=await aside.count();
      if(initial.includes("Autor")){
        await page.getByRole("button",{name:"Columnas",exact:true}).click();
        await page.getByRole("checkbox",{name:"Autor",exact:true}).click();
        await page.keyboard.press("Escape");
        await headings.getByText("Autor",{exact:true}).waitFor({state:"hidden"});
      }
      await page.locator(".ui-cell-preview button").first().click();
      if(width>=1440)await aside.waitFor();
      else await page.getByRole("dialog").waitFor();
      labels.push({brand,width,initial,automatic,opened:await headings.allInnerTexts()});
    }
  }
  console.log("mention columns",JSON.stringify(labels));
  await page.setViewportSize({width:1440,height:900});
  await page.goto(origin+"/brands/demo/listening/topics?team&density");
  const detail=page.locator("[data-detail]").first();
  await detail.waitFor();
  const original=await detail.elementHandle();
  for(const width of [1280,1440]){
    await page.setViewportSize({width,height:900});
    await page.waitForFunction(wide=>{
      const panel=document.querySelector("[data-detail]");
      const chart=document.querySelector("[data-plot=momentum]");
      return panel && chart && Boolean(panel.compareDocumentPosition(chart) & Node.DOCUMENT_POSITION_FOLLOWING)===wide;
    },width>=1440);
    const retained=await original.evaluate(el=>el.isConnected);
    console.log("topic detail retained",width,retained);
    assert.ok(retained,"moving the detail must retain local state");
  }
  for(const {initial,automatic,opened,width} of labels){
    assert.ok(initial.includes("Autor") && initial.includes("Interacciones"));
    assert.equal(automatic,0);
    assert.ok(!opened.includes("Autor"));
    assert.equal(opened.includes("Interacciones"),width<1440);
    if(width>=1440)assert.equal(opened.length,3);
  }
}

export function densityChecks({browser,appBundle,studio,output,origin,css,measure}){
  const widths=process.env.STUDIO_CAPTURE_WIDTH?[Number(process.env.STUDIO_CAPTURE_WIDTH)]:[1920,2560];
  for(const width of widths)for(const role of ["team","client"]){
    test(`Density ${width} ${role}`,{timeout:90000},async t=>{
      const phone=width<768;
      const context=await browser.newContext({viewport:{width,height:phone?812:900},isMobile:phone,hasTouch:phone,serviceWorkers:"block"});
      t.after(()=>context.close());
      const page=await context.newPage(),errors=[];
      page.on("pageerror",error=>errors.push(error.message));
      page.setDefaultTimeout(9000);
      await page.route("**/*",route=>{
        const url=new URL(route.request().url());
        if(url.origin!==origin)return route.abort();
        if(url.pathname==="/density.js")return route.fulfill({contentType:"text/javascript",
          body:appBundle.outputFiles[0].text.replaceAll("__toESM(require_image(), 1)","require_image()")});
        if(/^\/(fonts\/[\w-]+\.(ttf|woff2)|assets\/logos\/logo_black\.svg)$/.test(url.pathname))
          return route.fulfill({path:join(studio,"public",url.pathname)});
        if(!route.request().isNavigationRequest())return route.abort();
        return route.fulfill({contentType:"text/html",body:`<!doctype html><html lang="es-MX"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style><body class="ui-studio"><div id="root"></div><script src="/density.js"></script></body></html>`});
      });
      if(role==="team" && width===widths[0]){
        await checkDetailBreakpoint(page,origin);
        await page.goto(origin+"/brands/demo?team&brandActivity");
        await page.locator('a[href="/brands/demo/studies?study=one"]').waitFor();
        assert.equal(await page.getByText("Tópicos con mayor cambio").count(),0,"empty summaries stay hidden");
        assert.equal(await page.getByRole("alert").count(),1,"failed summaries stay visible alongside available studies");
        await page.getByText("Últimas menciones").waitFor();
        await page.goto(origin+"/brands/demo/listening?team&wideTable");
        const compact=page.locator(".ui-compact-table");
        await compact.waitFor();
        const measurements=[];
        for(const size of [1024,1280]){
          await page.setViewportSize({width:size,height:800});
          const bounds=await compact.evaluate(el=>{
            el.scrollLeft=el.scrollWidth;
            return [document.documentElement.scrollWidth-innerWidth,el.scrollLeft,el.clientWidth,el.scrollWidth];
          });
          measurements.push([size,...bounds]);
          const header=page.locator("table").last().locator("thead");
          await page.evaluate(()=>window.scrollTo(0,380));
          assert.ok(await page.evaluate(()=>scrollY>=380));
          assert.ok(Math.abs((await header.boundingBox()).y)<=1,"directory headings follow the page");
          await page.evaluate(()=>window.scrollTo(0,0));
        }
        console.log("seven columns",measurements);
        assert.ok(measurements.every(([,overflow,scrolled])=>overflow<=1 && scrolled>0),
          "the table owns horizontal overflow at 1024 and 1280");
        await page.setViewportSize({width,height:phone?812:900});
      }
      const main=page.locator(".workspace-shell__main");
      for(const [path,selector] of [
        ["listening",".ui-dashboard"],
        ["listening/topics","[data-plot=momentum] canvas"],
        ["listening/mentions",".ui-reading-list"],
        ["studies",".ui-list"],
        ...(role==="team"?[["briefs",".ui-list"],["sources/searches",".ui-reading-list"]]:[])
      ]){
        const file=`density-${width}-${role}-${path.replace("/","-")}`;
        await page.goto(`${origin}/brands/demo/${path}?${role}&density`);
        await page.evaluate(()=>document.fonts.ready);
        await main.locator(selector+":visible").first().waitFor();
        await main.locator(".ui-skeleton:visible,[aria-busy=true]:visible").first().waitFor({state:"hidden"});
        await page.waitForTimeout(420);
        assert.equal(await main.locator(".ui-notice--error:visible").count(),0,file);
        if(role==="client")assert.doesNotMatch(await main.innerHTML(),/spent_micro_usd|cap_micro_usd|source_engine_execution_id|prompt_version|sample_size/);
        if(path==="sources/searches"){
          assert.equal(await page.evaluate(()=>window.calls.some(url=>url.includes("query-versions"))),false);
          const show=main.getByRole("button",{name:"Ver consulta",exact:true});
          if(phone)await show.tap();else await show.click();
          const text=main.getByText("entrega AND horario",{exact:true});
          await text.waitFor({state:"attached"});
          assert.ok(!await text.isVisible());
          await text.locator("xpath=ancestor::details[1]/summary").click();
          await text.waitFor();
          assert.equal(await text.evaluate(e=>!!e.closest(".ui-reading-list > aside")),width>=1440);
        }
        if(path==="briefs"){
          const form=main.locator("form").filter({has:page.getByRole("button",{name:"Nuevo brief"})});
          const box=await form.boundingBox();
          assert.ok(box.width>0 && box.width<=720);
          const type=form.getByRole("button",{name:"Tipo · Estudio de marca",exact:true});
          await type.click();
          const selected=page.getByRole("button",{name:"Estudio de marca",exact:true,pressed:true});
          await selected.waitFor();
          await page.screenshot({path:join(output,file+"-form.png")});
          await page.keyboard.press("Escape");
          await selected.waitFor({state:"hidden"});
          assert.equal(await type.getAttribute("aria-expanded"),"false");
          if(width>=1440){
            const item=main.locator(".ui-list a").nth(1);
            await item.hover();
            const preview=main.locator(".ui-reading-list > aside");
            await preview.getByText("Objetivos 2").waitFor();
            await main.locator(".ui-list a").first().focus();
            await preview.getByText("Objetivos 1").waitFor();
          }
        }
        if(width>=1440){
          if(path==="listening"){
            const lines = await main.locator(".ui-figures").first().evaluate(row =>
              new Set([...row.children].map(item => item.getBoundingClientRect().top)).size);
            assert.equal(lines, 1, "overview figures fit a single desktop row");
            if (width >= 1440) {
              const tops=await main.locator(".ui-dashboard").first().evaluate(node=>
                [...node.children].map(child=>Math.round(child.getBoundingClientRect().top)));
              assert.equal(new Set(tops).size,1,"the three charts stay on the same row");
            }
            const count=await main.locator(".ui-dashboard").first().evaluate(node=>{
              const columns=getComputedStyle(node).gridTemplateColumns.split(" ").length;
              const card=[...node.children].find(child=>!child.dataset.span);
              return columns / Number(getComputedStyle(card).gridColumnStart.split(" ").at(-1));
            });
            assert.ok(width<1920 ? count===3 : width===1920 ? count===4 : count>=4 && count<=6, "dashboard columns "+count);
          }
          if(path==="studies" && role==="team"){
            const question = await main.locator("#ask-noisia").boundingBox();
            const list = await main.locator(".ui-list").first().boundingBox();
            assert.ok(question && list && question.width <= 500 && question.x >= list.x + list.width,
              "the question sits beside the study list at a readable width");
          }
          if(path==="listening/topics"){
            const first = await main.locator("[data-topic]").first().boundingBox();
            const detail = await main.locator("[data-detail]").first().boundingBox();
            assert.ok(first && detail && first.y < 800 && detail.x >= first.x + first.width,
              "the directory and detail appear together before the first fold");
            assert.ok(first.height <= 40, "desktop topic rows stay compact");
            assert.ok(await main.locator("[data-topic] svg[data-trend]").count() > 0, "trends are visible per topic");
          }
          if(path==="listening/mentions"){
            await main.getByText("Mostrar tabla",{exact:true}).click();
            const columns = await main.locator(".ui-compact-table thead th").allInnerTexts();
            assert.ok(columns.includes("Autor") && columns.includes("Interacciones"),"show available metadata before selection");
            assert.ok(!columns.includes("Sentimiento") && !columns.includes("Tópico"),"omit absent classification");
            const first = await main.locator(".ui-compact-table tbody tr").first().boundingBox();
            assert.ok(first && first.height <= 40, "desktop mention rows stay compact");
            await main.locator(".ui-cell-preview button").first().click();
            const detail=main.locator(".ui-reading-list > aside");
            await detail.waitFor();
            const table=main.locator(".ui-compact-table");
            assert.ok(await table.evaluate(el=>el.scrollWidth<=el.clientWidth+2), "preview fits beside mentions");
            if(width===1920){
              await page.setViewportSize({width:1440,height:900});
              await detail.waitFor();
              assert.ok(await table.evaluate(el=>el.scrollWidth<=el.clientWidth+2));
              await page.setViewportSize({width,height:900});
            }
            const texts=main.locator(".ui-reading-list .ui-table__row .ui-button:visible,.ui-reading-list .ui-quote p:visible");
            assert.ok(await texts.count());
            for(const record of await texts.all()){
              const length=await record.evaluate(longestLine);
              assert.ok(length<=90,`a mention exceeds 90 characters (${length}, ${await record.evaluate(el=>el.tagName)})`);
            }
          }
          const margin=await main.evaluate(el=>{
            const rect=el.getBoundingClientRect();
            const boxes=[...el.querySelectorAll(".ui-dashboard > *, .ui-list, .ui-table, .ui-reading-list > aside, .ui-reading-list .ui-form-grid, .ui-panel--detail, [data-plot] canvas, .ui-metrics > *")]
              .map(e=>e.getBoundingClientRect()).filter(r=>r.width>0);
            return (rect.right-Math.max(...boxes.map(r=>r.right)))/rect.width;
          });
          console.log(file,"right",Math.round(margin*100)+"%");
          assert.ok(margin<=0.25,file+" unused right width "+margin);
        }
        await main.evaluate(el=>el.scrollTop=0);
        for(let i=0;i<60;i++){
          await page.waitForTimeout(90);
          for(const issue of await page.evaluate(measure))errors.push(file+" "+issue);
          const done=await main.evaluate(el=>el.scrollTop+el.clientHeight>=el.scrollHeight-1);
          if(i===0||done||process.env.STUDIO_CAPTURE_SCROLL)await page.screenshot({path:join(output,file+"-"+i+".png")});
          if(done)break;
          await main.evaluate(el=>el.scrollBy(0,Math.floor(el.clientHeight*0.85)));
        }
        assert.ok(await main.evaluate(el=>el.scrollTop+el.clientHeight>=el.scrollHeight-1),file);
        if(path==="sources/searches"){
          await main.getByRole("button",{name:"Ocultar consulta",exact:true}).click();
          await main.getByText("entrega AND horario").waitFor({state:"detached"});
        }
      }
      assert.deepEqual([...new Set(errors)],[]);
    });
  }
}
