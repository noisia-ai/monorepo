import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { build } from "esbuild";
import { chromium, webkit } from "playwright";

const studio = resolve("apps/studio");
const local = createRequire(join(studio, "package.json"));
const output = resolve(process.env.RUNNER_TEMP || ".data", "studio-ui");
const origin = "https://studio.example.test";
const path = "/ui/study-stories";
const engine = process.env.STUDIO_BROWSER === "webkit" ? "webkit" : "chromium";
const require = createRequire(import.meta.url);
process.env.TSX_TSCONFIG_PATH = join(studio, "tsconfig.json");
require("tsx/cjs");
globalThis.React = local("react");
const { syntheticResolvedStories, syntheticResolvedPage } = local("./src/lib/study-spec/fixtures.ts");
const { measureScene } = local("./src/lib/study-stories/measure.ts");
const { renderStoryScenes } = local("./src/lib/study-stories/render.ts");

const { chartPoster } = local("./src/lib/study-page/poster.ts");
const posters = Object.fromEntries(syntheticResolvedStories.stories.flatMap(s => s.scenes)
  .filter(s => s.type === "chart").map(s => [s.spec.type, chartPoster(s.spec,
    { surface: "story", width: 912, height: 853, locale: "es-MX" })]));

async function compile() {
  await mkdir(output, { recursive: true });
  const bundle = await build({
    write: false, bundle: true, platform: "browser", jsx: "automatic",
    tsconfig: join(studio, "tsconfig.json"),
    define: { "process.env.NODE_ENV": '"production"', "process.env": "{}" },
    plugins: [{ name: "offline-stories", setup(builder) {
      // The real server renderer above builds the fixed SVGs outside the browser bundle.
      builder.onResolve({ filter: /^@\/lib\/study-page\/poster$/ }, ({ path }) => ({ path, namespace: "posters" }));
      builder.onLoad({ filter: /.*/, namespace: "posters" }, () => ({
        contents: "const svgs=" + JSON.stringify(posters) + ";export function chartPoster(chart){return svgs[chart.type]}",
      }));
      builder.onResolve({ filter: /^@\/lib\/(auth\/guards|data\/app-brand|business-features)$/ }, ({ path }) => ({ path, namespace: "fixture" }));
      builder.onLoad({ filter: /.*/, namespace: "fixture" }, ({ path }) => ({
        contents: path.endsWith("business-features") ? 'export function featureEnabled(){throw Error("unexpected feature")}' :
          path.endsWith("app-brand") ? 'export function clientBrandLinks(){};export function loadAppBrandForUser(){throw Error("unexpected brand")}' :
          `export async function hasAppSession(){return true}
            export async function requirePortalUser(route){
            if(route!=="/ui/study-stories")throw Error("wrong route");
            return {appUser:location.search==="?client"?{primaryRole:"client_admin",userType:"client"}:{primaryRole:"analyst",userType:"noisia_internal"}};
          }`,
      }));
    }}],
    stdin: { loader: "tsx", resolveDir: studio, contents: `
      import {createRoot} from "react-dom/client";
      import {NextIntlClientProvider} from "next-intl";
      import {AppRouterContext} from "next/dist/shared/lib/app-router-context.shared-runtime";
      import Page from "./src/app/(app)/ui/study-stories/[[...n]]/page";
      import { StoryExample } from "./src/components/ui/UiStoryPlayer";
      import es from "./messages/es-MX.json";
      import en from "./messages/en-US.json";
      const locale=document.documentElement.lang;
      const params=Promise.resolve({n:location.pathname.split("/").slice(3)});
      const root=document.querySelector("main");
      const content = window.savedStories ? Promise.resolve(
        <StoryExample groups={{}} resolved={window.savedStories} role="client" shared studyHref="/ui/study"
          storiesHref="/ui/study-stories" initialStory={1} />
      ) : Page({params});
      content.then(page=>createRoot(root).render(
        <AppRouterContext.Provider value={{push:href=>location.assign(href)}}>
          <NextIntlClientProvider locale={locale} timeZone="UTC" messages={locale==="es-MX"?es:en}>{page}</NextIntlClientProvider>
        </AppRouterContext.Provider>
      )).catch(error=>{if(error.digest?.endsWith(";404"))root.textContent="404";else throw error});
    ` },
  });
  const css = await Promise.all(["app/globals", "components/ui/tokens", "components/ui/ui"].map(async file => {
    const from = join(studio, "src", file + ".css");
    const source = await readFile(from, "utf8");
    if (!file.endsWith("tokens")) return source;
    return (await local("postcss")([local("@tailwindcss/postcss")({ base: studio })]).process(source, { from })).css;
  }));
  return { js: bundle.outputFiles[0].text, css: css.join("\n") };
}

