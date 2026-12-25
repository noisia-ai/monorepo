import type { BrandSearch } from "@/lib/auth/app-guards";
import {readSignalStudiesV1} from "@noisia/db";
import {pool} from "@/lib/db";
import {teamStudies} from "@/lib/data-os/signal-study-api";
import {featureEnabled} from "@/lib/business-features";
import {isSignalListeningEnabled,readsWholeListeningSetup} from "@/lib/data-os/signal-listening-api";
import {loadSignalWorkspaceContextForTopics} from "@/app/api/data-os/signal/[workspaceId]/topics/_lib";
import {notFound} from "next/navigation";
import {getTranslations} from "next-intl/server";
import {requireBrandSection} from "@/lib/auth/app-guards";
import {appBrandPath} from "@/lib/navigation/app-navigation";
import {UiLinkButton} from "@/components/ui/UiButton";
import {UiPage} from "@/components/ui/primitives/surfaces";
import {Studies} from "@/components/brands/Studies";

export const dynamic = "force-dynamic";

export default async function StudyRuns({searchParams, params}:{searchParams: BrandSearch; params:Promise<{slug:string}>}){
  const {slug}=await params;
  const {brand,session}=await requireBrandSection(slug, "deliverables-manage", searchParams, ["studies", "runs"]);
  if(!brand.workspace||session.appUser.userType!=="noisia_internal")notFound();
  if(!isSignalListeningEnabled() || !readsWholeListeningSetup(session.appUser))notFound();
  const workspace=brand.workspace.id;
  const access=await loadSignalWorkspaceContextForTopics(workspace,"team");
  if("response" in access || access.session.appUser.id!==session.appUser.id)notFound();
  // Deliver the first usable list in HTML. Only the follow-up refresh needs hydration.
  const [t,guidedEnabled,rows]=await Promise.all([getTranslations("StudyPages"),
    featureEnabled("studies",brand.organizationId),
    readSignalStudiesV1({database:pool,workspace_id:workspace,actor_user_id:session.appUser.id})]);
  const {contract_version,workspace_id,can_run,can_edit,studies}=teamStudies(rows);
  const initial={contract_version,workspace_id,can_run,can_edit,guidedEnabled,promotions:[],
    studies:studies.map(({id,name,status,step,created_at,error_code,can_continue,can_cancel,can_discard,book})=>
      ({id,name,status,step,created_at,error_code,can_continue,can_cancel,can_discard,book}))};
  return <UiPage title={t("runs")} actions={<UiLinkButton href={appBrandPath(slug,"deliverables")}>{t("back")}</UiLinkButton>}>
    <Studies workspaceId={brand.workspace.id} mode="runs" timezone={access.workspace.timezone} initial={initial}/>
  </UiPage>;
}
