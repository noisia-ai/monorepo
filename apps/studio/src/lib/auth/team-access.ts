import { eq, inArray } from "drizzle-orm";

import { organizations, users } from "@noisia/db";
import { db } from "@/lib/db";
import { canManageTeam, getUserType, isInternalRole } from "@/lib/auth/roles";
import { revokeAllClientBrandAccess, revokeClientBrandAccessOutsideOrganization } from "@/lib/auth/org-sync";

type TeamAccessTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Shared product mutation for team role changes. */
export async function applyTeamUserAccessChange(
  tx: TeamAccessTransaction,
  actorId: string,
  targetId: string,
  patch: { primary_role?: string; organization_id?: string | null; status?: string }
) {
  // Lock both rows in stable order even for two administrators editing each other.
  const accounts = await tx.select({
    id: users.id, organizationId: users.organizationId, primaryRole: users.primaryRole,
    userType: users.userType, status: users.status
  }).from(users).where(inArray(users.id, [actorId, targetId])).orderBy(users.id).for("update");
  const actor = accounts.find(account => account.id === actorId);
  if (actor?.status !== "active" || actor.userType !== "noisia_internal" || !canManageTeam(actor.primaryRole))
    return { error: "forbidden" } as const;
  const current = accounts.find(account => account.id === targetId);
  if (!current) return { error: "not_found" } as const;
  const primaryRole = patch.primary_role ?? current.primaryRole;
  const organizationId = isInternalRole(primaryRole) ? null
    : patch.organization_id === undefined ? current.organizationId : patch.organization_id;
  if (!isInternalRole(primaryRole) && !organizationId) return { error: "organization_required" } as const;
  if (organizationId) {
    const [org] = await tx.select({ id: organizations.id }).from(organizations)
      .where(eq(organizations.id, organizationId)).limit(1);
    if (!org) return { error: "invalid_organization" } as const;
  }
  const next = { primaryRole, organizationId, status: patch.status };
  const [row] = await tx.update(users).set({
    primaryRole: next.primaryRole,
    userType: getUserType(next.primaryRole),
    organizationId: next.organizationId,
    ...(next.status ? { status: next.status } : {})
  }).where(eq(users.id, current.id)).returning({
    id: users.id,
    email: users.email,
    primaryRole: users.primaryRole,
    userType: users.userType,
    organizationId: users.organizationId,
    status: users.status
  });
  if (!row) return { error: "not_found" } as const;

  if (current.organizationId !== next.organizationId || isInternalRole(next.primaryRole) || row.status === "suspended") {
    await revokeAllClientBrandAccess(row.id, tx);
  } else {
    await revokeClientBrandAccessOutsideOrganization({
      userId: row.id,
      organizationId: next.organizationId
    }, tx);
  }
  return { data: row };
}
