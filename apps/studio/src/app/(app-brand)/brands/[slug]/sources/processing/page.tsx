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
import { requireBrandSection } from "@/lib/auth/app-guards";
import { getAdminBrandRegistryHeader } from "@/lib/data/admin-workspace";

export const dynamic = "force-dynamic";

export default async function ProcessingPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { session, brand } = await requireBrandSection(slug, "sources-mentions");
  const workspace = await getAdminBrandRegistryHeader(session.appUser, brand.id);
  const t = await getTranslations("AdminWorkspace.data");
  if (!workspace?.workspaceId) notFound();
  return (
    <UiPage title={t("mentions.title")}>
      <WorkspaceCorpusReadinessPanel initial={null} workspaceId={workspace.workspaceId} />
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
    </UiPage>
  );
}
