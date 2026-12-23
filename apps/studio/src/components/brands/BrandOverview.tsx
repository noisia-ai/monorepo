import { BrandActivity } from "./BrandActivity";
import { formatStudioDate, formatStudioRange } from "@/lib/studio-date";
import { getLocale, getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { brandProgress, listeningBounds, listBrandEngagementsV1 } from "@noisia/db";
import { UiPageTitle } from "@/components/ui/UiPageTitle";
import { UiTag } from "@/components/ui/UiTag";
import { UiStack } from "@/components/ui/UiSheet";
import { UiLinkButton } from "@/components/ui/UiButton";
import { UiMetrics } from "@/components/ui/UiMetric";
import { UiPageHeader, UiStepCard } from "@/components/ui/UiProcess";
import { appBrandPath, type AppBrandSectionKey } from "@/lib/navigation/app-navigation";
import { lastMonthThrough } from "@/lib/navigation/listening-period";
import { requireStudioUser } from "@/lib/auth/guards";
import { getAdminBrandWorkspaceIdentity } from "@/lib/data/admin-workspace";
import {pool} from "@/lib/db";
import type {AppBrand} from "@/lib/data/app-brand";

import {nextBrandAction} from "@/lib/navigation/brand-progress";

export async function BrandOverview({id,slug,name,organizationName,workspace}:AppBrand) {
  const {appUser}=await requireStudioUser(appBrandPath(slug));
  if(appUser.userType!=="noisia_internal")notFound();
  const scope={database:pool,brand_id:id,actor_user_id:appUser.id};
  const progress=async()=>{
    if(workspace?.status!=="active")return null;
    const identity=await getAdminBrandWorkspaceIdentity(appUser,id);
    if(identity?.workspaceId!==workspace.id)notFound();
    const access={...scope,workspace_id:workspace.id};
    const bounds=await listeningBounds({...access,timezone:identity.timezone??"UTC",imported_fallback:true});
    const period=bounds?.date_to?lastMonthThrough(bounds.date_to):null;
    const totals=await brandProgress({...access,from:period?.start??null,through:period?.end??null});
    return {...totals,period, timeZone: identity.timezone ?? "UTC"};
  };
  const [t,locale,briefs,data]=await Promise.all([
    getTranslations("BrandProgress"),getLocale(),listBrandEngagementsV1(scope),progress()
  ]);
  const brief=briefs.find(item=>item.status!=="archived");
  const href=(key:AppBrandSectionKey)=>appBrandPath(slug,key);
  const briefLink=href("briefs")+(brief?"/"+brief.id:"");
  const next=nextBrandAction(brief?brief.status==="approved":null,data?.waiting??0,data?.collected??0,data?.published??0);
  const links={write:briefLink,review:briefLink,upload:href("imports"),search:href("sources"),read:href("deliverables"),listen:href("knowledge")};
  const dateOptions = { locale, timeZone: data?.timeZone ?? "UTC" };
  const period=data?.period?formatStudioRange(data.period.start, data.period.end, dateOptions):t("all");
  const action = (url: string, label: string, primary: boolean) =>
    <UiLinkButton href={primary ? links[next] : url} variant={primary ? "primary" : "secondary"}>
      {primary ? t(next) : label}
    </UiLinkButton>;
  return <UiStack>
    <UiPageHeader level={1} title={<UiPageTitle>{name}</UiPageTitle>} context={[name, organizationName].filter(Boolean).join(" · ")}
      status={<UiTag tone={data?"positive":"neutral"}>{data?t("active"):t("starting")}</UiTag>}/>
    <UiMetrics>
      <UiStepCard title={t("brief")} status={<UiTag>{brief?t(brief.status==="approved"?"approved":"draft"):t("new")}</UiTag>}
        metric={brief?t("revision",{n:brief.revision}):t("write")} description={t("briefBody")}
        action={action(briefLink,t(brief?"viewBrief":"briefs"),next==="write" || next==="review")}/>
      <UiStepCard title={t("sources")} status={<UiTag>{t("files",{n:data?.files??0})}</UiTag>}
        metric={t("slots",{n:data?.slots??0})}
        description={data?.slots ? t("sourceStatus",{received:data.received,waiting:data.waiting}) : t("sourcesBody")} action={action(href("sources"),t("viewSearches"),next==="search" || next==="upload")}/>
      <UiStepCard title={t("listening")} status={<UiTag>{period}</UiTag>}
        metric={t("received",{n:data?.collected??0})} description={t("listeningBody")}
        action={action(href("knowledge"),t("listen"),next==="listen")}/>
      <UiStepCard title={t("studies")} status={<UiTag>{data?.latest?t("latest",{date:formatStudioDate(data.latest, dateOptions)}):t("new")}</UiTag>}
        metric={t("published",{n:data?.published??0})} description={t("studyBody")}
        action={action(href("deliverables"),t("viewStudies"),next==="read")}/>
    </UiMetrics>
    {data && workspace && <BrandActivity key={JSON.stringify([workspace.id,data.period,data.published])}
      workspace={workspace.id} slug={slug} period={data.period} timeZone={data.timeZone} published={data.published>0}/>}
  </UiStack>;
}
