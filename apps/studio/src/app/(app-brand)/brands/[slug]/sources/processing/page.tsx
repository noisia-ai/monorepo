import type { BrandSearch } from "@/lib/auth/app-guards";
import { processingControls } from "@/lib/data-os/processing-controls";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { UiSheet } from "@/components/ui/UiSheet";
import { RegistryDetails } from "@/components/admin/RegistryDetails";
import { WorkspaceCorpusReadinessPanel } from "@/components/admin/WorkspaceCorpusReadinessPanel";
import { LazyGovernancePreparation } from "@/components/admin/LazyGovernancePreparation";
import { ServingStatus } from "@/components/team-pages/Settings";
import { UiPage } from "@/components/ui/primitives/surfaces";
import { BrandProcessingSteps } from "@/components/brands/BrandProcessingSteps";
import { requireBrandSection } from "@/lib/auth/app-guards";
import { getAdminBrandRegistryHeader } from "@/lib/data/admin-workspace";
import { appBrandPath } from "@/lib/navigation/app-navigation";

export const dynamic = "force-dynamic";

export default async function ProcessingPage({ searchParams, params }: { searchParams: BrandSearch; params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { session, brand } = await requireBrandSection(slug, "sources-mentions", searchParams);
  const workspace = await getAdminBrandRegistryHeader(session.appUser, brand.id);
  const t = await getTranslations("App.nav.brand");
  if (!workspace?.workspaceId) notFound();
  // What follows text and vectors: the analysis, the classification and the listening. It is mounted only for a
  // person the server says may ask for processing, on a brand whose product is the map. Decided here, on the server.
  const {topics,showProcessing}=await processingControls(session.appUser,workspace.workspaceId);
  const preparation = <WorkspaceCorpusReadinessPanel singleRefresh initial={null} workspaceId={workspace.workspaceId} />;
  const details = <>
      <ServingStatus />
      <LazyGovernancePreparation workspaceId={workspace.workspaceId} />
      <UiSheet>
        <RegistryDetails key={workspace.workspaceId} coverageFrom={workspace.coverageFrom}
          coverageThrough={workspace.coverageThrough} workspaceId={workspace.workspaceId} />
      </UiSheet>
  </>;
  return (
    <UiPage title={t("sources-mentions")}>
      {showProcessing && topics ? (
        <BrandProcessingSteps brandId={brand.id} workspaceId={workspace.workspaceId}
          overview details={details}
          catalogVersion={`${topics.profile?.id ?? "empty"}:${topics.profile?.version ?? 0}`}
          signalHref={appBrandPath(slug, "knowledge-topics")} />
      ) : <>{preparation}{details}</>}
    </UiPage>
  );
}
