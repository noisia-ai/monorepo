import { studioTimeZone } from "./studio-date";
import { pool } from "./db";

// Resolve the organization only through the authenticated profile. Older
// installations have no zone on organizations, so read it as an optional key.
export async function profileTimeZone(user: { preferences?: unknown; organizationId: string | null }) {
  if (!user.organizationId) return studioTimeZone(user.preferences);
  const { rows } = await pool.query<{zone: string | null}>(
    "SELECT to_jsonb(o)->>'timezone' AS zone FROM organizations o WHERE o.id = $1",
    [user.organizationId]
  );
  return studioTimeZone(user.preferences, rows[0]?.zone);
}
