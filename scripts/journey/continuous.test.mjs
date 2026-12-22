import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { resolve, join } from "node:path";
import { build } from "esbuild";
import { chromium, webkit } from "playwright";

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
    import {NextIntlClientProvider} from "next-intl";
    import messages from "./messages/es-MX.json";
    import {ContinuousIngestion} from "./src/components/brands/ContinuousIngestion";
    import {ConnectorStatus} from "./src/components/admin/ConnectorStatus";
    window.resumes=[];
    // about:blank has no secure-context UUID API.
    Object.defineProperty(crypto,"randomUUID",{value:()=>"12345678-abcd-4abc-9def-123456789012"});
    window.fetch=async(_,init)=>{
      if(init.method==="POST"){window.resumes.push(JSON.parse(init.body));return Response.json({ok:true});}
      return Response.json({slots:window.resumes.length?[]:[{id:"query",label:"Prueba",status:"paused_budget",
        quote:{quote:"stamp",mode:"incremental",resume:"paused"}}]});
    };
    const state={enabled:true,available:true,status:"failing",last:{at:"2026-12-21T10:00:00Z",status:"failed"},networks:[{network:"Instagram",count:12}]};
    window.changes=[];
    const save=async enabled=>{
      window.changes.push(enabled);
      return {...state,enabled,status:enabled?"daily":"off"};
    };
    createRoot(document.querySelector("main")).render(<NextIntlClientProvider locale="es-MX" timeZone="UTC" messages={messages}>
     <ContinuousIngestion initial={state} save={save}/>
     <ConnectorStatus workspace="test">{()=>null}</ConnectorStatus>
    </NextIntlClientProvider>);
  `,
  },
});
for (const engine of [chromium, webkit])
  test("daily ingestion settings · " + engine.name(), async (t) => {
    const browser = await engine.launch();
    t.after(() => browser.close());
    for (const width of [390, 1440]) {
      const page = await browser.newPage({ viewport: { width, height: 844 }, hasTouch: width === 390 });
      await page.route("**/*", (r) => r.abort());
      const css = ["tokens", "ui"]
        .map((name) => readFileSync(join(studio, "src/components/ui/" + name + ".css"), "utf8"))
        .join("\n");
      await page.setContent(
        '<meta name="viewport" content="width=device-width"><style>' + css + '</style><main class="ui-scope"></main>',
      );
      await page.addScriptTag({ content: bundle.outputFiles[0].text });
      const toggle = page.getByRole("switch", { name: "Traer menciones nuevas" });
      await toggle.waitFor({ timeout: 5000 });
      assert.equal(await toggle.isChecked(), true);
      const resume = page.getByRole("button", { name: "Continuar", exact: true });
      await resume.waitFor({ timeout: 5000 });
      assert.match(await page.locator("main").innerText(), /En pausa/);
      if (width === 390) await resume.tap();
      else await resume.click();
      await resume.waitFor({ state: "detached", timeout: 5000 });
      assert.deepEqual(await page.evaluate(() => window.resumes), [
        { query: "query", mode: "incremental", quote: "stamp", resume: "paused" },
      ]);
      const body = await page.locator("main").innerText();
      for (const re of [/Instagram/, /12/, /tres días/i, /Última corrida/]) assert.match(body, re);
      assert.doesNotMatch(body, /\$|USD|micro_usd/);
      assert.ok(await page.evaluate(() => document.body.scrollWidth <= innerWidth));
      for (const label of ["Desactivado", "Diaria"]) {
        const control = page.locator("label").filter({ has: toggle });
        if (width === 390) await control.tap();
        else await control.click();
        await page.getByText(label, { exact: true }).waitFor({ timeout: 4000 });
      }
      assert.deepEqual(await page.evaluate(() => window.changes), [false, true]);
      await page.close();
    }
  });
