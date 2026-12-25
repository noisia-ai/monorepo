import { cookies } from "next/headers";
import { previewCookie } from "@/lib/navigation/listening-preview";
import { buildAppNavigation } from "@/lib/navigation/app-navigation";
import { ListeningPreviewSwitch } from "@/components/signal-v2/ListeningPreviewSwitch";
import { SignalFinishedStudies } from "@/components/signal-v2/SignalFinishedStudies";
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
  const { brand, navigation, session } = await requireBrandSection(slug, "deliverables", searchParams);
  if (!brand.workspace) notFound();
  const workspaceId = brand.workspace.id;
  if (navigation.audience === "team" && (await cookies()).get(previewCookie(workspaceId))?.value === "1") {
    const reader = buildAppNavigation({role:"client_viewer", brand:navigation.brand});
    if (!reader) notFound();
    const t = await getTranslations("SignalV2.finishedStudies");
    const { fullName, email } = session.appUser;
    return <AppShell navigation={reader} user={{fullName,email}}>
      <UiPage title={t("title")} actions={<ListeningPreviewSwitch workspaceId={workspaceId} active />}>
        <SignalFinishedStudies timezone={brand.workspace.timezone} workspaceId={workspaceId} base={appBrandPath(slug,"deliverables")} />
      </UiPage>
    </AppShell>;
  }
  // The creation sheet reads the brief from location.search. It is not a
  // filter on the listening population and must not reach the Topics reader.
  const filters={...await searchParams};
  delete filters.brief;
  const chapter=filters.chapter;
  if(typeof chapter==="string" && navigation.questionsEnabled){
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
      searchParams={Promise.resolve(filters)}
      workspaceId={brand.workspace.id}
    />
  );
}
