import { Suspense } from "react";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { AdminBrandMentionsManager } from "@/components/admin/AdminBrandMentionsManager";
import { WorkspaceCorpusReadinessPanel } from "@/components/admin/WorkspaceCorpusReadinessPanel";
import { LazyGovernancePreparation } from "@/components/admin/LazyGovernancePreparation";
import { ServingStatus } from "@/components/team-pages/Settings";
import GovernedViews from "@/components/team-pages/GovernedViews";
import { UiPage } from "@/components/ui/primitives/surfaces";
import { UiDisclosure, UiSheet } from "@/components/ui/UiSheet";
import { BrandProcessingSteps } from "@/components/brands/BrandProcessingSteps";
import { requireBrandSection } from "@/lib/auth/app-guards";
import { getAdminBrandRegistryHeader } from "@/lib/data/admin-workspace";
import { resolveSignalWorkspaceForUser } from "@/lib/data-os/signal-workspace";
import { loadSignalTopicsManagementProductV1 } from "@/lib/data-os/signal-topics-management";
import { appBrandPath } from "@/lib/navigation/app-navigation";
import { signalWorkspaceFeatureEnabledV1 } from "@noisia/db";
import { pool } from "@/lib/db";

export const dynamic = "force-dynamic";

export default async function ProcessingPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { session, brand } = await requireBrandSection(slug, "sources-mentions");
  const workspace = await getAdminBrandRegistryHeader(session.appUser, brand.id);
  const t = await getTranslations("AdminWorkspace.data");
  if (!workspace?.workspaceId) notFound();
  // What follows text and vectors: the analysis, the classification and the listening. It is mounted only for a
  // person the server says may ask for processing, on a brand whose product is the map. Decided here, on the server.
  const scoped = await resolveSignalWorkspaceForUser(session.appUser, { workspaceId: workspace.workspaceId });
  const [topics, massLabeling] = scoped ? await Promise.all([
    loadSignalTopicsManagementProductV1({ workspace: scoped, actor: session.appUser }),
    signalWorkspaceFeatureEnabledV1({ queryable: pool, workspace_id: scoped.id, feature: "mass_labeling" }),
  ]) : [null, false];
  const showProcessing = Boolean(topics?.capabilities.can_view && topics.capabilities.can_request_processing && massLabeling);
  const preparation = <WorkspaceCorpusReadinessPanel singleRefresh initial={null} workspaceId={workspace.workspaceId} />;
  const details = <>
      <ServingStatus />
      <LazyGovernancePreparation workspaceId={workspace.workspaceId} />
      <UiSheet>
        <UiDisclosure title={t("governedViews.title")}>
          <Suspense fallback={null}>
            <GovernedViews params={Promise.resolve({ id: brand.id })} />
          </Suspense>
        </UiDisclosure>
        <UiDisclosure title={t("mentions.title")}>
          <AdminBrandMentionsManager coverageFrom={workspace.coverageFrom}
            coverageThrough={workspace.coverageThrough} workspaceId={workspace.workspaceId} />
        </UiDisclosure>
      </UiSheet>
  </>;
  return (
    <UiPage title={t("mentions.title")}>
      {showProcessing && topics ? (
        <BrandProcessingSteps brandId={brand.id} workspaceId={workspace.workspaceId}
          overview={<WorkspaceCorpusReadinessPanel initial={null} workspaceId={workspace.workspaceId} showProcessingControls={false} />}
          preparation={preparation} details={details}
          catalogVersion={`${topics.profile?.id ?? "empty"}:${topics.profile?.version ?? 0}`}
          signalHref={appBrandPath(slug, "knowledge-topics")} />
      ) : <>{preparation}{details}</>}
    </UiPage>
  );
}
