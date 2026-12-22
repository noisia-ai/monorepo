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
  loadBrandBySlug(slug: string): Promise<AppBrandRow | null>;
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
  const row = await store.loadBrandBySlug(slug);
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
  async loadBrandBySlug(slug) {
    const { pool } = await import("@/lib/db");
    const result = await pool.query<{
      id: string;
      slug: string;
      name: string;
      organization_id: string;
      organization_slug: string;
      organization_name: string;
      workspace_id: string | null;
    }>(
      `SELECT
         brand.id::text,
         brand.slug,
         COALESCE(brand.display_name, brand.name) AS name,
         brand.organization_id::text,
         organization.slug AS organization_slug,
         COALESCE(organization.display_name, organization.legal_name, organization.slug) AS organization_name,
         workspace.id::text AS workspace_id
       FROM brands brand
       JOIN organizations organization ON organization.id = brand.organization_id
       LEFT JOIN signal_workspaces workspace
         ON workspace.brand_id = brand.id
        AND workspace.organization_id = brand.organization_id
       WHERE brand.slug = $1
       ORDER BY (workspace.status = 'active') DESC NULLS LAST, workspace.created_at DESC NULLS LAST
       LIMIT 1`,
      [slug]
    );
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
export async function loadAppBrandSlugById(brandId: string) {
  if (!BRAND_ID_PATTERN.test(brandId)) return null;
  const { pool } = await import("@/lib/db");
  const result = await pool.query<{ slug: string }>("SELECT slug FROM brands WHERE id = $1::uuid", [brandId]);
  const slug = result.rows[0]?.slug;
  return slug && isAppBrandSlug(slug) ? slug : null;
}

const BRAND_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;

/** Same organization, live grant and active brand workspace as the page guard.
 * Only brand slugs are routable. No corpus counts or workspace identifiers. */
export const clientBrandLinks = cache(async (user: SignalWorkspaceUser) => {
  if (user.userType === "noisia_internal" || !user.organizationId) return [];
  const { pool } = await import("@/lib/db");
  const { rows } = await pool.query<{slug: string; name: string; industry: string | null}>(`
    SELECT b.slug, COALESCE(b.display_name,b.name) AS name, b.industry
    FROM brands b
    WHERE b.organization_id = $1
      AND EXISTS (SELECT 1 FROM user_brand_access g
        WHERE g.brand_id=b.id AND g.user_id=$2 AND g.revoked_at IS NULL)
      AND EXISTS (SELECT 1 FROM signal_workspaces w
        WHERE w.brand_id=b.id AND w.organization_id=b.organization_id AND w.status='active')
    ORDER BY lower(COALESCE(b.display_name,b.name)), b.slug`, [user.organizationId,user.id]);
  return rows.filter(row => isAppBrandSlug(row.slug));
});
