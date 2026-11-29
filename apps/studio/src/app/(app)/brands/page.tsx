import { Tag } from "@phosphor-icons/react/dist/ssr";
import { getTranslations } from "next-intl/server";

import StudioBrandsPage from "@/app/studio/brands/page";
import { AdminWorkspaceHeader } from "@/components/admin/AdminWorkspacePrimitives";
import { AppBrandList } from "@/components/brands/AppBrandList";
import { requireAppUser } from "@/lib/auth/app-guards";
import { listBrandsForUser } from "@/lib/data/brands";
import { appBrandPath, appSessionAudience } from "@/lib/navigation/app-navigation";
import type { StudioSearchParams } from "@/lib/url/search";

export const dynamic = "force-dynamic";

/**
 * The team gets the operational brand table it already had. A client gets
 * the brands it has access to; `listBrandsForUser` applies that rule.
 */
export default async function BrandsPage({ searchParams }: { searchParams?: StudioSearchParams }) {
  const session = await requireAppUser("/brands");
  if (appSessionAudience(session.appUser) === "team") return StudioBrandsPage({ searchParams });

  const [t, brands] = await Promise.all([
    getTranslations("App.brands"),
    listBrandsForUser(session.appUser, { pageSize: 100 })
  ]);
  return (
    <div className="admin-workspace-page">
      <AdminWorkspaceHeader
        eyebrow={t("eyebrow")}
        icon={<Tag aria-hidden size={21} weight="fill" />}
        subtitle={t("subtitle")}
        title={t("title")}
      />
      <AppBrandList
        brands={brands.data.map((brand) => ({
          href: appBrandPath(brand.slug, "knowledge"),
          industry: brand.industry,
          name: brand.displayName ?? brand.name,
          slug: brand.slug
        }))}
      />
    </div>
  );
}
