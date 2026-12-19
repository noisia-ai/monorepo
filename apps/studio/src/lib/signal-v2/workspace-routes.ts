import { appBrandPath } from "@/lib/navigation/app-navigation";

/**
 * Where each module of the listening workspace lives. The same screen is
 * mounted under the old Signal address and under the single app, so the
 * screen asks this file for its addresses instead of writing them itself.
 */
export type SignalWorkspaceRouteModule = "monitoring" | "mentions" | "topics" | "study" | "settings";

export type SignalWorkspaceRoutes = {
  kind: "signal" | "app";
  mentions: string;
  monitoring: string;
  /** The app has no client settings page yet; the old address keeps it. */
  settings: string | null;
  study: string;
  topics: string;
};

export function signalWorkspaceRoutes(workspaceSlug: string): SignalWorkspaceRoutes {
  const base = `/signal/${workspaceSlug}`;
  return {
    kind: "signal",
    monitoring: base,
    mentions: `${base}/mentions`,
    topics: `${base}/topics-narratives`,
    study: `${base}/reports/triggers-barriers`,
    settings: `${base}/settings`
  };
}

export function appBrandWorkspaceRoutes(brandSlug: string): SignalWorkspaceRoutes {
  return {
    kind: "app",
    monitoring: appBrandPath(brandSlug, "knowledge"),
    mentions: appBrandPath(brandSlug, "knowledge-mentions"),
    topics: appBrandPath(brandSlug, "knowledge-topics"),
    study: appBrandPath(brandSlug, "deliverables"),
    settings: null
  };
}

export function signalWorkspaceModuleHref(
  routes: SignalWorkspaceRoutes,
  module: SignalWorkspaceRouteModule,
  query: URLSearchParams
) {
  const pathname = module === "settings" ? routes.settings ?? routes.monitoring : routes[module];
  const search = query.toString();
  return search ? `${pathname}?${search}` : pathname;
}

/**
 * The section an empty workspace is drawn under. The app's Studies page stays Studies when Signal has nothing to
 * serve: read as Monitoring, it drew Monitoring's «no data yet» over the brand's list of studies.
 */
export function signalEmptyWorkspaceModule<Module extends string>(studiesPage: boolean, activeModule: Module) {
  return studiesPage ? "study" as const : activeModule;
}

export function isSignalWorkspaceStudyPathname(pathname: string) {
  return pathname.endsWith("/reports/triggers-barriers") || pathname.endsWith("/studies");
}

export function signalWorkspaceModuleFromPathname(
  pathname: string
): "monitoring" | "mentions" | "topics" | "settings" {
  if (pathname.endsWith("/mentions")) return "mentions";
  if (pathname.endsWith("/topics-narratives") || pathname.endsWith("/listening/topics")) return "topics";
  if (!pathname.startsWith("/brands/") && pathname.endsWith("/settings")) return "settings";
  return "monitoring";
}
