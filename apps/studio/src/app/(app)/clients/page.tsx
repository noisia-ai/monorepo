import {isConversationalOnboardingEnabled} from "@/lib/onboarding/onboarding-api";
import { UiSheet, UiSection } from "@/components/ui/UiSheet";
import { UiList } from "@/components/ui/UiList";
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
      crumbs={t("eyebrow")}
      actions={isConversationalOnboardingEnabled() ?
        <UiLinkButton variant="primary" icon="add" href={APP_NEW_BRAND_PATH}>
          {t("newBrand")}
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
            <UiList
              label={t("title")}
              items={organizations.map((organization) => ({
                id: organization.id,
                title: organization.displayName ?? organization.legalName,
                description: t("brandCount", { count: organization.activeBrandsCount }),
                href: `/clients/${encodeURIComponent(organization.slug)}`,
                trailing: t("open"),
              }))}
            />
          )}
        </UiSection>
      </UiSheet>
    </UiPage>
  );
}
