import { delay, withRenderRetry } from "./provider";
import { resolve } from "node:path";
import type { ResolvedPage, ResolvedStories } from "../study-spec/resolved";
import type { Finding } from "../study-spec/gates";

// React's static renderer needs the Node condition, never the RSC bundle.
// These fixed entry points also resolve fonts and CSS relative to their sources.
const root = resolve(process.cwd(), "package.json");
const runtime = process.getBuiltinModule("node:module").createRequire(root);
function load<T>(file: string): T {
  const loader = runtime("tsx/cjs/api") as typeof import("tsx/cjs/api");
  // Use a single Node module cache for page and story components. Separate
  // tsx namespaces can split next-intl's provider from the hooks it serves.
  const unregister = loader.register();
  try { return runtime("./src/lib/" + file) as T; }
  finally { unregister(); }
}
export function posters(page: ResolvedPage, stories: ResolvedStories) {
  const { chartPoster } = load<typeof import("../study-page/poster")>("study-page/poster.ts");
  for (const story of stories.stories)
    for (const scene of story.scenes)
      if (scene.type === "chart") {
        scene.poster = chartPoster(scene.spec, {
          surface: "story",
          width: 1080,
          height: 853,
          locale: page.language,
          theme: page.theme,
        });
      }
  return stories;
}
export const exporters = () => load<typeof import("../study-page/export")>("study-page/export.ts");
export type Paint = { data: { ids: string[]; findings: Finding[] }; images: string[] };
export async function boundedPng(input: Buffer) {
  try {
    if (input.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a") return;
    const { default: sharp } = await import("sharp");
    for (const width of [1279, 960, 640]) {
      const png = await sharp(input, { limitInputPixels: 40000000 })
        .resize({ width, height: 3200, fit: "inside", withoutEnlargement: true })
        .png()
        .toBuffer();
      if (png.length < 5000000 && png.readUInt32BE(16) < 1280) return png;
    }
  } catch {
    return;
  }
}
async function imagesFor(buffers: Buffer[]) {
  const out: string[] = [];
  for (const input of buffers) {
    const image = await boundedPng(input);
    if (!image) throw Error("imagen_invalida");
    out.push(image.toString("base64"));
  }
  return out;
}
export function pageMarkup(page:ResolvedPage,slides:string[],mode:"print"|"read") {
  const { renderStudyDocument } = load<typeof import("../study-page/document")>("study-page/document.ts");
  return renderStudyDocument(page, { mode, slides });
}
export async function renderPage(
  page: ResolvedPage,
  slides: string[],
  mode: "print" | "read" = "print",
): Promise<Paint> {
  if (!slides.length || slides.length > 4 || new Set(slides).size !== slides.length)
    throw Error("laminas_invalidas");
  const { renderSlides } = load<typeof import("../study-page/chromium")>("study-page/chromium.ts");
  const frames = await renderSlides(pageMarkup(page, slides, mode), {
    slides,
    viewport: mode === "print" ? undefined : { width: 390, height: 844 },
  });
  return {
    data: { ids: frames.map((f) => f.id), findings: frames.flatMap((f) => f.findings) },
    images: await imagesFor(frames.map((f) => f.png)),
  };
}
export async function renderStories(page: ResolvedPage, stories: ResolvedStories, ids: string[]): Promise<Paint> {
  if (!ids.length || ids.length > 2) throw Error("historias_invalidas");
  const { renderStoryScenes } = load<typeof import("../study-stories/render")>("study-stories/render.ts");
  const frames = await renderStoryScenes(posters(page, stories), { page, stories: ids, language: page.language });
  const data = { ids: frames.map((f) => f.scene), findings: frames.flatMap((f) => f.findings) };
  if (frames.length <= 4) return { data, images: await imagesFor(frames.map((f) => f.image)) };
  // Preserve every scene in reading order in at most four contact sheets.
  const { withStudyPage } = load<typeof import("../study-page/chromium")>("study-page/chromium.ts");
  const { studyHead } = load<typeof import("../study-page/policy")>("study-page/policy.ts");
  const n = Math.ceil(frames.length / 4),
    width = Math.min(540, Math.floor(1280 / n));
  const html =
    studyHead(page.language) +
    `<style>body{margin:0}img{width:${width}px;display:block}section{display:flex}</style></head><body>` +
    Array.from(
      { length: Math.ceil(frames.length / n) },
      (_, i) =>
        "<section>" +
        frames
          .slice(i * n, i * n + n)
          .map((f) => `<img src="data:image/png;base64,${f.image.toString("base64")}">`)
          .join("") +
        "</section>",
    ).join("") +
    "</body></html>";
  const images = await withStudyPage(
    html,
    async (p) => {
      const out = [];
      for (const strip of await p.locator("section").all()) out.push(await strip.screenshot());
      return out;
    },
    { width: n * width, height: 960 },
  );
  return { data, images: await imagesFor(images) };
}
// Publication measures the sealed document. Only a tool explicitly requesting
// pictures needs screenshots, contact sheets or a working image encoder.
const measure = {
  async slides(page: ResolvedPage, ids: string[]) {
    const { renderSlides } = load<typeof import("../study-page/chromium")>("study-page/chromium.ts");
    const frames = await renderSlides(pageMarkup(page, ids, "print"), {
      slides: ids,
      capture: false,
    });
    return frames.flatMap((f) => f.findings);
  },
  async scenes(page: ResolvedPage, stories: ResolvedStories, ids: string[]) {
    const { renderStoryScenes } = load<typeof import("../study-stories/render")>("study-stories/render.ts");
    const frames = await renderStoryScenes(posters(page, stories), {
      page, stories: ids,
      language: page.language,
      capture: false,
    });
    return frames.flatMap((f) => f.findings);
  },
};
export async function visualChecks(
  page: ResolvedPage,
  stories?: ResolvedStories,
  selected?: string[],
  check = measure,
  sleep = delay,
) {
  const out: Finding[] = [];
  const ids = selected ?? page.slides.map((slide) => slide.id);
  for (let n = 0; n < ids.length; n += 4) out.push(...(await withRenderRetry("slides",()=>check.slides(page, ids.slice(n, n + 4)),sleep)));
  if (stories)
    for (let n = 0; n < stories.stories.length; n += 2)
      out.push(
        ...(await withRenderRetry("stories",()=>check.scenes(
          page,
          stories,
          stories.stories.slice(n, n + 2).map((s) => s.id),
        ),sleep)),
      );
  return out;
}
