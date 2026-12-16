import {notFound} from "next/navigation";
import {getTranslations} from "next-intl/server";
import {requireBrandSection} from "@/lib/auth/app-guards";
import {appBrandPath} from "@/lib/navigation/app-navigation";
import {UiLinkButton} from "@/components/ui/UiButton";
import {UiPage} from "@/components/ui/primitives/surfaces";
import {Studies} from "@/components/brands/Studies";

export const dynamic = "force-dynamic";

export default async function StudyRuns({params}:{params:Promise<{slug:string}>}){
  const {slug}=await params;
  const {brand,session}=await requireBrandSection(slug, "deliverables-manage");
  if(!brand.workspace||session.appUser.userType!=="noisia_internal")notFound();
  const t=await getTranslations("StudyPages");
  return <UiPage title={t("runs")} actions={<UiLinkButton href={appBrandPath(slug,"deliverables")}>{t("back")}</UiLinkButton>}>
    <Studies workspaceId={brand.workspace.id} mode="runs"/>
  </UiPage>;
}
