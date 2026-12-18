import { requireBrandSection } from "@/lib/auth/app-guards";
import { UiPage } from "@/components/ui/primitives/surfaces";
import { UiLinkButton } from "@/components/ui/UiButton";
import { appBrandPath } from "@/lib/navigation/app-navigation";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";

import { TopicsManager } from "@/components/brands/TopicsManager";
import { requireStudioUser } from "@/lib/auth/guards";
import { getAdminBrandWorkspaceIdentity } from "@/lib/data/admin-workspace";
import { resolveSignalWorkspaceForUser } from "@/lib/data-os/signal-workspace";
import { loadSignalTopicsManagementProductV1 } from "@/lib/data-os/signal-topics-management";
import { signalWorkspaceFeatureEnabledV1 } from "@noisia/db";
import { pool } from "@/lib/db";

export const dynamic = "force-dynamic";

export default async function BrandKnowledgeSetupPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const {
    brand: { id },
  } = await requireBrandSection(slug, "knowledge-setup");
  const [t, session] = await Promise.all([
    getTranslations("AdminWorkspace.topics"),
    requireStudioUser(`/go/brand/${id}/topics`),
  ]);
  const identity = await getAdminBrandWorkspaceIdentity(session.appUser, id);
  if (!identity?.workspaceId) notFound();
  const workspace = await resolveSignalWorkspaceForUser(session.appUser, {
    workspaceId: identity.workspaceId,
  });
  if (!workspace) notFound();
  const initial = await loadSignalTopicsManagementProductV1({ workspace, actor: session.appUser });
  const [mfpEnabled, massLabelingEnabled] = await Promise.all([
    signalWorkspaceFeatureEnabledV1({
      queryable: pool,
      workspace_id: workspace.id,
      feature: "concept_membership",
    }),
    signalWorkspaceFeatureEnabledV1({
      queryable: pool,
      workspace_id: workspace.id,
      feature: "mass_labeling",
    }),
  ]);

  return (
    <UiPage
      title={t("title")}
      subtitle={t("subtitle")}
      crumbs={identity.brandName + " · " + t("eyebrow")}
      actions={<UiLinkButton href={appBrandPath(slug, "sources")}>{t("back")}</UiLinkButton>}
    >
      <TopicsManager
        navigation={{ dataHref: appBrandPath(slug, "imports"), signalHref: appBrandPath(slug, "knowledge-topics"),
          brandOsHref: appBrandPath(slug, "brand-context"), processingHref: appBrandPath(slug, "sources-mentions") }}
        showProcessing={false}
        massLabelingEnabled={massLabelingEnabled}
        mfpEnabled={mfpEnabled}
        brandId={id}
        initial={initial}
        workspaceId={workspace.id}
        actorId={session.appUser.id}
      />
    </UiPage>
  );
}
