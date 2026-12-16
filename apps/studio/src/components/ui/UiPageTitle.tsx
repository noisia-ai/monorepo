"use client";

import { createContext, useContext, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import {
  isCurrentAppNavigationPath,
  type AppNavigation,
  type AppBrandSectionKey,
} from "@/lib/navigation/app-navigation";

const BrandFrame = createContext(false);

export function UiPageCrumbs({children}: {children: ReactNode}) {
  const inBrand = useContext(BrandFrame);
  const section = useContext(SectionTitle);
  return !inBrand && !section && children ? <nav className="ui-secondary">{children}</nav> : null;
}

const SectionTitle = createContext<string | null>(null);
const HeaderAccessory = createContext<ReactNode>(null);

export function UiPageAccessory() {
  return useContext(HeaderAccessory);
}

/** Only exact menu destinations inherit a title. A brief or a study has its own name. */
export function UiBrandSection({
  navigation,
  pathname,
  children,
}: {
  navigation: AppNavigation;
  pathname: string;
  children: ReactNode;
}) {
  const section = navigation.brand?.items.find((item) => isCurrentAppNavigationPath(item.href, pathname));
  return <BrandFrame.Provider value={!!navigation.brand}>
    <UiSectionTitleProvider section={section?.key ?? null}>{children}</UiSectionTitleProvider>
  </BrandFrame.Provider>;
}

/** In Signal the active module can change before Next updates its pathname. */
export function UiSectionTitleProvider({
  section,
  accessory,
  children,
}: {
  section: AppBrandSectionKey | null;
  accessory?: ReactNode;
  children: ReactNode;
}) {
  const t = useTranslations("App.nav.brand");
  return <SectionTitle.Provider value={section ? t(section) : null}>
    <HeaderAccessory.Provider value={accessory}>{children}</HeaderAccessory.Provider>
  </SectionTitle.Provider>;
}

export function UiPageTitle({ children }: { children: ReactNode }) {
  return useContext(SectionTitle) ?? children;
}
