import { notFound, redirect } from "next/navigation";

import StudioBrandOverviewPage from "@/app/studio/brands/[id]/page";
import { requireAppUser, requireBrandSection } from "@/lib/auth/app-guards";
import { appBrandPath, appSessionAudience, isAppBrandSlug } from "@/lib/navigation/app-navigation";

export const dynamic = "force-dynamic";

/** The overview is the team's. A client lands on what Noisia knows about the brand. */
export default async function BrandOverviewPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (!isAppBrandSlug(slug)) notFound();
  const session = await requireAppUser(appBrandPath(slug));
  if (appSessionAudience(session.appUser) !== "team") redirect(appBrandPath(slug, "knowledge"));
  const { brand } = await requireBrandSection(slug, "overview");
  return StudioBrandOverviewPage({ params: Promise.resolve({ id: brand.id }) });
}
