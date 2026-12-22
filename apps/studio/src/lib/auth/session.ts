import { sourceActor } from "@noisia/db/source-authority";
import { boundAccount, initialRole, matchesBinding, verifiedIdentity, type Binding } from "./verified-identity";
import { and, eq, sql } from "drizzle-orm";

import { acceptInvitationBrandGrantsV1, invitations, users } from "@noisia/db";
import { db, pool } from "@/lib/db";
import {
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

      if (!kindeUser?.id) return null;
      const claims = await session.getIdToken();
      const configured = process.env.KINDE_ISSUER_URL;
      const resolved = await db.transaction(async tx => {
        const existingLinks = await tx.execute<Binding>(sql`
          SELECT user_id, issuer, subject FROM public.studio_identity_bindings
          WHERE subject = ${kindeUser.id} LIMIT 2`);
        if (existingLinks.rows.length) {
          const id = boundAccount(kindeUser.id, claims, configured, existingLinks.rows);
          if (!id || id===sourceActor) return null;
          const [linked] = await tx.select().from(users).where(eq(users.id, id)).limit(1);
          if (!linked) return null;
          const fullName = [kindeUser.given_name, kindeUser.family_name].filter(Boolean).join(" ") || null;
          if (!sessionUserNeedsWriteV1(linked, fullName)) return { appUser: linked, invitation: null };
          const [updated] = await tx.update(users).set({ fullName, lastLoginAt: new Date() })
            .where(eq(users.id, linked.id)).returning();
          return updated ? { appUser: updated, invitation: null } : null;
        }
        const identity = verifiedIdentity(kindeUser, claims, configured);
        if (!identity) return null;
        const { email, issuer, subject } = identity;
        // Serialize first claims without holding a row lock on every ordinary page read.
        await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${email}, 17))`);
        const candidates = await tx.select().from(users)
          .where(eq(sql`lower(${users.email})`, email)).limit(2);
        if (candidates.length > 1) return null;
        const [existingUser] = candidates;
        if(existingUser?.id===sourceActor)return null;
        const bindings = await tx.execute<Binding>(sql`
          SELECT user_id, issuer, subject FROM public.studio_identity_bindings
          WHERE (issuer = ${issuer} AND subject = ${subject}) OR user_id = ${existingUser?.id ?? null}::uuid`);
        if (bindings.rows.length && !matchesBinding(identity, existingUser?.id, bindings.rows)) return null;
        /** Busca una invitación pendiente y no vencida para ese correo (case-insensitive). */
        async function consumePendingInvitation(email: string) {
          const [invitation] = await tx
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
        const invitation = existingUser ? null : await consumePendingInvitation(email);

        // AuthZ = nuestra DB. Kinde sólo autentica (identidad). De aquí en adelante el
        // rol y la organización se administran desde Studio, no desde el token de Kinde.
        const existingRole = normalizeRole(existingUser?.primaryRole);
        const invitedRole = normalizeRole(invitation?.primaryRole);
        const primaryRole = existingRole ?? invitedRole ?? (existingUser || invitation ? "client_viewer"
          : await initialRole(identity, process.env.NOISIA_BOOTSTRAP_FOUNDER_EMAILS, async () => {
            // Serialize against both the one-shot script and concurrent account creation.
            await tx.execute(sql`LOCK TABLE public.users IN SHARE ROW EXCLUSIVE MODE`);
            const open = await tx.execute<{ available: boolean }>(sql`
              SELECT NOT EXISTS (SELECT FROM public.studio_admin_bootstrap)
                AND NOT EXISTS (SELECT FROM public.users WHERE status='active'
                  AND primary_role IN ('noisia_admin','founder','admin','kam')) AS available`);
            return open.rows[0]?.available === true;
          }));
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
        // A case-insensitive match must never fall through to a case-sensitive insert.
        // If the account changed while waiting for the lock, reject this snapshot.
        const [appUser] = existingUser
          ? !sessionUserNeedsWriteV1(existingUser, fullName) ? [existingUser] : await tx
            .update(users)
            .set({
              fullName,
              status: sql`CASE WHEN ${users.status} = 'suspended' THEN 'suspended'
                WHEN ${users.status} = 'invited' THEN 'active' ELSE ${users.status} END`,
              lastLoginAt: new Date()
            })
            .where(and(eq(users.id, existingUser.id), eq(users.email, existingUser.email)))
            .returning()
          : await tx.insert(users).values({
            email, fullName, userType, primaryRole, organizationId,
            status: "active",
            invitedByUserId: invitation?.invitedByUserId ?? null
          }).onConflictDoNothing().returning();

        if (!appUser || appUser.id===sourceActor) {
          throw new Error("Could not resolve app user.");
        }

        if (!bindings.rows.length) {
          // Both unique constraints fail closed if a different account claimed this subject meanwhile.
          await tx.execute(sql`INSERT INTO public.studio_identity_bindings(user_id, issuer, subject)
            VALUES (${appUser.id}::uuid, ${issuer}, ${subject})`);
        }
        return { appUser, invitation };
      });
      if (!resolved) return null;
      const { appUser, invitation } = resolved;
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

  if (!appUser || appUser.id===sourceActor) {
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