let assets;
export async function gallery(t, browser, width = 390, reduced = false, start = "1", saved) {
  const { css, js } = await (assets ??= compile());
  const page = await browser.newPage({ viewport: { width, height: width === 390 ? 844 : 900 },
    hasTouch: width === 390, reducedMotion: reduced ? "reduce" : "no-preference", serviceWorkers: "block" });
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  t.after(async () => { await page.close(); assert.deepEqual(errors, []); });
  page.setDefaultTimeout(6000);
  await page.route("**/*", async route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (/^\/fonts\/ProductSans-(Bold|Regular)\.ttf$/.test(url.pathname) || /^\/study-art\/[\w-]+\.(?:jpg|svg|png)$/.test(url.pathname))
      return route.fulfill({ path: join(studio, "public", url.pathname) });
    if (url.pathname === "/story.js") return route.fulfill({ contentType: "text/javascript", body: js });
    if (url.pathname === "/ui/study") return route.fulfill({ contentType: "text/html", body: '<div id="s02">Study</div>' });
    if (!url.pathname.startsWith(path)) return route.abort();
    return route.fulfill({ contentType: "text/html", body: `<!doctype html><html lang="es-MX"><head><style>${css}</style></head><body><main></main><script src="/story.js"></script></body></html>` });
  });
  if (saved) await page.addInitScript(data => { window.savedStories = data; }, saved);
  await page.goto(origin + path + "/" + start);
  if (start.includes("?client")) return page;
  await page.waitForSelector('.ui-story-player[data-reduced="' + reduced + '"]');
  await page.evaluate(() => document.fonts.ready);
  return page;
}

export async function settled(page, index) {
  await page.waitForFunction(n => {
    const node = document.querySelector(".ui-story-scroll");
    return Number(node.closest(".ui-story-player").dataset.active) === n && Math.abs(node.scrollTop - n * node.clientHeight) < 1;
  }, index);
}

async function inspectChart(page, width, shot) {
  const plot = page.locator("[data-plot]");
  await plot.locator("svg text").first().waitFor();
  // Wait for the staggered entrance and discard any mouse hover before tapping.
  await page.waitForTimeout(1350);
  const box = await plot.boundingBox();
  const gap = box.width * 30 / 1080 * 1.8;
  const hit = async row => {
    const x = box.x + box.width / 4;
    const y = box.y + gap + (row + .5) * (box.height - 2 * gap) / 7;
    if (width === 390) await page.touchscreen.tap(x, y);
    else await page.mouse.move(x, y);
  };
  const tip = page.locator(".ui-chart-tip").first();
  await hit(0);
  await tip.filter({ hasText: /300.*Menciones del motivo/ }).waitFor();
  assert.equal(await page.locator("dialog[open]").count(), 0);
  if (shot) await shot("tooltip");
  const action = tip.getByRole("button", { name: "Ver menciones" });
  if (width === 390) await action.tap(); else await action.click();
  const dialog = page.locator("dialog[open]");
  await dialog.getByText(/pedido ficticio/).waitFor();
  assert.equal(await page.locator(".ui-story-player").getAttribute("data-paused"), "true");
  const meter = page.locator(".ui-story-meter > div").first();
  const value = await meter.getAttribute("style");
  await page.waitForTimeout(450);
  assert.equal(await meter.getAttribute("style"), value);
  if (shot) await shot("mentions");
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  await page.evaluate(() => document.activeElement?.blur());
  if (!shot) {
    // Re-enter with no tooltip covering the second bar.
    await page.keyboard.press("j");
    await settled(page, 2);
    await page.keyboard.press("k");
    await settled(page, 1);
    await plot.locator("svg text").first().waitFor();
    await hit(1);
    await tip.filter({ hasText: /240.*Menciones del motivo/ }).waitFor();
    assert.equal(await tip.locator("button").count(), 0);
  }
}

