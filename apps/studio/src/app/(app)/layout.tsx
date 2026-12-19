import { StudioMessages } from "@/i18n/StudioMessages";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";

import { AppShell } from "@/components/workspace/AppShell";
import { navigationPreference, requireAppUser } from "@/lib/auth/app-guards";
import { buildAppNavigation } from "@/lib/navigation/app-navigation";

export const dynamic = "force-dynamic";

/** Frame of the app outside a brand. Each page below still guards itself. */
export default async function AppLayout({ children }: { children: ReactNode }) {
  const session = await requireAppUser("/");
  const navigation = buildAppNavigation({ role: session.appUser.primaryRole });
  if (!navigation) redirect("/unauthorized");
  navigation.assistantEnabled = process.env.NOISIA_AGENT_TOOLS_ENABLED === "true";
  navigation.preference = await navigationPreference(session.appUser.id);
  return (
    <StudioMessages team={session.appUser.userType==="noisia_internal"}><AppShell
      navigation={navigation}
      user={{ email: session.appUser.email, fullName: session.appUser.fullName }}
    >
      {children}
    </AppShell></StudioMessages>
  );
}
