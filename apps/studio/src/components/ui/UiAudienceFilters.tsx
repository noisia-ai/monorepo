"use client";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { UiTag } from "./UiTag";
import { UiChip } from "./UiChoice";
import { signalPlatformNameV1 } from "../signal-v2/signal-display-text";
import { useLocale, useTranslations } from "next-intl";
import { Globe, Broadcast, FunnelSimple, SlidersHorizontal, CaretRight, CaretLeft } from "@phosphor-icons/react";
import {UiScrollArea} from "./UiScrollArea";
import { UiFilterBar } from "./UiFilterBar";
import { UiPeriod, UiPeriodEditor, listeningLabel, formatPeriod, type Period, type Comparison } from "./UiPeriod";
import { SignalSourceIcon } from "./SignalSourceIcon";
import { FilterPill, Overlay, pill, Divider } from "./primitives/surfaces";
import { Button } from "./primitives/button";
import { TextControl, Toggle, Picker } from "./primitives/inputs";

export type Selection = {
  period: Period;
  comparison: Comparison;
  custom: Period;
  networks: string[];
  countries: string[];
  language: string;
  author: string;
  passing: boolean;
  focus?: string;
  extra?: Record<string,string>;
};
type Options = { networks: string[]; countries: string[]; languages: string[] };
type Props = {
  phone: boolean;
  inFrame?: boolean;
  scope?: "overview"|"mentions";
  disabled?: boolean;
  attributes?: boolean;
  data?: React.ReactNode;
  extraFields?: {key:string; label:string; choices?:{value:string; name:string}[]}[];
  today: string;
  earliest: string;
  last?: string;
  timezone: string;
  options: Options;
  value: Selection;
  change: (value: Selection) => void;
};
export function UiAudienceChecks({
  values,
  chosen,
  onChange,
  network,
}: {
  values: string[];
  chosen: string[];
  onChange: (v: string[]) => void;
  network: boolean;
}) {
  const attr=useTranslations("SignalV2.attributeFilters");
  const t = useTranslations("TopicsV4"),
    locale = useLocale(),
    [search, set] = useState("");
  const names = new Intl.DisplayNames(locale, { type: "region" });
  const label = (v: string) =>
    network ? signalPlatformNameV1(v) : v==="none"?attr("noCountry"): /^[A-Z]{2}$/.test(v) ? (names.of(v) ?? v) : v;
  return (
    <div className="tw:grid tw:gap-1 tw:py-2">
      <TextControl label={t("search")} value={search} change={set} />
      <UiScrollArea className="tw:max-h-56">
        {[...new Set([...values, ...chosen])]
          .filter((v) => (v + " " + label(v)).toLowerCase().includes(search.toLowerCase()))
          .map((v) => (
            <Toggle
              key={v}
              label={
                <>
                  {network && <SignalSourceIcon platform={v} />}
                  {label(v)}
                </>
              }
              checked={chosen.includes(v)}
              onChange={(on) => onChange(on ? [...chosen, v] : chosen.filter((k) => k !== v))}
            />
          ))}
      </UiScrollArea>
    </div>
  );
}
export function UiAudienceFilters({ phone, today, earliest, last, timezone, value, options, change,
  inFrame, scope, data, attributes=true, disabled, extraFields=[] }: Props) {
  const attr=useTranslations("SignalV2.attributeFilters");
  const [slot,target]=useState<Element|null>(null);
  useEffect(()=>{target(inFrame && phone ? document.querySelector(".ui-frame-top [data-ui-filter-slot]") : null);},[phone,inFrame]);
  const t = useTranslations("TopicsV4"),
    tc = useTranslations("Controls"),
    locale = useLocale();
  const [open, setOpen] = useState(""),
    [draft, set] = useState(value);
  const show = (name: string) => {
    if (name && !open) set(value);
    setOpen(name);
  };
  const tz=useTranslations("SignalV2.workspaceTopics");
  const through = last ? (
    <UiTag>
      {t("through", {
        day: new Intl.DateTimeFormat(locale, {
          day: "numeric",
          month: "short",
          timeZone: "UTC",
          ...(last.slice(0, 4) !== today.slice(0, 4) ? { year: "numeric" as const } : {}),
        }).format(new Date(last)),
      })}
    </UiTag>
  ) : null;
  const calendar = { phone, today, earliest, timezone };
  const apply = (v: Selection) => {
    change(v);
    show("");
  };
  const footer = (
    <>
      <Button
        variant="quiet"
        onClick={() =>
          set({ ...draft, countries: [], networks: [], author: "", language: "", passing: false, focus:"default", extra:{}, comparison:phone?"none":draft.comparison })
        }
      >
        {t("clear")}
      </Button>
      <Button variant="primary" disabled={disabled || draft.author.length>120 || draft.networks.length>20 || (draft.extra?.q?.length??0)>300} onClick={() => apply(draft)}>
        {t("apply")}
      </Button>
    </>
  );
  const hasAudience = scope !== "overview" || attributes;
  const fields = (
    <div className="tw:grid tw:gap-3">
      {attributes && scope && <strong>{attr("focusLabel")}</strong>}
      {!attributes?null:scope ? <Picker label={attr("focusLabel")} items={["default","all","about","passing","other_sense","undetermined"].map(v=>attr("focus."+v))}
        value={attr("focus."+(draft.focus??"default"))}
        change={name=>set({...draft,focus:["default","all","about","passing","other_sense","undetermined"].find(v=>attr("focus."+v)===name)})}/> : <Toggle
        slider
        checked={draft.passing}
        label={t("passing")}
        onChange={(passing) => set({ ...draft, passing })}
      />}
      {hasAudience && <><span className="tw:text-ui-xs tw:text-muted-foreground">{t("language")}</span>
      <Picker
        label={t("language")}
        items={[t("all"), ...options.languages.map(v=>v.toUpperCase())]}
        value={draft.language.toUpperCase() || t("all")}
        change={(v) => set({ ...draft, language: v === t("all") ? "" : options.languages.find(x=>x.toUpperCase()===v)??v })}
      />
      <TextControl label={t("author")} value={draft.author} change={(author) => set({ ...draft, author })} /></>}
      {extraFields.map(field=>{
        const choose=(value:string)=>set({...draft,extra:{...draft.extra,[field.key]:value}});
        const selected=draft.extra?.[field.key]??"";
        const labels=field.choices?.map((o,i)=>field.key==="topic" && i?i+". "+o.name:o.name);
        return labels ? <div key={field.key}><strong>{field.label}</strong><Picker label={field.label} items={labels}
          search={field.key==="topic"} value={labels[field.choices!.findIndex(o=>o.value===selected)]??labels[0]!}
          change={label=>choose(field.choices![labels.indexOf(label)]?.value??"")}/></div> :
          <TextControl key={field.key} label={field.label} value={selected} change={choose}/>;
      })}
      {data}
    </div>
  );
  const choices = (k: "networks" | "countries") => (
    <UiAudienceChecks
      network={k === "networks"}
      values={options[k]}
      chosen={draft[k]}
      onChange={(values) => set({ ...draft, [k]: scope && k==="countries"?values.slice(-1):values })}
    />
  );
    const regions = new Intl.DisplayNames(locale, {type:"region"});
    const countryName = (code:string) => code==="none" ? attr("noCountry")
      : /^[A-Z]{2}$/u.test(code) ? regions.of(code) ?? code : code;
    const fieldName=(field:typeof extraFields[number],v:string)=>field.choices?.find(o=>o.value===v)?.name ?? v;
    const chips = [
      ...(hasAudience?value.networks:[]).map(n=>({label:signalPlatformNameV1(n), network:n, clear:{networks:value.networks.filter(v=>v!==n)}})),
      ...(attributes?value.countries:[]).map(n=>({label:countryName(n),clear:{countries:value.countries.filter(v=>v!==n)}})),
      {label:hasAudience?value.language.toUpperCase():"",clear:{language:""}},
      {label:hasAudience?value.author:"",clear:{author:""}},
      {label:!attributes?"":!phone && value.focus && value.focus!=="default"?attr("focus."+value.focus):value.passing?attr("focus.all"):"",clear:{passing:false,focus:"default"}},
      {label:value.comparison!=="none" && (value.comparison!=="previous"||!!scope) ?
        value.comparison==="custom"?formatPeriod(value.custom,locale):tc(value.comparison) : "",clear:{comparison:"none" as const}},
      ...extraFields.map(f=>({label:value.extra?.[f.key]?fieldName(f,value.extra[f.key]!):"",
        clear:{extra:{...value.extra,[f.key]:""}}})),
    ].filter(x=>x.label);
  const activeChips=chips.map((chip,i)=>
    <UiChip key={i} disabled={disabled} removeLabel={t("clear")+" "+chip.label}
      onRemove={()=>apply({...value,...chip.clear})}>
      {"network" in chip ? <SignalSourceIcon platform={chip.network} label={chip.label}/> : chip.label}
    </UiChip>);
  if (phone) {
    const period = open==="period", compare = open==="compare", overview = scope==="overview";
    const nested = open!=="" && open!=="filters";
    const language = draft.language.toUpperCase() || t("all");
    const extra = extraFields.find(f=>f.key===open);
    const trigger = <Button aria-label={t("filters")+(chips.length?" · "+chips.length:"")} disabled={disabled}
      onClick={()=>show("filters")}><FunnelSimple aria-hidden size={18}/>{!slot&&t("filters")}{chips.length||null}</Button>;
    const row = (key:string,label:string,display:string) => (
      <Button key={key} variant="quiet" block className="tw:justify-between! tw:min-w-0" onClick={()=>show(key)}>
        <span>{label}</span>
        <span className="tw:flex tw:min-w-0 tw:items-center tw:gap-1 tw:text-ui-xs tw:text-muted-foreground">
          <span className="tw:truncate">{display || t("all")}</span><CaretRight aria-hidden className="tw:shrink-0"/>
        </span>
      </Button>
    );
    const title = extra?.label ?? (open==="passing"?attr("focusLabel"):t(period?"date":compare?"compare":
      open==="networks"?"network":open==="countries"?"country":open==="language"?"language":open==="author"?"author":"filters"));
    const choice = (label:string,selected:boolean,choose:()=>void)=>
      <Button key={label} variant="quiet" block aria-pressed={selected} onClick={()=>{choose();show("filters");}}>
        {label}{selected?" ✓":""}
      </Button>;
    return <UiFilterBar audience>
      {slot?createPortal(trigger,slot):trigger}
      <UiScrollArea axis="x" className="ui-period-line">
        <Button onClick={()=>show("period")} disabled={disabled}>{listeningLabel(value.period,locale,tc("monthShort"))}</Button>
        {activeChips}
      </UiScrollArea>
      <Overlay kind="drawer" title={title} open={!!open} onOpenChange={v=>!v&&show("")}
        footer={period||compare?undefined:nested?<Button onClick={()=>show("filters")}>{t("apply")}</Button>:footer}>
        {nested&&<Button variant="quiet" onClick={()=>show("filters")}><CaretLeft aria-hidden/>{t("filters")}</Button>}
        <div key={open} className="tw:grid tw:grid-cols-1 tw:gap-1 tw:min-w-0">
          {period||compare ? <>
            <UiPeriodEditor {...calendar} value={period?draft.period:draft.custom}
              compare={compare?draft.comparison:undefined} onCancel={()=>show("filters")}
              onApply={(v,m)=>{set(period?{...draft,period:v}:{...draft,custom:v,comparison:m??"none"});show("filters");}}/>
          </> : open==="networks"?choices("networks"):
          open==="countries"?<UiAudienceChecks network={false} values={options.countries} chosen={draft.countries}
            onChange={values=>set({...draft,countries:scope?values.slice(-1):values})}/>:
          open==="author"?<TextControl label={t("author")} value={draft.author} change={author=>set({...draft,author})}/>:
          open==="language"?["",...new Set(options.languages)].map(v=>choice(v.toUpperCase()||t("all"),v===draft.language,()=>set({...draft,language:v}))):
          open==="passing"?[false,true].map(passing=>choice(attr(passing?"focus.all":"focus.default"),draft.passing===passing,()=>set({...draft,passing}))):
          extra?extra.choices?extra.choices.map(o=>choice(o.name,o.value===(draft.extra?.[open]??""),()=>set({...draft,extra:{...draft.extra,[open]:o.value}}))):
            <TextControl label={extra.label} value={draft.extra?.[open]??""} change={v=>set({...draft,extra:{...draft.extra,[open]:v}})}/>:
          <>
            {row("period",t("date"),listeningLabel(draft.period,locale,tc("monthShort")))}
            {!overview&&row("compare",t("compare"),draft.comparison==="custom"?formatPeriod(draft.custom,locale):tc(draft.comparison))}
            {hasAudience&&row("networks",t("network"),draft.networks.map(signalPlatformNameV1).join(", "))}
            {attributes&&row("countries",t("country"),draft.countries.map(countryName).join(", "))}
            {hasAudience&&row("language",t("language"),language)}
            {hasAudience&&row("author",t("author"),draft.author)}
            {attributes&&row("passing",attr("focusLabel"),attr(draft.passing?"focus.all":"focus.default"))}
            {extraFields.map(field=>row(field.key,field.label,fieldName(field,draft.extra?.[field.key]??"")))}
            <Divider/>
            {through}
            <span className="tw:text-muted-foreground tw:text-ui-xs">{tz("workspaceTimezone",{timezone})}</span>
          </>}
        </div>
      </Overlay>
    </UiFilterBar>;
  }
  return (
    <UiFilterBar audience>
      <UiPeriod {...calendar} value={value.period} onApply={(period) => apply({ ...value, period })} />

      <UiPeriod
        {...calendar}
        value={value.custom}
        compare={value.comparison}
        onApply={(custom, m) => apply({ ...value, custom, comparison: m ?? "none" })}
      />
      {(["networks", "countries"] as const).map((k) => {
        if(k==="countries" ? !attributes : !hasAudience)return null;
        const label = t(k === "networks" ? "network" : "country");
        return (
          <FilterPill
            key={k}
            icon={k==="networks"?<Broadcast size={16}/>:<Globe size={16}/>}
            label={label}
            value={k==="countries" && value.countries.length===1 && /^[A-Z]{2}$/.test(value.countries[0]!)
              ? countryName(value.countries[0]!) : value[k].length ? label+" · "+value[k].length:undefined}
            open={open === k}
            onOpenChange={(on) => show(on ? k : "")}
          >
            <div className="tw:w-64 tw:p-3">
              {choices(k)}
              <div className="tw:flex tw:justify-end tw:gap-2">
                <Button variant="quiet" onClick={() => set({ ...draft, [k]: [] })}>
                  {t("clear")}
                </Button>
                <Button variant="primary" disabled={disabled || draft.author.length>120 || draft.networks.length>20 || (draft.extra?.q?.length??0)>300} onClick={() => apply(draft)}>
                  {t("apply")}
                </Button>
              </div>
            </div>
          </FilterPill>
        );
      })}
      {(hasAudience || extraFields.length > 0) && <button data-ui-control="UiAudienceFilters" type="button" className={pill} onClick={() => show("more")}>
        <SlidersHorizontal />
        {t("more")}
        {value.author || value.language || value.passing ? " •" : ""}
      </button>}
      {through}
      {chips.length>0&&<div className="tw:flex tw:basis-full tw:flex-wrap tw:gap-2">{activeChips}</div>}
      <Overlay
        kind="sheet"
        title={t("more")}
        open={open === "more"}
        onOpenChange={(v) => !v && show("")}
        footer={footer}
      >
        {fields}
      </Overlay>
    </UiFilterBar>
  );
}
