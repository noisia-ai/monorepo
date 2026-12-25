// The Next development server runs in its own CI job (studio-navigation-next.mjs).
import { checkStudyPreview } from "./study-preview-browser.mjs";
import { checkBrandHeading } from "./studio-guards.mjs";
// Exercise the real gallery page without a Studio session or network access.
// Only this in-memory test bundle substitutes the auth boundary.
import { createRequire } from "node:module";
import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { test, after } from "node:test";
import { build } from "esbuild";
import { chromium, webkit } from "playwright";

const studio = resolve("apps/studio");
const output = resolve(process.env.RUNNER_TEMP || ".data", "studio-ui");
await mkdir(output, { recursive: true });
const path = "/ui";
const origin = "https://studio.example.test";
const bundle = await build({
  write: false,
  bundle: true,
  platform: "browser",
  jsx: "automatic",
  tsconfig: join(studio, "tsconfig.json"),
  define: { "process.env.NODE_ENV": '"production"', "process.env": "{}" },
  plugins: [
    {
      name: "synthetic-gallery-actor",
      setup(builder) {
        builder.onResolve({ filter: /^@\/lib\/(auth\/guards|data\/app-brand|business-features)$/ }, ({ path }) => ({
          path, namespace: "fixture",
        }));
        builder.onLoad({ filter: /.*/, namespace: "fixture" }, ({ path }) => ({
          contents: path.endsWith("business-features") ? 'export async function featureEnabled(){throw Error("Gallery queried a feature")}': path.endsWith("app-brand")
            ? 'export function clientBrandLinks(){throw Error("Unexpected lookup")}; export function loadAppBrandForUser() { throw Error("Gallery queried a brand"); }'
            : `export async function hasAppSession(){return true}
            export async function requirePortalUser(route) {
                if (route !== "/ui") throw Error("Unexpected page");
                const client = location.search === "?client";
                return { appUser: client
                  ? { primaryRole: "client_admin", userType: "client" }
                  : { primaryRole: "analyst", userType: "noisia_internal" } };
              }`,
        }));
      },
    },
  ],
  stdin: {
    loader: "tsx",
    resolveDir: studio,
    contents: `
    import { createRoot } from "react-dom/client";
    import { NextIntlClientProvider } from "next-intl";
    import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
    import Page from "./src/app/(app)/ui/page";
    import en from "./messages/en-US.json";
    import es from "./messages/es-MX.json";
    const locale = document.documentElement.lang;
    Page().then(page => createRoot(document.getElementById("root")).render(
      <AppRouterContext.Provider value={{}}>
        <NextIntlClientProvider messages={locale === "es-MX" ? es : en} locale={locale} timeZone="UTC">
          <main className="ui-frame-main">{page}</main>
        </NextIntlClientProvider>
      </AppRouterContext.Provider>
    )).catch(error => {
      if (!error.digest?.endsWith(";404")) throw error;
      document.getElementById("root").textContent = "404";
    });
  `,
  },
});
const fromStudio = createRequire(join(studio, "package.json"));
const postcss = fromStudio("postcss");
const tailwind = fromStudio("@tailwindcss/postcss");
const css = (
  await Promise.all(
    [
      "app/globals",
      "app/signal-v2/signal-v2",
      "app/workspace-shell",
      "components/ui/tokens",
      "components/ui/ui",
    ].map(async (name) => {
      const from = join(studio, "src", name + ".css");
      const source = await readFile(from, "utf8");
      if (name !== "components/ui/tokens") return source;
      const result = await postcss([tailwind({ base: studio })]).process(
        source + '\n@source inline("tw:bg-chart-1");',
        { from },
      );
      assert.match(result.css, /background-color:\s*var\(--chart-1\)/u);
      assert.doesNotMatch(source, /@import\s+["']tailwindcss(?:["']|\/preflight)/u);
      assert.doesNotMatch(result.css, /@import|preflight|\*,\s*::before[^{}]*\{[^}]*box-sizing/u);
      return result.css;
    }),
  )
).join("\n");
import { observeStudio, checkLayer, checkStudio, press } from "./studio-guards.mjs";
const appBundle = await build({
  entryPoints: ["scripts/studio-shell.fixture.tsx"],
  plugins: [{name:"offline-locale", setup(builder) {
    builder.onResolve({filter:/^@\/app\/actions\/locale$/},({path})=>({path,namespace:"locale"}));
    builder.onLoad({filter:/.*/,namespace:"locale"},()=>({contents:"export async function setUserLocaleAction() {}"}));
  }}],
  bundle: true,
  write: false,
  platform: "browser",
  jsx: "automatic",
  tsconfig: join(studio, "tsconfig.json"),
  nodePaths: [join(studio, "node_modules")],
  define: { "process.env.NODE_ENV": '"production"', "process.env": "{}" },
});

import { mobileChecks } from "./studio-mobile.mjs";
const browser = await (process.env.STUDIO_BROWSER === "webkit" ? webkit : chromium).launch();
after(() => browser.close());
mobileChecks({browser,appBundle,origin,studio,css,output});

test("Compressed CSV is checked in the browser without uploading data",async t=>{
  const page=await browser.newPage();
  t.after(()=>page.close());
  const built=await build({entryPoints:["packages/query-engine/src/workspace-csv.ts"],bundle:true,write:false,
    format:"iife",globalName:"csvReader",platform:"browser"});
  await page.addScriptTag({content:built.outputFiles[0].text});
  assert.equal(await page.evaluate(async()=>{
    const blob=new Blob(["day,text\\n2026-01-01,sample"]);
    const compressed=await new Response(blob.stream().pipeThrough(new CompressionStream("gzip"))).blob();
    await csvReader.inspectGzipCsv(compressed,()=>false);
    try{await csvReader.inspectGzipCsv(compressed.slice(0,8),()=>false);return false;}
    catch{return true;}
  }),true);
});

for (const width of [1440, 390])
  for (const touch of [false, true]) {
    const mode = width + (touch ? "-touch" : "-mouse");
    test("Studio gallery " + mode, { timeout: 60000 }, async (t) => {
      const phone = width === 390;
      const context = await browser.newContext({
        viewport: { width, height: phone ? 640 : 940 },
        hasTouch: touch,
        serviceWorkers: "block",
      });
      t.after(() => context.close());
      const page = await context.newPage();
      const errors = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await context.route("**/*", async (route) => {
        const url = new URL(route.request().url());
        if (url.origin !== origin) return route.abort();
        if (url.pathname === path)
          return route.fulfill({
            contentType: "text/html",
            body: `<!doctype html><html lang="${touch ? "es-MX" : "en-US"}"><meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <style>${css}</style><body class="ui-studio"><div id="root"></div><script src="/gallery.js"></script></body></html>`,
          });
        if (url.pathname === "/gallery.js")
          return route.fulfill({ contentType: "text/javascript", body: bundle.outputFiles[0].text });
        if (url.pathname === "/assets/logos/logo_black.svg")
          return route.fulfill({ path: join(studio, "public", url.pathname) });
        if (/^\/fonts\/ProductSans-(Bold|Regular)\.ttf$/u.test(url.pathname))
          return route.fulfill({ path: join(studio, "public", url.pathname), contentType: "font/ttf" });
        if (/^\/fonts\/GoogleSans-[a-zA-Z]+\.woff2$/u.test(url.pathname))
          return route.fulfill({ path: join(studio, "public", url.pathname), contentType: "font/woff2" });
        return route.abort();
      });
      await page.goto(origin + path + "?client");
      await page.getByText("404", { exact: true }).waitFor({ timeout: 5000 });
      assert.equal(await page.locator("#root").innerText(), "404");
      await page.screenshot({ path: join(output, mode + "-client-denied.png") });
      const index = page.locator(".ui-index").first();
      const head = index.locator(".ui-group__head").first();
      const row = index.locator(".ui-list button").nth(1);
      const back = index.locator(".ui-panel header button");
      const capture = async (name) => {
        await page.screenshot({ path: join(output, mode + "-" + name + ".png") });
        assert.deepEqual(errors, []);
        const geometry = await page.evaluate(() => {
          const scroll = document.documentElement.scrollWidth;
          const outside =
            scroll <= innerWidth
              ? []
              : [...document.querySelectorAll("body *")]
                  .map((el) => ({
                    right: Math.round(el.getBoundingClientRect().right),
                    tag: el.tagName,
                    css: el.getAttribute("class"),
                  }))
                  .filter((el) => el.right > innerWidth)
                  .sort((a, b) => b.right - a.right)
                  .slice(0, 6);
          return { width: innerWidth, scroll, outside };
        });
        assert.ok(geometry.width === width && geometry.scroll <= width, JSON.stringify(geometry));
        assert.doesNotMatch(await page.locator("body").innerText(), /\b[a-z0-9]+(?:_[a-z0-9]+){2,}\b/iu);
      };
      const press = async (locator, state) => {
        if (touch) await locator.tap();
        else await locator.click();
        await capture(state);
        assert.equal(
          await page.evaluate(() => {
            const style = getComputedStyle(document.activeElement);
            return style.outlineStyle !== "none" && parseFloat(style.outlineWidth) > 0;
          }),
          false,
          state + " left a pointer outline",
        );
      };
      await page.goto(origin + path);
      await head.waitFor({ timeout: 8000 }).catch((error) => {
        throw new Error(errors.join(", ") || error.message);
      });
      if (phone) {
        const help = page.locator("button[data-help]:visible");
        const home = page.locator(".ui-frame-top .workspace-shell__product-brand:visible");
        await help.first().waitFor();
        await home.first().waitFor();
        // Check every example, including help next to a shrinking filter.
        // Measure the layout box independently of the entrance transform.
        const small = await help.or(home).evaluateAll(elements => elements.flatMap(el =>
          el.offsetWidth < 44 || el.offsetHeight < 44
            ? [{ control: el.getAttribute("aria-label") || el.className, width: el.offsetWidth, height: el.offsetHeight }]
            : []));
        assert.deepEqual(small, []);
      }
      // A scroll container used to hide an 870 px segment on a 390 px phone.
      const longSegments = await page.locator('[role="tablist"] [role="tab"]').evaluateAll(tabs =>
        tabs.filter(tab => tab.textContent.length > 80 && tab.clientWidth > 0)
          .map(tab => ({ width: tab.getBoundingClientRect().width, available: tab.closest('[role="tablist"]').clientWidth }))
      );
      assert.ok(longSegments.every(tab => tab.width <= tab.available + 1), JSON.stringify(longSegments));

      await page.evaluate(() => document.fonts.ready);
      const form = page.locator(".ui-form-help form").first();
      await form.scrollIntoViewIfNeeded();
      await capture("form-help");
      const bounds = await form.evaluate((node) => {
        const copy = node.closest(".ui-form-help").querySelector("aside p");
        const measure = document.createElement("span");
        measure.style.cssText = "display:block;width:72ch;position:absolute;visibility:hidden";
        copy.appendChild(measure);
        const expected = measure.getBoundingClientRect().width;
        measure.remove();
        return {
          form:node.getBoundingClientRect().width,
          formMax:getComputedStyle(node).maxWidth,
          copy:copy.getBoundingClientRect().width,
          copyMax:parseFloat(getComputedStyle(copy).maxWidth),expected,
          overflow:node.scrollWidth-node.clientWidth,
        };
      });
      assert.equal(bounds.formMax, "720px");
      assert.ok(bounds.form > 0 && bounds.form <= 720 && bounds.overflow <= 1, JSON.stringify(bounds));
      assert.ok(Math.abs(bounds.copyMax-bounds.expected)<1 && bounds.copy<=bounds.expected+1, JSON.stringify(bounds));
      const demo = page.locator(".ui-nav-demo");
      await demo.scrollIntoViewIfNeeded();
      if (!phone) {
        const toggle = demo.locator(".ui-nav-head button");
        await toggle.click();
        await demo.locator(".ui-nav-links button").click();
        await page.locator("[data-side=right]").last().waitFor({ timeout: 3000 });
        await capture("team-flyout");
        await page.keyboard.press("Escape");
        await page.reload();
        await demo.locator(".ui-nav[data-compact=true]").waitFor({ timeout: 4000 });
        await toggle.click();
        await index.locator(".ui-panel").waitFor();
      } else {
        await press(demo.locator(".ui-nav-dock button").first(), "open-listening");
        await page.getByRole("dialog").waitFor();
        await capture("team-listening");
        await page.keyboard.press("Escape");
        await page.getByRole("dialog").waitFor({ state: "hidden" });
      }
      for (const [name, selector, rows] of [
        ["pending-list", '.ui-list[aria-busy="true"]', 3],
        ["pending-table", ".ui-table:has(.ui-skeleton)", 8],
        ["pending-matrix", ".ui-matrix:has(.ui-skeleton)", 8],
      ]) {
        const view = page.locator(selector);
        assert.equal(await view.locator("li, tbody tr").count(), rows, name);
        await view.scrollIntoViewIfNeeded();
        await capture(name);
      }
      await index.scrollIntoViewIfNeeded();
      await capture("index");
      const left = await page.locator(".ui-doc__title").evaluate((el) => el.getBoundingClientRect().left);
      for (const selector of [".ui-page", ".ui-index__list", ".ui-sheet"]) {
        const x = await index
          .locator(selector)
          .first()
          .evaluate((el) => el.getBoundingClientRect().left);
        assert.ok(Math.abs(x - left) <= 1, selector + " must align with the page title");
      }
      if (phone) {
        // Position the normal-flow group after font/layout work. A sticky child cannot be used as a scroll anchor.
        await head.evaluate(async (el) => {
          const group = el.closest(".ui-group");
          const frame = () => new Promise(requestAnimationFrame);
          const scroller = document.scrollingElement;
          for (let pass = 0; pass < 4; pass++) {
            scroller.scrollTop += group.getBoundingClientRect().top + 12;
            await frame();
            await frame();
            if (Math.abs(group.getBoundingClientRect().top + 12) <= 1) break;
          }
        });
        const pinned = await head.evaluate((el) => {
          const { backgroundColor, position } = getComputedStyle(el);
          const { x, y } = el.getBoundingClientRect();
          return {
            position,
            backgroundColor,
            y,
            scrollY,
            height: innerHeight,
            width: innerWidth,
            pageHeight: document.scrollingElement.scrollHeight,
            groupY: el.closest(".ui-group").getBoundingClientRect().top,
            onTop: el.contains(document.elementFromPoint(x + 8, y + 8)),
          };
        });
        await capture("sticky");
        assert.ok(
          pinned.position === "sticky" &&
            pinned.groupY < 0 &&
            Math.abs(pinned.y) <= 1 &&
            /^rgb\(/u.test(pinned.backgroundColor) &&
            pinned.onTop,
          JSON.stringify(pinned),
        );
      }
      if (!touch) {
        await head.hover();
        await capture("heading");
        await row.hover();
        await capture("row");
      }
      const toggle = head.locator(".ui-icon-button");
      await press(toggle, "folded");
      assert.equal(await row.isVisible(), false);
      await press(toggle, "expanded");
      await press(row, "selected");
      assert.equal(new URL(page.url()).searchParams.get("example"), "two");
      if (phone) {
        const heading = index.locator(".ui-panel--detail h3").first();
        assert.equal(await heading.evaluate(el=>el===document.activeElement), false);
        await press(back, "back");
        await row.waitFor();
        await row.press("Enter");
        await heading.waitFor();
        assert.equal(await heading.evaluate(el=>el===document.activeElement), true);
        await back.press("Enter");
        await row.waitFor();
        assert.equal(await row.evaluate(el=>el===document.activeElement), true);
      }
      await press(head.locator(".ui-button"), "group");
      assert.equal(new URL(page.url()).searchParams.get("example"), "group");
      if (phone) {
        await page.goBack();
        await row.waitFor();
        await capture("history");
      }
      await press(page.locator(".ui-index + .ui-button"), "edit");
      await page.keyboard.press("Tab");
      await page.waitForFunction(() => {
        const control = document.activeElement;
        if (!control.matches("dialog :focus-visible")) return false;
        // WebKit tabs straight to the text field. The frame owns its visible focus.
        const frame = control.closest(".ui-input");
        if (!frame) return getComputedStyle(control).outlineStyle !== "none";
        const style = getComputedStyle(frame);
        return style.boxShadow !== "none" && style.boxShadow.includes("3px") &&
          getComputedStyle(control).outlineStyle === "none";
      }, undefined, {timeout: 2000});
      await page.locator("dialog input").fill("Editorial");
      await press(page.locator("dialog .ui-icon-button"), "confirm");
      await press(page.locator("dialog .ui-button--danger"), "discard");
    });
  }

for (const width of [1440, 390])
  test("Brand shell " + width, { timeout: 60000 }, async (t) => {
    const touch = width === 390,
      context = await browser.newContext({
        viewport: { width, height: touch ? 844 : 980 },
        isMobile: touch,
        hasTouch: touch,
        serviceWorkers: "block",
      });
    t.after(() => context.close());
    const page = await context.newPage(),
      errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.setDefaultTimeout(5000);
    await page.addInitScript(observeStudio);
    await page.route("**/*", (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      if (url.pathname === "/brands/demo/briefs" || url.pathname === "/brands/demo/listening/topics" || url.pathname === "/brands/demo/listening")
        return route.fulfill({
          contentType: "text/html",
          body: `<!doctype html><html lang="es-MX"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="preload" as="font" type="font/ttf" href="/fonts/ProductSans-Regular.ttf" crossorigin="anonymous"><link rel="preload" as="font" type="font/ttf" href="/fonts/ProductSans-Bold.ttf" crossorigin="anonymous"><style>${css}</style><body class="ui-studio"><div id="root"></div><script src="/brand.js"></script></body></html>`,
        });
      if (url.pathname === "/brand.js")
        return route.fulfill({
          contentType: "text/javascript",
          body: appBundle.outputFiles[0].text.replaceAll("__toESM(require_image(), 1)", "require_image()"),
        });
      if (/^\/(fonts\/[\w-]+\.(ttf|woff2)|assets\/logos\/logo_black\.svg)$/.test(url.pathname))
        return route.fulfill({ path: join(studio, "public", url.pathname) });
      return route.abort();
    });
    const bar = async () => {
      const top = page.locator(".ui-frame-top");
      await top.waitFor();
      await page.evaluate(() => document.fonts.ready);
      return top.evaluate(el => [el.innerText.trim(), el.offsetHeight, getComputedStyle(el).backgroundColor,
        el.lastElementChild.getBoundingClientRect().right]);
    };
    await page.goto(origin + "/brands/demo/briefs?team");
    const expected = await bar();
    if (touch) {
      assert.match(expected[0], /Tienda de prueba/u);
      assert.equal(await page.locator(".ui-frame-top .ui-account-trigger:visible").count(),0);
      assert.doesNotMatch(expected[0], /SO$|Buscar|Synthetic operator/u);
      assert.equal(expected[1],44);
    } else assert.match(expected[0], /Synthetic operator/u);
    assert.doesNotMatch(await page.locator("main").innerText(), /legacy/u);
    await page.screenshot({path:join(output,"brand-" + width + "-briefs.png")});
    if (touch) {
      await page.locator(".ui-nav-dock").getByRole("button", {name:"Escucha"}).tap();
      const links = page.getByRole("dialog");
      await links.waitFor();
      for (const suffix of ["", "/topics", "/mentions"])
        await links.locator('a[href="/brands/demo/listening' + suffix + '"]').waitFor();
      await page.screenshot({path:join(output,"brand-" + width + "-listening.png")});
      await links.locator('a[href$="/mentions"]').tap();
      await links.waitFor({state:"hidden"});
    }
    await page.goto(origin + "/brands/demo/listening/topics?team");
    await bar();
    const tabs = page.locator(".ui-brand-tabs");
    await tabs.locator("a[aria-current=page]").waitFor({state:"attached"});
    assert.equal(await tabs.locator("a").count(),3);
    assert.equal(await tabs.isVisible(),touch);
    if(!touch) {
      const side = page.locator(".ui-nav");
      assert.equal(await side.locator('a[href*="/sources/"]').count(),1);
      assert.equal(await side.locator('a[href*="/listening"]').count(),3);
      await side.locator(".ui-nav-head button").click();
      await tabs.waitFor();
      await side.getByRole("button",{name:"Fuentes"}).click();
      await page.locator('a[href$="/sources/processing"]:visible').first().waitFor();
      await page.screenshot({path:join(output,"brand-"+width+"-submenu.png")});
      await page.keyboard.press("Escape");
      await side.locator(".ui-nav-head button").click();
      await tabs.waitFor({state:"hidden"});
    }
    await page.goto(origin + "/brands/demo/listening/topics");
    assert.deepEqual(await bar(), expected);
    await page.locator("[data-plot=momentum] canvas").first().waitFor();
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(600);
    const shot = (name) => page.screenshot({ path: join(output, "shell-" + width + "-" + name + ".png") });
    await shot("initial");
    if (touch) {
      await page.locator(".ui-nav-dock").getByRole("button", { name: "Más" }).tap();
      const menu = page.getByRole("dialog");
      await menu.waitFor();
      assert.match(await menu.innerText(), /Menciones/u);
      assert.doesNotMatch(await menu.innerText(), /Procesamiento|Personas|Operación/u);
      await shot("client-navigation");
      await page.keyboard.press("Escape");
      await menu.waitFor({ state: "hidden" });
    } else {
      const toggle = page.locator(".ui-nav-head button");
      await toggle.click();
      assert.equal(await page.locator(".ui-nav").evaluate(el => el.offsetWidth), 56);
      await shot("compact");
      await toggle.click();
      assert.equal(await page.locator(".ui-nav").evaluate(el => el.offsetWidth), 208);
    }
    await checkBrandHeading(page);
    await checkStudio(page);
    assert.match(await page.locator("body").innerText(),touch?/30 días · 13 nov.*12 dic/u:/Últimos 30 días/u);
    const click = (el) => press(page, el, touch);
    const layer = page
      .locator('[role="dialog"]:visible,[role="menu"]:visible,[role="listbox"]:visible')
      .last();
    const close = async () => {
      await page.keyboard.press("Escape");
      await layer.waitFor({ state: "hidden" });
      await checkStudio(page);
    };
    const filters = page.locator(".ui-frame-top [data-ui-filter-slot] button");
    if(touch){
      await click(filters.first());
      await click(layer.getByRole("button",{name:/^Periodo/}).first());
    }
    if(!touch)await click(page.getByRole("button",{name:/^Periodo/}).first());
    await click(layer.getByRole("button",{name:"Todo el periodo",exact:true}).first());
    await click(layer.getByRole("button",{name:"Aplicar",exact:true}));
    if(touch)await click(layer.getByRole("button",{name:"Aplicar",exact:true}));
    await page.waitForURL(url=>url.searchParams.get("desde")==="2025-06-01" && url.searchParams.get("hasta")==="2026-12-12");
    await shot("all-time");
    await page.goBack();
    await page.waitForFunction(text=>document.body.innerText.includes(text),touch?"30 días · 13 nov":"Últimos 30 días");
    if (touch) {
      await click(filters.first());
      await checkLayer(page, layer);
      for (const text of ["Periodo", "Comparar con", "Red", "País"]) {
        await click(layer.getByRole("button", { name: new RegExp("^" + text) }).first());
        await checkLayer(page, layer);
        await close();
        await click(filters.first());
        await checkLayer(page, layer);
      }
      await close();
    } else
      for (const label of ["Periodo", "Comparar con", "Red", "País", "Más filtros"]) {
        await click(page.getByRole("button", { name: new RegExp("^" + label) }).first());
        await checkLayer(page, layer);
        await shot(label);
        await close();
      }
    const help = page.locator("[data-summary] [data-help]").first();
    if (touch) await click(help);
    else await help.hover();
    await checkLayer(page, layer);
    await shot("help");
    await close();
    await page.evaluate(() => {
      window.studioCheck.watch = true;
      window.view = "slow";
    });
    if (touch) await click(filters.first());
    await click(page.getByRole("button", { name: /^Periodo/ }).first());
    await checkLayer(page, layer);
    // DayPicker repeats dates to pad the adjacent month. Their cells must keep
    // their column but never paint a second endpoint or a strip of range.
    const padding = page.locator('[role="gridcell"][data-hidden]');
    assert.ok(await padding.count());
    assert.deepEqual(await padding.evaluateAll(cells => cells.filter(cell =>
      getComputedStyle(cell).visibility !== "hidden" || cell.querySelector("button")
    ).map(cell => cell.dataset.day)), []);
    await click(page.getByText("Últimos 7 días", { exact: true }).last());
    await click(page.getByRole("button", { name: "Aplicar", exact: true }).last());
    if (touch) await click(page.getByRole("button", { name: "Aplicar", exact: true }).last());
    const progress = page.locator('.ui-refresh[aria-busy="true"]').first();
    await progress.waitFor();
    await shot("retained");
    await page.evaluate(() => {
      window.view = "ok";
    });
    await progress.waitFor({ state: "hidden" });
    await checkStudio(page);
    assert.equal(
      await page
        .locator("[data-directory] [data-group]")
        .evaluateAll((nodes) => nodes.some((el) => el.scrollHeight > el.clientHeight + 1)),
      false,
      "a collapsed grid clipped a topic",
    );
    const actions = page.getByRole("button", { name: "Más acciones", exact: true }).first();
    if (touch) {
      await click(page.locator("[data-group] button").first());
      await click(page.locator("[data-topic]").first());
    }
    await click(actions);
    await checkLayer(page, layer);
    await close();
    const quotes = page.locator("[data-detail]");
    await quotes.getByText("30 vistas").first().waitFor();
    assert.equal(await quotes.getByText(/0 interacciones|&quot;/).count(), 0);
    assert.equal(await quotes.getByRole("link", { name: "example.invalid" }).count(), 1);
    await click(quotes.getByRole("tab", { name: "Más recientes" }));
    await page.waitForFunction(() => window.calls.at(-1).includes("sort=recent"));
    await checkStudio(page);
    await shot("detail");

    const remove = quotes.locator("[data-excerpt-menu] button");
    await remove.first().waitFor();
    const before = await remove.count();
    await click(quotes.getByRole("button", { name: "Siguiente", exact: true }));
    await page.waitForFunction(()=>window.calls.at(-1).includes("offset=10"));
    await remove.first().waitFor();
    await shot("next");
    await click(quotes.getByRole("button",{name:"Página anterior",exact:true}));
    await page.waitForFunction(()=>window.calls.at(-1).includes("offset=0"));
    await remove.first().waitFor();
    const reads = await page.evaluate(() => window.calls.filter(url => url.includes("detail=")).length);
    await click(remove.first());
    await click(page.getByRole("menuitem",{name:"Mover mención",exact:true}));
    await checkLayer(page, layer);
    await close();
    await click(remove.first());
    await click(page.getByRole("menuitem",{name:"Quitar del tópico",exact:true}));
    await checkLayer(page, layer);
    await shot("correction");
    await click(layer.getByRole("button", { name: "Guardar", exact: true }));
    await page.waitForFunction(() => window.sent.some(change => change.operation === "remove_label"));
    await page.waitForFunction(
      count => window.calls.filter(url => url.includes("detail=")).length > count,
      reads,
      { timeout: 4000 },
    );
    await layer.waitFor({ state: "hidden", timeout: 4000 });
    const lastDetail = await page.evaluate(() => window.calls.filter(url => url.includes("detail=")).at(-1));
    assert.equal(new URL(lastDetail, origin).searchParams.get("offset"), "0");
    assert.equal(new URL(lastDetail, origin).searchParams.get("sort"), "recent");
    // Edits are disabled while the previous response is still on screen.
    await remove.nth(before - 2).waitFor({ timeout: 4000 });
    assert.equal(await quotes.getByText("30 vistas").count(), 0);
    assert.equal(await remove.count(), before - 1, "the removed mention must disappear without changing topic");
    const row = await remove.first().boundingBox();
    assert.ok(row && row.y >= 0 && row.y + row.height <= page.viewportSize().height, "keep evidence in view after editing");
    await checkStudio(page);
    await shot("corrected");
    assert.deepEqual(errors, []);
    console.log("STUDIO_CLS", width, await page.evaluate(() => window.studioCheck.cls));

    await page.goto(origin + "/brands/demo/listening");
    await page.waitForTimeout(400);assert.deepEqual(errors,[]);
    await page.locator(".ui-figures [data-help]").first().waitFor();
    await page.evaluate(() => {
      window.studioCheck.watch = true;
    });
    await page.waitForTimeout(500);
    await shot("knowledge");
    assert.match(await page.locator("body").innerText(), touch?/30 días · 13 nov.*12 dic/u:/Últimos 30 días/u);
    if(touch){
      await click(filters.first());
      await click(layer.getByRole("button",{name:/^Periodo/}));
    }
    if(!touch)await click(page.getByRole("button",{name:/^Periodo/}).first());
    await click(layer.getByRole("button",{name:"Todo el periodo",exact:true}).first());
    await click(layer.getByRole("button",{name:"Aplicar",exact:true}));
    if(touch)await click(layer.getByRole("button",{name:"Aplicar",exact:true}));
    await page.waitForURL(url=>url.searchParams.get("date_from")==="2025-06-01");
    await shot("knowledge-all");
    await checkBrandHeading(page);
    await checkStudio(page);
    for (const label of touch ? ["Periodo","Relevancia","País"] : ["Periodo", "Más filtros", "País"]) {
      if(touch)await click(filters.first());
      await click((touch?layer:page).getByRole("button", { name: new RegExp("^" + label) }).first());
      await checkLayer(page, layer);
      if(label==="Más filtros"){
        await layer.getByRole("combobox",{name:"Relevancia"}).waitFor();
        await layer.getByRole("button",{name:/^Datos:/}).waitFor();
      }
      if (label !== "País") {
        await close();
        continue;
      }
      if(touch){
        await click(layer.getByRole("checkbox",{name:"México"}));
        await click(layer.getByRole("button",{name:"Aplicar",exact:true}));
        await click(layer.getByRole("button",{name:"Aplicar",exact:true}));
      }else{
        await click(layer.getByRole("checkbox",{name:"México"}));
        await click(layer.getByRole("button",{name:"Aplicar",exact:true}));
      }
      await page.locator('.ui-refresh[aria-busy="true"]').first().waitFor();
      await page.waitForFunction(() => window.calls.some((url) => url.includes("country=MX")));
      await page.locator('.ui-refresh[aria-busy="true"]').first().waitFor({ state: "hidden" });
      await checkStudio(page);
    }
    assert.deepEqual(errors, []);
    // A neutral majority must paint a visible ring even when the centre label renders correctly.
    const ring = page.locator(".signal-v2-sentiment__donut canvas").first();
    const waitForRing = () => page.waitForFunction(() => {
      const canvas = document.querySelector(".signal-v2-sentiment__donut canvas");
      if (!canvas?.width || !canvas.height) return false;
      const pixels = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
      let visibleNeutral = 0;
      for (let i = 0; i < pixels.length; i += 4) {
        const gray = pixels[i] === pixels[i + 1] && pixels[i] === pixels[i + 2];
        if (gray && pixels[i] < 149 && pixels[i + 3] > 245) visibleNeutral++;
      }
      // ECharts sizes the ring relative to the shorter edge, even in a very wide card.
      if (visibleNeutral <= Math.min(canvas.width, canvas.height) ** 2 * 0.1) return false;
      // Wait for the same painted area on consecutive frames before capturing either audience.
      const stable = canvas.dataset.neutral === String(visibleNeutral);
      canvas.dataset.neutral = String(visibleNeutral);
      return stable;
    }, null, { timeout: 5000 });
    await ring.scrollIntoViewIfNeeded();
    await waitForRing();
    const center = page.locator(".signal-v2-sentiment__center strong");
    assert.equal(await center.innerText(), "34,802");
    const labels = page.locator(".signal-v2-sentiment__legend button");
    assert.deepEqual(await labels.locator("strong").allTextContents(), ["2,722", "30,403", "1,600", "77"]);
    assert.match(await labels.last().innerText(), /Sin señal clara/);
    assert.doesNotMatch(await page.locator(".signal-v2-sentiment").innerText(), /34,?725/);
    const centerChart = () => page.locator(".signal-v2-sentiment").first().evaluate(el => el.scrollIntoView({block:"center"}));
    await centerChart();
    await shot("sentiment");
    await labels.first().focus();
    await page.keyboard.press("Enter");
    await labels.first().blur();
    assert.equal(await center.innerText(), "2,722");
    await labels.first().focus();
    await page.keyboard.press("Enter");
    await labels.first().blur();
    assert.equal(await center.innerText(), "34,802");
    console.log("STUDIO_CLS knowledge", width, await page.evaluate(() => window.studioCheck.cls));
    await page.goto(origin + "/brands/demo/listening?team");
    await ring.scrollIntoViewIfNeeded();
    await page.evaluate(() => document.fonts.ready);
    assert.equal(await center.innerText(), "34,725");
    assert.deepEqual(await labels.locator("strong").allTextContents(), ["2,722", "30,403", "1,600"]);
    await checkStudio(page);
    await centerChart();
    await waitForRing();
    await shot("sentiment-team");
    assert.deepEqual(errors, []);
  });

checkStudyPreview({browser,studio,output,css,origin});
import {processChecks} from "./studio-process.mjs";
processChecks({browser,origin,studio,css,output},{
  name:"steps",entry:"/brands/demo/steps",
  fixture:`
    import {UiStepCard,UiTeamOnly,UiPageHeader,UiSectionTabs,UiTag,UiStack,UiLinkButton} from "@/components/ui";
    render(<UiStack>
      <UiPageHeader level={1} title="Brief" context="Las preguntas por responder." status={<UiTag>Aprobado</UiTag>}
        secondary={<UiLinkButton href="#brief">Leer</UiLinkButton>}
        action={<UiLinkButton variant="primary" href="#next">Ver tópicos</UiLinkButton>}/>
      <UiSectionTabs label="Secciones" current="#brief" items={[{href:"#brief",label:"Brief"},{href:"#next",label:"Tópicos"}]}/>
      {Array.from({length:5},(_,i)=><UiStepCard key={i} title="Brief" metric={"Revisión "+(i+1)} status={<UiTag>Aprobado</UiTag>}
        description="Lo que pidió el cliente y las preguntas a responder." action={<UiLinkButton href="#brief">Ver brief</UiLinkButton>}/>)}
      <UiTeamOnly audience={audience} label="Sólo equipo">{()=>"Privado"}</UiTeamOnly>
    </UiStack>);
  `,
  async verify({page,main,width,role,press}){
    assert.equal(await main.getByText("Privado").count(),role==="client"?0:1);
    const action=main.locator(".ui-page-primary a");
    const y=await action.evaluate(el=>el.getBoundingClientRect().bottom);
    if(width<768)assert.ok(y<=await page.locator(".ui-nav-dock").evaluate(el=>el.getBoundingClientRect().top)&&y>640);
    await press(action);
    await page.waitForURL("**#next");
  }
});

processChecks({browser,origin,studio,css,output},{
  name:"brief",entry:"/brands/demo/briefs/sample",
  mocks:{
    "@/app/actions/brief-review":`export async function askSharedBrief(id,input){
      if(id!=="sample" || input.text!=="¿Qué empresa?" || input.resume)return null;
      return {text:"Ejemplo",steps:[]};
    }
    export async function reviewAction(id,input){
      window.shareCommand=input;
      const links=input.action==="share"?[{email:input.email,key:"opaque",revision:1}]:[];
      const team={mayShare:!window.restricted,proposals:[],links,recipients:[{email:"demo@example.test",editable:true}],url:links.length?"#brief="+"a".repeat(43):undefined};
      return {result:{revision:1,answers:{company:"Ejemplo"},fields:[{key:"company",kind:"text"}],canEdit:false,
        team:location.search.includes("client")?undefined:team}}}`,
    "@/lib/auth/app-guards":`export async function requireBrandSection(){if(location.search.includes("client"))throw Error("team only");return {brand:{slug:"demo",id:"brand",workspace:{id:"workspace",status:"active"}},session:{appUser:{id:"actor",userType:"noisia_internal"}}}}`,
    "@noisia/db/brief-chat":"export const briefChat=()=>({read:async()=>({messages:[]})})",
    "@/lib/engagements/brief-access":"export function clientDocument(){throw Error('Unexpected live team draft')}",
    "@/lib/agent-tools/brief-session":"export const briefEnabled=()=>true",
    "@/lib/db":"export const pool={}",
    "@noisia/query-engine":"export const SIGNAL_STUDY_AGENT_TEMPLATE_V1={}, studyBookEstimate=()=>({total:2250000})",
    "@noisia/db":`export class BrandEngagementError extends Error {}
      export const loadSignalWorkspaceCapabilitiesStoreV1=async()=>({can_request_processing:true});
      export async function countClientBriefProposals(pool,actor,brand,id){
        if(brand!=="brand" || actor!=="actor" || id!=="sample" || location.search.includes("client"))throw Error("Unexpected review");
        if(location.search.includes("denied"))throw Object.assign(new BrandEngagementError(),{status:403});
        return 1;
      }
      export const loadBrandEngagementV1=async()=>({
        engagement:{id:"sample",title:"Estudio de ejemplo",kind:"brand_study",revision:1,status:"draft",approved_revision:null},
        revisions:[{revision:1,created_at:"2026-12-10",provenance:"agent",answers:{company:"Ejemplo",industry:"Ejemplo sector",markets:"Mercado local"},
          field_sources:{company:{by:"agent",quote:"PRIVATE"},industry:{by:"agent",transcript_id:"PRIVATE"},
            markets:{by:"agent",verified:false}}}],studies:[]});`,
    "next-intl/server":`import {createTranslator,createFormatter} from "next-intl";import messages from "./messages/es-MX.json";
      export const getLocale=async()=>"es-MX";
      export const getFormatter=async()=>createFormatter({locale:"es-MX",timeZone:"UTC"});
      export const getTranslations=async namespace=>createTranslator({locale:"es-MX",messages,namespace});`,
  },
  fixture:`
    import Page from "./src/app/(app-brand)/brands/[slug]/briefs/[engagementId]/page";
    import {SharedBrief} from "@/components/engagements/SharedBrief";
    window.fetch=async (url,init)=>{
      if(init?.method!=="PUT")throw Error("Unexpected action");
      window.sent=JSON.parse(init.body);
      if(window.rejectOnce){window.rejectOnce=false;return Response.json({},{status:409});}
      return Response.json({data:{title:"Estudio de ejemplo",revision:2}});
    };
    if(audience==="team")Page({params:Promise.resolve({slug:"demo",engagementId:"sample"})}).then(render);
    else render(<SharedBrief canAsk engagement="sample"/>);
  `,
  async verify({main,press,page,capture,width,role}){
    async function manual(){
      await main.getByRole("textbox").waitFor();
      if(width<768)await press(main.getByRole("tab",{name:"Documento"}));
      await press(main.getByRole("button",{name:"Editar a mano"}));
      await main.locator(".ui-review-side").waitFor();
    }
    const review=main.getByRole("link",{name:"Revisar propuestas",exact:true});
    if(role==="team"){
      assert.match(await main.innerText(),/Hay una propuesta del cliente por revisar/);
      assert.equal(await review.getAttribute("href"),"/brief-review/sample");
      await manual();
    }else{
      assert.equal(await review.count(),0);
      assert.doesNotMatch(await main.innerText(),/propuesta del cliente por revisar/);
    }
    assert.equal(await main.locator("input:not(#study-message), textarea:not(#study-message), select").count(),0);
    assert.equal(await main.locator("#study-message").count(),role==="client"?1:0);
    assert.doesNotMatch(await main.innerText(),/PRIVATE|Engagements\.|Briefs\./);
    if(role==="client"){
      assert.match(await main.innerText(),/Ejemplo/);
      await main.locator("#study-message").fill("¿Qué empresa?");
      await press(main.getByRole("button",{name:"Enviar mensaje",exact:true}));
      await main.locator(".ui-message--prose").getByText("Ejemplo",{exact:true}).waitFor();
      await capture("question");
      assert.doesNotMatch(await main.innerHTML(),/USD|Archivar|approval|prompt|run_id|estimate|cost|sample_size|coverage/);
      return;
    }
    assert.doesNotMatch(await main.innerText(),/USD|2\.25|0\.25/);
    if(width>=1280){
      const frame=await main.locator("[data-ui-page]").boundingBox();
      const heading=await main.locator(".ui-page").boundingBox();
      const summary=await main.locator(".ui-review-side").boundingBox();
      assert.equal(frame.width,heading.width);
      assert.ok(Math.abs(heading.x+heading.width-summary.x-summary.width)<1);
      assert.ok((await main.locator(".ui-review-body").boundingBox()).width<=720);
      assert.equal((await main.locator(".ui-review-side").boundingBox()).width,320);
    }
    const button=name=>main.getByRole("button",{name,exact:true}).first();
    await press(main.locator(".ui-review-side").getByRole("button",{name:"Más acciones"}));
    await press(page.getByRole("menuitem",{name:"Compartir",exact:true}));
    const panel=page.getByRole("dialog").last();
    const create=panel.getByRole("button",{name:"Crear enlace"});
    await create.waitFor();
    assert.ok(await create.isDisabled());
    await press(panel.getByRole("combobox"));
    await press(page.getByRole("option",{name:"demo@example.test"}));
    await press(create);
    await panel.getByText(/#brief=/).waitFor();
    assert.deepEqual(await page.evaluate(()=>window.shareCommand),{action:"share",base:1,email:"demo@example.test",edit:false});
    await capture("link");
    await press(panel.getByRole("button",{name:"Revocar"}));
    await panel.getByText(/#brief=/).waitFor({state:"detached"});
    assert.equal(await page.evaluate(()=>window.shareCommand.action),"revoke");
    await page.keyboard.press("Escape");
    await panel.waitFor({state:"hidden"});
    await page.evaluate(()=>window.restricted=true);
    await press(main.locator(".ui-review-side").getByRole("button",{name:"Más acciones"}));
    await press(page.getByRole("menuitem",{name:"Compartir",exact:true}));
    await panel.getByText(/Tu rol no permite compartir/).waitFor();
    assert.equal(await create.count(),0);
    assert.equal(await panel.getByRole("combobox").count(),0);
    await page.keyboard.press("Escape");
    await panel.waitFor({state:"hidden"});
    // Three proposals, one with no quote behind it: only the two verified ones can be accepted together.
    await main.getByText("Sin cita que lo respalde").waitFor();
    await press(button("Aceptar"));
    await button("Aceptar las verificadas (2)").waitFor({state:"hidden"});
    await press(button("Descartar"));
    await main.getByRole("button",{name:"Descartar",exact:true}).nth(1).waitFor({state:"detached"});
    assert.equal(await main.getByRole("button",{name:"Aceptar",exact:true}).count(),1);
    await press(main.getByRole("button",{name:/^Editar ·/}).nth(1));
    await main.getByRole("textbox").nth(0).fill("Editado");
    await capture("edit");
    await page.evaluate(()=>window.rejectOnce=true);
    await press(button("Listo"));
    await main.getByText(/Alguien guardó/).waitFor();
    assert.equal(await main.getByRole("textbox").first().inputValue(),"Editado");
    // A refused save is not a dead end: Cancel puts back what was saved and closes the section.
    await press(button("Cancelar"));
    await button("Listo").waitFor({state:"hidden"});
    assert.equal(await main.getByRole("textbox").count(),0);
    assert.doesNotMatch(await main.innerText(),/Editado/);
    await main.getByText(/Alguien guardó/).waitFor();
    await press(main.getByRole("button",{name:/^Editar ·/}).nth(1));
    await main.getByRole("textbox").nth(0).fill("Editado");
    await press(button("Listo"));
    await button("Listo").waitFor({state:"hidden"});
    assert.equal(await button("Guardar").count(),0);
    assert.doesNotMatch(await main.innerText(),/Cambios sin guardar/);
    assert.equal(await page.evaluate(()=>window.sent.field_sources.company.by),"human");
    assert.equal(await page.evaluate(()=>window.sent.answers.company),"Editado");
    await capture("saved");
    await page.reload();
    await manual();
    await press(button("Aceptar las verificadas (2)"));
    await page.waitForFunction(()=>window.sent?.field_sources.industry.by==="human");
    assert.equal(await page.evaluate(()=>window.sent.field_sources.company.by),"human");
    assert.deepEqual(await page.evaluate(()=>window.sent.field_sources.markets),{by:"agent",verified:false});
    if(width===390){
      await page.goto(page.url()+"&denied");
      await main.getByText("Esta revisión no está disponible. Comprueba tu acceso.").waitFor();
      assert.equal(await review.count(),0);
      await manual();
    }
  }
});

processChecks({browser,origin,studio,css,output},{
  name:"brief-create",entry:"/brands/demo/briefs",roles:["team"],
  fixture:`
    import {UiPageHeader} from "@/components/ui/UiProcess";
    import {NewEngagementForm} from "@/components/engagements/NewEngagementForm";
    window.fetch=async (url,init)=>{
      if(url!=="/api/brands/demo/engagements"||init.method!=="POST")throw Error("unexpected");
      window.sent=JSON.parse(init.body);
      sessionStorage.posts=String(Number(sessionStorage.posts||0)+1);
      return Response.json({data:{id:"sample"}},{status:201});
    };
    window.capturePush=true;
    render(<UiPageHeader title="Briefs" level={1} action={
      <NewEngagementForm brandId="demo" briefsHref="/brands/demo/briefs" kinds={["brand_study"]}/>
    }/>);
  `,
  async verify({main,press,page,capture,width}){
    assert.equal(await main.getByRole("textbox").count(),0);
    const create=main.getByRole("button",{name:"Nuevo brief"});
    await press(main.getByRole("button",{name:"Tipo · Estudio de marca",exact:true}));
    await capture("kind");
    await press(page.getByRole("button",{name:"Estudio de marca",exact:true,pressed:true}));
    await page.getByRole("dialog").waitFor({state:"detached"});
    assert.equal(await page.getByRole("dialog").count(),0);
    // The router records the push but deliberately never commits the transition.
    const target="/brands/demo/briefs/sample";
    const methods=[];
    await page.route("**"+target,route=>{
      methods.push(route.request().method());
      return route.fulfill({contentType:"text/html",body:"Brief"});
    });
    await page.clock.install();
    await press(create);
    await page.waitForFunction(()=>window.lastPush==="/brands/demo/briefs/sample");
    assert.deepEqual(await page.evaluate(()=>window.sent),{kind:"brand_study",title:"Estudio de marca",locale:"es-MX"});
    if(width===375)await page.evaluate(()=>history.pushState(null,"","/brands/demo/studies"));
    await page.clock.fastForward(5000);
    if(width===375){
      assert.equal(new URL(page.url()).pathname,"/brands/demo/studies");
      assert.deepEqual(methods,[]);
      await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent("pageshow",{persisted:true})));
      await create.waitFor();
      assert.ok(await create.isEnabled());
    }else{
      await page.waitForURL("**"+target);
      assert.deepEqual(methods,["GET"]);
    }
    assert.equal(await page.evaluate(()=>sessionStorage.posts),"1");
  }
});
const studyData=`
  const wording={name:"Entregas",definition:"Horarios de recepción y tiempos de espera."};
  const motive={motive_key:"one",layer:"personal",permission:"movable",wording:{es:wording,en:wording},verbatims:[],lean:"trigger"};
  window.fetch=async(url,init)=>{
    if(init?.method&&init.method!=="GET")throw Error("unexpected write");
    if(url.includes("/topics-narratives/page")){
      if(audience!=="team")throw Error("private read");
      return Response.json({overview:{workspace_id:"workspace",is_current:true,filters:{timezone:"UTC"},
        consumer_indicators:{eligible:44,processed:40,trigger:10,barrier:12,none:15,intermediate:3}}});
    }
    return Response.json({contract_version:"signal-studies-v1",workspace_id:"workspace",can_edit:false,can_run:audience==="team",promotions:[],
      studies:[{id:"one",name:"Decisiones de compra",status:"completed",step:"published",created_at:"2026-12-01",completed_at:"2026-12-03",output:{motives:[motive]},
        ...(audience==="team"?{spent_micro_usd:10000,cap_micro_usd:500000}:{})}]});
  };
`;
processChecks({browser,origin,studio,css,output},{
  name:"reader",entry:"/brands/demo/studies/one",
  fixture:studyData+`
    import {SignalFinishedStudies} from "@/components/signal-v2/SignalFinishedStudies";
    render(<SignalFinishedStudies workspaceId="workspace" readerId="one" team={audience==="team"}/>);
  `,
  async verify({main,capture,press,role}){
    await press(main.getByRole("button",{name:/Entregas/}).first());
    await main.getByText(/Horarios de recepción/).first().waitFor();
    assert.doesNotMatch(await main.innerHTML(),/micro_usd|USD|run_id|prompt|sample_size|coverage/);
    await capture("open");
    if(role==="team"){
      assert.equal(await main.getByText("Intermedios",{exact:true}).count(),0);
      await press(main.getByText("Clasificación actual de la marca"));
      await main.getByText("Intermedios",{exact:true}).first().waitFor();
      await capture("classification");
    }else assert.doesNotMatch(await main.innerHTML(),/Intermedios|Sólo equipo|Clasificación actual|consumer_indicators/);
  }
});
processChecks({browser,origin,studio,css,output},{
  name:"runs",entry:"/brands/demo/studies/runs",roles:["team"],
  fixture:studyData+`
    import {Studies} from "@/components/brands/Studies";
    render(<Studies workspaceId="workspace" mode="runs"/>);
  `,
  async verify({main}){
    await main.getByText("Decisiones de compra").first().waitFor();
    assert.equal(await main.locator("input:visible,textarea:visible").count(),0);
    assert.match(await main.innerText(),/Terminado/);
    assert.doesNotMatch(await main.innerHTML(),/0\.01|USD|micro_usd/);
    const day = await main.evaluate(() => new Date("2026-12-01").toLocaleDateString("es-MX", {dateStyle:"medium",timeZone:"UTC"}));
    assert.ok((await main.innerText()).includes(day), "localized study creation date");
    assert.ok(await main.locator("table").evaluate(el=>el.scrollWidth<=el.parentElement.clientWidth+1));
  }
});

for(const guidedEnabled of [false,true])processChecks({browser,origin,studio,css,output},{
  name:guidedEnabled?"guided-on":"guided-off",entry:"/brands/demo/studies/new",roles:["team"],widths:[390,1440],
  fixture:`
    import {Studies} from "@/components/brands/Studies";
    window.fetch=async(_,init)=>{
      if(init?.method&&init.method!=="GET")throw Error("unexpected write");
      return Response.json({contract_version:"signal-studies-v1",workspace_id:"workspace",can_run:true,
        guidedEnabled:${guidedEnabled},promotions:[],studies:[],last_completed:{cut_mentions:12},
        book_available:${guidedEnabled}});
    };
    render(<Studies workspaceId="workspace" mode="create"/>);
  `,
  async verify({main}){
    await main.locator("input:visible").first().waitFor();
    const text=await main.innerText();
    assert.doesNotMatch(text,/No se pudo estimar el libro/);
    assert.doesNotMatch(await main.innerHTML(),/USD|micro_usd|book_quote/);
    assert.equal(text.includes("Revisar un plan propuesto"),guidedEnabled);
    assert.equal(text.includes("Método"),guidedEnabled);
  }
});

processChecks({browser,origin,studio,css,output},{
  name:"reuse-source",entry:"/brands/demo/sources/imports",roles:["team"],
  fixture:`
    import {SelfServiceImportManager} from "@/components/admin/SelfServiceImportManager";
    window.fetch=async (url,init)=>{
      if(init.method==="POST")window.prepared=JSON.parse(init.body);
      if(url.endsWith("/sources"))return Response.json({workspace_id:"demo",sources:[
        {source_contract_version:"signal-data-source-connector-v1",provider:"sentione",connection_method:"manual-csv",
          status:"active",name:"Exportaciones de prueba"}]});
      return Response.json({contract_version:"signal-workspace-manual-import-setup-v1",sources:[],plan_state:"draft",
        import_url:"/api/data-os/signal/demo/acquisition-plan/imports",category_name:"Entrega"});
    };
    render(<SelfServiceImportManager workspaceId="demo" brandId="one" timezone="UTC"/>);
  `,
  async verify({main,page,press}){
    await main.getByText("Exportaciones de prueba",{exact:true}).waitFor();
    assert.equal(await main.locator("[name=source_name]").count(),0);
    await press(main.locator('button[type="submit"]').first());
    await page.waitForFunction(()=>window.prepared);
    assert.equal(await page.evaluate(()=>window.prepared.source_name),"Exportaciones de prueba");
  }
});
