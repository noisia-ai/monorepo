"use client";

import {formatPeriod,referencePeriod,type Comparison,type Period} from "../ui/UiPeriod";
import {UiNotice} from "../ui/UiFeedback";
import {setSignalMentionAttributeParamsV1} from "./signal-mention-attribute-choice";
import {UiAudienceFilters} from "../ui/UiAudienceFilters";
import {UiHelp} from "../ui/primitives/surfaces";
import {ChoiceFilter, UiFilterWithHelp} from "../ui/UiFilterBar";
import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";

import { signalMentionCountryChoicesV1,SIGNAL_FOCUS_CHOICES_V1, signalAttributeFilterShownV1, signalFocusNoteKeyV1, signalMentionCountryGroupsV1 } from "./signal-mention-attribute-choice";

type Options = { countries: string[]; category_focus_asked: boolean; current: boolean; brand_countries?: string[] };

function countryName(code: string, locale: string) {
  try { return new Intl.DisplayNames([locale], { type: "region" }).of(code) ?? code; } catch { return code; }
}

function useAttributeOptions(workspaceId: string,enabled=true) {
  const [options,setOptions]=useState<Options|null>(null);
  useEffect(() => {
    setOptions(null);
    if(!enabled)return;
    const controller = new AbortController();
    void fetch(`/api/data-os/signal/${encodeURIComponent(workspaceId)}/mentions/attributes`, { cache: "no-store", signal: controller.signal }).then(async response => {
      const body = response.ok ? await response.json() as { options: Options | null } : null;
      if (body?.options) setOptions(body.options);
    }).catch(() => undefined);
    return () => controller.abort();
  }, [workspaceId,enabled]);
  return options;
}

export function ListeningFilters({workspaceId,phone,segment,attributes,...props}: {
  workspaceId:string;phone:boolean;segment?:string;attributes?:boolean;
} & Omit<React.ComponentProps<typeof UiAudienceFilters>,"options"|"phone"|"inFrame"> & {networks?:string[];languages?:string[]}) {
  const options=useAttributeOptions(workspaceId,attributes);
  const locale=useLocale(),t=useTranslations("SignalV2");
  const [ref,setRef]=useState<{mode:Comparison;custom:Period}>();
  const [comparison,setComparison]=useState<{key:string;count:number|null}>();
  const overview=props.scope==="overview";
  const value=overview&&ref?{...props.value,comparison:ref.mode,custom:ref.custom}:props.value;
  const range=overview&&ref?referencePeriod(value.period,ref.mode,ref.custom):null;
  const query=new URLSearchParams({view:"all_conversations",date_from:range?.from??"",date_to:range?.to??"",conversation_segment:segment??"conversation"});
  setSignalMentionAttributeParamsV1(query,undefined,{country:value.countries[0]??"",focus:value.focus??"default"});
  if(value.language)query.set("language",value.language);
  if(value.author)query.set("author",value.author);
  value.networks.forEach(n=>query.append("network",n));
  const key=range?`/api/data-os/signal/${encodeURIComponent(workspaceId)}/topics-narratives/monitoring?${query}`:"";
  useEffect(()=>{
    if(!key)return;
    const controller=new AbortController();
    setComparison(undefined);
    void fetch(key,{cache:"no-store",signal:controller.signal}).then(async response=>{
      const body=response.ok?await response.json():null;
      if(!controller.signal.aborted)setComparison({key,count:body?.workspace_id===workspaceId && Number.isInteger(body?.denominator)?body.denominator:null});
    }).catch(()=>{if(!controller.signal.aborted)setComparison({key,count:null});});
    return ()=>controller.abort();
  },[key,workspaceId]);
  return <><UiAudienceFilters {...props} attributes={attributes} value={value} change={v=>{
    if(overview){
      setRef({mode:v.comparison,custom:v.custom});
      if(v.period===value.period && v.countries===value.countries && v.networks===value.networks &&
        v.author===value.author && v.language===value.language && v.focus===value.focus && v.passing===value.passing)return;
    }
    props.change(v);
  }} phone={phone} inFrame options={{
    countries:signalMentionCountryChoicesV1(options?.countries??[],props.value.countries[0]??""),
    networks:props.networks??[],languages:props.languages??[],
  }}/>
    {range&&<UiNotice>{formatPeriod(range,locale)} · {comparison?.key!==key?t("actions.loading"):
      comparison.count===null?t("errors.load"):t("mentions.summary",{count:comparison.count})}</UiNotice>}
  </>;
}

