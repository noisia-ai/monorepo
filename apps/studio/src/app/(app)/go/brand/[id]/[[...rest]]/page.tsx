import { notFound, redirect } from "next/navigation";

import { requireTeamUser } from "@/lib/auth/app-guards";
import { loadAppBrandSlugById } from "@/lib/data/app-brand";
import { appBrandPathWithSearch, appSectionForLegacyStudioBrand } from "@/lib/navigation/legacy-routes";

export const dynamic = "force-dynamic";

const BRAND_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;

/**
 * Old Studio addresses name a brand by its id; the app names it by its slug.
 * `next.config.mjs` forwards the old addresses here, and this page finishes
 * the trip. It shows nothing of its own.
 */
export default async function LegacyStudioBrandPage({
  params,
  searchParams
}: {
  params: Promise<{ id: string; rest?: string[] }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id, rest = [] } = await params;
  const restPath = rest.length > 0 ? `/${rest.join("/")}` : "";
  const section = appSectionForLegacyStudioBrand(restPath);
  if (!section || !BRAND_ID_PATTERN.test(id)) notFound();
  await requireTeamUser(`/studio/brands/${id.toLowerCase()}${restPath}`);
  const slug = await loadAppBrandSlugById(id);
  if (!slug) notFound();
  redirect(appBrandPathWithSearch(slug, section, await searchParams));
}
