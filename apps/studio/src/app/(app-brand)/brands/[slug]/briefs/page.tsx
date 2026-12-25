import type { BrandSearch } from "@/lib/auth/app-guards";
import { UiPageHeader } from "@/components/ui/UiProcess";
import { UiList } from "@/components/ui/UiList";
import { UiSheet, UiSection } from "@/components/ui/UiSheet";
import { UiTag } from "@/components/ui/UiTag";
import {notFound} from "next/navigation";
import { BrandEngagementError, listBrandEngagementsV1 } from "@noisia/db";
import { getFormatter, getTranslations } from "next-intl/server";

import { NewEngagementForm } from "@/components/engagements/NewEngagementForm";
import { requireBrandSection } from "@/lib/auth/app-guards";
import { pool } from "@/lib/db";
import { BRIEF_TEMPLATES } from "@/lib/engagements/brief-templates";
import { appBrandPath } from "@/lib/navigation/app-navigation";

export const dynamic = "force-dynamic";

/** The engagements of a brand. Each one has a brief; several can be open at once. */
export default async function BrandBriefsPage({ searchParams, params }: { searchParams: BrandSearch; params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { brand, session } = await requireBrandSection(slug, "briefs", searchParams);
  const [t, briefs, format, engagements] = await Promise.all([
    getTranslations("Engagements"),
    getTranslations("Briefs.templates"),
    getFormatter(),
    listBrandEngagementsV1({ database: pool, brand_id: brand.id, actor_user_id: session.appUser.id, chat:true }).catch(error=>{
      if(error instanceof BrandEngagementError && error.status===404)notFound();
      throw error;
    }),
  ]);
  const briefsHref = appBrandPath(brand.slug, "briefs");

  return (
    <>
      <UiPageHeader level={1} context={t("subtitle")} title={t("title")} action={
        <NewEngagementForm brandId={brand.id} briefsHref={briefsHref} kinds={BRIEF_TEMPLATES.map(template=>template.key)} />
      }/>
      <UiSheet>
        <UiSection title={t("listTitle", { count: engagements.length })}>
          {engagements.length === 0 ? (
            <>
              <strong>{t("emptyTitle")}</strong>
              <p>{t("emptyBody")}</p>
            </>
          ) : (
            <UiList preview
              label={t("listTitle", { count: engagements.length })}
              items={engagements.map((engagement) => ({
                id: engagement.id,
                title: engagement.title,
                detail: briefs(`${engagement.kind}.subtitle`),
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
    </>
  );
}