async function checkRender() {
  const data = structuredClone(syntheticResolvedStories);
  for (const s of data.stories.flatMap(story => story.scenes)) if (s.type === "chart") delete s.poster;
  const results = await renderStoryScenes(data, { language: "es-MX" });
  assert.equal(results.length, data.stories.flatMap(s => s.scenes).length);
  for (const { scene, image, findings } of results) {
    assert.deepEqual(findings, [], scene + " " + JSON.stringify(findings));
    assert.deepEqual([image.readUInt32BE(16), image.readUInt32BE(20)], [1080, 1920]);
    await writeFile(join(output, "scene-" + scene.replace("/", "-") + ".png"), image);
  }
  const page = structuredClone(syntheticResolvedPage);
  page.slides[0].image = "/cover.png";
  const [compact] = await renderStoryScenes(data, { page, width: 540, stories: ["a"] });
  assert.deepEqual([compact.image.readUInt32BE(16), compact.image.readUInt32BE(20)], [540, 960]);
  const long = structuredClone(data);
  for (const s of long.stories.flatMap(s => s.scenes)) {
    const words = n => "Conversación de la marca ".repeat(12).slice(0, n);
    if ("note" in s) s.note = words(140);
    if (s.type === "quote" || s.type === "post") { s.text = s.translation = words(260); s.meta = words(60); }
    if (s.type === "cover") { s.title = words(90); s.subtitle = words(110); }
    if (s.type === "chart") s.focus = words(90);
    if (s.type === "hook") s.text = words(90);
    if (s.type === "tension") s.want = s.but = words(90);
    if (s.type === "stat") { s.label = words(110); s.context = words(140); }
    if (s.type === "split") { s.left.label = s.right.label = words(80); s.caption = words(140); }
    if (s.type === "bet" || s.type === "takeaway") s.text = words(140);
    if (s.type === "answers") s.items = Array.from({length:3}, () => ({ ...s.items[0], label: words(80) }));
    if (s.type === "empty") s.bubbles = Array(4).fill(words(70));
    if (s.type === "base") s.networks = Array(6).fill(words(30));
    if (s.type === "closing") { s.answer = words(140); s.signature = words(70); s.contact = words(90); }
  }
  for (const language of ["en-US", "es-MX"])
    assert.deepEqual((await renderStoryScenes(long, { language })).flatMap(r => r.findings), []);
}

