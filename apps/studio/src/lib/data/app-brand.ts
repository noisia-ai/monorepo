import { findAppBrand, findAppBrandSlug, listAppBrandLinks } from "@noisia/db/studio-brand-access";
import { cache } from "react";
import { isAppBrandSlug } from "@/lib/navigation/app-navigation";
import type { ResolvedSignalWorkspace, SignalWorkspaceUser } from "@/lib/data-os/signal-workspace";

/**
 * A brand as the single app addresses it: by `brands.slug`, which is unique
 * across the whole database. A workspace slug is not, so it is never used in
 * an app address.
 */
export type AppBrand = {
  id: string;
  name: string;
  organizationId: string;
  organizationName: string;
  organizationSlug: string;
  slug: string;
  workspace: null | { id: string; slug: string; timezone: string; status: string };
};

export type AppBrandRow = {
  id: string;
  name: string;
  organizationId: string;
  organizationName: string;
  organizationSlug: string;
  slug: string;
  workspaceId: string | null;
};

export interface AppBrandStore {
  loadBrandBySlug(slug: string, actorId: string): Promise<AppBrandRow | null>;
  resolveWorkspace(
    user: SignalWorkspaceUser,
    workspaceId: string
  ): Promise<Pick<ResolvedSignalWorkspace, "id" | "slug" | "status" | "timezone" | "organizationId" | "subject"> | null>;
}

/**
 * Returns the brand only when this user may see it. A brand that does not
 * exist and a brand the user may not see give the same answer, so the app
 * never confirms that another client's brand exists.
 *
 * The team sees every brand. A client sees a brand only through its active
 * workspace, under the same rule Signal already applies: same organization
 * and a grant in `user_brand_access` that has not been revoked.
 */
export async function loadAppBrandWithStore(
  store: AppBrandStore,
  user: SignalWorkspaceUser,
  slug: string
): Promise<AppBrand | null> {
  if (!isAppBrandSlug(slug)) return null;
  const row = await store.loadBrandBySlug(slug, user.id);
  if (!row) return null;
  const isTeam = user.userType === "noisia_internal";
  if (!isTeam && (!user.organizationId || user.organizationId !== row.organizationId)) return null;
  const resolved = row.workspaceId ? await store.resolveWorkspace(user, row.workspaceId) : null;
  const workspace = resolved
    && resolved.subject.type === "brand"
    && resolved.subject.id === row.id
    && resolved.organizationId === row.organizationId
    ? { id: resolved.id, slug: resolved.slug, timezone: resolved.timezone, status: resolved.status }
    : null;
  if (!isTeam && workspace?.status !== "active") return null;
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    organizationId: row.organizationId,
    organizationName: row.organizationName,
    organizationSlug: row.organizationSlug,
    workspace
  };
}

export const loadAppBrandForUser = cache((user: SignalWorkspaceUser, slug: string) =>
  loadAppBrandWithStore(postgresAppBrandStore, user, slug)
);

const postgresAppBrandStore: AppBrandStore = {
  async loadBrandBySlug(slug, actorId) {
    const { pool } = await import("@/lib/db");
    const result = await findAppBrand(pool, slug, actorId);
    const row = result.rows[0];
    if (!row) return null;
    return {
      id: row.id,
      slug: row.slug,
      name: row.name,
      organizationId: row.organization_id,
      organizationSlug: row.organization_slug,
      organizationName: row.organization_name,
      workspaceId: row.workspace_id
    };
  },
  async resolveWorkspace(user, workspaceId) {
    const { resolveSignalWorkspaceForUser } = await import("@/lib/data-os/signal-workspace");
    return resolveSignalWorkspaceForUser(user, { workspaceId });
  }
};

/** The app address of a brand known only by its id, as the old screens knew it. */
export async function loadAppBrandSlugById(brandId: string, actorId: string) {
  if (!BRAND_ID_PATTERN.test(brandId)) return null;
  const { pool } = await import("@/lib/db");
  const result = await findAppBrandSlug(pool, brandId, actorId);
  const slug = result.rows[0]?.slug;
  return slug && isAppBrandSlug(slug) ? slug : null;
}

const BRAND_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;

/** Same organization, live grant and active brand workspace as the page guard.
 * Only brand slugs are routable. No corpus counts or workspace identifiers. */
export const clientBrandLinks = cache(async (user: SignalWorkspaceUser) => {
  if (user.userType === "noisia_internal" || !user.organizationId) return [];
  const { pool } = await import("@/lib/db");
  const { rows } = await listAppBrandLinks(pool, user);
  return rows.filter(row => isAppBrandSlug(row.slug));
});
