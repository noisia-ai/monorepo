import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { chromium } from "playwright";
import en from "../../../messages/en-US.json";
import es from "../../../messages/es-MX.json";
import { UiStoryChart, posterSource } from "../../components/ui/UiStoryChart";
import { UiStoryScenes } from "../../components/ui/UiStoryScenes";
import { chartPoster } from "../study-page/poster";
import type { Locale } from "../study-spec/format";
import type { Finding } from "../study-spec/gates";
import type { ResolvedScene, ResolvedStories } from "../study-spec/resolved";
import { sceneMedia, sealedStoryMedia, type StoryMedia } from "./media";
import type { ResolvedPage } from "../study-spec/resolved";
import { measureScene } from "./measure";

type Options = { page?: ResolvedPage; capture?: boolean; stories?: string[]; language?: Locale; width?: 540 | 1080 };
type Rendered = { scene: string; image: Buffer; findings: Finding[] };

function sheet() {
  const css = readFileSync(new URL("../../components/ui/tokens.css", import.meta.url), "utf8");
  const fonts = ["Regular", "Bold"].map((face, i) => {
    const bytes = readFileSync(new URL("../../../public/fonts/ProductSans-" + face + ".ttf", import.meta.url));
    return '@font-face{font-family:"Product Sans";font-weight:' + (i ? 700 : 400) + ';src:url(data:font/ttf;base64,' + bytes.toString("base64") + ')}';
  });
  return css.slice(css.indexOf(":root")) + fonts.join("") +
    "*{box-sizing:border-box}body{margin:0;font-family:var(--ui-font-family)}";
}

const resources = new Map<string,string>();
const art = (name:"v-soft.jpg"|"v-bottom.jpg"|"logo_norm.svg") => {
  const cached=resources.get(name);
  if (cached) return cached;
  const bytes=readFileSync(new URL("../../../public/study-art/"+name,import.meta.url));
  const src="data:image/"+(name.endsWith(".svg")?"svg+xml":"jpeg")+";base64,"+bytes.toString("base64");
  resources.set(name,src);
  return src;
};
export function storyDocument(scene: ResolvedScene, language: Locale, css = sheet(), media?:StoryMedia) {
  if (language !== "en-US" && language !== "es-MX") throw Error("invalid_story_language");
  if (scene.type === "chart") {
    const poster = scene.poster ?? chartPoster(scene.spec, { surface: "story", width: 912, height: 853, locale: language });
    if (!posterSource(poster)) throw Error("missing_story_poster");
    scene = { ...scene, poster };
  }
  const { StudyStories, UiSystem } = language === "es-MX" ? es : en;
  const provider = { locale: language, timeZone: "UTC", messages: { StudyStories, UiSystem: { panel: UiSystem.panel } },
    children: scene.type === "chart" ? createElement(UiStoryChart, { scene, active: false, art }) : createElement(UiStoryScenes, { scene, active: false, art, media: media && sealedStoryMedia(media) }) };
  const markup = renderToStaticMarkup(createElement(NextIntlClientProvider, provider));
  return `<!doctype html><html lang="${language}"><head><meta charset="utf-8">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
    <style>${css}</style></head><body>${markup}</body></html>`;
}

// Bound Chromium memory across concurrent tool calls. Release only after close.
let available: Promise<void> = Promise.resolve();
export async function renderStoryScenes(resolved: ResolvedStories, { page:study, stories, language = "en-US", width = 1080, capture = true }: Options = {}) {
  if (language !== "en-US" && language !== "es-MX") throw Error("invalid_story_language");
  if (width !== 540 && width !== 1080) throw Error("invalid_story_size");
  const selected = resolved.stories.filter(s => !stories || stories.includes(s.id));
  if (!selected.length || (stories && (stories.length > 2 || selected.length !== stories.length)))
    throw Error("invalid_story_selection");
  let timer: ReturnType<typeof setTimeout>;
  let expired = false;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => { expired = true; reject(Error("story_render_timeout")); }, 60000);
  });
  const job = available.then(async () => {
    if (expired) throw Error("story_render_timeout");
    const browser = await chromium.launch({ headless: true, timeout: 15000, env: { LANG: "en_US.UTF-8" },
      args: ["--disable-background-networking", "--disable-dev-shm-usage"] }).catch(() => { throw Error("chromium_unavailable"); });
    try {
      if (expired) throw Error("story_render_timeout");
      return await Promise.race([paint(), deadline]);
    } catch {
      throw Error(expired ? "story_render_timeout" : "invalid_story_render");
    } finally { await browser.close(); }

    async function paint() {
      const page = await browser.newPage({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: width / 1080,
        serviceWorkers: "block", offline: true, javaScriptEnabled: false, reducedMotion: "reduce" });
      page.setDefaultTimeout(15000);
      await page.route("**/*", route => route.abort());
      const results: Rendered[] = [];
      const css = sheet();
      for (const item of selected) {
        for (const [i, scene] of item.scenes.entries()) {
          const key = item.id + "/" + (i + 1);
          await page.setContent(storyDocument(scene, language, css, study && sceneMedia(study,scene)), { waitUntil: "load", timeout: 15000 });
          await page.evaluate(async () => {
            await document.fonts.ready;
            await Promise.all(Array.from(document.images, image => image.decode()));
          });
          const issues = await page.evaluate(measureScene);
          const findings: Finding[] = issues.map(detalle => ({ id: "encimado_escena", grupo: "historias",
            severidad: "bloquea", lamina: scene.from_slide, bloque: key, detalle, arreglo: "Shorten the scene to fit the safe area." }));
          results.push({ scene: key, image: capture ? await page.screenshot({ type: "png" }) : Buffer.alloc(0), findings });
        }
      }
      return results;
    }
  });
  // A timed-out caller can leave while launch or close finishes. Keep the slot
  // occupied until cleanup, and never launch a job that expired in the queue.
  available = job.then(() => {}, () => {});
  try { return await Promise.race([job, deadline]); }
  finally { clearTimeout(timer!); }
}
