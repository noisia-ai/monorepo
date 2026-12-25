import type { BrandSearch } from "@/lib/auth/app-guards";
import { processingControls } from "@/lib/data-os/processing-controls";
import { createHash } from "node:crypto";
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

export default async function BrandImportsPage({ searchParams, params }: { searchParams: BrandSearch; params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { brand: { id,organizationId }, session } = await requireBrandSection(slug, "imports", searchParams);
  const t = await getTranslations("AdminWorkspace");
  const identity = await getAdminBrandWorkspaceIdentity(session.appUser, id);
  if (!identity) notFound();
  const processing = identity.workspaceId && session.appUser.userType==="noisia_internal"
    && (await processingControls(session.appUser,identity.workspaceId)).showProcessing;
  return (
    <UiPage title={t("data.title")}>
      {session.appUser.userType==="noisia_internal" ? <AgentContinuation slug={slug} feature="connectors"/> : null}
      {identity.workspaceId && session.appUser.userType==="noisia_internal" && await featureEnabled("connectors",organizationId)
        ? <ConnectorStatus brandName={identity.brandName} key={identity.workspaceId} workspace={identity.workspaceId}/> : null}
      {identity.workspaceId ? (
        <SelfServiceImportManager
          requestScope={createHash("sha256").update(`${session.appUser.id}:${identity.workspaceId}`).digest("hex")}
          surface="imports"
          brandName={identity.brandName}
          processingHref={processing ? appBrandPath(slug,"sources-mentions") : undefined}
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
