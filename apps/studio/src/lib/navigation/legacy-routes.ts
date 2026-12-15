import { appBrandPath, type AppBrandSectionKey } from "@/lib/navigation/app-navigation";

type SearchParams = Record<string, string | string[] | undefined>;

/**
 * Where each old brand screen lives in the single app. The key is what comes
 * after `/studio/brands/[id]`. A screen that is not listed has no home in the
 * app yet and stays where it is.
 */
const STUDIO_BRAND_SECTIONS: Readonly<Record<string, AppBrandSectionKey>> = {
  "": "overview",
  "/data": "sources",
  "/data/governed-views": "sources-mentions",
  "/data/mentions": "sources-mentions",
  "/topics": "knowledge-setup",
  "/reports": "deliverables-manage",
  "/settings": "brand-settings",
  "/brand-os": "brand-context"
};

/** The same for what comes after `/signal/[workspace]`. */
const SIGNAL_WORKSPACE_SECTIONS: Readonly<Record<string, AppBrandSectionKey>> = {
  "": "knowledge",
  "/mentions": "knowledge-mentions",
  "/topics-narratives": "knowledge-topics",
  "/reports/triggers-barriers": "deliverables",
  "/manage/topics": "knowledge-setup",
  "/manage/data": "sources",
  "/manage/brand-os": "brand-context"
};

export function appSectionForLegacyStudioBrand(rest: string): AppBrandSectionKey | null {
  return lookup(STUDIO_BRAND_SECTIONS, rest);
}

export function appSectionForLegacySignalWorkspace(rest: string): AppBrandSectionKey | null {
  return lookup(SIGNAL_WORKSPACE_SECTIONS, rest);
}

/** The address in the app, keeping the query the visitor arrived with. */
export function appBrandPathWithSearch(slug: string, section: AppBrandSectionKey, searchParams: SearchParams = {}) {
  const query = new URLSearchParams();
  for (const [key, raw] of Object.entries(searchParams)) {
    for (const value of Array.isArray(raw) ? raw : [raw]) {
      if (value != null) query.append(key, value);
    }
  }
  const suffix = query.size > 0 ? `?${query.toString()}` : "";
  return `${appBrandPath(slug, section)}${suffix}`;
}

function lookup(table: Readonly<Record<string, AppBrandSectionKey>>, rest: string) {
  const normalized = rest === "/" ? "" : rest.replace(/\/$/u, "");
  return Object.hasOwn(table, normalized) ? table[normalized]! : null;
}
