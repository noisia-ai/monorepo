import { canAccessStudio, canManageTeam, defaultAuthenticatedPath, normalizeRole } from "@/lib/auth/roles";

/**
 * The single app: Clients -> Brand -> sections. This file is the one place
 * that says which sections exist and who may open them. The sidebar and the
 * page guards both read it, so what a role sees and what a role may open
 * cannot drift apart.
 */
export type AppAudience = "team" | "everyone";

export type AppGlobalNavigationKey = "clients" | "brands" | "team" | "settings";

export type AppBrandSectionKey =
  | "overview"
  | "briefs"
  | "sources"
  | "sources-mentions"
  | "knowledge"
  | "knowledge-topics"
  | "knowledge-mentions"
  | "knowledge-setup"
  | "deliverables"
  | "deliverables-manage"
  | "access"
  | "brand-settings"
  | "brand-context";

export type AppNavigationItem<Key extends string> = {
  depth?: 1;
  href: string;
  key: Key;
};

export type AppNavigation = {
  audience: "team" | "client";
  brand: null | {
    items: Array<AppNavigationItem<AppBrandSectionKey>>;
    name: string;
    slug: string;
  };
  global: Array<AppNavigationItem<AppGlobalNavigationKey>>;
};

type AppBrandSection = {
  audience: AppAudience;
  depth?: 1;
  key: AppBrandSectionKey;
  path: string;
};

export const APP_BRAND_SECTIONS: readonly AppBrandSection[] = [
  { key: "overview", path: "", audience: "team" },
  { key: "briefs", path: "/briefs", audience: "team" },
  { key: "sources", path: "/sources", audience: "team" },
  { key: "sources-mentions", path: "/sources/mentions", audience: "team", depth: 1 },
  { key: "knowledge", path: "/knowledge", audience: "everyone" },
  { key: "knowledge-topics", path: "/knowledge/topics", audience: "everyone", depth: 1 },
  { key: "knowledge-mentions", path: "/knowledge/mentions", audience: "everyone", depth: 1 },
  { key: "knowledge-setup", path: "/knowledge/setup", audience: "team", depth: 1 },
  { key: "deliverables", path: "/deliverables", audience: "everyone" },
  { key: "deliverables-manage", path: "/deliverables/manage", audience: "team", depth: 1 },
  { key: "access", path: "/access", audience: "team" },
  { key: "brand-settings", path: "/settings", audience: "team" },
  { key: "brand-context", path: "/settings/brand-context", audience: "team", depth: 1 }
];

const BRAND_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u;

/**
 * Where a brand is created. It is not under `/brands/`, where every word is a
 * brand's address: a brand called "new" must still open its own pages.
 */
export const APP_NEW_BRAND_PATH = "/new/brand";

export function isAppBrandSlug(value: string) {
  return value.length <= 80 && BRAND_SLUG_PATTERN.test(value);
}

export function appBrandSection(key: AppBrandSectionKey) {
  const section = APP_BRAND_SECTIONS.find((item) => item.key === key);
  if (!section) throw new Error(`Unknown app brand section: ${key}`);
  return section;
}

export function appBrandPath(slug: string, key: AppBrandSectionKey = "overview") {
  return `/brands/${encodeURIComponent(slug)}${appBrandSection(key).path}`;
}

/** Team means an internal Noisia role. Every other valid role is a client. */
export function appAudienceForRole(role: string): "team" | "client" | null {
  if (!normalizeRole(role)) return null;
  return canAccessStudio(role) ? "team" : "client";
}

/**
 * The role decides which screens exist and the user type decides which data
 * the loaders return. They are written together and must agree; a session
 * where they do not has no audience and opens nothing.
 */
export function appSessionAudience(user: { primaryRole: string; userType: string }) {
  const audience = appAudienceForRole(user.primaryRole);
  if (!audience) return null;
  return (audience === "team") === (user.userType === "noisia_internal") ? audience : null;
}

export function canOpenAppBrandSection(role: string, key: AppBrandSectionKey) {
  const audience = appAudienceForRole(role);
  if (!audience) return false;
  return appBrandSection(key).audience === "everyone" || audience === "team";
}

export function appHomePath(role: string) {
  return defaultAuthenticatedPath(role);
}

export function buildAppNavigation(args: {
  brand?: { name: string; slug: string } | null;
  role: string;
}): AppNavigation | null {
  const audience = appAudienceForRole(args.role);
  if (!audience) return null;
  const global: AppNavigation["global"] = audience === "team"
    ? [
        { key: "clients", href: "/clients" },
        { key: "brands", href: "/brands" },
        ...(canManageTeam(args.role) ? [{ key: "team" as const, href: "/team" }] : []),
        { key: "settings", href: "/settings" }
      ]
    : [{ key: "brands", href: "/brands" }];
  const brand = args.brand
    ? {
        name: args.brand.name,
        slug: args.brand.slug,
        items: APP_BRAND_SECTIONS
          .filter((section) => canOpenAppBrandSection(args.role, section.key))
          .map((section) => ({
            key: section.key,
            href: appBrandPath(args.brand!.slug, section.key),
            ...(section.depth ? { depth: section.depth } : {})
          }))
      }
    : null;
  return { audience, global, brand };
}

/** The item whose href is the longest prefix of the current path. */
export function activeAppNavigationKey<Key extends string>(
  items: Array<AppNavigationItem<Key>>,
  pathname: string
): Key | null {
  let best: AppNavigationItem<Key> | null = null;
  for (const item of items) {
    const matches = pathname === item.href || pathname.startsWith(`${item.href}/`);
    if (matches && (!best || item.href.length > best.href.length)) best = item;
  }
  return best?.key ?? null;
}

/**
 * Whether a link points at the very page on screen, as opposed to a page
 * under it. A link that is only an ancestor stays highlighted but must still
 * take the person back to it.
 */
export function isCurrentAppNavigationPath(href: string, pathname: string) {
  return (pathname.replace(/\/+$/u, "") || "/") === (href.replace(/\/+$/u, "") || "/");
}