if (fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  for (const scenario of ["preload", "fallback"]) test(engine + " adjacent story photo " + scenario, async t => {
    const browser = await (engine === "webkit" ? webkit : chromium).launch();
    try {
      const page = await gallery(t, browser, 390, true, "3");
      const photo = scenario === "preload" ? "story-delivery.png" : "story-example.png";
      const requests = [];
      await page.route("**/" + photo, route => {
        requests.push(route.request().url());
        return route.abort();
      });
      await page.goto(origin + path + (scenario === "preload" ? "/5" : "/1"));
      await page.waitForSelector('.ui-story-player[data-reduced="true"]');
      await page.waitForLoadState("networkidle");
      assert.equal(requests.length, 1);
      if (scenario === "fallback") {
        assert.equal(await page.locator('[data-story-canvas="cover"] [data-story-background="theme"]').count(), 1);
        assert.equal(await page.locator('img[src$="story-example.png"]').count(), 0);
      }
    } finally { await browser.close(); }
  });
  test("sealed PNGs and maximum field lengths in both languages", async () => {
    await mkdir(output, { recursive: true });
    await checkRender();
  });
  for (const width of [390, 1440]) test(engine + " story feed " + width, async t => {
    const browser = await (engine === "webkit" ? webkit : chromium).launch();
    try {
      const page = await gallery(t, browser, width);
      const player = page.locator(".ui-story-player");
      const shot = name => page.screenshot({ path: join(output, `stories-${engine}-${width}-${name}.png`) });
      const progress = () => page.locator(".ui-story-meter > div").first().evaluate(node => node.style.transform);
      const tap = x => width === 390 ? page.touchscreen.tap(x, 375) : page.mouse.click(x, 375);
      await page.waitForTimeout(900);
      await shot("cover");
      assert.equal(await page.getByRole("progressbar").getAttribute("aria-valuenow"), "0");
      const historySize = () => page.evaluate(() => history.length);
      const initialHistory = await historySize();
      const initialProgress = await progress();
      await page.waitForFunction(before => document.querySelector(".ui-story-meter > div").style.transform !== before, initialProgress);
      assert.equal(await page.getByRole("progressbar").getAttribute("aria-valuenow"), "0");
      await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
      await page.waitForSelector('[data-paused="true"]');
      const hidden = await progress();
      await page.waitForTimeout(160);
      assert.equal(await progress(), hidden);
      await page.evaluate(() => window.dispatchEvent(new Event("pageshow")));
      await page.waitForSelector('[data-paused="false"]');
      await tap(width / 2 + 100);
      await page.waitForSelector('[data-scene="1"]');
      await tap(width / 2 - 100);
      await page.waitForSelector('[data-scene="0"]');
      const touch = width === 390 && engine === "chromium" ? await page.context().newCDPSession(page) : null;
      if (touch) await touch.send("Input.dispatchTouchEvent", {
        type: "touchStart", touchPoints: [{ x: width / 2, y: 390 }],
      });
      else {
        await page.mouse.move(width / 2, 390);
        await page.mouse.down();
      }
      await page.waitForSelector('[data-paused="true"]');
      const held = await progress();
      await page.waitForTimeout(220);
      assert.equal(await progress(), held);
      if (touch) {
        await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
        await touch.detach();
      } else {
        await page.mouse.up();
        await page.mouse.move(0, 0);
      }
      await page.waitForSelector('[data-paused="false"]');
      await page.locator(".ui-story-scroll").evaluate(el => el.scrollBy({ top: el.clientHeight * 3, behavior: "smooth" }));
      await settled(page, 1);
      await page.waitForTimeout(350);
      assert.equal(await player.getAttribute("data-active"), "1");
      await inspectChart(page, width, shot);
      await page.keyboard.press("j");
      await settled(page, 2);
      assert.ok(page.url().endsWith("/3"));
      assert.equal(await historySize(), initialHistory);
      await page.keyboard.press("k");
      await settled(page, 1);
      assert.ok(page.url().endsWith("/2"));
      await page.getByRole("button", { name: "Historia 2 de 7" }).click();
      await page.locator("dialog[open]").getByRole("button", { name: /^7\./ }).click();
      await settled(page, 6);
      assert.equal(await historySize(), initialHistory + 1);
      await page.goBack();
      await settled(page, 1);
      assert.ok(page.url().endsWith("/2"));
      await page.goForward();
      await settled(page, 6);
      assert.ok(page.url().endsWith("/7"));
      await tap(width / 2 + 100);
      await tap(width / 2 + 100);
      await tap(width / 2 + 100);
      await page.getByText("Volver al inicio").waitFor();
      await page.waitForTimeout(1000);
      await shot("closing");
      await page.locator('[role="progressbar"][aria-valuenow="4"][aria-valuemax="4"]').waitFor();
      await page.keyboard.press("PageDown");
      await settled(page, 6);
      await page.getByText("Volver al inicio").click();
      await settled(page, 0);
      assert.equal(await historySize(), initialHistory + 1);
      assert.ok(page.url().endsWith("/1"));
      await tap(width / 2 + 100);
      await tap(width / 2 + 100);
      await page.getByRole("button", { name: "Evidencia" }).click();
      await page.locator("dialog[open]").waitFor();
      assert.equal(await player.getAttribute("data-paused"), "true");
      const link = page.getByRole("link", { name: "Ver en el estudio" });
      assert.equal(await link.getAttribute("href"), "/ui/study#s02");
      await page.waitForTimeout(950);
      await shot("evidence");
      await link.click();
      await page.waitForURL("**/ui/study#s02");
      const still = await gallery(t, browser, width, true, "3");
      await settled(still, 2);
      await still.waitForTimeout(5200);
      await still.setViewportSize({ width, height: 650 });
      await settled(still, 2);
      await still.setViewportSize({ width, height: width === 390 ? 844 : 900 });
      await settled(still, 2);
      await still.keyboard.press("ArrowRight");
      await still.waitForSelector('[data-scene="1"]');
      assert.equal(await still.getByRole("progressbar").getAttribute("aria-valuenow"), "1");
      await still.keyboard.press("ArrowLeft");
      await still.waitForSelector('[data-scene="0"]');
      await still.keyboard.down("PageUp");
      await still.evaluate(() => window.dispatchEvent(new KeyboardEvent("keydown", { key: "PageUp", repeat: true })));
      await still.keyboard.up("PageUp");
      await settled(still, 1);
      await still.keyboard.down("PageDown");
      await settled(still, 2);
      await still.evaluate(() => window.dispatchEvent(new KeyboardEvent("keydown", { key: "PageDown", repeat: true })));
      await still.keyboard.up("PageDown");
      await settled(still, 2);
      assert.equal(await still.locator(".ui-story-player").getAttribute("data-scene"), "0");
      assert.equal(await still.locator("[aria-hidden=false] [data-story-canvas]").evaluate(e => e.getAnimations({subtree:true}).length), 0);
      await still.keyboard.press("k");
      await settled(still, 1);
      await inspectChart(still, width);
      await still.getByRole("button", { name: "Evidencia" }).click();
      await still.locator("dialog[open]").locator("blockquote").waitFor();
      assert.equal(await still.locator("blockquote a").count(), 0);
      await still.keyboard.press("Escape");
      await still.locator("dialog[open]").waitFor({state:"hidden"});
      if (width === 390) {
        const seen = new Set();
        for (const story of [0, 1, 2, 3, 4, 5, 6]) {
          await still.goto(origin + path + "/" + (story + 1));
          await settled(still, story);
          const count = await still.locator(".ui-story-meter").count();
          let visual=false;
          for (let i = 0; i < count; i++) {
            if (i) await still.touchscreen.tap(300, 150);
            await still.waitForSelector('[data-scene="' + i + '"]');
            const kind = await still.locator("[aria-hidden=false] [data-story-canvas]").getAttribute("data-story-canvas");
            if (kind === "chart") {
              await still.locator("[data-plot] svg text").first().waitFor();
              await still.locator("article[aria-hidden=false] [data-story-plot] img").waitFor({state:"detached"});
              await still.screenshot({ path: join(output, `stories-${engine}-390-chart-${story}.png`) });
            }
            const issues = await still.evaluate(measureScene);
            assert.deepEqual(issues, [], kind + " " + issues);
            await still.evaluate(() => Promise.all(Array.from(document.images, image => image.decode())));
            const canvas=still.locator("article[aria-hidden=false] [data-story-canvas]");
            const background=canvas.locator("[data-story-background]");
            assert.ok(await background.evaluate(node=>getComputedStyle(node).backgroundImage.includes("study-art/")));
            const photo=await background.getAttribute("data-story-background")==="photo";
            if(kind==="cover") assert.ok(photo);
            if(kind==="post") assert.equal(await canvas.locator("[data-story-post] img").count(),1);
            if(kind==="base") {
              await canvas.locator("[data-network-bars] [data-plot-ready=true]").waitFor();
              assert.equal(await canvas.locator("[data-story-networks] .ui-source-icon").count(),3);
            }
            if(kind==="bet") assert.equal(await canvas.locator("[data-story-basis]").count(),1);
            if(kind==="closing") {
              assert.ok((await canvas.textContent()).includes("Fundadores"));
              assert.equal(await canvas.locator("[data-story-logo]").getAttribute("src"),"/study-art/logo_norm.svg");
            }
            visual ||= photo || kind==="chart" || kind==="base";
            if(process.env.STORY_CAPTURE_DIR) {
              const dir=join(process.env.STORY_CAPTURE_DIR,engine);
              await mkdir(dir,{recursive:true});
              await still.screenshot({path:join(dir,(story+1)+"-"+(i+1)+"-"+kind+".png")});
            }
            if (!seen.has(kind)) await still.screenshot({ path: join(output, `stories-${engine}-390-${kind}.png`) });
            seen.add(kind);
          }
          assert.ok(visual,"Missing photo or chart in story "+(story+1));
        }
        assert.equal(seen.size, 14);
      }
      await still.goto(origin + "/ui/study");
      await still.goto(origin + path + "/1?demo=1");
      await settled(still, 0);
      const dialog = still.getByRole("dialog");
      assert.equal(await dialog.getAttribute("aria-modal"), "true");
      await still.keyboard.press("Tab");
      assert.ok(await dialog.getByRole("link").evaluate(el => document.activeElement === el));
      await still.keyboard.press("Shift+Tab");
      assert.ok(await dialog.getByRole("button").last().evaluate(el => document.activeElement === el && !!el.getAttribute("aria-label")));
      await still.keyboard.press("Tab");
      assert.ok(await dialog.getByRole("link").evaluate(el => document.activeElement === el));
      await dialog.focus();
      for (let i = 1; i < 4; i++) {
        await still.keyboard.press("ArrowRight");
        await still.waitForSelector('[data-scene="' + i + '"]');
        if (i === 2) assert.equal(await still.locator("[data-figure] span").textContent(), "1,200");
      }
      if (width === 390) await still.touchscreen.tap(300, 370);
      else await still.mouse.click(width / 2 + 100, 370);
      await settled(still, 1);
      for (let i = 2; i <= 5; i++) {
        await still.keyboard.press("PageDown");
        await settled(still, i);
      }
      assert.ok(still.url().endsWith("/6?demo=1"));
      assert.equal(await still.locator("article[aria-hidden=true] img[data-story-still]").count(), 1);
      await still.goBack();
      assert.equal(still.url(), origin + "/ui/study");
      const guest = await gallery(t, browser, width, true, "1?client");
      await guest.getByText("404").waitFor();
    } finally { await browser.close(); }
  });
}

