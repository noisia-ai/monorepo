import Link from "next/link";
import { ArrowLeft, Buildings, Plus } from "@phosphor-icons/react/dist/ssr";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";

import { AdminWorkspaceHeader } from "@/components/admin/AdminWorkspacePrimitives";
import { AppBrandList } from "@/components/brands/AppBrandList";
import { requireTeamUser } from "@/lib/auth/app-guards";
import { listBrandsForUser } from "@/lib/data/brands";
import { listOrganizationsForAdmin } from "@/lib/data/team";
import { APP_LIST_PAGE_SIZE, appListPage, appListPaging } from "@/lib/navigation/app-list-paging";
import { APP_NEW_BRAND_PATH, appBrandPath } from "@/lib/navigation/app-navigation";
import type { StudioSearchParams } from "@/lib/url/search";

export const dynamic = "force-dynamic";

export default async function ClientPage({ params, searchParams }: {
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
    <div className="admin-workspace-page">
      <AdminWorkspaceHeader
        actions={(
          <>
            <Link className="admin-button" href="/clients" prefetch={false}>
              <ArrowLeft aria-hidden size={14} />{t("back")}
            </Link>
            <Link className="admin-button admin-button--primary" href={APP_NEW_BRAND_PATH} prefetch={false}>
              <Plus aria-hidden size={15} weight="bold" />{t("newBrand")}
            </Link>
          </>
        )}
        eyebrow={t("clientEyebrow")}
        icon={<Buildings aria-hidden size={21} weight="fill" />}
        subtitle={t("clientSubtitle")}
        title={organization.displayName ?? organization.legalName}
      />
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
    </div>
  );
}
