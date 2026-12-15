import { notFound } from "next/navigation";

import StudioTeamPage from "@/components/team-pages/Team";
import { requireTeamUser } from "@/lib/auth/app-guards";
import { canManageTeam } from "@/lib/auth/roles";

export const dynamic = "force-dynamic";

/** Only a Noisia admin manages the team; an analyst does not see this page. */
export default async function TeamPage() {
  const session = await requireTeamUser("/team");
  if (!canManageTeam(session.appUser.primaryRole)) notFound();
  return StudioTeamPage();
}
