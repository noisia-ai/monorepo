import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { chromium } from "playwright";
import en from "../../../messages/en-US.json";
import es from "../../../messages/es-MX.json";
import { UiStoryChart, posterSource } from "../../components/ui/UiStoryChart";
import { UiStoryScenes } from "../../components/ui/UiStoryScenes";
import type { Locale } from "../study-spec/format";
import type { Finding } from "../study-spec/gates";
import type { ResolvedScene, ResolvedStories } from "../study-spec/resolved";
import { measureScene } from "./measure";

type Options = { stories?: string[]; language?: Locale };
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

export function storyDocument(scene: ResolvedScene, language: Locale, css = sheet()) {
  if (scene.type === "chart" && !posterSource(scene.poster)) throw Error("missing_story_poster");
  const { StudyStories, UiSystem } = language === "es-MX" ? es : en;
  const provider = { locale: language, timeZone: "UTC", messages: { StudyStories, UiSystem: { panel: UiSystem.panel } },
    children: scene.type === "chart" ? createElement(UiStoryChart, { scene, active: false }) : createElement(UiStoryScenes, { scene, active: false }) };
  const markup = renderToStaticMarkup(createElement(NextIntlClientProvider, provider));
  return `<!doctype html><html lang="${language}"><head><meta charset="utf-8">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
    <style>${css}</style></head><body>${markup}</body></html>`;
}

export async function renderStoryScenes(resolved: ResolvedStories, { stories, language = "en-US" }: Options = {}) {
  const selected = resolved.stories.filter(s => !stories || stories.includes(s.id));
  if (!selected.length || (stories && (stories.length > 2 || selected.length !== stories.length)))
    throw Error("invalid_story_selection");
  const browser = await chromium.launch({ headless: true, env: { LANG: "en_US.UTF-8" },
    args: ["--disable-background-networking", "--disable-dev-shm-usage"] }).catch(() => { throw Error("chromium_unavailable"); });
  try {
    const page = await browser.newPage({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: 0.5,
      serviceWorkers: "block", offline: true, javaScriptEnabled: false, reducedMotion: "reduce" });
    await page.route("**/*", route => route.abort());
    const results: Rendered[] = [];
    const css = sheet();
    for (const item of selected) {
      for (const [i, scene] of item.scenes.entries()) {
        const key = item.id + "/" + (i + 1);
        await page.setContent(storyDocument(scene, language, css), { waitUntil: "load", timeout: 15000 });
        await page.evaluate(async () => { await document.fonts.ready; });
        const issues = await page.evaluate(measureScene);
        const findings: Finding[] = issues.map(detalle => ({ id: "encimado_escena", grupo: "historias",
          severidad: "bloquea", lamina: scene.from_slide, bloque: key, detalle, arreglo: "Shorten the scene to fit the safe area." }));
        results.push({ scene: key, image: await page.screenshot({ type: "png" }), findings });
      }
    }
    return results;
  } catch {
    throw Error("invalid_story_render");
  } finally { await browser.close(); }
}
