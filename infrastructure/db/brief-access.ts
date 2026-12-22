import type { PoolClient } from "pg";
import { BrandEngagementError } from "./brand-engagements";

export type BriefScope = { brand_id: string; actor_user_id: string; engagement_id?: string };
export type BriefIdentity = {
  id: string;
  primaryRole: string;
  userType: string;
  organizationId: string | null;
  status: string;
  organization: string;
  locale: "es-MX" | "en-US";
  name: string;
  industry: string;
  countries: string[];
};
export function briefTeamRole(role: string) {
  return ["noisia_admin", "admin", "founder", "insights_manager"].includes(role);
}
export function missingBrief(): never {
  throw new BrandEngagementError("not_found", 404);
}
// Editing a client-owned draft is distinct from reviewing a team's frozen,
// revocable copy. A share link never grants access to the team's live draft.
export async function briefAccess(db: Pick<PoolClient, "query">, s: BriefScope) {
  const row = (
    await db.query<BriefIdentity>(
      `SELECT u.id,u.primary_role "primaryRole",u.user_type "userType",u.status,
   CASE WHEN coalesce(
     CASE WHEN u.preferences->>'locale' ~* '^(es|en)(-|$)' THEN u.preferences->>'locale' END,
     (SELECT c.locale FROM brand_onboarding_conversations c WHERE c.brand_id=b.id AND c.linked_at IS NOT NULL
        ORDER BY c.linked_at,c.id LIMIT 1),
     CASE WHEN upper(o.hq_country) IN ('AR','BO','CL','CO','CR','CU','DO','EC','ES','GQ','GT','HN','MX',
       'NI','PA','PE','PR','PY','SV','UY','VE') THEN 'es-MX' END
   ) ~* '^es(-|$)' THEN 'es-MX' ELSE 'en-US' END locale,
   u.organization_id "organizationId",b.organization_id organization,b.name,b.countries,coalesce(b.industry,'') industry
   FROM users u JOIN brands b ON b.id=$2 AND b.status='active'
   JOIN organizations o ON o.id=b.organization_id AND o.status='active'
   WHERE u.id=$1 AND u.status='active' FOR SHARE OF u,b,o`,
      [s.actor_user_id, s.brand_id],
    )
  ).rows[0];
  if (!row || row.status !== "active") missingBrief();
  const team = row.userType === "noisia_internal" && briefTeamRole(row.primaryRole);
  if (!team) {
    if (
      row.userType !== "client" ||
      row.primaryRole !== "client_admin" ||
      row.organizationId !== row.organization
    )
      missingBrief();
    const grant = await db.query(
      `SELECT true ok FROM user_brand_access WHERE user_id=$1 AND brand_id=$2
     AND revoked_at IS NULL AND access_level IN ('admin','comment') FOR SHARE`,
      [row.id, s.brand_id],
    );
    if (!grant.rows[0]) missingBrief();
  }
  if (s.engagement_id) {
    const e = await db.query(
      `SELECT id FROM brand_engagements WHERE id=$1 AND brand_id=$2
     AND ($3::boolean OR (created_by_user_id=$4 AND status<>'archived'))`,
      [s.engagement_id, s.brand_id, team, row.id],
    );
    if (!e.rows[0]) missingBrief();
  }
  return { actor: row, team };
}
