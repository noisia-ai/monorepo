import {isConversationalOnboardingEnabled} from "@/lib/onboarding/onboarding-api";
import { UiPage } from "@/components/ui/primitives/surfaces";
import { UiLinkButton } from "@/components/ui/UiButton";
import { getTranslations } from "next-intl/server";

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
    <UiPage
      title={t("title")}
      subtitle={t(isTeam ? "teamSubtitle" : "subtitle")}
      crumbs={t("eyebrow")}
      actions={
        isTeam && isConversationalOnboardingEnabled() ? (
          <UiLinkButton variant="primary" icon="add" href={APP_NEW_BRAND_PATH}>
            {t("newBrand")}
          </UiLinkButton>
        ) : undefined
      }
    >
      <AppBrandList
        brands={brands.data.map((brand) => ({
          href: appBrandPath(brand.slug, isTeam ? "overview" : "knowledge"),
          // The team works across clients, so it sees whose brand each one is.
          industry: isTeam ? (brand.organizationName ?? brand.organizationSlug) : brand.industry,
          name: brand.displayName ?? brand.name,
          slug: brand.slug,
        }))}
        paging={appListPaging({ basePath: "/brands", page, total: brands.pagination.total })}
        total={brands.pagination.total}
      />
    </UiPage>
  );
}
