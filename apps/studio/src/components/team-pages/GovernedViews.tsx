import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";

import { GovernedViewsManager } from "@/components/admin/GovernedViewsManager";
import { UiSection } from "@/components/ui/UiSheet";
import { requireStudioUser } from "@/lib/auth/guards";
import { getAdminBrandWorkspace } from "@/lib/data/admin-workspace";
import { loadSignalGovernedViewsProductPreflightV1 } from "@/lib/data-os/signal-governed-view-orchestrator";
import { resolveSignalWorkspaceForUser } from "@/lib/data-os/signal-workspace";
import { pool } from "@/lib/db";

export default async function GovernedViewsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [t, session] = await Promise.all([
    getTranslations("AdminWorkspace.data.governedViews"),
    requireStudioUser(`/go/brand/${id}/data/mentions`)
  ]);
  if (session.appUser.userType !== "noisia_internal") notFound();
  const admin = await getAdminBrandWorkspace(session.appUser, id);
  if (!admin?.summary.workspaceId) return null;
  const workspace = await resolveSignalWorkspaceForUser(session.appUser, { workspaceId: admin.summary.workspaceId });
  if (!workspace) return null;
  const preflight = await loadSignalGovernedViewsProductPreflightV1({
    queryable: pool, workspace, actor: session.appUser
  });
  return (
    <UiSection title={t("title")}>
      <GovernedViewsManager initial={preflight} workspaceId={workspace.id} />
    </UiSection>
  );
}
