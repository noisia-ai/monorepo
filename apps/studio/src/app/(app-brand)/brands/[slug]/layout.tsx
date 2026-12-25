import { getTranslations } from "next-intl/server";
import { ingestionAlert, ingestionTeam } from "@noisia/db";
import { pool } from "@/lib/db";
import { appBrandPath } from "@/lib/navigation/app-navigation";
import { ListeningPreviewSwitch } from "@/components/signal-v2/ListeningPreviewSwitch";
import { IngestionAlert } from "@/components/brands/IngestionAlert";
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
  const frame = await brandFrame(slug);
  if (!frame) return children;
  const { navigation, session, brand } = frame;
  // Team-only destinations have no client projection. Enter preview through Listening.
  const preview = navigation.audience === "team" && brand.workspace ?
    <ListeningPreviewSwitch workspaceId={brand.workspace.id} active={false}
      label={(await getTranslations("SignalV2"))("viewAsClient")} destination={appBrandPath(slug,"knowledge")} /> : undefined;
  const alert = navigation.audience==="team" && ingestionTeam(session.appUser,brand.organizationId) && brand.workspace?.status==="active"
    && await ingestionAlert(pool,{actor:session.appUser.id,brand:brand.id,organization:brand.organizationId});
  return (
    <StudioMessages scope="brand" user={session.appUser}><AppShell
      preview={preview}
      navigation={navigation}
      user={{ email: session.appUser.email, fullName: session.appUser.fullName }}
    >
      {alert && <IngestionAlert message={(await getTranslations("ContinuousIngestion"))("alert")} />}
      {children}
    </AppShell></StudioMessages>
  );
}
