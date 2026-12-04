import { redirect } from "next/navigation";
import type { ReactNode } from "react";

import { AppShell } from "@/components/workspace/AppShell";
import { requireAppUser } from "@/lib/auth/app-guards";
import { buildAppNavigation } from "@/lib/navigation/app-navigation";

export const dynamic = "force-dynamic";

/** Frame of the app outside a brand. Each page below still guards itself. */
export default async function AppLayout({ children }: { children: ReactNode }) {
  const session = await requireAppUser("/");
  const navigation = buildAppNavigation({ role: session.appUser.primaryRole });
  if (!navigation) redirect("/unauthorized");
  return (
    <AppShell
      navigation={navigation}
      user={{ email: session.appUser.email, fullName: session.appUser.fullName }}
    >
      {children}
    </AppShell>
  );
}