/**
 * The two per-mention filters of a page: the country a mention is placed in and whether it is about the category.
 * What they can offer is read once, apart from the page, from what is kept for the map the brand is served from. A
 * brand with nothing kept gets no control. The page decides what a choice reloads; nothing is filtered here.
 */
export function SignalMentionAttributeFilters({ workspaceId, country, focus, disabled = false,adaptive,countryOnly, onChange }: {
  workspaceId: string;adaptive?:boolean;countryOnly?:boolean;
  /** What the page was read with: a country code, `none` or nothing; and one of the relevance choices. */
  country: string; focus: string; disabled?: boolean;
  onChange: (choice: { country?: string; focus?: string }) => void;
}) {
  const t = useTranslations("SignalV2.attributeFilters"), locale = useLocale();
  const options=useAttributeOptions(workspaceId);
  // The choice just made stays on the control while the page reads it. Once the page is not reading, what it was read
  // with is the truth again: a reading that failed or that the page did not start leaves the control where it was.
  const [picked, setPicked] = useState<{ country?: string; focus?: string } | null>(null);
  useEffect(() => { if (!disabled && picked) setPicked(null); }, [disabled, picked]);
  const shown = signalAttributeFilterShownV1({ reading: disabled, picked, country, focus });
  const choose = (choice: { country?: string; focus?: string }) => { setPicked(choice); onChange(choice); };
  const countries = signalMentionCountryGroupsV1(options?.countries ?? [], shown.country, Array.isArray(options?.brand_countries) ? options.brand_countries : []);
  const option = (value: string) => <option key={value} value={value}>{value === "none" ? t("noCountry") : countryName(value, locale)}</option>;
  // Until the options arrive the controls show only what was already chosen; with nothing chosen and nothing kept, nothing.
  if (!options && !country && (focus === "default" || focus === "all")) return adaptive?countryOnly?<span aria-hidden/>:<><span aria-hidden/><span aria-hidden/></>:null;
  if(adaptive){
    const rows=(items:string[],group?:string)=>items.map(value=>({value,group,name:value==="none"?t("noCountry"):countryName(value,locale)}));
    return <>
     <ChoiceFilter label={t("countryLabel")} value={shown.country} disabled={disabled} change={country=>choose({country})}
       options={[{value:"",name:t("allCountries")},...rows(countries.brand,t("brandMarkets")),...rows(countries.rest,countries.brand.length?t("otherCountries"):undefined)]}/>
     {!countryOnly&&<UiFilterWithHelp><ChoiceFilter label={t("focusLabel")} value={shown.focus} disabled={disabled} change={focus=>choose({focus})}
       options={SIGNAL_FOCUS_CHOICES_V1.map(value=>({value,name:t(`focus.${value}`)}))}/>
     {shown.applying&&<span className="tw:sr-only" role="status">{t("applying")}</span>}
     {options&&<UiHelp content={{title:t("focusLabel"),body:t(signalFocusNoteKeyV1(options,shown.focus))}}/>}
    </UiFilterWithHelp>}</>
  }
  return <div className="signal-v2-attribute-filters">
    <label className="signal-v2-filter"><span>{t("countryLabel")}</span>
      <select aria-label={t("countryLabel")} value={shown.country} disabled={disabled} onChange={event => choose({ country: event.target.value })}>
        <option value="">{t("allCountries")}</option>
        {/* The brand's own markets come first, under their name: the map places mentions in more than a hundred countries. */}
        {countries.brand.length ? <><optgroup label={t("brandMarkets")}>{countries.brand.map(option)}</optgroup>
          <optgroup label={t("otherCountries")}>{countries.rest.map(option)}</optgroup></> : countries.rest.map(option)}
      </select></label>
    <label className="signal-v2-filter"><span>{t("focusLabel")}</span>
      <select aria-label={t("focusLabel")} value={shown.focus} disabled={disabled} onChange={event => choose({ focus: event.target.value })}>
        {SIGNAL_FOCUS_CHOICES_V1.map(value => <option key={value} value={value}>{t(`focus.${value}`)}</option>)}
      </select></label>
    {shown.applying ? <small role="status">{t("applying")}</small> : null}
    {options ? <small role="note">{t(signalFocusNoteKeyV1(options, shown.focus))}</small> : null}
  </div>;
}
