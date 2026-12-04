import Link from "next/link";
import { ArrowRight, ClipboardText } from "@phosphor-icons/react/dist/ssr";
import { listBrandEngagementsV1 } from "@noisia/db";
import { getFormatter, getTranslations } from "next-intl/server";

import { AdminResourceSection, AdminStatus, AdminWorkspaceHeader } from "@/components/admin/AdminWorkspacePrimitives";
import { NewEngagementForm } from "@/components/engagements/NewEngagementForm";
import { requireBrandSection } from "@/lib/auth/app-guards";
import { pool } from "@/lib/db";
import { BRIEF_TEMPLATES } from "@/lib/engagements/brief-templates";
import { appBrandPath } from "@/lib/navigation/app-navigation";

export const dynamic = "force-dynamic";

/** The engagements of a brand. Each one has a brief; several can be open at once. */
export default async function BrandBriefsPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { brand, session } = await requireBrandSection(slug, "briefs");
  const [t, briefs, format, engagements] = await Promise.all([
    getTranslations("Engagements"),
    getTranslations("Briefs.templates"),
    getFormatter(),
    listBrandEngagementsV1({ database: pool, brand_id: brand.id, actor_user_id: session.appUser.id })
  ]);
  const briefsHref = appBrandPath(brand.slug, "briefs");

  return (
    <div className="admin-workspace-page">
      <AdminWorkspaceHeader
        eyebrow={t("eyebrow", { brand: brand.name })}
        icon={<ClipboardText aria-hidden size={21} weight="fill" />}
        subtitle={t("subtitle")}
        title={t("title")}
      />
      <AdminResourceSection title={t("listTitle", { count: engagements.length })}>
        {engagements.length === 0 ? (
          <div className="admin-empty"><strong>{t("emptyTitle")}</strong><p>{t("emptyBody")}</p></div>
        ) : (
          <ul className="admin-resource-list">
            {engagements.map((engagement) => (
              <li className="admin-resource-row" key={engagement.id}>
                <div className="admin-resource-row__main">
                  <strong>{engagement.title}</strong>
                  <span className="admin-resource-row__secondary">
                    {briefs(`${engagement.kind}.title`)} · {t("revision", { revision: engagement.revision })} · {t("updated", {
                      date: format.dateTime(new Date(engagement.updated_at), { dateStyle: "medium" })
                    })}
                  </span>
                </div>
                <div className="admin-resource-row__actions">
                  <AdminStatus state={engagement.status === "approved" ? "good" : engagement.status === "draft" ? "warning" : "not_available"}>
                    {t(`status.${engagement.status}`)}
                  </AdminStatus>
                  <Link className="admin-button" href={`${briefsHref}/${engagement.id}`} prefetch={false}>
                    {t("open")}<ArrowRight aria-hidden size={14} />
                  </Link>
                </div>
              </li>
            ))}
          </ul>
        )}
      </AdminResourceSection>
      <AdminResourceSection subtitle={t("create.subtitle")} title={t("create.title")}>
        <NewEngagementForm brandId={brand.id} briefsHref={briefsHref} kinds={BRIEF_TEMPLATES.map((template) => template.key)} />
      </AdminResourceSection>
    </div>
  );
}
