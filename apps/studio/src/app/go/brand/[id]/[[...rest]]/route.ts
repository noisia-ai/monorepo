import { documentResponse } from "@/lib/navigation/document";
import { notFound, redirect } from "next/navigation";
import type { NextRequest } from "next/server";

import { requireTeamUser } from "@/lib/auth/app-guards";
import { loadAppBrandSlugById } from "@/lib/data/app-brand";
import { appBrandPathWithSearch, appSectionForLegacyStudioBrand } from "@/lib/navigation/legacy-routes";

export const dynamic = "force-dynamic";

const BRAND_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;

/**
 * Old Studio addresses name a brand by its id; the app names it by its slug.
 * `next.config.mjs` forwards the old addresses here, and this finishes the
 * trip. It answers only with a redirect, to the team, and shows nothing.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string; rest?: string[] }> }
) {
  return documentResponse(request, async () => {
    const { id, rest = [] } = await params;
    const restPath = rest.length > 0 ? `/${rest.join("/")}` : "";
    const section = appSectionForLegacyStudioBrand(restPath);
    if (!section || !BRAND_ID_PATTERN.test(id)) notFound();
    const session = await requireTeamUser(`/go/brand/${id.toLowerCase()}${restPath}`);
    const slug = await loadAppBrandSlugById(id, session.appUser.id);
    if (!slug) notFound();
    const query: Record<string, string[]> = Object.create(null);
    for (const [key, value] of request.nextUrl.searchParams) (query[key] ??= []).push(value);
    return redirect(appBrandPathWithSearch(slug, section, query));
  });
}
