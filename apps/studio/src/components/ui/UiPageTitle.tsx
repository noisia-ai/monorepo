"use client";

import { createContext, useContext, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import {
  isCurrentAppNavigationPath,
  type AppNavigation,
  type AppBrandSectionKey,
} from "@/lib/navigation/app-navigation";

const SectionTitle = createContext<string | null>(null);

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
  return <UiSectionTitleProvider section={section?.key ?? null}>{children}</UiSectionTitleProvider>;
}

/** In Signal the active module can change before Next updates its pathname. */
export function UiSectionTitleProvider({
  section,
  children,
}: {
  section: AppBrandSectionKey | null;
  children: ReactNode;
}) {
  const t = useTranslations("App.nav.brand");
  return <SectionTitle.Provider value={section ? t(section) : null}>{children}</SectionTitle.Provider>;
}

export function UiPageTitle({ children }: { children: ReactNode }) {
  return useContext(SectionTitle) ?? children;
}
