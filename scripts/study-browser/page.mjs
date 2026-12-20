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
  define: { "process.env.NODE_ENV": '"production"', "process.env": "{}" },
  plugins: [{ name: "offline-study-actor", setup(builder) {
    builder.onResolve({filter:/^@\/lib\/auth\/app-guards$/}, ({path}) => ({path,namespace:"synthetic"}));
    builder.onLoad({filter:/.*/,namespace:"synthetic"}, () => ({
      contents:'export function requireTeamUser(path){if(path!=="/ui/study-page")throw Error("unexpected page")}',
    }));
  }}],
  stdin: { loader: "tsx", resolveDir: studio, contents: `
    import Gallery from "./src/app/(app)/ui/study-page/page";
    import {createRoot} from "react-dom/client";
    import {NextIntlClientProvider} from "next-intl";
    import {UiStudyChart} from "./src/components/ui/UiStudyChart";
    import {example} from "./src/lib/study-page/samples";
    import es from "./messages/es-MX.json";
    import en from "./messages/en-US.json";
    const root = createRoot(document.querySelector("main"));
    const locale = document.documentElement.lang;
    const surface = innerWidth === 390 ? "story" : "page";
    const drill = token => { if(token !== "signed-test") throw Error("wrong group"); document.body.dataset.drill = "ok"; };
    const charts = Object.fromEntries(["bar","diverging","line","heatmap"].map(type => {
      const c = example(type);
      return [type,{...c,table:{...c.table,drill:{0:"signed-test"}}}];
    }));
    window.show = (type,active=true) => {
      const chart = charts[type];
      root.render(<NextIntlClientProvider locale={locale} timeZone="UTC" messages={locale==="es-MX"?es:en}>
        <h1>{chart.title}</h1>
        <div className="tw:h-96">
          <UiStudyChart chart={chart} surface={surface} active={active} onDrill={drill}/>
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
  if (!phone) await tip.locator("button").click();
  assert.equal(await page.locator("body").getAttribute("data-drill"), "ok");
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
  const bar = page.locator("[data-plot] svg path").first();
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
  await read.locator("#s40").waitFor();
  assert.equal(await read.locator("[data-block]").count(),40);
  await page.waitForTimeout(500);
  const overflow = await read.locator("[data-slide]").evaluateAll(slides =>
    slides.filter(s => s.scrollWidth > s.clientWidth+1).map(s => s.querySelector("[data-component]").dataset.component));
  assert.deepEqual(overflow,[]);
  await page.screenshot({fullPage:true,path:join(destination,engine.name()+"-library-"+width+".png")});
});
