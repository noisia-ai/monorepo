import { requireBrandSection } from "@/lib/auth/app-guards";
import { brandJourney } from "@/components/brands/BrandJourney";
import { UiPage } from "@/components/ui/primitives/surfaces";
import { UiLinkButton } from "@/components/ui/UiButton";
import { UiSheet, UiSection, UiProperties, UiProperty } from "@/components/ui/UiSheet";
import { appBrandPath } from "@/lib/navigation/app-navigation";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { SelfServiceImportManager } from "@/components/admin/SelfServiceImportManager";
import { WorkspaceCorpusReadinessPanel } from "@/components/admin/WorkspaceCorpusReadinessPanel";

import { LazyGovernancePreparation } from "@/components/admin/LazyGovernancePreparation";
import { requireStudioUser } from "@/lib/auth/guards";
import { getAdminBrandWorkspaceIdentity } from "@/lib/data/admin-workspace";

export const dynamic = "force-dynamic";

export default async function BrandSourcesPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const {
    brand: { id },
  } = await requireBrandSection(slug, "sources");
  const [t, session] = await Promise.all([
    getTranslations("AdminWorkspace"),
    requireStudioUser(`/studio/brands/${id}/data`),
  ]);
  const identity = await getAdminBrandWorkspaceIdentity(session.appUser, id);
  if (!identity) notFound();

  const mentions = appBrandPath(slug, "sources-mentions");
  const topics = appBrandPath(slug, "knowledge-setup");
  const destinations = [
    [topics, t("data.destinations.topicsTitle"), t("data.destinations.topicsDescription")],
    [mentions, t("data.mentions.title"), t("data.destinations.mentionsDescription")],
    [
      `/studio/brands/${id}/data/review`,
      t("data.semanticReview.title"),
      t("data.destinations.reviewDescription"),
    ],
    [
      `/studio/brands/${id}/data/governed-views`,
      t("data.governedViews.title"),
      t("data.destinations.governedViewsDescription"),
    ],
  ] as const;
  return (
    <UiPage
      title={t("data.title")}
      subtitle={t("data.subtitle")}
      crumbs={identity.brandName + " · " + t("data.eyebrow")}
      actions={
        identity.workspaceId ? (
          <UiLinkButton href={mentions}>{t("data.actions.openMentions")}</UiLinkButton>
        ) : null
      }
    >
      {await brandJourney(slug)}
      {identity.workspaceId ? (
        <>
          <WorkspaceCorpusReadinessPanel initial={null} workspaceId={identity.workspaceId} />
          <SelfServiceImportManager
            topicsHref={topics}
            brandId={id}
            timezone={identity.timezone ?? "America/Mexico_City"}
            workspaceId={identity.workspaceId}
          />
          <LazyGovernancePreparation key={identity.workspaceId} workspaceId={identity.workspaceId} />

          <UiSheet>
            <UiSection title={t("data.destinations.title")} description={t("data.destinations.subtitle")}>
              <UiProperties>
                {destinations.map(([href, label, description]) => (
                  <UiProperty
                    label={label}
                    key={href}
                    action={<UiLinkButton href={href}>{t("data.destinations.open")}</UiLinkButton>}
                  >
                    {description}
                  </UiProperty>
                ))}
              </UiProperties>
            </UiSection>
          </UiSheet>
        </>
      ) : (
        <UiSheet>
          <UiSection title={t("data.workspaceMissing.title")} description={t("data.workspaceMissing.body")} />
        </UiSheet>
      )}
    </UiPage>
  );
}
