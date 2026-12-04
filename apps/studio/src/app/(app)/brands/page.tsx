import Link from "next/link";
import { Plus, Tag } from "@phosphor-icons/react/dist/ssr";
import { getTranslations } from "next-intl/server";

import { AdminWorkspaceHeader } from "@/components/admin/AdminWorkspacePrimitives";
import { AppBrandList } from "@/components/brands/AppBrandList";
import { requireAppUser } from "@/lib/auth/app-guards";
import { listBrandsForUser } from "@/lib/data/brands";
import { APP_LIST_PAGE_SIZE, appListPage, appListPaging } from "@/lib/navigation/app-list-paging";
import { APP_NEW_BRAND_PATH, appBrandPath, appSessionAudience } from "@/lib/navigation/app-navigation";
import type { StudioSearchParams } from "@/lib/url/search";

export const dynamic = "force-dynamic";

/**
 * The brands the person may open. `listBrandsForUser` applies the rule: the
 * team sees every brand, a client the ones it has access to. The list reads
 * only names, so it opens at once however much data a brand holds.
 */
export default async function BrandsPage({ searchParams }: { searchParams?: StudioSearchParams }) {
  const session = await requireAppUser("/brands");
  const isTeam = appSessionAudience(session.appUser) === "team";
  const page = appListPage((await searchParams)?.page);
  const [t, brands] = await Promise.all([
    getTranslations("App.brands"),
    listBrandsForUser(session.appUser, { page, pageSize: APP_LIST_PAGE_SIZE })
  ]);
  return (
    <div className="admin-workspace-page">
      <AdminWorkspaceHeader
        actions={isTeam ? (
          <Link className="admin-button admin-button--primary" href={APP_NEW_BRAND_PATH} prefetch={false}>
            <Plus aria-hidden size={14} />{t("newBrand")}
          </Link>
        ) : undefined}
        eyebrow={t("eyebrow")}
        icon={<Tag aria-hidden size={21} weight="fill" />}
        subtitle={t(isTeam ? "teamSubtitle" : "subtitle")}
        title={t("title")}
      />
      <AppBrandList
        brands={brands.data.map((brand) => ({
          href: appBrandPath(brand.slug, isTeam ? "overview" : "knowledge"),
          // The team works across clients, so it sees whose brand each one is.
          industry: isTeam ? brand.organizationName ?? brand.organizationSlug : brand.industry,
          name: brand.displayName ?? brand.name,
          slug: brand.slug
        }))}
        paging={appListPaging({ basePath: "/brands", page, total: brands.pagination.total })}
        total={brands.pagination.total}
      />
    </div>
  );
}
