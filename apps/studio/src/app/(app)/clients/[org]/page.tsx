import Link from "next/link";
import { ArrowLeft, Buildings, Plus } from "@phosphor-icons/react/dist/ssr";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";

import { AdminWorkspaceHeader } from "@/components/admin/AdminWorkspacePrimitives";
import { AppBrandList } from "@/components/brands/AppBrandList";
import { requireTeamUser } from "@/lib/auth/app-guards";
import { listBrandsForUser } from "@/lib/data/brands";
import { listOrganizationsForAdmin } from "@/lib/data/team";
import { appBrandPath } from "@/lib/navigation/app-navigation";

export const dynamic = "force-dynamic";

export default async function ClientPage({ params }: { params: Promise<{ org: string }> }) {
  const { org } = await params;
  const [t, session] = await Promise.all([
    getTranslations("App.clients"),
    requireTeamUser(`/clients/${encodeURIComponent(org)}`)
  ]);
  const organization = (await listOrganizationsForAdmin()).find((item) => item.slug === org);
  if (!organization) notFound();
  const brands = await listBrandsForUser(session.appUser, { organization: organization.id, pageSize: 100 });

  return (
    <div className="admin-workspace-page">
      <AdminWorkspaceHeader
        actions={(
          <>
            <Link className="admin-button" href="/clients" prefetch={false}>
              <ArrowLeft aria-hidden size={14} />{t("back")}
            </Link>
            <Link className="admin-button admin-button--primary" href="/brands/new" prefetch={false}>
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
      />
    </div>
  );
}
