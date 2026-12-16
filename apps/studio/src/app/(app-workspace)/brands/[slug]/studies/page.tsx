import { getTranslations } from "next-intl/server";
import { AppShell } from "@/components/workspace/AppShell";
import { UiSheet, UiSection } from "@/components/ui/UiSheet";
import { UiPage } from "@/components/ui/primitives/surfaces";
import { UiLinkButton } from "@/components/ui/UiButton";
import { appBrandPath } from "@/lib/navigation/app-navigation";
import { notFound } from "next/navigation";

import { SignalV2WorkspacePage } from "@/components/signal-v2/SignalV2WorkspacePage";
import { requireBrandSection } from "@/lib/auth/app-guards";

import "@/app/signal-v2/signal-v2.css";

export const dynamic = "force-dynamic";

export default async function BrandDeliverablesPage({
  params,
  searchParams
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { slug } = await params;
  const { brand, navigation, session } = await requireBrandSection(slug, "deliverables");
  if (!brand.workspace) notFound();
  const chapter=(await searchParams).chapter;
  if(typeof chapter==="string" && process.env.NOISIA_AGENT_TOOLS_ENABLED==="true" && process.env.NOISIA_AGENT_INSIGHTS_ENABLED==="true"){
    const {publishedChapter}=await import("@/lib/agent-tools/insights/action");
    const value=await publishedChapter(slug,chapter);
    if(!value)notFound();
    const t=await getTranslations("App.nav.brand");
    const {fullName,email}=session.appUser;
    return <AppShell navigation={navigation} user={{fullName,email}}>
      <UiPage title={t("deliverables")} subtitle={value.report}>
        <UiSheet><UiSection title={value.title}>
          <p>{value.summary}</p>
          <UiLinkButton href={appBrandPath(slug,"deliverables")}>{t("deliverables")}</UiLinkButton>
        </UiSection></UiSheet>
      </UiPage>
    </AppShell>;
  }
  return (
    <SignalV2WorkspacePage
      activeReportKey="triggers-barriers"
      app={{ brandSlug: brand.slug, navigation }}
      searchParams={searchParams}
      workspaceId={brand.workspace.id}
    />
  );
}
