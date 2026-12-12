import { and, eq, sql } from "drizzle-orm";

import { acceptInvitationBrandGrantsV1, invitations, users } from "@noisia/db";
import { db, pool } from "@/lib/db";
import {
  bootstrapRoleForEmail,
  getUserType,
  isInternalRole,
  normalizeRole
} from "@/lib/auth/roles";
import { isLocalAuthOverrideEnabled } from "@/lib/auth/local-auth";
import { resolveKindeSessionSnapshot } from "@/lib/auth/session-lifecycle";
import { sessionUserNeedsWriteV1 } from "@/lib/auth/session-user-write";

export async function getAuthenticatedAppUser() {
  const { session } = await resolveAuthenticatedAppSession();
  return session && hasActiveAppAccess(session.appUser) ? session : null;
}

export function hasActiveAppAccess(user: { status: string; primaryRole: string; userType: string }) {
  if (user.status !== "active") return false;
  const role = normalizeRole(user.primaryRole);
  return typeof role === "string" && getUserType(role) === user.userType;
}

export async function resolveAuthenticatedAppSession() {
  const localSession = await getLocalAuthenticatedAppUser();
  if (localSession) {
    return { lifecycle: "valid" as const, session: localSession };
  }

  const { getKindeServerSession } = await import("@kinde-oss/kinde-auth-nextjs/server");
  const session = getKindeServerSession();
  return resolveKindeSessionSnapshot({
    read_raw_access_token: async () => await session.getAccessTokenRaw(),
    authenticate_valid_snapshot: async () => {
      const isAuthenticated = await session.isAuthenticated();

      if (!isAuthenticated) {
        return null;
      }

      const kindeUser = await session.getUser();
      const kindeOrganization = await session.getOrganization();
      const kindeRoles = await session.getRoles();

      if (!kindeUser?.email) {
        throw new Error("Kinde user email is required.");
      }

      const email = kindeUser.email;
      // La fila completa: si esta visita no cambia nada, es la que se usa y no se escribe.
      const [existingUser] = await db
        .select()
        .from(users)
        .where(eq(users.email, email))
        .limit(1);

      // En el PRIMER login (sin fila previa) buscamos una invitación pendiente para
      // adoptar el rol y la organización que el admin asignó desde Studio. Si no hay
      // invitación, sembramos un rol por defecto según el dominio del correo.
      const invitation = existingUser
        ? null
        : await consumePendingInvitation(email);

      // AuthZ = nuestra DB. Kinde sólo autentica (identidad). De aquí en adelante el
      // rol y la organización se administran desde Studio, no desde el token de Kinde.
      const existingRole = normalizeRole(existingUser?.primaryRole);
      const invitedRole = normalizeRole(invitation?.primaryRole);
      const primaryRole = existingRole ?? invitedRole ?? bootstrapRoleForEmail(email);
      const userType = getUserType(primaryRole);
      const fullName = [kindeUser.given_name, kindeUser.family_name]
        .filter(Boolean)
        .join(" ") || null;
      const organizationId = isInternalRole(primaryRole)
        ? null
        : existingUser?.organizationId ?? invitation?.organizationId ?? null;

      // Escribir la fila espera a cualquier candado sobre ella, y un paso largo que autoriza a la
      // persona la sostiene con candado compartido hasta terminar: con una escritura en cada visita,
      // todas sus pantallas fallaban mientras ese paso corría. Leer no espera. Sólo se escribe cuando
      // la escritura cambia algo (ver `sessionUserNeedsWriteV1`).
      const [appUser] = existingUser && !sessionUserNeedsWriteV1(existingUser, fullName) ? [existingUser] : await db
        .insert(users)
        .values({
          email,
          fullName,
          userType,
          primaryRole,
          organizationId,
          status: "active",
          invitedByUserId: invitation?.invitedByUserId ?? null
        })
        .onConflictDoUpdate({
          target: users.email,
          // No sobrescribimos primaryRole ni organizationId aquí: son fuente de verdad
          // de nuestra DB. El status conserva 'suspended' si el admin dio de baja a la
          // persona (un login de Kinde no la reactiva); cualquier otro estado pasa a 'active'.
          set: {
            fullName,
            status: sql`CASE WHEN ${users.status} = 'suspended' THEN 'suspended' ELSE 'active' END`,
            lastLoginAt: new Date()
          }
        })
        .returning();

      if (!appUser) {
        throw new Error("Could not resolve app user.");
      }

      // Marca la invitación como aceptada (best-effort; no bloquea el login).
      if (invitation?.id) {
        // Las marcas que traía la invitación pasan a ser de la persona. Sólo ocurre en este
        // primer ingreso y nunca lo bloquea: si falla, el equipo vuelve a dar la marca desde
        // «Accesos», que para alguien con cuenta es inmediato.
        await acceptInvitationBrandGrantsV1({ database: pool, invitation_id: invitation.id, user_id: appUser.id })
          .catch((error: unknown) => console.error("[invitation-brand-grants]", error instanceof Error ? error.message : "failed"));
        await db
          .update(invitations)
          .set({
            status: "accepted",
            acceptedAt: new Date(),
            acceptedByUserId: appUser.id,
            updatedAt: new Date()
          })
          .where(eq(invitations.id, invitation.id));
      }

      return {
        appUser,
        kindeUser,
        kindeOrganization,
        kindeRoles
      };
    }
  });
}

async function getLocalAuthenticatedAppUser() {
  if (!isLocalAuthOverrideEnabled()) return null;
  const email = process.env.NOISIA_LOCAL_AUTH_EMAIL?.trim().toLowerCase();
  if (!email) return null;

  const [appUser] = await db
    .select()
    .from(users)
    .where(eq(sql`lower(${users.email})`, email))
    .limit(1);

  if (!appUser) {
    throw new Error(`NOISIA_LOCAL_AUTH_EMAIL does not match an existing local user: ${email}`);
  }

  return {
    appUser,
    kindeUser: {
      id: `local:${appUser.id}`,
      email: appUser.email,
      given_name: appUser.fullName?.split(" ")[0] ?? "Local",
      family_name: appUser.fullName?.split(" ").slice(1).join(" ") || "User"
    },
    kindeOrganization: null,
    kindeRoles: [{ key: appUser.primaryRole, name: appUser.primaryRole }]
  };
}

/** Busca una invitación pendiente y no vencida para ese correo (case-insensitive). */
async function consumePendingInvitation(email: string) {
  const [invitation] = await db
    .select({
      id: invitations.id,
      primaryRole: invitations.primaryRole,
      organizationId: invitations.organizationId,
      invitedByUserId: invitations.invitedByUserId
    })
    .from(invitations)
    .where(
      and(
        eq(sql`lower(${invitations.email})`, email.toLowerCase()),
        eq(invitations.status, "pending"),
        sql`(${invitations.expiresAt} IS NULL OR ${invitations.expiresAt} > now())`
      )
    )
    .limit(1);

  return invitation ?? null;
}
