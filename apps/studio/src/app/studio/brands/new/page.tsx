import Link from "next/link";
import { ArrowLeft, Buildings } from "@phosphor-icons/react/dist/ssr";
import { BRAND_INTAKE_AGENT_SPENDER_ROLES_V1 } from "@noisia/db";
import { getTranslations } from "next-intl/server";

import { AdminWorkspaceHeader } from "@/components/admin/AdminWorkspacePrimitives";
import { BrandOsForm } from "@/components/brands/BrandOsForm";
import { requireStudioUser } from "@/lib/auth/guards";

export const dynamic = "force-dynamic";

export default async function NewBrandPage() {
  const [t, tBrandOs] = await Promise.all([
    getTranslations("AdminWorkspace"),
    getTranslations("BrandOs")
  ]);
  const session = await requireStudioUser("/studio/brands/new");
  const mfpOptInAllowed = process.env.NOISIA_MENTION_FACETS_ENABLED === "true"
    && ["noisia_admin","founder","admin"].includes(session.appUser.primaryRole);

  // The research of a brand is a paid call: it is offered to those who may spend. The receipts decide again on the server.
  const agentSpendAllowed = (BRAND_INTAKE_AGENT_SPENDER_ROLES_V1 as readonly string[]).includes(session.appUser.primaryRole);

  return (
    <div className="admin-workspace-page admin-workspace-page--form">
      <AdminWorkspaceHeader
        actions={(
          <Link className="admin-button" href="/studio/brands" prefetch={false}>
            <ArrowLeft aria-hidden size={14} />{tBrandOs("new.back")}
          </Link>
        )}
        eyebrow={t("createBrand.eyebrow")}
        icon={<Buildings aria-hidden size={21} weight="fill" />}
        subtitle={tBrandOs("new.subtitle")}
        title={tBrandOs("new.title")}
      />
      <BrandOsForm agentSpendAllowed={agentSpendAllowed} mfpOptInAllowed={mfpOptInAllowed} />
    </div>
  );
}
