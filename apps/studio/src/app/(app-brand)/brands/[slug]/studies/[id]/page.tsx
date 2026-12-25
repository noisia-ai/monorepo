import type { BrandSearch } from "@/lib/auth/app-guards";
import { onlineStudyPath } from "@/lib/study-stories/navigation";
import { cookies } from "next/headers";
import { previewCookie } from "@/lib/navigation/listening-preview";
import { UiChipRow } from "@/components/ui/UiTag";
import {canApproveAnalysis} from "@/lib/auth/roles";
import {availableStudies} from "@noisia/db/study-revisions";
import {pool} from "@/lib/db";
import {readsConsumerSignalV1} from "@/lib/data-os/signal-consumer-signal-reader";
import {notFound} from "next/navigation";
import {getTranslations} from "next-intl/server";
import {requireBrandSection} from "@/lib/auth/app-guards";
import {appBrandPath} from "@/lib/navigation/app-navigation";
import {UiLinkButton} from "@/components/ui/UiButton";
import {UiStack} from "@/components/ui/UiSheet";
import {SignalFinishedStudies} from "@/components/signal-v2/SignalFinishedStudies";

export const dynamic = "force-dynamic";

export default async function StudyPage({searchParams, params}:{searchParams: BrandSearch; params:Promise<{slug:string;id:string}>}){
  const {slug,id}=await params;
  const {brand,session}=await requireBrandSection(slug, "deliverables", searchParams, ["studies", id]);
  if(!brand.workspace||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id))notFound();
  const t=await getTranslations("StudyPages");
  const preview = (await cookies()).get(previewCookie(brand.workspace.id))?.value === "1";
  const edition=!preview && session.appUser.userType==="noisia_internal" && canApproveAnalysis(session.appUser.primaryRole)
    ? (await availableStudies(pool,{actor:session.appUser.id,workspace:brand.workspace.id,
      brand:brand.id,organization:brand.organizationId,team:true})).find(row=>row.id===id):undefined;
  return <UiStack>
    <UiChipRow><UiLinkButton href={appBrandPath(slug,"deliverables")}>{t("back")}</UiLinkButton>
    {edition && <UiLinkButton reloadDocument={!edition.published} href={onlineStudyPath(appBrandPath(slug,"deliverables"), edition)}>
      {edition.published?(await getTranslations("StudyExample"))("online"):(await getTranslations("App.nav.brand"))("deliverables-manage")}
    </UiLinkButton>}</UiChipRow>
    <SignalFinishedStudies timezone={brand.workspace.timezone} key={brand.workspace.id+id} workspaceId={brand.workspace.id} readerId={id} team={!preview && readsConsumerSignalV1(session.appUser)}/>
  </UiStack>;
}
