import { requireBrandSection } from "@/lib/auth/app-guards";
import { UiPage } from "@/components/ui/primitives/surfaces";
import { UiSheet, UiSection } from "@/components/ui/UiSheet";
import { appBrandPath } from "@/lib/navigation/app-navigation";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { SelfServiceImportManager } from "@/components/admin/SelfServiceImportManager";

import { getAdminBrandWorkspaceIdentity } from "@/lib/data/admin-workspace";

export const dynamic = "force-dynamic";

export default async function BrandSourcesPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { brand: { id }, session } = await requireBrandSection(slug, "sources");
  const t = await getTranslations("AdminWorkspace");
  const identity = await getAdminBrandWorkspaceIdentity(session.appUser, id);
  if (!identity) notFound();
  return (
    <UiPage title={t("data.title")}>
      {identity.workspaceId ? (
        <SelfServiceImportManager
          surface="searches"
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
