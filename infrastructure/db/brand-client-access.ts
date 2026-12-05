import type { Pool, PoolClient } from "pg";

/**
 * Who of the client has access to a brand (migration 0303).
 *
 * A client person sees a brand through a row of `user_brand_access` that has
 * not been revoked, in the organization the brand belongs to. This module is
 * the only place that gives and takes that row for clients: it invites an
 * email to a brand, gives a brand to someone who already has an account,
 * takes it back, and writes every change to a log nobody can edit.
 *
 * Removing access is ours alone: the row is marked revoked and the next
 * request of that person is refused. Nothing is asked of the identity provider.
 */

type Database = Pick<Pool, "connect">;
type Queryable = Pick<PoolClient, "query">;

export const BRAND_CLIENT_ROLES_V1 = ["client_admin", "client_viewer"] as const;
export type BrandClientRoleV1 = (typeof BRAND_CLIENT_ROLES_V1)[number];
/** The level a client role has on a brand it was given. */
export const BRAND_CLIENT_ACCESS_LEVEL_V1: Record<BrandClientRoleV1, "comment" | "read"> = { client_admin: "comment", client_viewer: "read" };
export const BRAND_CLIENT_INVITATION_DAYS_V1 = 14;
/** The roles that manage a team, under any of the names they have had. */
const MANAGER_ROLES = ["noisia_admin", "founder", "admin", "kam"];
/** The names a client role has had, and the role each one is today. */
const CLIENT_ROLE_NAMES: Record<string, BrandClientRoleV1> = {
  client_admin: "client_admin", brand_manager: "client_admin", client_owner: "client_admin",
  client_viewer: "client_viewer", agency_insights: "client_viewer"
};

export class BrandClientAccessError extends Error {
  constructor(readonly code: string, readonly status = 409) {
    super(code);
    this.name = "BrandClientAccessError";
  }
}
function fail(code: string, status = 409): never { throw new BrandClientAccessError(code, status); }

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu;
const EMAIL = /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]+$/u;

/** An email as it is stored and compared: trimmed and in lower case. Null when it is not one. */
export function brandClientEmailV1(value: unknown) {
  const email = typeof value === "string" ? value.trim().toLowerCase() : "";
  return email.length >= 3 && email.length <= 320 && EMAIL.test(email) ? email : null;
}

async function transaction<T>(database: Database, work: (client: PoolClient) => Promise<T>) {
  const client = await database.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL search_path=public,extensions,pg_temp");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) { await client.query("ROLLBACK").catch(() => undefined); throw error; }
  finally { client.release(); }
}

type Scope = { actor_user_id: string; brand_id: string };

/**
 * The actor and the brand, re-read every time. Any active member of the team
 * reads the list; only those who manage the team change it.
 */
async function authorize(client: Queryable, scope: Scope, need: "read" | "manage") {
  if (!UUID.test(scope.brand_id) || !UUID.test(scope.actor_user_id)) fail("access_scope_invalid", 422);
  const actor = (await client.query<{ primary_role: string }>(
    "SELECT primary_role FROM users WHERE id=$1::uuid AND status='active' AND user_type='noisia_internal'", [scope.actor_user_id])).rows[0];
  if (!actor) fail("access_forbidden", 403);
  const can_manage = MANAGER_ROLES.includes(actor.primary_role);
  if (need === "manage" && !can_manage) fail("access_manage_forbidden", 403);
  const brand = (await client.query<{ organization_id: string; organization_name: string }>(
    `SELECT brand.organization_id::text, COALESCE(organization.display_name, organization.legal_name) AS organization_name
     FROM brands brand JOIN organizations organization ON organization.id = brand.organization_id WHERE brand.id=$1::uuid`, [scope.brand_id])).rows[0];
  if (!brand) fail("access_brand_not_found", 404);
  return { can_manage, organization_id: brand.organization_id, organization_name: brand.organization_name };
}

async function record(client: Queryable, event: {
  access_level?: string | null; actor_user_id: string | null; brand_id: string; event: BrandAccessAuditEventV1["event"];
  invitation_id?: string | null; role?: string | null; subject_email: string; subject_user_id?: string | null;
}) {
  await client.query(
    `INSERT INTO access_audit_events (brand_id, event, subject_email, subject_user_id, invitation_id, role, access_level, actor_user_id)
     VALUES ($1::uuid,$2,$3,$4::uuid,$5::uuid,$6,$7,$8::uuid)`,
    [event.brand_id, event.event, event.subject_email.toLowerCase(), event.subject_user_id ?? null, event.invitation_id ?? null,
      event.role ?? null, event.access_level ?? null, event.actor_user_id]);
}

