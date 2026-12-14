import { requireBrandSection } from "@/lib/auth/app-guards";

import { UiPage } from "@/components/ui/primitives/surfaces";
import { UiLinkButton } from "@/components/ui/UiButton";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { AdminBrandMentionsManager } from "@/components/admin/AdminBrandMentionsManager";
import { requireStudioUser } from "@/lib/auth/guards";
import { getAdminBrandWorkspace } from "@/lib/data/admin-workspace";

export const dynamic = "force-dynamic";
export default async function BrandSourceMentionsPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const {
    brand: { id },
  } = await requireBrandSection(slug, "sources-mentions");
  const [t, session] = await Promise.all([
    getTranslations("AdminWorkspace"),
    requireStudioUser(`/studio/brands/${id}/data/mentions`),
  ]);
  const workspace = await getAdminBrandWorkspace(session.appUser, id);
  if (!workspace?.summary.workspaceId) notFound();

  return (
    <UiPage
      title={t("data.mentions.title")}
      crumbs={workspace.summary.brandName + " · " + t("data.eyebrow")}
      subtitle={t("data.mentions.subtitle")}
      actions={
        <UiLinkButton href={`/studio/brands/${id}/data/review`}>{t("data.actions.openReview")}</UiLinkButton>
      }
    >
      <AdminBrandMentionsManager
        coverageFrom={workspace.summary.coverageFrom}
        coverageThrough={workspace.summary.coverageThrough}
        reviewHref={`/studio/brands/${id}/data/review`}
        workspaceId={workspace.summary.workspaceId}
      />
    </UiPage>
  );
}
