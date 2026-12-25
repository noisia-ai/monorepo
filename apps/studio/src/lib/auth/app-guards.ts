import { featureEnabled } from "@/lib/business-features";
import { notFound, redirect } from "next/navigation";

import { hasAppSession, requirePortalUser } from "@/lib/auth/guards";
import { clientBrandLinks, loadAppBrandForUser, type AppBrand } from "@/lib/data/app-brand";
import {
  appBrandPath,
  appSessionAudience,
  buildAppNavigation,
  canOpenAppBrandSection,
  isAppBrandSlug,
  type AppBrandSectionKey,
  type AppNavigation
} from "@/lib/navigation/app-navigation";

/**
 * Guards of the single app. Every page under the app calls one of these
 * itself: a layout does not run again when the person moves between sibling
 * pages, so a layout alone would not protect them. There is no middleware.
 *
 * What a person may not open answers "not found", the same as what does not
 * exist, so a client never learns that a team screen or another client's
 * brand is there.
 */
export type AppSession = Awaited<ReturnType<typeof requirePortalUser>>;

/** Anyone with a valid, active account: the team and clients. */
export async function requireAppUser(next: string) {
  const session = await requirePortalUser(next);
  if (!appSessionAudience(session.appUser)) redirect("/unauthorized");
  return session;
}

/** Only the Noisia team. A client gets "not found". */
export async function requireTeamUser(next: string) {
  const session = await requireAppUser(next);
  if (appSessionAudience(session.appUser) !== "team") notFound();
  return session;
}

/**
 * The frame around a brand's pages. It asks for the section every audience
 * may open, so it passes for anyone who may see the brand at all. It does not
 * replace the guard of each page.
 */
export async function requireBrandAccess(slug: string) {
  if (!await hasAppSession()) return null;
  return requireBrandSection(slug, "knowledge");
}

export type BrandSearch = Promise<Record<string, string | string[] | undefined>>;

export async function brandReturnPath(slug: string, section: AppBrandSectionKey, searchParams?: BrandSearch, detail?: string[]) {
  const base = detail ? appBrandPath(slug) + "/" + detail.map(encodeURIComponent).join("/") : appBrandPath(slug, section);
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(await searchParams ?? {})) {
    if (typeof value === "string") query.append(key, value);
    else for (const item of value ?? []) query.append(key, item);
  }
  return query.size ? base + "?" + query.toString() : base;
}

/**
 * One section of one brand. Checks, in this order, that the role may open
 * the section and that this person may see this brand.
 */
export async function requireBrandSection(slug: string, section: AppBrandSectionKey,
  searchParams?: BrandSearch, detail?: string[]): Promise<{
  brand: AppBrand;
  navigation: AppNavigation;
  session: AppSession;
}> {
  if (!isAppBrandSlug(slug)) notFound();
  const session = await requireAppUser(await brandReturnPath(slug, section, searchParams, detail));
  const role = session.appUser.primaryRole;
  if (!canOpenAppBrandSection(role, section)) notFound();
  const brand = await loadAppBrandForUser(session.appUser, slug);
  if (!brand) notFound();
  const navigation = buildAppNavigation({ role, brand: { slug: brand.slug, name: brand.name } });
  if (!navigation) notFound();
  if (navigation.audience === "client") {
    navigation.canSwitchBrand = (await clientBrandLinks(session.appUser)).length > 1;
  }
  navigation.assistantEnabled = process.env.NOISIA_AGENT_TOOLS_ENABLED === "true";
  navigation.questionsEnabled = navigation.assistantEnabled && await featureEnabled("questions",brand.organizationId);
  navigation.preference = await navigationPreference(session.appUser.id);
  return { session, brand, navigation };
}

/** A private per-account preference key. No email or account id in browser storage. */
export async function navigationPreference(actor: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("navigation:" + actor));
  return Array.from(new Uint8Array(digest, 0, 10), value => value.toString(16).padStart(2, "0")).join("");
}
