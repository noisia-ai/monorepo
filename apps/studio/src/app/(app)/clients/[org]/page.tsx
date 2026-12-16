import {isConversationalOnboardingEnabled} from "@/lib/onboarding/onboarding-api";
import { UiChipRow } from "@/components/ui/UiTag";
import { UiPage } from "@/components/ui/primitives/surfaces";
import { UiLinkButton } from "@/components/ui/UiButton";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";

import { AppBrandList } from "@/components/brands/AppBrandList";
import { requireTeamUser } from "@/lib/auth/app-guards";
import { listBrandsForUser } from "@/lib/data/brands";
import { listOrganizationsForAdmin } from "@/lib/data/team";
import { APP_LIST_PAGE_SIZE, appListPage, appListPaging } from "@/lib/navigation/app-list-paging";
import { APP_NEW_BRAND_PATH, appBrandPath } from "@/lib/navigation/app-navigation";
import type { StudioSearchParams } from "@/lib/url/search";

export const dynamic = "force-dynamic";

export default async function ClientPage({
  params,
  searchParams,
}: {
  params: Promise<{ org: string }>;
  searchParams?: StudioSearchParams;
}) {
  const { org } = await params;
  const page = appListPage((await searchParams)?.page);
  const [t, session] = await Promise.all([
    getTranslations("App.clients"),
    requireTeamUser(`/clients/${encodeURIComponent(org)}`)
  ]);
  const organization = (await listOrganizationsForAdmin()).find((item) => item.slug === org);
  if (!organization) notFound();
  const brands = await listBrandsForUser(session.appUser, { organization: organization.id, page, pageSize: APP_LIST_PAGE_SIZE });

  return (
    <UiPage
      title={organization.displayName ?? organization.legalName}
      subtitle={t("clientSubtitle")}
      crumbs={t("clientEyebrow")}
      actions={
        <UiChipRow>
          <UiLinkButton href="/clients">{t("back")}</UiLinkButton>
          {isConversationalOnboardingEnabled() ? <UiLinkButton variant="primary" icon="add" href={APP_NEW_BRAND_PATH}>
            {t("newBrand")}
          </UiLinkButton> : null}
        </UiChipRow>
      }
    >
      <AppBrandList
        brands={brands.data.map((brand) => ({
          href: appBrandPath(brand.slug),
          industry: brand.industry,
          name: brand.displayName ?? brand.name,
          slug: brand.slug
        }))}
        paging={appListPaging({ basePath: `/clients/${organization.slug}`, page, total: brands.pagination.total })}
        total={brands.pagination.total}
      />
    </UiPage>
  );
}
