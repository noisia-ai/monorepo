import { approvedLogo } from "@noisia/db/study-book/style-assets";
import { styleTransaction, type Store, type StyleScope } from "@noisia/db/study-book/style-layers";
import { syntheticResolvedPage } from "../study-spec/fixtures";
import type { ResolvedTheme } from "../study-spec/theme";
import { renderPage } from "../study-agent/render";
import { sealedAsset } from "./media";

export async function sealedTheme(pool: Store, scope: StyleScope, theme: ResolvedTheme) {
  const result = { ...theme };
  for (const key of ["logo", "co_brand"] as const) {
    const id = theme[key];
    if (!id?.startsWith("a_")) continue;
    const svg = await styleTransaction(pool, scope, (db) => approvedLogo(db, scope, id));
    result[key] = await sealedAsset(svg);
  }
  return result;
}

const selection = ["s01", "s03", "s12"];
export function samplePage(theme: ResolvedTheme, locale: string) {
  const page = structuredClone(syntheticResolvedPage);
  page.theme = theme;
  page.slides = page.slides.filter((s) => selection.includes(s.id));
  if (locale === "en-US") {
    page.language = locale;
    const [cover, detail, end] = page.slides;
    cover!.title = "An easy choice opens the door";
    const chart = detail!.blocks[0]!.chart!;
    detail!.title = chart.title = "Ease of use leads the conversation";
    detail!.footnote = chart.table.base = "Mentions by topic · Marca Sintética · Mexico · January 1 – March 31, 2026";
    chart.table.columns.forEach((column, i) => {
      column.label = ["Topic", "Mentions", "Positive", "Negative", "Balance"][i]!;
    });
    chart.table.rows.forEach((row, i) => {
      row.motivo = {
        k: "m0" + (i + 1),
        l: ["Ease of use", "Price", "Time", "Service", "Design", "Delivery", "Variety"][i]!,
      };
    });
    end!.title = "Make delivery predictable";
    end!.blocks[0]!.text.answer = "Keep the choice simple and share the delivery date.";
  }
  return page;
}
export async function previewSlides(theme: ResolvedTheme, locale: string) {
  const frames = await renderPage(samplePage(theme, locale), selection);
  return frames.images.map((png) => "data:image/png;base64," + png);
}
