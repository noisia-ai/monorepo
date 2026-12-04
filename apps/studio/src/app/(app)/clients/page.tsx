import Link from "next/link";
import { ArrowRight, Buildings, Plus } from "@phosphor-icons/react/dist/ssr";
import { getTranslations } from "next-intl/server";

import {
  AdminResourceSection,
  AdminWorkspaceHeader
} from "@/components/admin/AdminWorkspacePrimitives";
import { requireTeamUser } from "@/lib/auth/app-guards";
import { listOrganizationsForAdmin } from "@/lib/data/team";
import { APP_NEW_BRAND_PATH } from "@/lib/navigation/app-navigation";

export const dynamic = "force-dynamic";

export default async function ClientsPage() {
  const [t] = await Promise.all([getTranslations("App.clients"), requireTeamUser("/clients")]);
  const organizations = await listOrganizationsForAdmin();

  return (
    <div className="admin-workspace-page">
      <AdminWorkspaceHeader
        actions={(
          <Link className="admin-button admin-button--primary" href={APP_NEW_BRAND_PATH} prefetch={false}>
            <Plus aria-hidden size={15} weight="bold" />{t("newBrand")}
          </Link>
        )}
        eyebrow={t("eyebrow")}
        icon={<Buildings aria-hidden size={21} weight="fill" />}
        subtitle={t("subtitle")}
        title={t("title")}
      />
      <AdminResourceSection title={t("listTitle", { count: organizations.length })}>
        {organizations.length === 0 ? (
          <div className="admin-empty"><strong>{t("emptyTitle")}</strong><p>{t("emptyBody")}</p></div>
        ) : (
          <ul className="admin-resource-list">
            {organizations.map((organization) => (
              <li className="admin-resource-row" key={organization.id}>
                <div className="admin-resource-row__main">
                  <strong>{organization.displayName ?? organization.legalName}</strong>
                  <span className="admin-resource-row__secondary">
                    {t("brandCount", { count: organization.activeBrandsCount })}
                  </span>
                </div>
                <div className="admin-resource-row__actions">
                  <Link
                    className="admin-button"
                    href={`/clients/${encodeURIComponent(organization.slug)}`}
                    prefetch={false}
                  >
                    {t("open")}<ArrowRight aria-hidden size={14} />
                  </Link>
                </div>
              </li>
            ))}
          </ul>
        )}
      </AdminResourceSection>
    </div>
  );
}
