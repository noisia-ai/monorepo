import {getTranslations} from "next-intl/server";
import {ingestionAlert,ingestionTeam} from "@noisia/db";
import {pool} from "@/lib/db";
import {UiNotice} from "@/components/ui/UiFeedback";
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
  const alert = navigation.audience==="team" && ingestionTeam(session.appUser,brand.organizationId) && brand.workspace?.status==="active"
    && await ingestionAlert(pool,{actor:session.appUser.id,brand:brand.id,organization:brand.organizationId});
  return (
    <StudioMessages scope="brand" user={session.appUser}><AppShell
      navigation={navigation}
      user={{ email: session.appUser.email, fullName: session.appUser.fullName }}
    >
      {alert && <UiNotice tone="warning">{(await getTranslations("ContinuousIngestion"))("alert")}</UiNotice>}
      {children}
    </AppShell></StudioMessages>
  );
}
