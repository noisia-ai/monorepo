import { UiPage } from "@/components/ui/primitives/surfaces";
import { UiSheet, UiSection, UiDisclosure } from "@/components/ui/UiSheet";
import { UiEmpty } from "@/components/ui/UiEmpty";
import { UiLinkButton } from "@/components/ui/UiButton";
import { UiList } from "@/components/ui/UiList";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";

import { BrandEditForm } from "@/components/brands/BrandEditForm";
import { CompetitorManager } from "@/components/brands/CompetitorManager";
import { KnowledgeBaseManager } from "@/components/brands/KnowledgeBaseManager";
import { BrandOsContextPreparation } from "@/components/brands/BrandOsContextPreparation";
import { signalWorkspaceFeatureEnabledV1 } from "@noisia/db";
import { pool } from "@/lib/db";
import { requireStudioUser } from "@/lib/auth/guards";
import { getAdminBrandWorkspace } from "@/lib/data/admin-workspace";
import { getBrandDetailForUser } from "@/lib/data/brands";
import { listOrganizationsForPicker } from "@/lib/data/team";

export const dynamic = "force-dynamic";

export default async function BrandOsWorkspacePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [t, session] = await Promise.all([
    getTranslations("AdminWorkspace"),
    requireStudioUser(`/studio/brands/${id}/brand-os`)
  ]);
  const [brand, workspace, organizations] = await Promise.all([
    getBrandDetailForUser(session.appUser, id),
    getAdminBrandWorkspace(session.appUser, id),
    listOrganizationsForPicker()
  ]);
  if (!brand || !workspace) notFound();
  const mfpEnabled = workspace.summary.workspaceId ? await signalWorkspaceFeatureEnabledV1({
    queryable: pool, workspace_id: workspace.summary.workspaceId, feature: "mfp_discovery",
  }) : false;

  return (
    <UiPage
      title={t("brandOs.title", { brand: brand.displayName ?? brand.name })}
      subtitle={t("brandOs.subtitle")}
      crumbs={t("brandOs.eyebrow")}
      actions={<UiLinkButton href={`/studio/brands/${brand.id}`}>{t("brandOs.back")}</UiLinkButton>}
    >
      <UiSheet>
        <UiSection title={t("monitoringJourney.title")} description={t("monitoringJourney.body")}>
          <UiList
            label={t("monitoringJourney.label")}
            items={["brand-os", "topics", "data"].map((step, i) => ({
              id: step,
              title: `${i + 1} · ${t(`monitoringJourney.steps.${step}`)}`,
              href: `/studio/brands/${encodeURIComponent(id)}/${step}`,
            }))}
          />
        </UiSection>
      </UiSheet>
      <BrandEditForm
        brand={{ ...brand, timezone: workspace.summary.timezone ?? "UTC" }}
        organizations={organizations.map((organization) => ({
          id: organization.id,
          name: organization.name ?? organization.legalName
        }))}
      />

      <CompetitorManager brandId={brand.id} workspaceId={workspace.summary.workspaceId} competitors={brand.competitors} />
      <KnowledgeBaseManager brandId={brand.id} sources={brand.knowledgeSources} />
      {workspace.summary.workspaceId ? (
        <>
          <BrandOsContextPreparation brandId={brand.id} workspaceId={workspace.summary.workspaceId} mfpEnabled={mfpEnabled}
            allowProcessingAuthorization={["noisia_admin", "founder", "admin"].includes(session.appUser.primaryRole)} />
          <UiSheet>
            <UiSection
              title={t("brandOs.topics.title")}
              description={t("brandOs.topics.subtitle")}
              actions={
                <UiLinkButton variant="primary" href={`/studio/brands/${brand.id}/topics`}>
                  {t("brandOs.topics.action")}
                </UiLinkButton>
              }
            >
              {t("brandOs.topics.body")}
            </UiSection>
          </UiSheet>
        </>
      ) : null}
      <UiSheet>
        <UiDisclosure title={t("brandOs.compatibility.title")}>
          <UiSection
            title={t("brandOs.compatibility.study")}
            description={t("brandOs.compatibility.subtitle")}
            actions={
              <UiLinkButton href={`/studio/corpora/new?brand=${brand.id}`}>
                {t("brandOs.compatibility.newStudy")}
              </UiLinkButton>
            }
          >
            {brand.corpora.length === 0 ? (
              <UiEmpty>
                {t("brandOs.compatibility.emptyTitle")} {t("brandOs.compatibility.emptyBody")}
              </UiEmpty>
            ) : (
              <UiList
                label={t("brandOs.compatibility.title")}
                items={brand.corpora.map((corpus) => ({
                  id: corpus.id,
                  title: corpus.name ?? corpus.businessQuestion ?? t("brandOs.compatibility.unnamed"),
                  description: [corpus.businessQuestion, corpus.methodologyName, corpus.status]
                    .filter(Boolean)
                    .join(" · "),
                  href: `/studio/corpora/${corpus.id}/engine`,
                  trailing: t("brandOs.compatibility.open"),
                }))}
              />
            )}
          </UiSection>
        </UiDisclosure>
      </UiSheet>
    </UiPage>
  );
}
