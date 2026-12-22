import { createRequire } from "node:module";
import { resolve, join } from "node:path";
import { mkdir, readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { chromium, webkit } from "playwright";

const studio = resolve("apps/studio"),
  require = createRequire(join(studio, "package.json"));
const out = process.env.RUNNER_TEMP ? resolve(process.env.RUNNER_TEMP, "studio-ui") : resolve(".data", "study-style");
await mkdir(out, { recursive: true });
// Use the exact Node entry point and print renderer used by settings, with no provider.
process.chdir(studio);
const { require: load } = require("tsx/cjs/api");
const { previewSlides } = load("./src/lib/study-style/preview.ts", join(studio, "package.json"));
const { syntheticResolvedPage } = load("./src/lib/study-spec/fixtures.ts", join(studio, "package.json"));
const sample = {
  ...syntheticResolvedPage.theme,
  logo: "ninguno",
  firma: "Agencia Sintética",
  palette: {
    ...syntheticResolvedPage.theme.palette,
    ink: "#172236",
    background: "#fafbfe",
    muted: "#525c71",
    up: "#386182",
    down: "#843f64",
  },
};
const previews = {};
for (const language of ["es-MX", "en-US"]) previews[language] = await previewSlides(sample, language);
const css = (
  await Promise.all(
    ["app/globals", "app/signal-v2/signal-v2", "app/workspace-shell", "components/ui/tokens", "components/ui/ui"].map(
      async (n) => {
        const from = join(studio, "src", n + ".css"),
          source = await readFile(from, "utf8");
        return n.endsWith("tokens")
          ? (await require("postcss")([require("@tailwindcss/postcss")({ base: studio })]).process(source, { from }))
              .css
          : source;
      },
    ),
  )
).join("\n");
const bundle = await build({
  bundle: true,
  write: false,
  jsx: "automatic",
  tsconfig: join(studio, "tsconfig.json"),
  define: { "process.env.NODE_ENV": '"production"', "process.env": "{}" },
  plugins: [
    {
      name: "next-image-cjs",
      setup(builder) {
        builder.onResolve({ filter: /^next\/image$/ }, () => ({ path: "image", namespace: "next" }));
        builder.onLoad({ filter: /.*/, namespace: "next" }, () => ({
          resolveDir: studio,
          contents: 'export {Image as default} from "next/dist/client/image-component"',
        }));
      },
    },
  ],
  stdin: {
    resolveDir: studio,
    loader: "tsx",
    contents: `
   import {createRoot} from "react-dom/client";
   import {NextIntlClientProvider} from "next-intl";
   import {StyleSettings} from "./src/lib/study-style/StyleSettings";
   import en from "./messages/en-US.json";
   import es from "./messages/es-MX.json";
   const locale=document.documentElement.lang;
   const messages=locale==="en-US"?en:es;
   const words=messages.StudyStyle;
   const local=(layer)=>({layer,tokens:{firma:"Agencia Sintética",logo:"ninguno"},rules:[],locks:["logo","firma"],revision:2});
   const theme={logo:"ninguno",firma:"Agencia Sintética",backgrounds:true,image:{style:locale==="en-US"?"Documentary":"Documental",count:1},palette:{
     ink:"#172236",background:"#fafbfe",muted:"#525c71",up:"#386182",down:"#843f64"}};
   const row=layer=>({layer,local:local(layer),effective:{theme,settings:{},locks:["logo","firma"],rules:[{
     layer,id:"close",text:locale==="es-MX"?"Cierra con una recomendación.":"End with a recommendation.",check:{kind:"gate"}}]},hits:{},
     history:[1,2].reverse().map(revision=>({revision,reason:words.manual,date:"2026-12-01"}))});
   const rule={layer:"marca",id:"max",text:"At most 12 slides",example:"Slide 12",check:{kind:"limit",gate:"max_laminas",params:{max:12}}};
   const review=window.brand?[]:["first","second"].map((id,i)=>({id,brand:"Marca Sintética",study:"Agencia Sintética",count:2,rule:i?{...rule,text:"At most 18 slides"}:rule}));
   const quarter=window.brand?null:{inactive:[{rule,name:"Marca Sintética"}],conflicts:[{parent:{rule:{...rule,layer:"organizacion"},name:"Agencia Sintética"},child:{rule:{...rule,text:"At least 15 slides"},name:"Marca Sintética"}}]};
   const initial={review,quarter,admin:!window.brand,active:(window.brand?["organizacion","marca"]:["noisia"]).map(row),logos:[],marks:[],pending:[],pauses:[]};
   const action=async input=>{
     if(input.action==="suggest"&&input.request==="Agencia Sintética")return {proposal:{slides:[],capa:input.layer,cambios:{tokens:{firma:"Agencia Sintética"}},explicacion:words.firma,ejemplos:[],preview:initial.active[0].effective}};
     if(input.action==="suggest")return {error:"cap",pauses:[{id:"synthetic",layer:input.layer,name:null}]};
     if(input.action==="continue"&&input.id==="synthetic")return {pauses:[],proposal:{slides:window.slides,capa:window.brand?"marca":"noisia",cambios:{tokens:{palette:{muted:"#525c71"}}},explicacion:words.palette,ejemplos:[],
       preview:{...initial.active[0].effective,theme:{...theme}}}};
     if(input.action==="review"){
       if((input.id==="first"&&input.approve?.check.params.max!==10)||(input.id==="second"&&input.approve!==null)) throw Error("invalid decision");
       initial.review=initial.review.filter(item=>item.id!==input.id);
       return {screen:{...initial},alreadyApproved:input.id==="first"};
     }
     if(input.action==="apply"){window.applied=input.change;return {screen:initial};}
     throw Error("unexpected action");
   };
   createRoot(document.getElementById("root")).render(<NextIntlClientProvider locale={locale} messages={messages} timeZone="UTC">
     <main className="ui-frame-main"><StyleSettings initial={initial} action={action} locale={locale} words={words}/></main>
   </NextIntlClientProvider>);
 `,
  },
});
for (const engine of [chromium, webkit]) {
  const browser = await engine.launch();
  try {
    for (const width of [390, 1440])
      for (const brand of [true, false]) {
        const page = await browser.newPage({
          viewport: { width, height: width === 390 ? 844 : 1000 },
          hasTouch: width === 390,
          offline: true,
          reducedMotion: "reduce",
        });
        const errors = [];
        page.on("pageerror", (e) => errors.push(e.message));
        page.on("console", (m) => {
          if (m.type() === "error") console.error(m.text().slice(0, 400));
        });
        await page.route("**/*", (route) => route.abort());
        const locale = brand ? "es-MX" : "en-US";
        await page.setContent(
          '<html lang="' +
            locale +
            '"><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div></body></html>',
        );
        await page.addStyleTag({ content: css });
        await page.evaluate(
          ({ brand, slides }) => {
            window.brand = brand;
            window.slides = slides;
          },
          { brand, slides: previews[locale] },
        );
        await page.addScriptTag({ content: bundle.outputFiles[0].text });
        const words = require("./messages/" + locale + ".json").StudyStyle;
        await page
          .getByRole("heading", { name: words.title, exact: true })
          .waitFor({ timeout: 5000 })
          .catch((e) => {
            throw errors[0] ?? e;
          });
        const click = async (loc) => (width === 390 ? loc.tap() : loc.click());
        if (brand) {
          await page.getByText(words.study_forbidden).waitFor();
          assert.equal(await page.getByLabel(words.ask).count(), 0);
          await click(page.getByRole("tab", { name: words.marca, exact: true }));
        }
        const check = async () => {
          await page.evaluate(() =>
            Promise.all(
              document
                .getAnimations()
                .filter((a) => a.effect?.getTiming().iterations !== Infinity)
                .map((a) => a.finished.catch(() => {})),
            ),
          );
          assert.ok(
            await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
            "horizontal overflow at " + width,
          );
        };
        await check();
        const name = ["style", engine.name(), brand ? "brand" : "global", width].join("-");
        await page.screenshot({ path: join(out, name + ".png"), fullPage: true });
        await page.getByLabel(words.ask).fill("Marca Sintética");
        await click(page.getByRole("button", { name: words.suggest }));
        await check();
        await click(page.getByRole("button", { name: words.continue, exact: true }));
        await page.getByRole("img", { name: words.slide + " 3", exact: true }).waitFor();
        assert.equal(
          await page.locator("image").evaluateAll(async (images) => {
            const sizes = await Promise.all(
              images.map(async (node) => {
                const img = new Image();
                img.src = node.getAttribute("href");
                await img.decode();
                // renderPage limits the 1280 × 720 frame to a width below 1280 px.
                return (
                  img.naturalWidth === 1279 && img.naturalHeight === 719 && node.getBoundingClientRect().width > 200
                );
              }),
            );
            return sizes.filter(Boolean).length;
          }),
          3,
        );
        await check();
        await page.screenshot({ path: join(out, name + "-slides.png"), fullPage: true });
        await click(page.getByRole("button", { name: words.apply }));
        await page.getByText(words.saved).waitFor();
        await page.getByLabel(words.ask).fill("Agencia Sintética");
        await click(page.getByRole("button", { name: words.suggest }));
        await page.getByText(words.previewUnavailable).waitFor({ timeout: 5000 });
        await check();
        await page.screenshot({ path: join(out, name + "-fallback.png"), fullPage: true });
        await click(page.getByRole("button", { name: words.apply }));
        await page.getByText(words.saved).waitFor();
        await click(page.locator("summary").first());
        await check();
        assert.equal(await page.locator("#style-proporciones").count(),brand?0:1);
        if(!brand){
          const list=page.locator("#style-proporciones");
          assert.match(await list.inputValue(),/la mayoría/);
          await list.fill("one phrase\nsecond phrase");
          await page.locator("#style-metadiscurso").fill("meta phrase");
          await click(page.getByRole("button",{name:words.save,exact:true}));
          await page.waitForFunction(()=>window.applied?.rules?.length===2,null,{timeout:3000});
          assert.deepEqual(await page.evaluate(()=>window.applied.rules.map(r=>r.check.params.words)),[["one phrase","second phrase"],["meta phrase"]]);
        }
        await click(page.getByRole("button", { name: words.revert }));
        if (!brand) {
          await page.getByText(words.conflicts, { exact: true }).waitFor();
          await click(page.locator("summary").filter({ hasText: "At most 12 slides" }));
          await page.getByLabel(words.phrase, { exact: true }).first().fill("At most 10 slides");
          await page.getByLabel(words.example, { exact: true }).first().fill("End the study on slide 10.");
          await page.getByLabel(words.quantity, { exact: true }).first().fill("10");
          await check();
          await page.screenshot({ path: join(out, name + "-review.png"), fullPage: true });
          await click(page.getByRole("button", { name: words.approveRule }));
          await page
            .locator("summary")
            .filter({ hasText: "At most 12 slides" })
            .waitFor({ state: "detached", timeout: 5000 });
          await page.getByText(words.alreadyApproved).waitFor({ timeout: 5000 });
          await page.screenshot({ path: join(out, name + "-evidence.png"), fullPage: true });
          await click(page.locator("summary").filter({ hasText: "At most 18 slides" }));
          await click(page.getByRole("button", { name: words.discardRule }));
          await page.getByText(words.discarded).waitFor({ timeout: 5000 });
        } else assert.equal(await page.getByText(words.proposals).count(), 0);
        assert.deepEqual(errors, []);
        console.log("ok", name);
        await page.close();
      }
  } finally {
    await browser.close();
  }
}
