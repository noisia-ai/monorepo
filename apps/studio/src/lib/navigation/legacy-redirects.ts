import { notFound, redirect } from "next/navigation";

import { requirePortalUser } from "@/lib/auth/guards";
import { loadAppBrandSlugById } from "@/lib/data/app-brand";
import { resolveLegacyOutputSignalWorkspaceForUser, resolveSignalWorkspaceForUser } from "@/lib/data-os/signal-workspace";
import {
  appSessionAudience,
  canOpenAppBrandSection,
  type AppBrandSectionKey
} from "@/lib/navigation/app-navigation";
import { appBrandPathWithSearch, appSectionForLegacySignalWorkspace } from "@/lib/navigation/legacy-routes";

type SearchParams = Record<string, string | string[] | undefined>;

/**
 * Sends an old `/signal/[workspace]` address to the same screen inside the
 * app. It returns without doing anything when the workspace is not a brand's
 * (a theme has no home in the app yet) or cannot be resolved, so the old
 * screen keeps answering exactly as before.
 */
export async function redirectLegacySignalWorkspace(
  workspaceSlug: string,
  rest: string,
  searchParams: SearchParams | Promise<SearchParams> = {}
) {
  const section = rest === "/settings" ? "brand-settings" : appSectionForLegacySignalWorkspace(rest);
  if (!section) return;
  const session = await requirePortalUser(`/signal/${encodeURIComponent(workspaceSlug)}${rest}`);
  const output = await resolveLegacyOutputSignalWorkspaceForUser(session.appUser, workspaceSlug);
  const workspace = output ?? await resolveSignalWorkspaceForUser(session.appUser, { workspaceSlug });
  if (!workspace || workspace.subject.type !== "brand") return;
  await redirectLegacyBrand(session.appUser, workspace.subject.id, section, searchParams);
}

/**
 * The second half, for an old screen that already knows which brand it shows.
 * A person whose role may not open that section in the app gets "not found":
 * the old screen is no longer a side door to it.
 */
export async function redirectLegacyBrand(
  user: { id: string; primaryRole: string; userType: string },
  brandId: string,
  section: AppBrandSectionKey,
  searchParams: SearchParams | Promise<SearchParams> = {}
) {
  if (!appSessionAudience(user)) return;
  const slug = await loadAppBrandSlugById(brandId, user.id);
  if (!slug) return;
  if (!canOpenAppBrandSection(user.primaryRole, section)) notFound();
  redirect(appBrandPathWithSearch(slug, section, await searchParams));
}
