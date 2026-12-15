"use client";

import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { type ReactNode } from "react";

import { UiBrandSection } from "@/components/ui/UiPageTitle";
import { AppSidebar } from "@/components/workspace/AppSidebar";
import {
  WorkspaceAccount,
  WorkspaceMain,
  WorkspaceProductBrand,
  WorkspaceShell,
  WorkspaceSkipLink,
  WorkspaceTopbar,
  WorkspaceTopbarActions
} from "@/components/workspace/WorkspaceShell";
import type { AppNavigation } from "@/lib/navigation/app-navigation";

export type AppShellUser = {
  email: string;
  fullName: string | null;
};

/**
 * The frame of the single app for the team and for clients. It reuses the
 * layout rules the team's shell already had, so the screens mounted inside
 * keep their look.
 */
export function AppShell({
  children,
  navigation,
  user
}: {
  children: ReactNode;
  navigation: AppNavigation;
  user: AppShellUser;
}) {
  const pathname = usePathname();
  const t = useTranslations("App");
  const name = user.fullName ?? user.email;
  const home = navigation.global[0]?.href ?? "/brands";

  return (
    <WorkspaceShell className="admin-shell app-shell ui-frame" data-shell="app">
      <WorkspaceSkipLink href="#app-content">{t("a11y.skip")}</WorkspaceSkipLink>
      <WorkspaceTopbar className="ui-frame-top">
        <WorkspaceProductBrand href={home} />
        <WorkspaceTopbarActions>
          <WorkspaceAccount label={initials(name)} name={name} />
        </WorkspaceTopbarActions>
      </WorkspaceTopbar>

      <AppSidebar navigation={navigation} />
      <WorkspaceMain className="admin-shell__main ui-frame-main" id="app-content">
        <div className="admin-shell__content" data-width={pathname.includes("/settings/") || pathname === "/settings" ? "settings"
          : pathname.startsWith("/new/") ? "form" : undefined}>
          <UiBrandSection navigation={navigation} pathname={pathname}>{children}</UiBrandSection>
        </div>
      </WorkspaceMain>
    </WorkspaceShell>
  );
}

function initials(value: string) {
  return value.split(/\s+/u).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join("") || "N";
}
