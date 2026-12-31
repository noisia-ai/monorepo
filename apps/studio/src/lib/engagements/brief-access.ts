import { briefTeamRole } from "@noisia/db/brief-access";
import { teamReader } from "../data-os/client-reader";
import { forbidden, unauthorized } from "@/lib/api/responses";
import { getAuthenticatedAppUser } from "@/lib/auth/session";
import { type BriefAnswers } from "./brief";
import { publicFields } from "./collection";
import type { loadBrandEngagementV1 } from "@noisia/db";

export { publicFields };
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu;
export async function briefActor(params: Promise<{ id: string; engagementId?: string }>, request: Request) {
  const user = (await getAuthenticatedAppUser())?.appUser;
  if (!user) return { response: unauthorized("/brands") } as const;
  const team = user.userType === "noisia_internal" && briefTeamRole(user.primaryRole);
  if (!team && !(user.userType === "client" && user.primaryRole === "client_admin"))
    return { response: forbidden() } as const;
  const { id, engagementId } = await params;
  if (!uuid.test(id) || (engagementId !== undefined && !uuid.test(engagementId)))
    return { response: Response.json({ error: "not_found" }, { status: 404 }) } as const;
  return {
    actor: { brand_id: id.toLowerCase(), actor_user_id: user.id, chat: true },
    team: team && teamReader(request, user),
    engagementId: engagementId?.toLowerCase(),
  } as const;
}
export function visibleAnswers(kind: string, answers: BriefAnswers) {
  const fields = new Set(publicFields(kind));
  return Object.fromEntries(Object.entries(answers).filter(([k]) => fields.has(k)));
}
export function clientDocument(value: Awaited<ReturnType<typeof loadBrandEngagementV1>>) {
  const { engagement, revisions } = value;
  return {
    engagement,
    revisions: revisions.slice(0, 1).map((r) => ({
      ...r,
      created_by: null,
      note: null,
      answers: visibleAnswers(engagement.kind, r.answers),
      field_sources: Object.fromEntries(
        Object.entries(r.field_sources)
          .filter(([key]) => publicFields(engagement.kind).includes(key))
          .map(([key, source]) => [
            key,
            source.by === "agent" ? { by: "agent" as const, verified: false } : { by: "human" as const },
          ]),
      ),
    })),
    studies: [],
  };
}
