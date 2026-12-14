"use client";

import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { List } from "@phosphor-icons/react";
import { type ReactNode, useEffect, useState } from "react";

import { UiBrandSection } from "@/components/ui/UiPageTitle";
import { AppSidebar } from "@/components/workspace/AppSidebar";
import {
  WorkspaceAccount,
  WorkspaceGlobalSidebar,
  WorkspaceMain,
  WorkspaceOverlay,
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
  const [navigationOpen, setNavigationOpen] = useState(false);
  const name = user.fullName ?? user.email;
  const home = navigation.global[0]?.href ?? "/brands";

  useEffect(() => {
    setNavigationOpen(false);
  }, [pathname]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setNavigationOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <WorkspaceShell
      className={`admin-shell app-shell${navigationOpen ? " admin-shell--nav-open" : ""}`}
      data-shell="app"
    >
      <WorkspaceSkipLink href="#app-content">{t("a11y.skip")}</WorkspaceSkipLink>
      <WorkspaceTopbar className="admin-shell__topbar app-shell__topbar">
        <button
          aria-controls="app-navigation"
          aria-expanded={navigationOpen}
          aria-label={t("nav.open")}
          className="admin-shell__mobile-menu"
          onClick={() => setNavigationOpen((open) => !open)}
          type="button"
        >
          <List aria-hidden size={19} weight="bold" />
        </button>
        <WorkspaceProductBrand href={home} />
        <WorkspaceTopbarActions>
          <WorkspaceAccount label={initials(name)} name={name} />
        </WorkspaceTopbarActions>
      </WorkspaceTopbar>

      <WorkspaceGlobalSidebar
        aria-label={t("nav.label")}
        className="admin-shell__global-sidebar"
        id="app-navigation"
      >
        <AppSidebar navigation={navigation} />
      </WorkspaceGlobalSidebar>

      <WorkspaceOverlay
        aria-hidden={!navigationOpen}
        aria-label={t("nav.close")}
        className="admin-shell__nav-scrim"
        onClick={() => setNavigationOpen(false)}
        tabIndex={navigationOpen ? 0 : -1}
      />

      <WorkspaceMain className="admin-shell__main" id="app-content">
        <div className="admin-shell__content">
          <UiBrandSection navigation={navigation} pathname={pathname}>{children}</UiBrandSection>
        </div>
      </WorkspaceMain>
    </WorkspaceShell>
  );
}

function initials(value: string) {
  return value.split(/\s+/u).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join("") || "N";
}
