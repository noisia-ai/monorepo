import { profileTimeZone } from "@/lib/studio-time-zone";
import {requireTeamUser} from "@/lib/auth/app-guards";
import {getLocale,getTranslations} from "next-intl/server";
import {UiLinkButton} from "@/components/ui/UiButton";
import {UiChipRow} from "@/components/ui/UiTag";
import {usageCurrency} from "@/lib/usage-currency";
import {UiTable} from "@/components/ui/UiTable";
import {UiPage} from "@/components/ui/primitives/surfaces";
import {UiSection,UiSheet,UiSplit} from "@/components/ui/UiSheet";
import {StepLimits,ReceiptHistory} from "@/components/team-pages/AccountFeatures";
import {loadUsage,setStepCap,spending} from "../actions";

export const dynamic = "force-dynamic";

export default async function UsagePage({searchParams}:{searchParams:Promise<{page?:string}>}){
  const {appUser} = await requireTeamUser("/settings/noisia/usage");
  const raw=(await searchParams).page;
  const page=typeof raw==="string" && /^\d{1,6}$/u.test(raw)?Number(raw):0;
  const {data,initial,caps}=await loadUsage(page);
  const t=await getTranslations("AccountFeatures");
  const format=usageCurrency(await getLocale());
  const money=(cents:string|null)=>cents===null?"—":format.format(Number(cents)/100);
  return <UiPage title={t("usage")} actions={<UiLinkButton href="/settings/noisia">{t("title")}</UiLinkButton>}>
    <UiSplit shown="both" asideFirst aside={
      <UiSheet><StepLimits caps={caps} organizations={initial.organizations} save={setStepCap}/></UiSheet>
    } main={
      <UiSheet>
        <UiSection title={t("byBrand")} description={t("usageBasis")}>
          <UiTable label={t("byBrand")} columns={["organization","brand","function","total","paused","pending"].map((key,i)=>({label:i?t(key):t("month")+" · "+t(key),numeric:i>=3}))}
            state={data.rows.length?undefined:t("empty")} rows={data.rows.map((row,i)=>({
              key:String(i),
              continuation:i>0 && row.month===data.rows[i-1]!.month && row.organization_id===data.rows[i-1]!.organization_id,
              cells:[row.month+" · "+(row.organization??t("unassigned")),row.brand??t("unassigned"),t("areas."+row.feature),
                money(row.actual),row.pauses,row.pending]
            }))}/>
          <UiChipRow>
            {page>0 && <UiLinkButton href={`/settings/noisia/usage?page=${page-1}`}>{t("previous")}</UiLinkButton>}
            {data.more && <UiLinkButton href={`/settings/noisia/usage?page=${page+1}`}>{t("next")}</UiLinkButton>}
          </UiChipRow>
        </UiSection>
      </UiSheet>
    }/>
    <UiSheet>
      <ReceiptHistory timeZone={await profileTimeZone(appUser)} initial={initial} load={spending}/>
    </UiSheet>
  </UiPage>;
}
