import { loadClientBrandCreationContextV1 } from "@/lib/auth/client-brand-self-service-server";
import {isConversationalOnboardingEnabled} from "@/lib/onboarding/onboarding-api";
import { redirect } from "next/navigation";
import { clientBrandLinks } from "@/lib/data/app-brand";
import { UiPage } from "@/components/ui/primitives/surfaces";
import { UiLinkButton } from "@/components/ui/UiButton";
import { getTranslations } from "next-intl/server";

import { AppBrandList } from "@/components/brands/AppBrandList";
import { requireAppUser } from "@/lib/auth/app-guards";
import { listBrandsForUser } from "@/lib/data/brands";
import { APP_LIST_PAGE_SIZE, appListPage, appListPaging } from "@/lib/navigation/app-list-paging";
import { APP_NEW_BRAND_PATH, appBrandPath, appSessionAudience, clientBrandDestination } from "@/lib/navigation/app-navigation";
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
  if (!isTeam) {
    const [brands, canCreateBrand] = await Promise.all([
      clientBrandLinks(session.appUser),
      isConversationalOnboardingEnabled() ? loadClientBrandCreationContextV1(session.appUser) : null
    ]);
    const destination = clientBrandDestination(brands);
    if (destination && !canCreateBrand) redirect(destination);
    const t = await getTranslations("App.brands");
    return <UiPage title={t("title")} subtitle={t("subtitle")} crumbs={t("eyebrow")}
      actions={canCreateBrand && <UiLinkButton variant="primary" icon="add" href={APP_NEW_BRAND_PATH}>
        {t("newBrand")}
      </UiLinkButton>}>
      <AppBrandList
        brands={brands.slice((page-1)*APP_LIST_PAGE_SIZE, page*APP_LIST_PAGE_SIZE).map(brand => ({
          name: brand.name, slug: brand.slug, industry: brand.industry, href: appBrandPath(brand.slug, "knowledge")
        }))}
        paging={appListPaging({basePath: "/brands", page, total: brands.length})}
        total={brands.length}
      />
    </UiPage>;
  }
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
          href: appBrandPath(brand.slug, "overview"),
          // The team works across clients, so it sees whose brand each one is.
          client: brand.organizationName,
          industry: brand.industry,
          name: brand.displayName ?? brand.name,
          slug: brand.slug,
        }))}
        paging={appListPaging({ basePath: "/brands", page, total: brands.pagination.total })}
        total={brands.pagination.total}
      />
    </UiPage>
  );
}