export type BrandClientMemberV1 = {
  access_level: string; email: string; full_name: string | null; granted_at: string; last_login_at: string | null;
  role: BrandClientRoleV1 | null; status: string; user_id: string;
};
export type BrandClientInvitationV1 = {
  access_level: string; email: string; expired: boolean; expires_at: string | null; invitation_id: string; invited_at: string; role: BrandClientRoleV1 | null;
};
export type BrandClientAccessListV1 = {
  can_manage: boolean; invitations: BrandClientInvitationV1[]; members: BrandClientMemberV1[]; organization: { id: string; name: string };
};

const iso = (value: Date | null) => (value ? value.toISOString() : null);

/** The client people who can see the brand today, and the invitations that would let someone in. */
export async function listBrandClientAccessV1(args: Scope & { database: Database }): Promise<BrandClientAccessListV1> {
  return transaction(args.database, async client => {
    const scope = await authorize(client, args, "read");
    const members = (await client.query<{
      access_level: string; email: string; full_name: string | null; granted_at: Date; last_login_at: Date | null; primary_role: string; status: string; user_id: string;
    }>(
      `SELECT person.id::text AS user_id, lower(person.email) AS email, person.full_name, person.primary_role, person.status, person.last_login_at,
              access.access_level, access.granted_at
       FROM user_brand_access access JOIN users person ON person.id = access.user_id
       WHERE access.brand_id=$1::uuid AND access.revoked_at IS NULL AND person.user_type='client' AND person.organization_id=$2::uuid
       ORDER BY lower(person.email)`, [args.brand_id, scope.organization_id])).rows;
    const invitations = (await client.query<{
      access_level: string; created_at: Date; email: string; expired: boolean; expires_at: Date | null; invitation_id: string; primary_role: string;
    }>(
      `SELECT invitation.id::text AS invitation_id, lower(invitation.email) AS email, invitation.primary_role, invitation.expires_at,
              COALESCE(invitation.expires_at <= clock_timestamp(), false) AS expired, access.access_level, access.created_at
       FROM invitation_brand_grants access JOIN invitations invitation ON invitation.id = access.invitation_id
       WHERE access.brand_id=$1::uuid AND access.revoked_at IS NULL AND invitation.status='pending'
         AND invitation.organization_id=$2::uuid
       ORDER BY lower(invitation.email)`, [args.brand_id, scope.organization_id])).rows;
    return {
      can_manage: scope.can_manage, organization: { id: scope.organization_id, name: scope.organization_name },
      members: members.map(row => ({
        user_id: row.user_id, email: row.email, full_name: row.full_name, role: CLIENT_ROLE_NAMES[row.primary_role] ?? null, status: row.status,
        access_level: row.access_level, granted_at: row.granted_at.toISOString(), last_login_at: iso(row.last_login_at)
      })),
      invitations: invitations.map(row => ({
        invitation_id: row.invitation_id, email: row.email, role: CLIENT_ROLE_NAMES[row.primary_role] ?? null, access_level: row.access_level,
        invited_at: row.created_at.toISOString(), expires_at: iso(row.expires_at), expired: row.expired
      }))
    };
  });
}

export type BrandAccessAuditEventV1 = {
  access_level: string | null; actor_email: string | null; actor_name: string | null; created_at: string;
  event: "invited" | "invitation_revoked" | "invitation_accepted" | "account_placed" | "access_granted" | "access_revoked";
  id: string; role: string | null; subject_email: string;
};

/** The log of the brand, newest first. */
export async function listBrandAccessAuditV1(args: Scope & { database: Database; limit?: number }): Promise<BrandAccessAuditEventV1[]> {
  return transaction(args.database, async client => {
    await authorize(client, args, "read");
    const rows = (await client.query<Omit<BrandAccessAuditEventV1, "created_at"> & { created_at: Date }>(
      `SELECT event.id::text, event.event, event.subject_email, event.role, event.access_level, event.created_at,
              lower(actor.email) AS actor_email, actor.full_name AS actor_name
       FROM access_audit_events event LEFT JOIN users actor ON actor.id = event.actor_user_id
       WHERE event.brand_id=$1::uuid ORDER BY event.created_at DESC, event.id LIMIT $2`,
      [args.brand_id, Math.min(Math.max(args.limit ?? 100, 1), 500)])).rows;
    return rows.map(row => ({ ...row, created_at: row.created_at.toISOString() }));
  });
}

