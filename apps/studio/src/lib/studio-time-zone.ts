import { studioTimeZone } from "./studio-date";

// Outside a brand, the authenticated profile is the only stored time zone.
export function profileTimeZone(user: { preferences?: unknown; organizationId: string | null }) {
  return studioTimeZone(user.preferences);
}
