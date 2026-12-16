"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  ArrowLeft,
  Buildings,
  ClipboardText,
  Database,
  FileText,
  Gauge,
  Gear,
  Pulse,
  SlidersHorizontal,
  Tag,
  UserCircle,
  UsersThree
} from "@phosphor-icons/react";
import { Fragment, type ReactNode } from "react";

import { WorkspaceNavLink, WorkspaceNavigation } from "@/components/workspace/WorkspaceShell";
import {
  activeAppNavigationKey,
  isCurrentAppNavigationPath,
  type AppBrandSectionKey,
  type AppGlobalNavigationKey,
  type AppNavigation
} from "@/lib/navigation/app-navigation";

// Icons are built when the sidebar renders, not when the file loads, so the
// tests that load the listening workspace without a browser can import it.
function globalIcon(key: AppGlobalNavigationKey): ReactNode {
  if (key === "clients") return <Buildings />;
  if (key === "brands") return <Tag />;
  if (key === "team") return <UsersThree />;
  return <Gear />;
}

function brandIcon(key: AppBrandSectionKey): ReactNode {
  if (key === "overview") return <Gauge />;
  if (key === "briefs") return <ClipboardText />;
  if (key === "sources") return <Database />;
  if (key === "knowledge") return <Pulse />;
  if (key === "deliverables") return <FileText />;
  if (key === "access") return <UserCircle />;
  if (key === "brand-settings") return <SlidersHorizontal />;
  return undefined;
}

/**
 * The one sidebar of the app. The server decides which items exist and hands
 * them over as `navigation`; this component only draws them. The listening
 * workspace, which changes module without a page load, passes its own
 * handlers for the sections it owns.
 */
export function AppSidebar({
  activeBrandKey,
  navigation,
  onNavigateBrand,
  pendingBrandKey = null
}: {
  activeBrandKey?: AppBrandSectionKey | null;
  navigation: AppNavigation;
  onNavigateBrand?: (key: AppBrandSectionKey) => (() => void) | undefined;
  pendingBrandKey?: AppBrandSectionKey | null;
}) {
  const pathname = usePathname();
  const t = useTranslations("App");
  const { brand, global } = navigation;
  const globalActive = brand ? null : activeAppNavigationKey(global, pathname);
  const brandActive = brand
    ? activeBrandKey === undefined ? activeAppNavigationKey(brand.items, pathname) : activeBrandKey
    : null;
  const home = global[0]?.href ?? "/brands";

  const foot = (
    <div className="app-nav__foot">
      <small>{t(`audience.${navigation.audience}`)}</small>
      <Link href="/api/auth/logout" prefetch={false}>{t("signOut")}</Link>
    </div>
  );

  if (!brand) {
    return (
      <>
        <WorkspaceNavigation aria-label={t("nav.label")} className="app-nav">
          {global.map((item) => (
            <WorkspaceNavLink
              active={globalActive === item.key}
              current={isCurrentAppNavigationPath(item.href, pathname)}
              href={item.href}
              icon={globalIcon(item.key)}
              key={item.key}
              label={t(`nav.global.${item.key}`)}
            />
          ))}
        </WorkspaceNavigation>
        {foot}
      </>
    );
  }

  return (
    <>
      <div className="app-nav__brand">
        <Link className="app-nav__back" href={home} prefetch={false}>
          <ArrowLeft aria-hidden size={13} />
          {t(navigation.audience === "team" ? "nav.backToClients" : "nav.backToBrands")}
        </Link>
        <small>{t("nav.brandLabel")}</small>
        <strong title={brand.name}>{brand.name}</strong>
      </div>
      <WorkspaceNavigation aria-label={t("nav.brandNavigation", { brand: brand.name })} className="app-nav">
        {brand.items.map((item, index) => (
          <Fragment key={item.key}>
          {item.group && item.group !== brand.items[index - 1]?.group ? (
            <strong>{t(`nav.groups.${item.group}`)}</strong>
          ) : null}
          <WorkspaceNavLink
            active={(pendingBrandKey ?? brandActive) === item.key}
            className={item.group ? "app-nav__link--nested" : undefined}
            current={isCurrentAppNavigationPath(item.href, pathname)}
            href={item.href}
            icon={item.group ? undefined : brandIcon(item.key)}
            key={item.key}
            label={t(`nav.brand.${item.key}`)}
            onNavigate={onNavigateBrand?.(item.key)}
            pending={pendingBrandKey === item.key}
          />
          </Fragment>
        ))}
      </WorkspaceNavigation>
      {navigation.audience === "team" ? (
        <nav aria-label={t("nav.label")} className="app-nav__footer">
          {global.filter((item) => item.key !== "clients").map((item) => (
            <WorkspaceNavLink
              href={item.href}
              icon={globalIcon(item.key)}
              key={item.key}
              label={t(`nav.global.${item.key}`)}
            />
          ))}
        </nav>
      ) : null}
      {foot}
    </>
  );
}