export type BrandClientInviteResultV1 = {
  email: string;
  /**
   * `invited`: an invitation now carries this brand; the person gets in at their first sign-in.
   * `granted`: the person already had an account and sees the brand from now on.
   * `already`: nothing changed; the person, or their pending invitation, already had this brand.
   */
  outcome: "invited" | "granted" | "already";
  /** The role the person has or will have. It differs from the one asked for when an account or an invitation already fixed it. */
  role: BrandClientRoleV1;
  role_kept: boolean;
};

/**
 * Gives a client email access to the brand.
 *
 * Someone with an account in the brand's organization gets the brand at once,
 * with the role they already have. Someone who signed up by themselves and
 * belongs to no organization joins this one with the role asked for. Someone
 * with no account gets an invitation that carries the brand. A member of the
 * team, a suspended person and a person of another organization are refused.
 */
export async function inviteBrandClientV1(args: Scope & { database: Database; email: unknown; role: unknown }): Promise<BrandClientInviteResultV1> {
  const email = brandClientEmailV1(args.email);
  if (!email) fail("access_email_invalid", 422);
  if (!(BRAND_CLIENT_ROLES_V1 as readonly unknown[]).includes(args.role)) fail("access_role_invalid", 422);
  const asked = args.role as BrandClientRoleV1;
  return transaction(args.database, async client => {
    const scope = await authorize(client, args, "manage");
    // One change at a time per email, so two people inviting the same person do not make two invitations.
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended('brand-client-access:'||$1,0))", [email]);

    const person = (await client.query<{ id: string; organization_id: string | null; primary_role: string; status: string; user_type: string }>(
      "SELECT id::text, organization_id::text, primary_role, status, user_type FROM users WHERE lower(email)=$1 ORDER BY created_at LIMIT 1 FOR UPDATE",
      [email])).rows[0];
    if (person) {
      if (person.user_type !== "client") fail("access_internal_user");
      if (person.status === "suspended") fail("access_user_suspended");
      if (person.organization_id && person.organization_id !== scope.organization_id) fail("access_other_organization");
      let role = CLIENT_ROLE_NAMES[person.primary_role] ?? asked;
      if (!person.organization_id) {
        // They signed up by themselves and nobody placed them. This invitation places them.
        role = asked;
        await client.query("UPDATE users SET organization_id=$2::uuid, primary_role=$3, user_type='client' WHERE id=$1::uuid",
          [person.id, scope.organization_id, role]);
        // Placing an account in a client is a change of its own, with its own line: which account, by whom, as what.
        await record(client, { brand_id: args.brand_id, event: "account_placed", subject_email: email, subject_user_id: person.id, role, actor_user_id: args.actor_user_id });
      }
      const level = BRAND_CLIENT_ACCESS_LEVEL_V1[role];
      const current = (await client.query<{ revoked_at: Date | null }>(
        "SELECT revoked_at FROM user_brand_access WHERE user_id=$1::uuid AND brand_id=$2::uuid FOR UPDATE", [person.id, args.brand_id])).rows[0];
      if (current && !current.revoked_at) return { outcome: "already", email, role, role_kept: role !== asked };
      await client.query(
        `INSERT INTO user_brand_access (user_id, brand_id, access_level, granted_by_user_id) VALUES ($1::uuid,$2::uuid,$3,$4::uuid)
         ON CONFLICT (user_id, brand_id) DO UPDATE
           SET access_level=EXCLUDED.access_level, granted_by_user_id=EXCLUDED.granted_by_user_id, granted_at=clock_timestamp(), revoked_at=NULL`,
        [person.id, args.brand_id, level, args.actor_user_id]);
      await record(client, { brand_id: args.brand_id, event: "access_granted", subject_email: email, subject_user_id: person.id, role, access_level: level, actor_user_id: args.actor_user_id });
      return { outcome: "granted", email, role, role_kept: role !== asked };
    }

    type Pending = { expired: boolean; id: string; organization_id: string | null; primary_role: string };
    let invitation: Pending | undefined = (await client.query<Pending>(
      `SELECT id::text, organization_id::text, primary_role, COALESCE(expires_at <= clock_timestamp(), false) AS expired
       FROM invitations WHERE lower(email)=$1 AND status='pending' ORDER BY created_at DESC LIMIT 1 FOR UPDATE`, [email])).rows[0];
    if (invitation && invitation.expired) {
      // It can no longer let anyone in. It is closed so a new one can be made; the brands it carried go with it.
      await client.query("UPDATE invitations SET status='expired', updated_at=clock_timestamp() WHERE id=$1::uuid", [invitation.id]);
      invitation = undefined;
    }
    if (invitation) {
      // An invitation to the team, to another client, or written with a role name of the past, is not ours to widen.
      const role = (BRAND_CLIENT_ROLES_V1 as readonly string[]).includes(invitation.primary_role) ? invitation.primary_role as BrandClientRoleV1 : null;
      if (!role || invitation.organization_id !== scope.organization_id) fail("access_invitation_conflict");
      const level = BRAND_CLIENT_ACCESS_LEVEL_V1[role];
      const carried = (await client.query<{ revoked_at: Date | null }>(
        "SELECT revoked_at FROM invitation_brand_grants WHERE invitation_id=$1::uuid AND brand_id=$2::uuid FOR UPDATE", [invitation.id, args.brand_id])).rows[0];
      if (carried && !carried.revoked_at) return { outcome: "already", email, role, role_kept: role !== asked };
      await client.query(
        `INSERT INTO invitation_brand_grants (invitation_id, brand_id, access_level, granted_by_user_id) VALUES ($1::uuid,$2::uuid,$3,$4::uuid)
         ON CONFLICT (invitation_id, brand_id) DO UPDATE
           SET access_level=EXCLUDED.access_level, granted_by_user_id=EXCLUDED.granted_by_user_id, revoked_at=NULL, revoked_by_user_id=NULL`,
        [invitation.id, args.brand_id, level, args.actor_user_id]);
      await record(client, { brand_id: args.brand_id, event: "invited", subject_email: email, invitation_id: invitation.id, role, access_level: level, actor_user_id: args.actor_user_id });
      return { outcome: "invited", email, role, role_kept: role !== asked };
    }

    const created = (await client.query<{ id: string }>(
      `INSERT INTO invitations (email, primary_role, organization_id, status, token, invited_by_user_id, expires_at)
       VALUES ($1,$2,$3::uuid,'pending', replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), $4::uuid,
               clock_timestamp() + make_interval(days => $5::int))
       RETURNING id::text`, [email, asked, scope.organization_id, args.actor_user_id, BRAND_CLIENT_INVITATION_DAYS_V1])).rows[0]!;
    const level = BRAND_CLIENT_ACCESS_LEVEL_V1[asked];
    await client.query(
      "INSERT INTO invitation_brand_grants (invitation_id, brand_id, access_level, granted_by_user_id) VALUES ($1::uuid,$2::uuid,$3,$4::uuid)",
      [created.id, args.brand_id, level, args.actor_user_id]);
    await record(client, { brand_id: args.brand_id, event: "invited", subject_email: email, invitation_id: created.id, role: asked, access_level: level, actor_user_id: args.actor_user_id });
    return { outcome: "invited", email, role: asked, role_kept: false };
  });
}

