import { UserCircle } from "@phosphor-icons/react/dist/ssr";
import { listBrandAccessAuditV1, listBrandClientAccessV1 } from "@noisia/db";
import { getTranslations } from "next-intl/server";

import { BrandAccessManager } from "@/components/access/BrandAccessManager";
import { AdminWorkspaceHeader } from "@/components/admin/AdminWorkspacePrimitives";
import { requireBrandSection } from "@/lib/auth/app-guards";
import { pool } from "@/lib/db";

export const dynamic = "force-dynamic";

/** Who of the client can see this brand: the people, the pending invitations and the log of every change. */
export default async function BrandAccessPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { brand, session } = await requireBrandSection(slug, "access");
  const scope = { database: pool, brand_id: brand.id, actor_user_id: session.appUser.id };
  const [t, access, log] = await Promise.all([getTranslations("BrandAccess"), listBrandClientAccessV1(scope), listBrandAccessAuditV1(scope)]);

  return (
    <div className="admin-workspace-page">
      <AdminWorkspaceHeader
        eyebrow={t("eyebrow", { brand: brand.name })}
        icon={<UserCircle aria-hidden size={21} weight="fill" />}
        subtitle={t("subtitle", { organization: access.organization.name })}
        title={t("title")}
      />
      <BrandAccessManager access={access} brandId={brand.id} log={log} />
    </div>
  );
}
