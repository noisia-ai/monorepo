import {isConversationalOnboardingEnabled} from "@/lib/onboarding/onboarding-api";
import { UiSheet, UiSection } from "@/components/ui/UiSheet";
import { UiTable } from "@/components/ui/UiTable";
import { UiEmpty } from "@/components/ui/UiEmpty";
import { UiPage } from "@/components/ui/primitives/surfaces";
import { UiLinkButton } from "@/components/ui/UiButton";
import { getTranslations } from "next-intl/server";

import { requireTeamUser } from "@/lib/auth/app-guards";
import { listOrganizationsForAdmin } from "@/lib/data/team";
import { APP_NEW_BRAND_PATH } from "@/lib/navigation/app-navigation";

export const dynamic = "force-dynamic";

export default async function ClientsPage() {
  const [t] = await Promise.all([getTranslations("App.clients"), requireTeamUser("/clients")]);
  const organizations = await listOrganizationsForAdmin();

  return (
    <UiPage
      title={t("title")}
      subtitle={t("subtitle")}
      actions={isConversationalOnboardingEnabled() ?
        <UiLinkButton variant="primary" icon="add" href={APP_NEW_BRAND_PATH}>
          {t("newClient")}
        </UiLinkButton> : undefined
      }
    >
      <UiSheet>
        <UiSection title={t("listTitle", { count: organizations.length })}>
          {organizations.length === 0 ? (
            <UiEmpty>
              {t("emptyTitle")} {t("emptyBody")}
            </UiEmpty>
          ) : (
            <UiTable
              label={t("title")}
              columns={[
                { label: t("client") }, { label: t("brands"), numeric: true },
                { label: t("people"), numeric: true }, { label: t("invitations"), numeric: true },
              ]}
              rows={organizations.map(organization => ({
                key: organization.id,
                mobileSummary: t("brandCount", { count: organization.activeBrandsCount }),
                href: `/clients/${encodeURIComponent(organization.slug)}`,
                cells: [organization.displayName ?? organization.legalName, organization.activeBrandsCount,
                  organization.usersCount, organization.pendingInvitationsCount],
              }))}
            />
          )}
        </UiSection>
      </UiSheet>
    </UiPage>
  );
}
