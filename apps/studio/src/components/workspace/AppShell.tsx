"use client";

import { usePathname, useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { type ReactNode } from "react";

import { UiBrandSection } from "@/components/ui/UiPageTitle";
import { AppSidebar,AccountLanguage } from "@/components/workspace/AppSidebar";
import { UiTopbar } from "@/components/ui/UiNavigation";
import { WorkspaceMain, WorkspaceShell, WorkspaceSkipLink } from "@/components/workspace/WorkspaceShell";
import { UiBrandTabs } from "@/components/ui/UiProcess";
import { activeAppNavigationKey, type AppNavigation } from "@/lib/navigation/app-navigation";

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
  preview,
  user
}: {
  children: ReactNode;
  navigation: AppNavigation;
  preview?: ReactNode;
  user: AppShellUser;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const t = useTranslations("App");
  const name = user.fullName ?? user.email;
  const home = navigation.global[0]?.href ?? "/brands";

  return (
    <WorkspaceShell className="admin-shell app-shell ui-frame" data-shell="app">
      <WorkspaceSkipLink href="#app-content">{t("a11y.skip")}</WorkspaceSkipLink>
      <UiTopbar preview={preview} language={<AccountLanguage/>} email={user.email} home={home} person={name} navigation={navigation} />
      <AppSidebar account={{name, email:user.email}} navigation={navigation} />
      <WorkspaceMain className="admin-shell__main ui-frame-main" id="app-content">
        <div className="admin-shell__content" data-width={pathname.includes("/settings/") || pathname === "/settings" ? "settings"
          : pathname.startsWith("/new/") ? "form" : undefined}>
          <UiBrandTabs navigation={navigation} pathname={pathname} select={href => router.push(href)} active={navigation.brand && activeAppNavigationKey(navigation.brand.items,pathname)} />
          <UiBrandSection navigation={navigation} pathname={pathname}>{children}</UiBrandSection>
        </div>
      </WorkspaceMain>
    </WorkspaceShell>
  );
}
