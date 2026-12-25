import { teamReader, clientFields } from "@/lib/data-os/client-reader";
import { and, eq, isNull } from "drizzle-orm";

import { brands, organizations, userBrandAccess } from "@noisia/db";
import { db } from "@/lib/db";
import { getAuthenticatedAppUser } from "@/lib/auth/session";
import { appSessionAudience } from "@/lib/navigation/app-navigation";
import { forbidden, unauthorized } from "@/lib/api/responses";

export async function GET(request: Request) {
  const session = await getAuthenticatedAppUser();

  if (!session) {
    return unauthorized();
  }
  if (new URL(request.url).searchParams.has("view")) return Response.json({ error: "invalid_view" }, { status: 422 });

  const { appUser, kindeUser, kindeOrganization, kindeRoles } = session;

  if (appUser.status !== "active" || !appSessionAudience(appUser)) return forbidden();

  const accessibleBrands =
    appUser.userType === "noisia_internal"
      ? await db
          .select({
            id: brands.id,
            slug: brands.slug,
            name: brands.name,
            organizationId: brands.organizationId,
            accessLevel: brands.status
          })
          .from(brands)
      : appUser.organizationId ? await db
          .select({
            id: brands.id,
            slug: brands.slug,
            name: brands.name,
            organizationId: brands.organizationId,
            accessLevel: userBrandAccess.accessLevel
          })
          .from(userBrandAccess)
          .innerJoin(brands, eq(brands.id, userBrandAccess.brandId))
          .where(and(eq(userBrandAccess.userId, appUser.id), isNull(userBrandAccess.revokedAt),
            eq(brands.organizationId, appUser.organizationId))) : [];

  const normalizedAccessibleBrands = accessibleBrands.map((brand) => ({
    ...brand,
    accessLevel: appUser.userType === "noisia_internal" ? "admin" : brand.accessLevel
  }));

  const [organization] = appUser.organizationId
    ? await db
        .select({
          id: organizations.id,
          slug: organizations.slug,
          displayName: organizations.displayName,
          legalName: organizations.legalName
        })
        .from(organizations)
        .where(eq(organizations.id, appUser.organizationId))
        .limit(1)
    : [null];

  return Response.json(clientFields("GET auth/me", {
    data: {
      user: {
        id: appUser.id,
        email: appUser.email,
        fullName: appUser.fullName,
        userType: appUser.userType,
        primaryRole: appUser.primaryRole,
        status: appUser.status
      },
      kinde: {
        id: kindeUser.id,
        organization: kindeOrganization,
        roles: kindeRoles
      },
      organization,
      accessible_brands: normalizedAccessibleBrands
    }
  }, teamReader(request, session.appUser)), { headers: { "Cache-Control": "private, no-store" } });
}