if (fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  test(engine+" animates the total, source bars, bar chart and line on arrival",async t=>{
    const browser=await (engine==="webkit"?webkit:chromium).launch();
    try {
      const page=await gallery(t,browser);
      await settled(page,0);
      await page.evaluate(()=>{
        const root=document.querySelector(".ui-story-player");
        const samples=window.motionSamples={total:new Set(),bars:new Set(),bar:new Set(),line:new Set()};
        const sample=()=>{
          const current=root.querySelector('article[aria-hidden="false"] .ui-story-stage > [data-story-canvas]');
          if(current?.dataset.storyCanvas==="base") {
            samples.total.add(current.querySelector("[data-figure] span").textContent);
            const plot=current.querySelector("[data-network-bars] svg");
            if (plot) {
              const frame = plot.parentElement;
              if (frame.scrollHeight > frame.clientHeight + 1) window.clippedBars = true;
              if (plot.querySelector("path[d]")) samples.bars.add(plot.innerHTML);
            }
          }
          for (const kind of ["line","bar"]) {
            const svg=current?.querySelector('[data-study-chart="'+kind+'"] [data-plot] svg');
            if(svg?.querySelector("path[d]")) samples[kind].add(svg.innerHTML);
          }
          if(!window.motionDone) requestAnimationFrame(sample);
        };
        requestAnimationFrame(sample);
      });
      await page.touchscreen.tap(300,150);
      await page.touchscreen.tap(300,150);
      await page.waitForFunction(()=>window.motionSamples.total.has("1,200") && window.motionSamples.bars.size>2);
      await page.keyboard.press("PageDown");
      await settled(page,1);
      await page.waitForFunction(()=>window.motionSamples.bar.size>2);
      await page.keyboard.press("PageDown");
      await settled(page,2);
      await page.keyboard.press("PageDown");
      await settled(page,3);
      await page.waitForFunction(()=>window.motionSamples.line.size>2);
      const motion=await page.evaluate(()=>{
        window.motionDone=true;
        return Object.fromEntries(Object.entries(window.motionSamples).map(([k,v])=>[k,v.size]));
      });
      assert.equal(await page.evaluate(() => !!window.clippedBars), false, "network bars clipped on arrival");
      console.log(engine,"distinct frames",motion);
      for (const n of Object.values(motion)) assert.ok(n>2);
    } finally {await browser.close();}
  });
}
