import { StudioMessages } from "@/i18n/StudioMessages";
import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import "@/app/signal-v2/signal-v2.css";
import { ClientBrandWorkspaceShell } from "@/components/brands/ClientBrandWorkspaceShell";
import { requirePortalUser } from "@/lib/auth/guards";
import { loadClientBrandWorkspaceEntryV1 } from "@/lib/data-os/workspace-management-entry";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function ClientBrandManagementLayout({ params, children }: {
  params: Promise<{ outputId: string }>; children: ReactNode;
}) {
  const { outputId } = await params;
  const session = await requirePortalUser(`/signal/${encodeURIComponent(outputId)}/manage/topics`);
  const entry = await loadClientBrandWorkspaceEntryV1(session.appUser, outputId);
  if (!entry) notFound();
  return <StudioMessages team={session.appUser.userType==="noisia_internal"}><ClientBrandWorkspaceShell key={entry.requestScope} entry={{ name: entry.name, navigation: entry.navigation,
    requestScope: entry.requestScope, canManageBrandContext: entry.canManageBrandContext }}
    userName={session.appUser.fullName ?? session.appUser.email ?? "Noisia"}>{children}</ClientBrandWorkspaceShell></StudioMessages>;
}