/** Takes the brand back from a client person. Their next request no longer finds it. */
export async function revokeBrandClientAccessV1(args: Scope & { database: Database; user_id: string }) {
  if (!UUID.test(args.user_id)) fail("access_not_found", 404);
  return transaction(args.database, async client => {
    await authorize(client, args, "manage");
    const revoked = (await client.query<{ access_level: string; email: string; primary_role: string }>(
      `UPDATE user_brand_access access SET revoked_at=clock_timestamp()
       FROM users person
       WHERE access.user_id=$1::uuid AND access.brand_id=$2::uuid AND access.revoked_at IS NULL
         AND person.id=access.user_id AND person.user_type='client'
       RETURNING access.access_level, lower(person.email) AS email, person.primary_role`, [args.user_id, args.brand_id])).rows[0];
    if (!revoked) fail("access_not_found", 404);
    await record(client, {
      brand_id: args.brand_id, event: "access_revoked", subject_email: revoked.email, subject_user_id: args.user_id,
      role: CLIENT_ROLE_NAMES[revoked.primary_role] ?? null, access_level: revoked.access_level, actor_user_id: args.actor_user_id
    });
    return { user_id: args.user_id, email: revoked.email };
  });
}

/**
 * Takes the brand back from a pending invitation. An invitation left with no
 * brand is closed: it would otherwise still place the person in the
 * organization at their first sign-in, with nothing to see.
 *
 * Moving a brand to another client withdraws its pending invitations first
 * (`withdrawInvitationsOfMovingBrandWithClientV1`). Should a row from before
 * that still be found, whose invitation belongs to a client the brand no
 * longer has, the guard of the table refuses any change to it. The
 * invitation is then closed instead, with every brand it carried: it was
 * made for the former client, and withdrawing it is what the team asks for.
 */
