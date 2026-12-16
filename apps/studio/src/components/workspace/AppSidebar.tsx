"use client";

import { usePathname } from "next/navigation";
import { LocaleSwitcher } from "@/components/i18n/LocaleSwitcher";
import { useLocale, useTranslations } from "next-intl";
import { UiNavigation, type NavigationEntry } from "@/components/ui/UiNavigation";
import {
  activeAppNavigationKey, isCurrentAppNavigationPath, type AppBrandSectionKey, type AppNavigation
} from "@/lib/navigation/app-navigation";

export function AppSidebar({
  account, activeBrandKey, agent, navigation, onNavigateBrand, pendingBrandKey = null,
}: {
  account?: {name:string; email?:string | null};
  agent?: React.ReactNode;
  activeBrandKey?: AppBrandSectionKey | null;
  navigation: AppNavigation;
  onNavigateBrand?: (key: AppBrandSectionKey) => (() => void) | undefined;
  pendingBrandKey?: AppBrandSectionKey | null;
}) {
  const pathname = usePathname();
  const t = useTranslations("App");
  const { brand, global } = navigation;
  const client = navigation.audience === "client";
  const active = brand && (pendingBrandKey ?? activeBrandKey ?? activeAppNavigationKey(brand.items, pathname));
  const globalEntries = global.map(({ key, href }) => ({
    id: key, href, label: t(`nav.global.${key}`),
    active: !brand && activeAppNavigationKey(global, pathname) === key,
    current: isCurrentAppNavigationPath(href, pathname),
  }));
  const entries: NavigationEntry[] = brand ? brand.items.map(({ key, group, href }) => ({
    id: key, href, label: t(`nav.brand.${key}`),
    parent: group && { id: group, label: t(`nav.groups.${group}`) },
    active: active === key, pending: pendingBrandKey === key,
    current: isCurrentAppNavigationPath(href, pathname), navigate: onNavigateBrand?.(key),
  })) : globalEntries;
  return <UiNavigation account={account} switchBrand={brand && !client ? t("nav.switchBrand") : undefined} agent={navigation.assistantEnabled ? agent : null} entries={entries} preference={navigation.preference} brand={brand?.name} client={client}
    label={brand ? t("nav.brandNavigation", { brand: brand.name }) : t("nav.label")}
    language={<AccountLanguage/>}
    shortcuts={[
      ...(brand && !client ? globalEntries : []),
      ...(brand && client && navigation.canSwitchBrand ? [{id:"brands",label:t("nav.switchBrand"),href:"/brands"}] : []),
      { id: "exit", label: t("signOut"), href: "/api/auth/logout" }
    ]} />;
}

export function AccountLanguage(){
  const session=useTranslations("Session");
  const locale=useLocale();
  return <LocaleSwitcher showLabel ariaLabel={session("language")} locale={locale === "en-US" ? "en-US" : "es-MX"}
      labels={{"en-US": session("languages.en-US"), "es-MX": session("languages.es-MX")}} action={async form => {
        const { setUserLocaleAction } = await import("@/app/actions/locale");
        await setUserLocaleAction(form);
      }} />;
}
