import { readFileSync } from "node:fs";
import React, { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { UiStudySlide } from "../../components/ui/UiStudySlide";
import { safePage } from "./snapshot";
import type { ResolvedPage } from "../study-spec/resolved";
import { assertClientSafe } from "../study-spec/privacy";
import { chartPoster } from "./poster";
import { safeAsset, type artwork } from "./blocks";
import es from "../../../messages/es-MX.json";
import en from "../../../messages/en-US.json";
import { assertSealedDocument, studyHead } from "./policy";

// Studio preserves JSX for Next. Node's TS loader uses the classic JSX runtime.
if (!("React" in globalThis)) Object.assign(globalThis, { React });
const resource = (file: string) => readFileSync(new URL(file, import.meta.url));
// Only these renderer-owned illustrations use SVG directly. Study inputs
// still pass the raster-only safeAsset boundary below.
const inlineArt: typeof artwork = name => {
  const mime = name.endsWith(".svg") ? "svg+xml" : name.endsWith(".jpg") ? "jpeg" : "png";
  return "data:image/"+mime+";base64,"+resource("../../../public/study-art/"+name).toString("base64");
};
const tokens = resource("../../components/ui/tokens.css").toString();
const styles = [
  ...["Regular", "Bold"].map((weight, i) =>
    `@font-face{font-family:"Product Sans";font-weight:${i ? 700 : 400};src:url(data:font/ttf;base64,${resource("../../../public/fonts/ProductSans-"+weight+".ttf").toString("base64")}) format("truetype")}`),
  tokens.slice(tokens.indexOf(":root {")),
  resource("../../components/ui/ui.css").toString(),
  `@page{size:1920px 1080px;margin:0}
   *{box-sizing:border-box;animation:none!important;transition:none!important}
   body{margin:0}deck-stage{display:block}
   [data-poster]>svg{display:block;width:100%;height:100%}
   .frame .ui-quote__source .ui-source-icon svg{width:.75em;height:.75em}
   .slide:last-child{break-after:auto!important}
   .study-accent{color:var(--ui-color-teal-text)}.study-muted{color:var(--ui-color-muted)}
   .study-lead{font-size:var(--ui-text-kpi)}.study-grid{display:grid;gap:var(--ui-space-4)}
   .study-note{background:var(--ui-color-teal-soft);padding:var(--ui-space-4)}`,
].join("\n");

type Options = { mode: "print" | "read"; slides?: readonly string[]; width?: number };
export function renderStudyDocument(input: ResolvedPage, { mode, slides, width = 390 }: Options): string {
  const page = safePage(input);
  if (!Number.isFinite(width) || width < 280 || width > 4096) throw Error("invalid_viewport");
  const {language, theme} = page;
  const selection = new Set(slides ?? page.slides.map(s => s.id));
  const chosen = page.slides.filter(s => selection.has(s.id));
  if (!chosen.length || chosen.length !== selection.size || new Set(chosen.map(s=>s.id)).size !== chosen.length)
    throw Error("invalid_slide_selection");
  // The resolver must inline the bytes. Never download a URL supplied by a block.
  const assets = [theme.co_brand, ...(["noisia","ninguno"].includes(theme.logo) ? [] : [theme.logo]),
    ...chosen.flatMap(s => [s.background, s.image, ...s.blocks.flatMap(b => Object.values(b.assets))])];
  if (assets.some(src => src != null && !safeAsset(src,true))) throw Error("unsealed_study_asset");
  const elements = chosen.map(slide => createElement(UiStudySlide,{
    key:slide.id, slide, slides:page.slides, art:inlineArt, theme, index:page.slides.indexOf(slide), total:page.slides.length, mode, width, poster:chartPoster,
  }));
  const provider = {
    messages:language === "es-MX" ? es : en, locale:language, timeZone:"UTC",
    children:createElement("deck-stage", {className:"ui-scope", "data-study-mode":mode}, ...elements),
  };
  const content = renderToStaticMarkup(createElement(NextIntlClientProvider,provider));
  assertClientSafe(content);
  if (/<(?:script|iframe|form|object|embed|base)\b|\s(?:href|src)\s*=\s*["'](?!data:image\/)|\son\w+\s*=/iu.test(content))
    throw Error("unsealed_study_document");
  const html = `${studyHead(language)}<style>${styles}</style></head><body>${content}</body></html>`;
  assertSealedDocument(html);
  return html;
}