export async function revokeBrandInvitationV1(args: Scope & { database: Database; invitation_id: string }) {
  if (!UUID.test(args.invitation_id)) fail("access_not_found", 404);
  return transaction(args.database, async client => {
    const scope = await authorize(client, args, "manage");
    const invitation = (await client.query<{ email: string; organization_id: string | null; primary_role: string }>(
      "SELECT lower(email) AS email, organization_id::text, primary_role FROM invitations WHERE id=$1::uuid AND status='pending' FOR UPDATE",
      [args.invitation_id])).rows[0];
    if (!invitation) fail("access_not_found", 404);
    const carried = (await client.query<{ access_level: string }>(
      "SELECT access_level FROM invitation_brand_grants WHERE invitation_id=$1::uuid AND brand_id=$2::uuid AND revoked_at IS NULL FOR UPDATE",
      [args.invitation_id, args.brand_id])).rows[0];
    if (!carried) fail("access_not_found", 404);
    const moved = invitation.organization_id !== scope.organization_id;
    let closed = moved;
    if (!moved) {
      await client.query(
        "UPDATE invitation_brand_grants SET revoked_at=clock_timestamp(), revoked_by_user_id=$3::uuid WHERE invitation_id=$1::uuid AND brand_id=$2::uuid",
        [args.invitation_id, args.brand_id, args.actor_user_id]);
      closed = !(await client.query("SELECT 1 FROM invitation_brand_grants WHERE invitation_id=$1::uuid AND revoked_at IS NULL LIMIT 1", [args.invitation_id])).rows[0];
    }
    if (closed) await client.query("UPDATE invitations SET status='revoked', updated_at=clock_timestamp() WHERE id=$1::uuid", [args.invitation_id]);
    await record(client, {
      brand_id: args.brand_id, event: "invitation_revoked", subject_email: invitation.email, invitation_id: args.invitation_id,
      role: CLIENT_ROLE_NAMES[invitation.primary_role] ?? null, access_level: carried.access_level, actor_user_id: args.actor_user_id
    });
    return { invitation_id: args.invitation_id, email: invitation.email, invitation_closed: closed };
  });
}

/**
 * A brand is about to move to another client. Pending invitations stop
 * carrying it, and one left with no brand is closed, each with its line in the
 * log under whoever is moving the brand.
 *
 * It runs on the connection of the transaction that moves the brand, and
 * before the brand's client changes: only then do the invitation and the
 * brand still share a client, which is what the guard of the table asks for
 * to let that row be touched. Who may move a brand is the caller's to check.
 *
 * An invitation sent at the very moment of an earlier move can have been left
 * carrying the brand from a client the brand no longer has. Its row cannot be
 * touched, so that invitation is closed whole, as `revokeBrandInvitationV1`
 * does: otherwise the brand could never be moved again.
 */
