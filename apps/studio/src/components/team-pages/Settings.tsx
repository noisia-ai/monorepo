import { canConfigure } from "@/lib/business-features";
import { UiPage } from "@/components/ui/primitives/surfaces";
import { UiLinkButton } from "@/components/ui/UiButton";
import { UiTag } from "@/components/ui/UiTag";
import { UiSheet, UiSection, UiProperties, UiProperty } from "@/components/ui/UiSheet";
import { getLocale, getTranslations } from "next-intl/server";

import { setUserLocaleAction } from "@/app/actions/locale";

import { LocaleSwitcher } from "@/components/i18n/LocaleSwitcher";
import { requireStudioUser } from "@/lib/auth/guards";
import { canManageTeam } from "@/lib/auth/roles";
import { signalOperationalReadMode } from "@/lib/data-os/signal-operational-read-scope";
import { isAppLocale } from "@/i18n/locales";

export default async function AdminSettingsPage() {
  const [t, team, sessionT, localeValue, session] = await Promise.all([
    getTranslations("AdminWorkspace"),
    getTranslations("Team"),
    getTranslations("Session"),
    getLocale(),
    requireStudioUser("/settings")
  ]);
  const locale = isAppLocale(localeValue) ? localeValue : "es-MX";
  const role = session.appUser.primaryRole;
  return (
    <UiPage
      title={t("globalSettings.title")}
      actions={canConfigure(session.appUser) ? <UiLinkButton href="/settings/noisia">{t("globalSettings.account")}</UiLinkButton> : null}
      subtitle={t("globalSettings.subtitle")}
      crumbs={t("globalSettings.eyebrow")}
    >
      <UiSheet>
        <UiSection
          title={t("globalSettings.general.title")}
          description={t("globalSettings.general.subtitle")}
        >
          <UiProperties>
            <UiProperty label={t("globalSettings.general.language")}>
              <LocaleSwitcher
                action={setUserLocaleAction}
                ariaLabel={t("globalSettings.general.language")}
                labels={{ "es-MX": sessionT("languages.es-MX"), "en-US": sessionT("languages.en-US") }}
                locale={locale}
              />
              {t("globalSettings.general.languageHint")}
            </UiProperty>
            <UiProperty
              label={t("globalSettings.permissions.title")}
              action={
                canManageTeam(session.appUser.primaryRole) ? (
                  <UiLinkButton href="/team" iconAfter="arrow-right">
                    {t("globalSettings.permissions.manage")}
                  </UiLinkButton>
                ) : null
              }
            >
              {/* A person reads the name of their role and what it lets them do, not its key. */}
              <UiTag>{team.has(`roles.${role}`) ? team(`roles.${role}`) : role}</UiTag>
              {team.has(`roleCatalog.descriptions.${role}`) ? team(`roleCatalog.descriptions.${role}`) : t("globalSettings.permissions.subtitle")}
            </UiProperty>
          </UiProperties>
        </UiSection>
      </UiSheet>
    </UiPage>
  );
}

export async function ServingStatus() {
  const t = await getTranslations("AdminWorkspace");
  const readMode = signalOperationalReadMode();
  return (
    <UiSheet>
        <UiSection
          title={t("globalSettings.serving.title")}
          description={t("globalSettings.serving.subtitle")}
        >
          <UiProperties>
            <UiProperty label={t("globalSettings.serving.readMode")}>
              <UiTag tone={readMode === "governed" ? "positive" : "warning"}>
                {t(`topbar.readMode.${readMode}`)}
              </UiTag>
              {t("globalSettings.serving.readModeHint")}
            </UiProperty>
            <UiProperty label={t("globalSettings.serving.scope")}>
              <UiTag>{t("globalSettings.serving.brand")}</UiTag>
              {t("globalSettings.serving.scopeHint")}
            </UiProperty>
            <UiProperty label={t("globalSettings.serving.rollback")}>
              {t("globalSettings.serving.rollbackValue")}
            </UiProperty>
            <UiProperty label={t("globalSettings.serving.exploration")}>
              {t("globalSettings.serving.deferred")}
            </UiProperty>
          </UiProperties>
        </UiSection>
    </UiSheet>
  );
}
