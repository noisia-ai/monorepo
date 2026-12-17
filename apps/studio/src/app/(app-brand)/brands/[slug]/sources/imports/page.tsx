import { loadSignalWorkspaceCapabilitiesStoreV1 } from "@noisia/db";
import { pool } from "@/lib/db";
import { sourceEstimate, sourcesEnabled } from "@/lib/agent-tools/approved-sources";
import { AgentContinuation } from "@/components/AgentContinuation";
import { featureEnabled } from "@/lib/business-features";
import { requireBrandSection } from "@/lib/auth/app-guards";
import { UiPage } from "@/components/ui/primitives/surfaces";
import { UiSheet, UiSection } from "@/components/ui/UiSheet";
import { appBrandPath } from "@/lib/navigation/app-navigation";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { ConnectorStatus } from "@/components/admin/ConnectorStatus";
import { SelfServiceImportManager } from "@/components/admin/SelfServiceImportManager";

import { getAdminBrandWorkspaceIdentity } from "@/lib/data/admin-workspace";

export const dynamic = "force-dynamic";

export default async function BrandImportsPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { brand: { id,organizationId }, session } = await requireBrandSection(slug, "imports");
  const t = await getTranslations("AdminWorkspace");
  const identity = await getAdminBrandWorkspaceIdentity(session.appUser, id);
  if (!identity) notFound();
  const canPrepare = identity.workspaceId && sourcesEnabled() && session.appUser.userType==="noisia_internal"
    && (await loadSignalWorkspaceCapabilitiesStoreV1({queryable:pool,workspace_id:identity.workspaceId,actor_user_id:session.appUser.id})).can_request_processing;
  return (
    <UiPage title={t("data.title")}>
      {session.appUser.userType==="noisia_internal" ? <AgentContinuation slug={slug} feature="connectors"/> : null}
      {identity.workspaceId && session.appUser.userType==="noisia_internal" && await featureEnabled("connectors",organizationId)
        ? <ConnectorStatus key={identity.workspaceId} workspace={identity.workspaceId}/> : null}
      {identity.workspaceId ? (
        <SelfServiceImportManager
          sourceCents={canPrepare ? await sourceEstimate(organizationId) : undefined}
          surface="imports"
          topicsHref={appBrandPath(slug, "knowledge-setup")}
          brandId={id}
          timezone={identity.timezone ?? "UTC"}
          workspaceId={identity.workspaceId}
        />
      ) : (
        <UiSheet>
          <UiSection title={t("data.workspaceMissing.title")} description={t("data.workspaceMissing.body")} />
        </UiSheet>
      )}
    </UiPage>
  );
}
