import assert from "node:assert/strict";
import { test, after } from "node:test";
import { createRequire } from "node:module";
import { mkdir, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { build } from "esbuild";
import { chromium, webkit } from "playwright";

const studio = resolve("apps/studio");
const requireStudio = createRequire(join(studio, "package.json"));
const destination = resolve(process.env.RUNNER_TEMP || ".data", "studio-ui");
await mkdir(destination, { recursive: true });
const engine = process.env.STUDIO_BROWSER === "webkit" ? webkit : chromium;
const browser = await engine.launch();
after(() => browser.close());
const css = (await Promise.all(["app/globals", "components/ui/tokens", "components/ui/ui"].map(async file => {
  const from = join(studio, "src", file + ".css");
  const source = await readFile(from, "utf8");
  return file.endsWith("tokens") ? (await requireStudio("postcss")([requireStudio("@tailwindcss/postcss")({base: studio})])
    .process(source, {from})).css : source;
}))).join("\n");

const bundle = await build({
  bundle: true, write: false, platform: "browser", jsx: "automatic", tsconfig: join(studio, "tsconfig.json"),
  define: { "process.env.NODE_ENV": '"production"', "process.env.NOISIA_STUDY_GALLERY_RENDER": '"1"', "process.env": "{}" },
  plugins: [{ name: "offline-study-actor", setup(builder) {
    builder.onResolve({filter:/^\.\/chart-runtime$/}, ({path}) => ({path,namespace:"chart-loader"}));
    builder.onLoad({filter:/.*/,namespace:"chart-loader"}, () => ({
      resolveDir:studio, contents:`
        import {prepareChart as load} from "./src/components/ui/chart-runtime";
        export {init,chartTooltip} from "./src/components/ui/chart-runtime";
        export async function prepareChart(svg,extra) {
          if (window.failSankey && extra==="sankey") throw Error("chunk unavailable");
          await load(svg,extra);
        }
      `,
    }));
    builder.onResolve({filter:/^@\/lib\/auth\/app-guards$/}, ({path}) => ({path,namespace:"synthetic"}));
    builder.onLoad({filter:/.*/,namespace:"synthetic"}, () => ({
      contents:'export function requireTeamUser(path){if(path!=="/ui/study-page")throw Error("unexpected page")}',
    }));
  }}],
  stdin: { loader: "tsx", resolveDir: studio, contents: `
    import {UiStudyPage} from "./src/components/ui/UiStudyPage";
    import {syntheticResolvedPage} from "./src/lib/study-spec/fixtures";
    import Gallery from "./src/app/(app)/ui/study-page/page";
    import {createRoot} from "react-dom/client";
    import {NextIntlClientProvider} from "next-intl";
    import {UiStudyChart} from "./src/components/ui/UiStudyChart";
    import {example} from "./src/lib/study-page/samples";
    import es from "./messages/es-MX.json";
    import en from "./messages/en-US.json";
    const root = createRoot(document.querySelector("main"));
    const locale = document.documentElement.lang;
    window.defaultReader = () => root.render(
      <NextIntlClientProvider locale={locale} timeZone="UTC" messages={locale==="es-MX"?es:en}>
        <UiStudyPage page={syntheticResolvedPage} preserveFragment/>
      </NextIntlClientProvider>);
    window.readFault = fault => {
      const page = structuredClone(syntheticResolvedPage);
      const slide = page.slides[fault==="present"?0:2];
      if(fault==="block") {
        slide.layout="two";
        slide.blocks[0].area="left";
        slide.blocks[0].chart.table=null;
        slide.blocks.push({...page.slides[1].blocks[0],area:"right",id:"b2"});
      } else slide.layout="missing";
      root.render(<NextIntlClientProvider locale={locale} timeZone="UTC" messages={locale==="es-MX"?es:en}>
        <UiStudyPage page={page} mode={fault==="present"?"present":"read"}/>
      </NextIntlClientProvider>);
    };
    const surface = innerWidth === 390 ? "story" : "page";
    const drill = token => { if(token !== "signed-test") throw Error("wrong group"); document.body.dataset.drill = "ok"; };
    const charts = Object.fromEntries(["bar","diverging","line","heatmap"].map(type => {
      const c = example(type);
      return [type,{...c,table:{...c.table,drill:{0:"signed-test"}}}];
    }));
    charts.limit={...charts.bar,options:{sort:"asc",limit:3,highlight:{key:"m01"}}};
    charts.small={...charts.bar,table:{...charts.bar.table,rows:charts.bar.table.rows.map((r,i)=>
      i===0?{...r,mentions:{value:3,text:"3"}}:r)}};
    charts.reference={...charts.bar,options:{reference_line:{y:180}}};
    charts.quarter={...charts.line,table:{...charts.line.table,rows:charts.line.table.rows.map((r,i)=>
      i===0?{...r,mes:{k:"2026-Q1",l:"Q1"}}:r)}};
    charts.kpi=example("kpi");
    charts.sankey=example("sankey");
    window.show = (type,active=true,fixed=false) => {
      const chart = charts[type];
      root.render(<NextIntlClientProvider locale={locale} timeZone="UTC" messages={locale==="es-MX"?es:en}>
        <h1>{chart.title}</h1>
        <div className="tw:h-96">
          <UiStudyChart chart={{...chart}} surface={surface} active={active} static={fixed} onDrill={token=>drill(token)}/>
        </div>
        <p>{chart.table.base}</p>
      </NextIntlClientProvider>);
    };
    if (location.search === "?gallery") {
      Gallery().then(page=>root.render(<NextIntlClientProvider locale={locale} timeZone="UTC" messages={locale==="es-MX"?es:en}>
        {page}</NextIntlClientProvider>));
    } else window.show("bar");
  ` },
});

async function open(t, width, reducedMotion = "no-preference", gallery = false) {
  const phone = width === 390;
  const page = await browser.newPage({ viewport: {width,height: phone ? 844 : 940}, hasTouch: phone, reducedMotion, serviceWorkers: "block" });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  t.after(async () => { await page.close(); assert.deepEqual(errors, []); });
  await page.route("**/*", async route => {
    const url = new URL(route.request().url());
    if (url.origin !== "https://studio.example.test") return route.abort();
    if (/^\/fonts\/ProductSans-(Regular|Bold)\.ttf$/.test(url.pathname))
      return route.fulfill({path: join(studio, "public", url.pathname), contentType: "font/ttf"});
    if (url.pathname === "/ui/study-page/render") {
      assert.equal(url.searchParams.get("mode"),"print");
      assert.equal(url.searchParams.get("example"),"study");
      return route.fulfill({contentType:"text/html",body:renderStudyDocument({
        ...syntheticResolvedPage,language:url.searchParams.get("lang")},{mode:"print"})});
    }
    if (/^\/study-art\/[a-z_-]+\.(svg|jpg|png)$/.test(url.pathname))
      return route.fulfill({path:join(studio,"public",url.pathname)});
    if (url.pathname !== "/ui/study-page") return route.abort();
    return route.fulfill({contentType: "text/html", body: '<!doctype html><html lang="' + (phone ? "es-MX" : "en-US") +
      '"><head><meta name="viewport" content="width=device-width"><style>' + css + '</style></head><body><main class="ui-scope"></main></body></html>'});
  });
  await page.goto("https://studio.example.test/ui/study-page" + (gallery ? "?gallery" : ""));
  await page.addScriptTag({content: bundle.outputFiles[0].text});
  await page.evaluate(() => document.fonts.ready);
  page.setDefaultTimeout(6000);
  return page;
}

test("a failed chart extension shows a localized status and allows the next chart", async t => {
  const page = await open(t,1440,"reduce");
  await page.locator("[data-plot-ready=true]").waitFor();
  await page.evaluate(()=>{ window.failSankey=true; window.show("sankey"); });
  const status = page.getByRole("status");
  await status.waitFor({timeout:2500});
  assert.equal(await status.textContent(),requireStudio("./messages/en-US.json").UiSystem.charts.error);
  await page.evaluate(()=>{ window.failSankey=false; });
  await page.getByRole("button",{name:requireStudio("./messages/en-US.json").App.loadingRetry}).click();
  await page.locator("[data-study-chart=sankey] [data-plot-ready=true] canvas").waitFor();
  await page.evaluate(()=>window.show("bar"));
  await page.locator("[data-study-chart=bar] [data-plot-ready=true] canvas").waitFor();
  assert.equal(await status.count(),0);
});

function checkLabels(node) {
  const host = node ?? document.querySelector("[data-plot]");
  const frame = host.getBoundingClientRect();
  const rects = [...host.querySelectorAll("svg text")].map(el => ({ text: el.textContent, box: el.getBoundingClientRect() }));
  const failures = [];
  for (const [i,{text,box}] of rects.entries()) {
    if (box.left < frame.left - 1 || box.right > frame.right + 1 || box.top < frame.top - 1 || box.bottom > frame.bottom + 1)
      failures.push("cut " + text);
    for (const other of rects.slice(i+1)) {
      const b = other.box;
      if (Math.min(b.right, box.right) - Math.max(b.left, box.left) > 1 && Math.min(b.bottom, box.bottom) - Math.max(b.top, box.top) > 1)
        failures.push(text + " / " + other.text);
    }
  }
  return failures;
}

for (const width of [390,1440]) test("study charts · " + width, async t => {
  const page = await open(t, width);
  const phone = width === 390;
  const plot = page.locator("[data-plot]");
  await plot.locator(phone ? "svg" : "canvas").first().waitFor();
  await page.waitForTimeout(1250);
  const box = await plot.boundingBox();
  const x = box.x + box.width * (phone ? .25 : .11);
  const y = box.y + box.height * (phone ? .107 : .5);
  if (phone) await page.touchscreen.tap(x, y);
  else await page.mouse.move(x,y);
  const tip = page.locator(".ui-chart-tip").first();
  await tip.waitFor();
  assert.match(await tip.textContent(), /300.*Menciones del motivo/);
  assert.equal(await tip.locator("button").textContent(), phone ? "Ver menciones" : "View mentions");
  assert.equal(await page.locator("body").getAttribute("data-drill"), null);
  if (phone) await tip.locator("button").tap();
  else await tip.locator("button").click();
  assert.equal(await page.locator("body").getAttribute("data-drill"), "ok");
  if (!phone) {
    await page.locator("body").evaluate(body=>delete body.dataset.drill);
    await page.mouse.click(x,y);
    assert.equal(await page.locator("body").getAttribute("data-drill"),"ok");
  }
  await page.mouse.move(0,0);
  await page.locator("h1").click();
  await page.waitForTimeout(400);
  for (const type of ["bar","diverging","line","heatmap"]) {
    await page.evaluate(type => window.show(type), type);
    await page.locator('[data-study-chart="'+type+'"]').waitFor();
    await page.waitForTimeout(1200);
    await page.screenshot({path:join(destination, engine.name() + "-study-" + type + "-" + width + ".png")});
    if (phone) {
      assert.ok(await plot.locator("svg text").count());
      assert.deepEqual(await page.evaluate(checkLabels), [],type);
    }
  }
});

for (const reduce of [true,false]) test("reactivation and motion preference · " + reduce, async t => {
  const page = await open(t,390,reduce ? "reduce" : "no-preference");
  const bar = page.locator("[data-plot][data-plot-ready=true] svg path").first();
  await bar.waitFor();
  await page.evaluate(() => window.show("bar",false));
  await page.locator('[data-active="false"]').waitFor();
  await page.waitForTimeout(100);
  const final = (await bar.boundingBox()).width;
  assert.ok(final > 300);
  await page.evaluate(() => window.show("bar",true));
  await page.locator('[data-active="true"]').waitFor();
  await page.waitForTimeout(90);
  const first = (await bar.boundingBox()).width;
  assert.ok(reduce ? first === final : first < final, JSON.stringify({first,final}));
  await page.waitForTimeout(1000);
  assert.equal((await bar.boundingBox()).width, final);
  await page.evaluate(()=>window.show("bar",true));
  await page.waitForTimeout(90);
  assert.equal((await bar.boundingBox()).width,final,"a new callback cannot replay the entrance");
  await page.setViewportSize({width:375,height:844});
  await page.waitForTimeout(120);
  assert.ok((await bar.boundingBox()).width>300,"resizing cannot replay the entrance");
  await page.evaluate(()=>window.show("kpi",false));
  const kpi=page.locator("[data-study-chart=kpi] .ui-kpi");
  await kpi.waitFor();
  assert.equal(await kpi.textContent(),"2");
  await page.evaluate(()=>window.show("kpi",true));
  await page.locator("[data-study-chart=kpi][data-active=true]").waitFor();
  assert.equal(await kpi.textContent(),reduce ? "2" : "0");
  await page.evaluate(()=>window.show("kpi",true,true));
  await page.waitForTimeout(40);
  assert.equal(await kpi.textContent(),"2");
});

test("5 · presentation reports a broken slide and still navigates",async t=>{
  const page=await open(t,1440,"reduce");
  const reports=[];
  page.on("console",m=>{if(m.type()==="error") reports.push(m.text());});
  await page.evaluate(()=>window.readFault("present"));
  await page.getByRole("status").filter({hasText:requireStudio("./messages/en-US.json").StudyPage.empty}).first().waitFor();
  assert.ok(reports.some(line=>line.includes("study_render_failed")));
  assert.doesNotMatch(await page.locator("body").innerText(),/study_render_failed|TypeError|stack trace/i);
  await page.locator("[data-study-mode=present]").focus();
  await page.keyboard.press("ArrowRight");
  await page.locator("#s02").waitFor();
});

for(const fault of ["block","slide"]) test("13 · reading isolates a broken "+fault, async t=>{
  const page=await open(t,390,"reduce");
  await page.evaluate(f=>window.readFault(f),fault);
  await page.locator("#s12").waitFor({timeout:3000});
  const fallback=page.getByRole("status").filter({hasText:requireStudio("./messages/es-MX.json").StudyPage.empty});
  await fallback.first().waitFor();
  if(fault==="block") assert.match(await page.locator("#s03 [data-block=b2]").textContent(),/1,200/);
});

test("16 · keys inside a presentation control do not change slides",async t=>{
  const page=await open(t,1440,"reduce",true);
  const host=page.locator('[data-study-mode="present"]');
  await host.locator("#s01").waitFor();
  await host.getByRole("button",{name:"Next slide"}).focus();
  await page.keyboard.press("ArrowRight");
  await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  assert.equal(await host.locator("[data-slide]").getAttribute("data-slide"),"s01");
  await host.focus();
  await page.keyboard.press("ArrowRight");
  await host.locator("#s02").waitFor();
});

test("16 · reaching either end keeps keyboard focus in the presentation", async t=>{
  const page=await open(t,1440,"reduce",true);
  const host=page.locator('[data-study-mode="present"]');
  for(const [end,step,button,id] of [["Home","ArrowRight","Previous slide","s01"],["End","ArrowLeft","Next slide","s12"]]){
    await host.focus();
    await page.keyboard.press(end);
    await page.keyboard.press(step);
    const control=host.getByRole("button",{name:button});
    await control.focus();
    await page.keyboard.press("Enter");
    await host.locator("#"+id).waitFor();
    assert.ok(await host.evaluate(el=>el.contains(document.activeElement)));
  }
});

test("the online reader opens the deck, jumps by thumbnail and retains the private fragment",async t=>{
  const page=await open(t,1440,"reduce",true);
  await page.evaluate(()=>{location.hash="private-fragment";window.defaultReader()});
  await page.getByRole("button",{name:"Read as a list"}).waitFor();
  await page.keyboard.press("ArrowRight");
  await page.locator("#s02").waitFor();
  await page.getByRole("button",{name:"Slide index"}).click();
  const drawer=page.getByRole("dialog");
  assert.equal(await drawer.locator("button[aria-current=page]").count(),1);
  await drawer.locator("section.slide").first().waitFor();
  await drawer.getByRole("button",{name:/^6 ·/}).click();
  await page.locator("#s06 [data-plot-ready=true]").waitFor();
  await page.getByRole("button",{name:"Read as a list"}).click();
  await page.locator("[data-study-mode=read] #s06").waitFor();
  await page.getByRole("button",{name:"Present",exact:true}).click();
  await page.locator("[data-study-mode=present] #s06").waitFor();
  assert.equal(new URL(page.url()).hash,"#private-fragment");
  await page.setViewportSize({width:390,height:844});
  await page.locator("[data-study-mode=read]").waitFor();
});

for (const width of [1440,390]) test("live page · " + width, async t => {
  const page = await open(t,width,"reduce",true);
  const host = page.locator('[data-study-mode="present"]');
  await host.waitFor();
  await host.focus();
  for (const [command,id] of [["ArrowRight","s02"],["PageDown","s03"],["PageUp","s02"],["ArrowLeft","s01"],["End","s12"],["Home","s01"]]) {
    await page.keyboard.press(command);
    await page.waitForFunction(id => location.hash === "#"+id,id);
    assert.equal(await host.locator("[data-slide]").getAttribute("data-slide"),id);
  }
  await host.locator("[data-slide]").evaluate(node => {
    for (const [name,x] of [["touchstart",260],["touchend",55]]) {
      const event = new Event(name,{bubbles:true});
      const p = {clientX:x,clientY:45};
      Object.assign(event, {touches:[p],changedTouches:[p]});
      node.dispatchEvent(event);
    }
  });
  await host.locator("#s02").waitFor();
  await page.keyboard.press("ArrowRight");
  await host.locator("#s03 [data-plot] :is(canvas,svg)").first().waitFor();
  await page.screenshot({path:join(destination,engine.name()+"-presentation-"+width+".png")});
  await page.getByRole("button",{name:width===390?"Leer":"Read",exact:true}).click();
  const read = page.locator('[data-study-mode="read"]');
  await read.locator("#s12").waitFor();
  assert.equal(await read.locator("[data-slide]").count(),12);
  await read.locator("#s03").scrollIntoViewIfNeeded();
  await read.locator("#s03 [data-active=true]").waitFor();
  if (width === 390) {
    for (const chart of await read.locator("[data-plot]").all()) {
      await chart.locator("svg text").first().waitFor();
      assert.deepEqual(await chart.evaluate(checkLabels),[],await chart.getAttribute("aria-label"));
    }
    assert.ok(await read.locator('#s09 svg text').getByText("Foro").count() || await read.locator('#s09 svg text').filter({hasText:"Foro"}).count());
  }
  await page.screenshot({fullPage:true,path:join(destination,engine.name()+"-reading-"+width+".png")});
  await page.getByRole("button",{name:width===390?"Biblioteca":"Library",exact:true}).click();
  const next = read.getByRole("button",{name:width===390?"Página siguiente":"Next page"}).last();
  const previous = read.getByRole("button",{name:width===390?"Página anterior":"Previous page"}).first();
  const seen = [];
  for (let start=1; start<=40; start+=12) {
    if (start>1) await next.click();
    const id = "s"+String(start).padStart(2,"0");
    await read.locator("#"+id).waitFor();
    if (start>1) await page.waitForFunction(id => location.hash === "#"+id,id);
    assert.equal(await read.locator("[data-block]").count(),Math.min(12,41-start));
    await page.waitForTimeout(500);
    const overflow = await read.locator("[data-slide]").evaluateAll(slides =>
      slides.filter(s => s.scrollWidth > s.clientWidth+1).map(s => s.querySelector("[data-component]").dataset.component));
    assert.deepEqual(overflow,[]);
    seen.push(...await read.locator("[data-slide]").evaluateAll(nodes=>nodes.map(n=>n.id)));
    const suffix = start===1 ? "" : "-s"+start;
    await page.screenshot({fullPage:true,path:join(destination,engine.name()+"-library-"+width+suffix+".png")});
  }
  assert.deepEqual(seen,libraryPage.slides.map(s=>s.id));
  assert.equal(await next.isDisabled(),true);
  await previous.click();
  await read.locator("#s25").waitFor();
  assert.equal(await read.locator("#s40").count(),0);
  await page.getByRole("button",{name:width===390?"Presentar":"Present",exact:true}).click();
  await host.locator("#s25").waitFor();
  await host.focus();
  await page.keyboard.press("End");
  await host.locator("#s40").waitFor();
  await page.getByRole("button",{name:width===390?"Leer":"Read",exact:true}).click();
  await read.locator("#s40").waitFor();
  assert.equal(await read.locator("[data-slide]").count(),4);
  await page.getByRole("button",{name:width===390?"Estudio":"Study",exact:true}).click();
  await page.getByRole("button",{name:width===390?"Vista de impresión":"Print preview",exact:true}).click();
  const print=page.frameLocator("iframe");
  await print.locator("#s12").waitFor();
  assert.equal(await print.locator("section.slide").count(),12);
  assert.equal(await print.locator("script,iframe,canvas").count(),0);
});

// Load the same Node renderer that the publication worker calls. Resolve
// Studio's @ alias without changing the browser bundle's module graph.
process.env.TSX_TSCONFIG_PATH = join(studio,"tsconfig.json");
const { register } = await import("tsx/cjs/api");
const unregister = register();
after(unregister);
const { renderStudyDocument } = requireStudio("./src/lib/study-page/document.ts");
const { formGates } = requireStudio("./src/lib/study-page/gates-form.ts");
const { gatesByGroup, findingSchema } = requireStudio("./src/lib/study-spec/gates.ts");
const { syntheticResolvedPage } = requireStudio("./src/lib/study-spec/fixtures.ts");
const { libraryPage } = requireStudio("./src/lib/study-page/samples.ts");

test("sealed free text decodes references once without creating elements", async t => {
  const page = await browser.newPage({offline:true,serviceWorkers:"block"});
  t.after(()=>page.close());
  const input = structuredClone(syntheticResolvedPage);
  input.slides[10].blocks[0].html = "<p>R&amp;D &lt;delivery&gt; &#169; &#xA9; &#60;img&#62; &amp;lt;</p>";
  await page.setContent(renderStudyDocument(input,{mode:"print",slides:["s11"]}));
  const free = page.locator("[data-free]");
  assert.equal(await free.textContent(),"R&D <delivery> © © <img> &lt;");
  assert.equal(await free.locator("img, delivery").count(),0);
});

for (const mode of ["read","print"]) test("offline geometry · "+mode, async t=>{
  const viewport = mode === "read" ? {width:390,height:844} : {width:1920,height:1080};
  const page = await browser.newPage({viewport,offline:true,serviceWorkers:"block"});
  t.after(()=>page.close());
  const requests=[];
  await page.route("**/*",route=>{requests.push(route.request().resourceType());return route.abort()});
  const topics=structuredClone(syntheticResolvedPage);
  const chart=topics.slides[2].blocks[0].chart;
  chart.table.rows.forEach((row,i)=>{
    row.motivo.l=(row.motivo.l+" en los restaurantes y cómo influye en la decisión de volver a pedir durante la semana en la ciudad").slice(0,80+i*3);
  });
  for (const input of [syntheticResolvedPage,libraryPage,topics]) {
    const html = renderStudyDocument(input,{mode,slides:input===topics?["s03"]:undefined});
    await page.setContent(html);
    await page.evaluate(()=>document.fonts.ready);
    await page.evaluate(()=>Promise.all([...document.images].map(img=>img.decode())));
    const findings=await page.evaluate(formGates);
    assert.deepEqual(findings,[]);
    if (mode==="print" && input===libraryPage) {
      for (const slide of input.slides) {
        const node=page.locator("#"+slide.id);
        const box=await node.boundingBox();
        assert.deepEqual([box.width,box.height],[1920,1080]);
        if (process.env.STUDY_CAPTURE_DIR) await node.screenshot({
          path:join(process.env.STUDY_CAPTURE_DIR,slide.blocks[0].component+".png"),
        });
      }
    }
    if (input===syntheticResolvedPage) await page.locator("#s07").screenshot({
      path:join(destination,engine.name()+"-sealed-"+mode+".png"),
    });
  }
  assert.deepEqual(requests,[]);
});

test("all eleven layout findings have a slide, a block and a remedy",async t=>{
  const page=await browser.newPage();
  t.after(()=>page.close());
  await page.setContent(`<section data-slide="s12" style="width:600px;height:500px">
    <div data-block="b2" style="width:800px;height:280px;overflow:hidden;border-left:4px solid red">
      <div style="background:linear-gradient(red, blue);height:40px"><span style="color:#eee;background:white">Test</span>
        <svg width="80" height="80"></svg>Word</div>
      <div style="margin-top:100px;display:flex">
        <div class="ui-sheet" data-brand-mark="name">Label</div>
        <div class="ui-sheet" data-brand-mark="logo" style="position:relative;top:5px;left:-18px">Label</div>
      </div>
      <div data-chart-slot="bar" style="height:400px;width:300px"><div data-poster><svg width="30" height="30"></svg></div></div>
    </div></section>`);
  const findings = await page.evaluate(formGates);
  for (const f of findings) {
    findingSchema.parse(f);
    assert.ok(f.arreglo && f.bloque==="b2" && f.lamina==="s12");
  }
  assert.deepEqual(new Set(findings.map(f=>f.id)),new Set(gatesByGroup.forma));
});

if (engine===chromium) test("editable slides exclude visually clipped text and its descendants", async t => {
  const { editableStudy }=requireStudio("./src/lib/study-preview/pptx.ts");
  const { unzipSync, strFromU8 }=requireStudio("fflate");
  const page = await browser.newPage({viewport:{width:1920,height:1080},offline:true});
  t.after(()=>page.close());
  await page.setContent(`<body style="margin:0"><deck-stage><section class="slide" style="width:1920px;height:1080px">
    <div class="frame" style="padding:40px"><p>Visible heading</p>
    <span style="position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)">Hidden<b>description</b></span>
    <p aria-hidden="true">Visible subtitle</p></div></section></deck-stage></body>`);
  const files=unzipSync(await editableStudy(page,1));
  const xml=strFromU8(files["ppt/slides/slide1.xml"]);
  assert.match(xml,/Visible heading/);
  assert.match(xml,/Visible subtitle/);
  assert.doesNotMatch(xml.match(/<a:t>.*?<\/a:t>/g).join(" "),/Hidden|description/);
});

if (engine===chromium) test("sealed 20-slide render and editable exports",async t=>{
  const { renderSlides }=requireStudio("./src/lib/study-page/chromium.ts");
  const { exportStudyPdf, exportStudyPptx }=requireStudio("./src/lib/study-page/export.ts");
  const { unzipSync, strFromU8 }=requireStudio("fflate");
  const { extractText }=requireStudio("unpdf");
  const study={...libraryPage,slides:libraryPage.slides.slice(0,20)};
  const start=performance.now();
  const result=await renderSlides(renderStudyDocument(study,{mode:"print"}));
  t.diagnostic("20 slides including SSR, Chromium, gates and PNGs · "+Math.round(performance.now()-start)+" ms");
  assert.equal(result.length,20);
  for (const [i,{id,png,findings}] of result.entries()) {
    assert.equal(id,study.slides[i].id);
    assert.equal(png.readUInt32BE(16),1280);
    assert.deepEqual(findings,[]);
  }
  const pdf=await exportStudyPdf(syntheticResolvedPage);
  const pptx=await exportStudyPptx(syntheticResolvedPage);
  const count=syntheticResolvedPage.slides.length;
  assert.equal((await extractText(new Uint8Array(pdf))).totalPages,count);
  const files=unzipSync(pptx);
  const slides=Object.keys(files).filter(f=>/^ppt\/slides\/slide\d+\.xml$/.test(f));
  assert.equal(slides.length,count);
  for (let i=1;i<=count;i++) {
    const xml=strFromU8(files["ppt/slides/slide"+i+".xml"]);
    assert.match(xml,/<a:t>/);
    assert.ok(xml.includes(syntheticResolvedPage.slides[i-1].title));
  }
  if (process.env.STUDY_PIXEL_CHECK==="1") await compareStudy(pptx,pdf,count);
});

async function compareStudy(pptx,pdf,count) {
  const { pixelDifference } = await import("../journey/presentation.mjs");
  const { mkdtemp,writeFile,rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { execFileSync } = await import("node:child_process");
  const { pathToFileURL } = await import("node:url");
  const cwd=await mkdtemp(join(tmpdir(),"study-page-"));
  try {
    const fonts=join(cwd,"fonts.conf");
    await writeFile(fonts,"<fontconfig><dir>"+join(studio,"public/fonts").replaceAll("&","&amp;").replaceAll("<","&lt;")+"</dir><cachedir>"+join(cwd,"cache")+"</cachedir></fontconfig>");
    const env={PATH:process.env.PATH,LANG:"C.UTF-8",HOME:cwd,FONTCONFIG_FILE:fonts};
    await writeFile(join(cwd,"editable.pptx"),pptx);
    await writeFile(join(cwd,"source.pdf"),pdf);
    execFileSync("soffice",["-env:UserInstallation="+pathToFileURL(join(cwd,"profile")).href,"--headless","--convert-to","pdf","editable.pptx"],{cwd,env,timeout:120000});
    for (const name of ["source","editable"])
      execFileSync("pdftoppm",["-q","-scale-to-x","1920","-scale-to-y","1080",name+".pdf",name],{cwd,env,timeout:120000});
    const scores=[];
    for(let i=1;i<=count;i++) {
      const suffix="-"+String(i).padStart(String(count).length,"0")+".ppm";
      scores.push(pixelDifference(await readFile(join(cwd,"source"+suffix)),await readFile(join(cwd,"editable"+suffix))));
    }
    console.log("PPTX diff %",scores.map(x=>x.toFixed(3)).join(" "));
    assert.ok(Math.max(...scores)<=2);
  } finally { await rm(cwd,{recursive:true,force:true}); }
}

test("audit examples · evidence and touch",async t=>{
  const page=await open(t,390,"reduce");
  await page.locator("[data-plot] svg path").first().waitFor();
  for(const [id,type] of [[1,"limit"],[4,"small"],[7,"reference"],[9,"bar"]]) {
    await page.evaluate(type=>window.show(type),type);
    await page.waitForTimeout(300);
    if (id===9) {
      const box=await page.locator("[data-plot]").boundingBox();
      await page.touchscreen.tap(box.x+box.width*.25,box.y+box.height*.107);
      await page.locator(".ui-chart-tip").waitFor();
      await page.waitForTimeout(100);
    }
    const labels=await page.locator("[data-plot] svg text").allTextContents();
    if (id===1) {
      assert.ok(["Variedad","Entrega","Facilidad"].every(label=>labels.includes(label)));
      assert.ok(!labels.includes("Otros"));
      assert.ok(!labels.includes("1,000"));
    }
    if (id===4) assert.ok(labels.includes("Precio") && !labels.includes("Otros") && !labels.includes("Facilidad"));
    if (id===7) assert.ok(!labels.includes("180"));
    if (id===9) assert.equal(await page.locator("body").getAttribute("data-drill"),null);
    await page.screenshot({path:join(destination,engine.name()+"-audit-"+id+".png")});
  }
  await page.evaluate(()=>window.show("quarter"));
  await page.getByText("Sin datos para mostrar").waitFor();
});

test("12 · external artwork is downloaded on the server and embedded offline",async()=>{
  const {loadSvg}=requireStudio("./src/lib/study-style/logo.ts");
  const {embedArtwork}=requireStudio("./src/lib/study-page/embed.ts");
  const svg=await loadSvg("https://marca.example/logo.svg","marca.example",async()=>new Response(
    '<svg xmlns="http://www.w3.org/2000/svg"><rect width="30" height="16"/></svg>'));
  const {logo}=await embedArtwork({logo:"data:image/svg+xml;base64,"+Buffer.from(svg).toString("base64")});
  assert.match(logo,/^data:image\/png;base64,/);
  const input=structuredClone(syntheticResolvedPage);
  input.theme.logo=logo;
  const html=renderStudyDocument(input,{mode:"print",slides:["s01"]});
  assert.ok(html.includes(logo));
  assert.doesNotMatch(html,/marca\.example/);
});
