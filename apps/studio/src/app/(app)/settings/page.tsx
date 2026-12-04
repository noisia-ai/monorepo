import StudioSettingsPage from "@/app/studio/settings/page";
import { requireTeamUser } from "@/lib/auth/app-guards";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  await requireTeamUser("/settings");
  return StudioSettingsPage();
}
