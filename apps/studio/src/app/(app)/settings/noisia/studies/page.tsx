import { profileTimeZone } from "@/lib/studio-time-zone";
import { requireTeamUser } from "@/lib/auth/app-guards";
import { canConfigure } from "@/lib/business-features";
import { notFound } from "next/navigation";
import { loadScreen } from "@/lib/study-style/settings";
import { pool } from "@/lib/db";
import { getLocale, getMessages } from "next-intl/server";
import { StyleSettings } from "@/lib/study-style/StyleSettings";
import { editStyle } from "./actions";
export const dynamic = "force-dynamic";

export default async function StudySettingsPage() {
  const { appUser } = await requireTeamUser("/settings/noisia/studies");
  if (!canConfigure(appUser)) notFound();
  const initial = await loadScreen(pool, {actorId: appUser.id});
  return (
    <StyleSettings timeZone={await profileTimeZone(appUser)}
      initial={initial}
      action={editStyle}
      locale={await getLocale()}
      words={(await getMessages()).StudyStyle as Record<string, string>}
    />
  );
}
