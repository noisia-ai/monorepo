import { UiPage } from "@/components/ui/primitives/surfaces";
import { UiSheet, UiSection } from "@/components/ui/UiSheet";
import { UiLinkButton } from "@/components/ui/UiButton";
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

export default async function BrandOsWorkspacePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [t, session] = await Promise.all([
    getTranslations("AdminWorkspace"),
    requireStudioUser(`/go/brand/${id}/brand-os`)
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
      actions={<UiLinkButton href={`/go/brand/${brand.id}`}>{t("brandOs.back")}</UiLinkButton>}
    >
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
                <UiLinkButton variant="primary" href={`/go/brand/${brand.id}/topics`}>
                  {t("brandOs.topics.action")}
                </UiLinkButton>
              }
            >
              {t("brandOs.topics.body")}
            </UiSection>
          </UiSheet>
        </>
      ) : null}
    </UiPage>
  );
}
