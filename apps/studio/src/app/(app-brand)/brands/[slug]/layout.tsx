import { getTranslations } from "next-intl/server";
import { appBrandPath } from "@/lib/navigation/app-navigation";
import { ListeningPreviewSwitch } from "@/components/signal-v2/ListeningPreviewSwitch";
import { StudioMessages } from "@/i18n/StudioMessages";
import type { ReactNode } from "react";

import { AppShell } from "@/components/workspace/AppShell";
import { brandFrame } from "./brand-frame";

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
  const { navigation, session, brand } = await brandFrame(slug);
  // Team-only destinations have no client projection. Enter preview through Listening.
  const preview = navigation.audience === "team" && brand.workspace ?
    <ListeningPreviewSwitch workspaceId={brand.workspace.id} active={false}
      label={(await getTranslations("SignalV2"))("viewAsClient")} destination={appBrandPath(slug,"knowledge")} /> : undefined;
  return (
    <StudioMessages scope="brand" user={session.appUser}><AppShell
      preview={preview}
      navigation={navigation}
      user={{ email: session.appUser.email, fullName: session.appUser.fullName }}
    >
      {children}
    </AppShell></StudioMessages>
  );
}
