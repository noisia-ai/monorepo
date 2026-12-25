import type { BrandSearch } from "@/lib/auth/app-guards";
import { notFound, redirect } from "next/navigation";

import { cookies } from "next/headers";
import { previewCookie } from "@/lib/navigation/listening-preview";
import { BrandOverview } from "@/components/brands/BrandOverview";
import { brandReturnPath, requireAppUser, requireBrandSection } from "@/lib/auth/app-guards";
import { appBrandPath, appSessionAudience, isAppBrandSlug } from "@/lib/navigation/app-navigation";

export const dynamic = "force-dynamic";

/** The overview is the team's. A client lands on what Noisia knows about the brand. */
export default async function BrandOverviewPage({ searchParams, params }: { searchParams: BrandSearch; params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (!isAppBrandSlug(slug)) notFound();
  const session = await requireAppUser(await brandReturnPath(slug, "overview", searchParams));
  if (appSessionAudience(session.appUser) !== "team") redirect(appBrandPath(slug, "knowledge"));
  const { brand } = await requireBrandSection(slug, "overview", searchParams);
  if (brand.workspace && (await cookies()).get(previewCookie(brand.workspace.id))?.value === "1")
    redirect(appBrandPath(slug, "knowledge"));
  return BrandOverview(brand);
}
