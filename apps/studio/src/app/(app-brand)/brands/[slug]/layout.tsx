import { StudioMessages } from "@/i18n/StudioMessages";
import type { ReactNode } from "react";

import { AppShell } from "@/components/workspace/AppShell";
import { requireBrandAccess } from "@/lib/auth/app-guards";

export const dynamic = "force-dynamic";

/**
 * Frame of a brand's pages. The sidebar it draws comes from the server and
 * lists only the sections this person may open. Each page below still guards
 * its own section.
 */
export default async function AppBrandLayout({
  children,
  params
}: {
  children: ReactNode;
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const { navigation, session } = await requireBrandAccess(slug);
  return (
    <StudioMessages team={session.appUser.userType==="noisia_internal"}><AppShell
      navigation={navigation}
      user={{ email: session.appUser.email, fullName: session.appUser.fullName }}
    >
      {children}
    </AppShell></StudioMessages>
  );
}
