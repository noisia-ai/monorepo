import type { BrandSearch } from "@/lib/auth/app-guards";
import { canManageCorpus } from "@/lib/auth/roles";
import {canManageSources} from "@noisia/db/source-authority";
import {SourceDiscovery} from "@/components/admin/SourceDiscovery";
import { requireBrandSection } from "@/lib/auth/app-guards";
import { UiPage } from "@/components/ui/primitives/surfaces";
import { UiSheet, UiSection } from "@/components/ui/UiSheet";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { AcquisitionPlanManager } from "@/components/admin/AcquisitionPlanManager";

import { getAdminBrandWorkspaceIdentity } from "@/lib/data/admin-workspace";

export const dynamic = "force-dynamic";

export default async function BrandSourcesPage({ searchParams, params }: { searchParams: BrandSearch; params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { brand: { id }, session } = await requireBrandSection(slug, "sources", searchParams);
  const t = await getTranslations("AdminWorkspace");
  const identity = await getAdminBrandWorkspaceIdentity(session.appUser, id);
  if (!identity) notFound();
  return (
    <UiPage title={t("data.title")}>
      {identity.workspaceId ? (
        <>
        {canManageSources(session.appUser) && process.env.NOISIA_AGENT_SOURCES_ENABLED==="true"?
          <SourceDiscovery key={"discovery-"+identity.workspaceId} workspace={identity.workspaceId} timezone={identity.timezone??"UTC"}/>:null}
        <AcquisitionPlanManager
          surface="searches" brandName={identity.brandName}
          canProcess={session.appUser.userType==="noisia_internal" && canManageCorpus(session.appUser.primaryRole)}
          searchLinks={{imports:`/brands/${slug}/sources/imports`,briefs:`/brands/${slug}/briefs`,
            connectors:process.env.NOISIA_CONNECTORS_ENABLED==="true" && session.appUser.userType==="noisia_internal"}}
          key={identity.workspaceId}
          timezone={identity.timezone ?? "UTC"}
          workspaceId={identity.workspaceId}
        />
        </>
      ) : (
        <UiSheet>
          <UiSection title={t("data.workspaceMissing.title")} description={t("data.workspaceMissing.body")} />
        </UiSheet>
      )}
    </UiPage>
  );
}
