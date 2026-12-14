import { UiPage } from "@/components/ui/primitives/surfaces";
import { UiList } from "@/components/ui/UiList";
import { UiSheet, UiSection } from "@/components/ui/UiSheet";
import { UiTag } from "@/components/ui/UiTag";
import { listBrandEngagementsV1 } from "@noisia/db";
import { getFormatter, getTranslations } from "next-intl/server";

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
    listBrandEngagementsV1({ database: pool, brand_id: brand.id, actor_user_id: session.appUser.id }),
  ]);
  const briefsHref = appBrandPath(brand.slug, "briefs");

  return (
    <UiPage crumbs={t("eyebrow", { brand: brand.name })} subtitle={t("subtitle")} title={t("title")}>
      <UiSheet>
        <UiSection title={t("listTitle", { count: engagements.length })}>
          {engagements.length === 0 ? (
            <>
              <strong>{t("emptyTitle")}</strong>
              <p>{t("emptyBody")}</p>
            </>
          ) : (
            <UiList
              label={t("listTitle", { count: engagements.length })}
              items={engagements.map((engagement) => ({
                id: engagement.id,
                title: engagement.title,
                href: briefsHref + "/" + engagement.id,
                description: [
                  briefs(`${engagement.kind}.title`),
                  t("revision", { revision: engagement.revision }),
                  t("updated", {
                    date: format.dateTime(new Date(engagement.updated_at), { dateStyle: "medium" }),
                  }),
                ].join(" · "),
                trailing: (
                  <UiTag
                    tone={
                      engagement.status === "approved"
                        ? "positive"
                        : engagement.status === "draft"
                          ? "warning"
                          : "neutral"
                    }
                  >
                    {t(`status.${engagement.status}`)}
                  </UiTag>
                ),
              }))}
            />
          )}
        </UiSection>
      </UiSheet>
      <UiSheet>
        <UiSection description={t("create.subtitle")} title={t("create.title")}>
          <NewEngagementForm
            brandId={brand.id}
            briefsHref={briefsHref}
            kinds={BRIEF_TEMPLATES.map((template) => template.key)}
          />
        </UiSection>
      </UiSheet>
    </UiPage>
  );
}
