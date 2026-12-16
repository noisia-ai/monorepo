import {readsConsumerSignalV1} from "@/lib/data-os/signal-consumer-signal-reader";
import {notFound} from "next/navigation";
import {getTranslations} from "next-intl/server";
import {requireBrandSection} from "@/lib/auth/app-guards";
import {appBrandPath} from "@/lib/navigation/app-navigation";
import {UiLinkButton} from "@/components/ui/UiButton";
import {UiStack} from "@/components/ui/UiSheet";
import {SignalFinishedStudies} from "@/components/signal-v2/SignalFinishedStudies";

export const dynamic = "force-dynamic";

export default async function StudyPage({params}:{params:Promise<{slug:string;id:string}>}){
  const {slug,id}=await params;
  const {brand,session}=await requireBrandSection(slug, "deliverables");
  if(!brand.workspace||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id))notFound();
  const t=await getTranslations("StudyPages");
  return <UiStack>
    <UiLinkButton href={appBrandPath(slug,"deliverables")}>{t("back")}</UiLinkButton>
    <SignalFinishedStudies key={brand.workspace.id+id} workspaceId={brand.workspace.id} readerId={id} team={readsConsumerSignalV1(session.appUser)}/>
  </UiStack>;
}
