import { createHash } from "node:crypto";
import { approvedLogo, logoPng, previewAvailable } from "@noisia/db/study-book/style-assets";
import { styleTransaction, type Store, type StyleScope } from "@noisia/db/study-book/style-layers";
import { syntheticResolvedPage } from "../study-spec/fixtures";
import type { ResolvedTheme } from "../study-spec/theme";
import { renderPage } from "../study-agent/render";
import { validArtworkPng } from "../study-page/embed";
import { sealedAsset } from "./media";

async function sealedPng(source: string) {
  const result = await sealedAsset(source);
  const prefix = "data:image/png;base64,";
  if (!result?.startsWith(prefix)) throw Error("invalid_png");
  return Buffer.from(result.slice(prefix.length), "base64");
}

export async function sealedTheme(pool: Store, scope: StyleScope, theme: ResolvedTheme) {
  if (!theme.logo.startsWith("a_") && !theme.co_brand) return { theme, logoUnavailable: false };
  return styleTransaction(pool, scope, (db) => resolveMarks(db, scope, theme));
}

async function resolveMarks(db: Parameters<typeof logoPng>[0], scope: StyleScope, theme: ResolvedTheme) {
  const result = { ...theme };
  let logoUnavailable = false;
  // Both marks may be locked until commit. Always acquire them in asset order.
  const keys: Array<"logo" | "co_brand"> = ["logo", "co_brand"];
  for (const key of keys.sort((a, b) => (theme[a] ?? "").localeCompare(theme[b] ?? ""))) {
    const id = theme[key];
    if (!id?.startsWith("a_")) continue;
    try {
      const file = await logoPng(db, scope, id, sealedPng);
      if (!validArtworkPng(file)) throw Error("invalid_png");
      result[key] = "data:image/png;base64," + file.toString("base64");
    } catch (error) {
      if (error instanceof Error && error.message === "study_forbidden") throw error;
      if (key === "logo") result.logo = "ninguno";
      else result.co_brand = null;
      logoUnavailable = true;
    }
  }
  return { theme: result, logoUnavailable };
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

// Keep only a small, short-lived set of synthetic slide images in memory.
// No customer study, instruction, billing data or failed render goes in this cache.
const ready = new Map<string, { slides: string[]; expires: number }>();
const pending = new Map<string, Map<string, Promise<string[]>>>();
export async function previewProposal(pool: Store, scope: StyleScope, theme: ResolvedTheme, locale: string) {
  const brand = JSON.stringify([scope.organizationId, scope.brandId]);
  const key = createHash("sha256")
    .update(JSON.stringify([brand, locale, theme]))
    .digest("hex");
  const queue = pending.get(brand) ?? new Map<string, Promise<string[]>>();
  const same = queue.get(key);
  if (same) return same;
  if (queue.size >= 2) return [];
  const previous = [...queue.values()].at(-1);
  const job = async () => {
    try {
      await previous?.catch(() => {});
      return await styleTransaction(pool, scope, async (db) => {
        if (!(await previewAvailable(db, scope))) return [];
        const cached = ready.get(key);
        if (cached && cached.expires > Date.now()) {
          for (const id of [theme.logo, theme.co_brand]) if (id?.startsWith("a_")) await approvedLogo(db, scope, id);
          return cached.slides;
        }
        const sealed = await resolveMarks(db, scope, theme);
        if (sealed.logoUnavailable) return [];
        const slides = await previewSlides(sealed.theme, locale);
        if (slides.length && slides.reduce((size, slide) => size + slide.length, 0) <= 1_000_000) {
          if (ready.size >= 16) ready.delete(ready.keys().next().value!);
          ready.set(key, { slides, expires: Date.now() + 300_000 });
        }
        return slides;
      });
    } catch (error) {
      if (error instanceof Error && error.message === "study_forbidden") throw error;
      return [];
    } finally {
      queue.delete(key);
      if (queue.size === 0) pending.delete(brand);
    }
  };
  const rendering = job();
  queue.set(key, rendering);
  pending.set(brand, queue);
  return rendering;
}
