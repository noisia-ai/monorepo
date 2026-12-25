import assert from "node:assert/strict";
import { after, test } from "node:test";
import { resolve, join } from "node:path";
import { build } from "esbuild";
import { chromium, webkit } from "playwright";

// Keep navigation observable even when the destination has not mounted yet.
const studio = resolve("apps/studio");
const bundle = await build({
  bundle: true,
  write: false,
  platform: "browser",
  jsx: "automatic",
  tsconfig: join(studio, "tsconfig.json"),
  define: { "process.env.NODE_ENV": '"production"', "process.env": "{}" },
  stdin: {
    loader: "tsx",
    resolveDir: studio,
    contents: `
    import {createRoot} from "react-dom/client";
    import {flushSync} from "react-dom";
    import {NextIntlClientProvider} from "next-intl";
    import {AppRouterContext} from "next/dist/shared/lib/app-router-context.shared-runtime";
    import {StoryEntry,StoryReading,StoryRedirect} from "./src/components/StudyReading";
    import {syntheticResolvedPage} from "./src/lib/study-spec/fixtures";
    import {OnlineStudy} from "./src/components/OnlineStudy";
    import messages from "./messages/es-MX.json";
    const root=createRoot(document.querySelector("main"));
    window.calls=[];
    const router={replace:href=>window.calls.push(href),push:href=>window.calls.push(href)};
    const open=async()=>{window.calls.push("open");throw Error("projection")};
    const act=async cmd=>{
      if(window.edition){
        if(cmd.op==="publication")return {kind:"spec",publicationStudy:"synthetic",studyId:"synthetic",stories:true,page:syntheticResolvedPage,editionUpdate:window.edition};
        if(cmd.op==="update"){
          window.calls.push(cmd);
          window.edition={...window.edition,state:"ready",changes:[{kind:"slide",id:"s02",reason:"Aumentó el volumen."},{kind:"story",id:"a",reason:"Cambió la conclusión."}]};
        }
        return {kind:"agent",study:"synthetic",state:"done",expected:"stamp",editionUpdate:window.edition};
      }
      if(window.stopped)return {kind:"agent",study:"synthetic",state:"failed",pending:[window.stopped]};
      if(window.composed)return {kind:"agent",study:"synthetic",expected:"stamp",state:"done",revision:1,page:syntheticResolvedPage};
      if(window.photos){
        if(cmd.op==="photo"){
          window.calls.push([cmd.action,cmd.key,cmd.expected,cmd.study]);
          if(cmd.action==="approve" && window.dark)return {kind:"photo_repair",arreglo:"photo_low_luminance"};
          if(cmd.action==="approve")window.photos=[];
        }
        return {kind:"agent",study:"synthetic",expected:"stamp",state:"done",photos:window.photos,preview:cmd.action==="view"?{key:cmd.key,src:"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/a9sAAAAASUVORK5CYII="}:undefined};
      }
      if(cmd.op==="unit"){
        window.calls.push(cmd.request);
        if(window.afterContinue)window.reason=window.afterContinue;
      }
      if(window.corrected)return {kind:"agent",study:"synthetic",expected:"stamp",state:"done",
        changes:Array.from({length:20},(_,i)=>({revision:21-i,person:"Persona sintética",tool:"historias.guardar"})),moreChanges:true};
      if(window.expire && ++window.polls===2){window.expire=false;window.reason="turno_agotado";}
      return {kind:"agent",study:"synthetic",expected:"stamp",state:"paused",restartInMs:window.expire?100:undefined,pending:[...(window.calls.length && window.notice?[window.notice]:[]),window.reason??(window.waiting?"turno_pendiente":"entrega_fallida")]};
    };
    window.show=(view,revision=1)=>flushSync(()=>root.render(
      <AppRouterContext.Provider value={router}>
        <NextIntlClientProvider messages={messages} locale="es-MX" timeZone="UTC">
          {view==="legacy"?<StoryRedirect latest={async token=>{window.calls.push(token);return new Promise(done=>window.resolveLink=done)}}/>:
          view==="draft"?<StoryEntry study="synthetic" revision={revision} shared={false}/>:
          view==="reading"?<StoryReading studyId="synthetic" team target={{study:"synthetic",revision}} initial={1} open={open}/>:
          view==="pause"||view==="client"||view==="published"?<OnlineStudy key={view} team={view!=="client"} act={act} older={async(study,before)=>{
            window.calls.push([study,before]);
            return {changes:[{revision:1,person:"Otra persona",tool:"exploracion.agregar"}],moreChanges:false};
          }} initialStudy={view==="published"?undefined:"synthetic"}/>:
          <StoryReading studyId="synthetic" team={false} initial={1} open={async()=>{throw Error("projection")}}/>}
        </NextIntlClientProvider>
      </AppRouterContext.Provider>));
  `,
  },
});
const base = "/brands/demo/studies/online";
for (const engine of [chromium, webkit]) {
  let browser;
  after(async () => browser?.close());
  async function load(t, path = base, width = 390) {
    browser ??= await engine.launch();
    const page = await browser.newPage({
      viewport: { width, height: 844 },
      hasTouch: width === 390,
      isMobile: width === 390,
    });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    t.after(async () => {
      await page.close();
      assert.deepEqual(errors, []);
    });
    await page.route("**/*", (route) =>
      route.request().isNavigationRequest()
        ? route.fulfill({
            contentType: "text/html",
            body: '<meta name="viewport" content="width=device-width"><main></main>',
          })
        : route.abort(),
    );
    await page.goto("https://studio.example.test" + path + "#" + "x".repeat(43));
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    return page;
  }
  for (const width of [390, 1440]) {
    test("B.7 one click and team-only change report "+engine.name()+" "+width,async t=>{
      const page=await load(t,base,width);
      await page.evaluate(()=>{
        window.edition={state:"available",through:"2026-11-30",until:"2026-12-23",revision:"original"};
        window.show("published");
      });
      const action=page.getByRole("button",{name:"Actualizar estudio",exact:true});
      await action.waitFor({timeout:5000});
      assert.match(await page.locator("main").innerText(),/Hay menciones nuevas desde este estudio[\s\S]*2026-11-30.*2026-12-23/);
      await action.click();
      await page.getByText(/Aumentó el volumen/).waitFor();
      assert.match(await page.locator("main").innerText(),/Cambió la conclusión/);
      assert.deepEqual(await page.evaluate(()=>window.calls),[{op:"update",study:"synthetic",revision:"original"}]);
      await page.evaluate(()=>window.show("client"));
      assert.doesNotMatch(await page.locator("main").innerText(),/Aumentó el volumen|Actualizar estudio|Hay menciones nuevas/);
    });
    for(const [code,message] of [["marca_actualizando",/La marca se está actualizando. El estudio continúa solo/],["acceso_denegado",/Revisa los permisos y el mapa/],["mapa_reemplazado",/Se reemplazó el mapa/]])
    test(code+" stays with the team " + engine.name() + " " + width, async t => {
      const page = await load(t, base, width);
      await page.evaluate(value => {
        window.stopped = value;
        window.show("client");
      },code);
      const notice = page.getByText(message);
      assert.equal(await notice.count(), 0);
      await page.evaluate(() => window.show("pause"));
      await notice.waitFor({timeout:5000});
      assert.equal(await page.getByRole("button",{name:/Publicar|Continuar|Reiniciar/}).count(),0);
      assert.deepEqual(await page.evaluate(()=>window.calls),[]);
    });
  }
  test("Publish is the primary action for a composed study " + engine.name(), async t => {
    const p = await load(t, base, 1440);
    await p.evaluate(() => { window.composed = true; window.show("pause"); });
    const publish = p.getByRole("button", { name: "Publicar esta revisión", exact: true });
    await publish.waitFor({timeout:5000});
    assert.deepEqual(await p.locator("main .ui-button--primary").allTextContents(), ["Publicar esta revisión"]);
  });
  for (const width of [390, 1440])
    test("photo candidate, team only " + engine.name() + " " + width, async (t) => {
      const p = await load(t, base, width);
      await p.evaluate(() => {
        window.photos = [{ scene: "portada", key: "candidate", reason: "review_rejected", defects: ["logo"] }];
        window.show("client");
      });
      await p.waitForTimeout(100);
      const view = p.getByRole("button", { name: /Ver candidata/ });
      const approve = p.getByRole("button", { name: "Aprobar esta foto" });
      assert.equal(await view.count(), 0);
      await p.evaluate(() => window.show("pause"));
      const click = width === 390 ? "tap" : "click";
      await view[click]({ timeout: 3000 });
      await p.getByRole("img", { name: "Foto candidata para portada" }).waitFor({ timeout: 3000 });
      await p.evaluate(() => { window.dark = true; });
      await approve[click]({ timeout: 3000 });
      await p.getByText(/Muévela al lado blanco.*sujeto del otro lado/).waitFor({ timeout: 3000 });
      await p.evaluate(() => { window.dark = false; });
      await approve[click]({ timeout: 3000 });
      await view.waitFor({ state: "detached", timeout: 3000 });
      assert.deepEqual(await p.evaluate(() => window.calls), [
        ["view", "candidate", "stamp", "synthetic"],
        ["approve", "candidate", "stamp", "synthetic"],
        ["approve", "candidate", "stamp", "synthetic"],
      ]);
    });
  test("legacy links resolve once and keep the fragment when the shell rerenders · " + engine.name(), async (t) => {
    const p = await load(t, base + "/historias/2");
    const calls = await p.evaluate(() => {
      window.show("legacy");
      window.show("legacy");
      return window.calls;
    });
    assert.deepEqual(calls, ["x".repeat(43)]);
    const destination = base + "/historias/synthetic/2";
    const documents = [];
    p.on("request", (request) => {
      if (request.isNavigationRequest()) documents.push(request.url());
    });
    const url = new URL(destination, p.url());
    const hash = new URL(p.url()).hash;
    await p.evaluate((path) => window.resolveLink(path), destination);
    await p.waitForURL(url.href + hash, { timeout: 3000 });
    assert.deepEqual(documents, [url.href]);
    assert.equal(new URL(p.url()).hash, hash);
  });
  test("P5.1 " + engine.name() + " projection failure keeps a way back to the shared page", async (t) => {
    const p = await load(t, base + "/historias/synthetic/1");
    await p.evaluate(() => window.show("error"));
    await p.getByText("No se pudo abrir el estudio.", { exact: true }).waitFor({ timeout: 3000 });
    const link = p.getByRole("link", { name: "Ver el estudio completo" });
    assert.equal(await link.count(), 1);
    const url = new URL(await link.getAttribute("href"), p.url());
    assert.equal(url.pathname, base);
    assert.equal(url.searchParams.get("view"), "page");
    assert.equal(url.hash, new URL(p.url()).hash);
  });
  test("chat changes stay in team editing · " + engine.name(), async (t) => {
    const p = await load(t);
    await p.evaluate(() => {
      window.corrected = true;
      window.show("pause");
    });
    await p.getByText("Cambios pedidos por Persona sintética · Revisión 7 · Historias").waitFor({ timeout: 5000 });
    assert.equal(await p.getByText(/Persona sintética/).count(), 20);
    const more = p.getByRole("button", {name:"Ver más",exact:true});
    await more.tap({timeout:3000});
    await p.getByText("Cambios pedidos por Otra persona · Revisión 1 · Exploración").waitFor({timeout:3000});
    assert.deepEqual(await p.evaluate(() => window.calls), [["synthetic",2]]);
    assert.equal(await p.getByText(/Persona sintética/).count(), 20);
    assert.equal(await more.count(),0);
    await p.evaluate(() => window.show("client"));
    assert.equal(await p.getByText(/Persona sintética|Otra persona/).count(), 0);
    assert.equal(await more.count(),0);
  });
  test("P5.2 " + engine.name() + " a stranded unit offers only a restart", async (t) => {
    const p = await load(t);
    await p.evaluate(() => window.show("pause"));
    await p.getByRole("button").first().waitFor({ timeout: 3000 });
    const button = p.getByRole("button", { name: "Reiniciar esta etapa" });
    assert.equal(await button.count(), 1);
    assert.equal(await p.getByRole("button", { name: "Continuar" }).count(), 0);
    await button.tap();
    assert.deepEqual(await p.evaluate(() => window.calls), ["restart"]);
  });
  test("813.1 " + engine.name() + " waits for server recovery without requesting a click", async (t) => {
    const p = await load(t);
    await p.evaluate(() => {
      window.waiting = true;
      window.show("pause");
    });
    await p.getByText(/cierre del turno/).waitFor({ timeout: 3000 });
    assert.equal(await p.getByRole("button", { name: "Reiniciar esta etapa" }).count(), 0);
    assert.equal(await p.getByRole("button", { name: "Continuar", exact: true }).count(), 0);
    assert.deepEqual(await p.evaluate(() => window.calls), []);
  });
  for (const width of [390, 1440]) {
    test(engine.name() + " " + width + " refreshes the available action after a stale Continue", async (t) => {
      const p = await load(t, base, width);
      await p.evaluate(() => {
        window.reason = "limitReached";
        window.notice = "continuar_sin_efecto_revision_cambio";
        window.afterContinue = "turno_agotado";
        window.show("pause");
      });
      await p.getByText(/Se alcanzó el límite de esta etapa/).waitFor({ timeout: 3000 });
      const button = p.getByRole("button", { name: "Continuar", exact: true });
      if (width === 390) await button.tap();
      else await button.click();
      await p.getByText(/La versión cambió/).waitFor({ timeout: 3000 });
      assert.equal(await p.getByRole("button", { name: "Reiniciar esta etapa" }).count(), 1);
      assert.equal(await button.count(), 0);
      assert.deepEqual(await p.evaluate(() => window.calls), ["continue"]);
    });
  }
  for (const reason of ["turno_agotado", "turno_sin_reserva"]) {
    test(engine.name() + " shows only explicit restart · " + reason, async (t) => {
      const p = await load(t);
      await p.evaluate((reason) => {
        window.polls = 0;
        window.expire = reason === "turno_agotado";
        window.reason = window.expire ? "turno_pendiente" : reason;
        window.show("pause");
      }, reason);
      const restart = p.getByRole("button", { name: "Reiniciar esta etapa" });
      await restart.waitFor({ timeout: 2500 });
      assert.equal(await p.getByText(reason === "turno_agotado" ? /15 minutos/ : /sin reserva/i).count(), 1);
      assert.equal(await p.getByRole("button", { name: "Continuar" }).count(), 0);
      assert.deepEqual(await p.evaluate(() => window.calls), []);
      await restart.tap();
      assert.deepEqual(await p.evaluate(() => window.calls), ["restart"]);
    });
  }
  test("813.5 " + engine.name() + " reads only once per target revision", async (t) => {
    const p = await load(t, base + "/historias/synthetic/1");
    const calls = await p.evaluate(() => {
      window.show("reading");
      window.show("reading");
      window.show("reading", 2);
      return window.calls;
    });
    assert.deepEqual(calls, ["open", "open"]);
    const href = await p.getByRole("link", { name: "Ver el estudio completo" }).getAttribute("href", { timeout: 3000 });
    assert.equal(new URL(href, p.url()).searchParams.get("revision"), "2");
  });
  test("P5.3 " + engine.name() + " one automatic navigation per draft revision", async (t) => {
    const p = await load(t);
    const calls = await p.evaluate(() => {
      window.show("draft", 0);
      window.show("draft", 0);
      window.show("draft");
      window.show("draft", 2);
      return window.calls;
    });
    assert.deepEqual(
      calls,
      [0, 1, 2].map((n) => base + "/historias/synthetic/1?revision=" + n),
    );
  });
}