export async function withdrawInvitationsOfMovingBrandWithClientV1(client: Queryable, args: { actor_user_id: string; brand_id: string }) {
  if (!UUID.test(args.brand_id) || !UUID.test(args.actor_user_id)) fail("access_scope_invalid", 422);
  const carried = (await client.query<{ access_level: string; email: string; invitation_id: string; out_of_step: boolean; primary_role: string }>(
    `SELECT access.invitation_id::text, access.access_level, lower(invitation.email) AS email, invitation.primary_role,
       invitation.organization_id IS DISTINCT FROM (SELECT organization_id FROM brands WHERE id = access.brand_id) AS out_of_step
     FROM invitation_brand_grants access JOIN invitations invitation ON invitation.id = access.invitation_id
     WHERE access.brand_id=$1::uuid AND access.revoked_at IS NULL AND invitation.status='pending'
     ORDER BY access.invitation_id FOR UPDATE OF access, invitation`, [args.brand_id])).rows;
  for (const row of carried) {
    let closed = row.out_of_step;
    if (!closed) {
      await client.query(
        "UPDATE invitation_brand_grants SET revoked_at=clock_timestamp(), revoked_by_user_id=$3::uuid WHERE invitation_id=$1::uuid AND brand_id=$2::uuid",
        [row.invitation_id, args.brand_id, args.actor_user_id]);
      closed = !(await client.query("SELECT 1 FROM invitation_brand_grants WHERE invitation_id=$1::uuid AND revoked_at IS NULL LIMIT 1", [row.invitation_id])).rows[0];
    }
    if (closed) await client.query("UPDATE invitations SET status='revoked', updated_at=clock_timestamp() WHERE id=$1::uuid", [row.invitation_id]);
    await record(client, {
      brand_id: args.brand_id, event: "invitation_revoked", subject_email: row.email, invitation_id: row.invitation_id,
      role: CLIENT_ROLE_NAMES[row.primary_role] ?? null, access_level: row.access_level, actor_user_id: args.actor_user_id
    });
  }
  return { withdrawn: carried.length };
}

/**
 * The first sign-in of an invited person: the brands their invitation carried
 * become theirs. Called after the sign-in created the person from the
 * invitation. Only brands of the organization the person was placed in are
 * given, and only to an active client, from an invitation that was not taken
 * back or left to run out. Calling it again changes nothing.
 *
 * The invitation is marked accepted here, in the transaction that gives its
 * brands and with the invitation locked. A withdrawal that arrives at the same
 * moment therefore comes wholly before, and nothing is given, or wholly after,
 * and finds no pending invitation: it never reports success while the person
 * keeps the brands.
 */
export async function acceptInvitationBrandGrantsV1(args: { database: Database; invitation_id: string; user_id: string }) {
  if (!UUID.test(args.invitation_id) || !UUID.test(args.user_id)) fail("access_scope_invalid", 422);
  return transaction(args.database, async client => {
    const person = (await client.query<{ email: string; invitation_status: string; organization_id: string | null; primary_role: string }>(
      `SELECT lower(person.email) AS email, person.organization_id::text, person.primary_role, invitation.status AS invitation_status
       FROM users person JOIN invitations invitation ON invitation.id=$2::uuid AND lower(invitation.email)=lower(person.email)
         AND invitation.status IN ('pending', 'accepted')
       WHERE person.id=$1::uuid AND person.status='active' AND person.user_type='client' FOR UPDATE OF person, invitation`,
      [args.user_id, args.invitation_id])).rows[0];
    if (!person?.organization_id) return { granted: 0 };
    if (person.invitation_status === "pending") {
      await client.query(
        `UPDATE invitations SET status='accepted', accepted_at=clock_timestamp(), accepted_by_user_id=$1::uuid, updated_at=clock_timestamp()
         WHERE id=$2::uuid AND status='pending'`, [args.user_id, args.invitation_id]);
    }
    const given = (await client.query<{ access_level: string; brand_id: string }>(
      `INSERT INTO user_brand_access (user_id, brand_id, access_level, granted_by_user_id)
       SELECT $1::uuid, carried.brand_id, carried.access_level, carried.granted_by_user_id
       FROM invitation_brand_grants carried JOIN brands brand ON brand.id = carried.brand_id
       WHERE carried.invitation_id=$2::uuid AND carried.revoked_at IS NULL AND brand.organization_id=$3::uuid
       ON CONFLICT (user_id, brand_id) DO NOTHING
       RETURNING brand_id::text, access_level`, [args.user_id, args.invitation_id, person.organization_id])).rows;
    for (const row of given) {
      await record(client, {
        brand_id: row.brand_id, event: "invitation_accepted", subject_email: person.email, subject_user_id: args.user_id, invitation_id: args.invitation_id,
        role: CLIENT_ROLE_NAMES[person.primary_role] ?? null, access_level: row.access_level, actor_user_id: null
      });
    }
    return { granted: given.length };
  });
}
