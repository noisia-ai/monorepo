"use client";

import {useMemo,useState} from "react";
import {useLocale,useTranslations} from "next-intl";
import {UiButton,UiLinkButton} from "../ui/UiButton";
import {UiChipRow} from "../ui/UiTag";
import type {StepSetting,StepCap} from "@noisia/db/signal-first-build-policy";
import type {Change,Feature,Receipt,Spending,SpendingRequest,readBusinessSettings} from "@noisia/db/noisia-features";
import {UiPage,Overlay} from "../ui/primitives/surfaces";
import {UiFormGrid,UiSheet,UiSection,UiProperties,UiProperty,UiStack} from "../ui/UiSheet";
import {UiSwitch,UiLabeledInput} from "../ui/UiField";
import {UiSelectField} from "../ui/primitives/inputs";
import {UiTable} from "../ui/UiTable";
import {formatStudioDate} from "../../lib/studio-date";
import {usageCurrency} from "../../lib/usage-currency";
import {UiTag} from "../ui/UiTag";

import {featureKeys,defaultEnabled} from "@noisia/db/feature-keys";
const spendingKeys=featureKeys;
export type BrandProcessing={workspace_id:string;organization_id:string;name:string;enabled:boolean};
type Settings=Pick<Awaited<ReturnType<typeof readBusinessSettings>>,"organizations"|"settings"> & {available:Record<Feature,boolean>;brands?:BrandProcessing[];steps?:StepSetting[]};

export function byMonth(receipts:Receipt[]) {
  const groups=new Map<string,{key:string;organization:string|null;month:string;total:bigint;items:Receipt[]}>();
  for(const receipt of receipts){
    const month=receipt.at.slice(0,7);
    const key=month+":"+receipt.organization;
    const group=groups.get(key) ?? {key,organization:receipt.organization,month,total:0n,items:[] as Receipt[]};
    group.items.push(receipt);
    group.total+=BigInt(receipt.amount);
    groups.set(key,group);
  }
  return Array.from(groups.values());
}

export function AccountFeatures({initial,save,saveBrand,toggle,styleLink}:{initial:Settings;styleLink?:React.ReactNode;toggle?:(input:unknown)=>Promise<string|null>;save:(change:Change)=>Promise<boolean>;
  saveBrand?:(change:{workspace:string;enabled:boolean})=>Promise<boolean>}) {
  const t=useTranslations("AccountFeatures");
  const [query,search]=useState("");
  const [settings,setSettings]=useState(initial.settings);
  const [pending,setPending]=useState(false);
  const [notice,setNotice]=useState("");
  async function change(input:Change) {
    setPending(true);
    setNotice("");
    try {
      if(!await save(input))throw Error();
      setSettings(rows=>[...rows.filter(row=>row.feature!==input.feature || row.organization!==input.organization),input]);
      setNotice(t("saved"));
    }catch{setNotice(t("failed"));}
    finally{setPending(false);}
  }
  const [steps,setSteps]=useState(initial.steps??[]);
  async function changeStep(row:StepSetting,enabled:boolean){
    if(!toggle||pending)return;
    setPending(true);
    setNotice("");
    try{
      const {organization,step,policy}=row;
      const next=await toggle({organization,step,policy,enabled});
      if(!next)throw Error();
      setSteps(old=>old.map(item=>item.organization!==organization?item:
        {...item,policy:next,enabled:item.step===step?enabled:item.enabled}));
      setNotice(t("saved"));
    }catch{setNotice(t("automatic.refused"));}
    finally{setPending(false);}
  }
  const [brands,setBrands]=useState(initial.brands??[]);
  async function changeBrand(workspace:string,enabled:boolean) {
    if(!saveBrand)return;
    setPending(true);
    setNotice("");
    try {
      if(!await saveBrand({workspace,enabled}))throw Error();
      setBrands(rows=>rows.map(row=>row.workspace_id===workspace?{...row,enabled}:row));
      setNotice(t("saved"));
    }catch{setNotice(t("failed"));}
    finally{setPending(false);}
  }
  const [editing,edit]=useState<string>();
  const current=initial.organizations.find(org=>org.id===editing);
  const options=["inherit","on","off"].map(value=>({value,label:t(value)}));
  const switches=(organization:string|null)=><UiProperties>{featureKeys.map(feature=>{
    const label=t(feature+".name");
    const value=settings.find(s=>s.feature===feature && s.organization===organization)?.enabled;
    const update=(enabled:boolean|null)=>void change({organization,feature,enabled});
    return <UiProperty key={feature} label={label} action={
      !initial.available[feature]?<UiTag>{t("unavailable")}</UiTag>:
      organization===null?<UiSwitch label={label} hideLabel disabled={pending} checked={value??defaultEnabled(feature)} onChange={update}/>:
      <UiSelectField segmented label={label} hideLabel disabled={pending} options={options}
        value={value==null?"inherit":value?"on":"off"} onChange={v=>update(v==="inherit"?null:v==="on")}/>
    }>{t(feature+".description")}</UiProperty>;
  })}</UiProperties>;
  return <UiPage title={t("title")} actions={<UiChipRow>{!current && notice && <span role="status">{notice}</span>}<UiLinkButton href="/settings/noisia/usage">{t("usage")}</UiLinkButton>{styleLink}</UiChipRow>}>
    <UiFormGrid>
      <UiSheet>
        <UiSection title={t("functions")}>{switches(null)}</UiSection>
      </UiSheet>
      <UiSheet>
        <UiSection title={t("organizations")} description={t("help")}>
          <UiLabeledInput label={t("findOrganization")} value={query} onChange={search}/>
          <UiTable label={t("organizations")} columns={[{label:t("organization")},{label:t("functions")}]}
            rows={initial.organizations.filter(row=>row.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())).map(row=>({
              key:row.id, cells:[row.name,<UiButton key="edit" disabled={pending} onClick={()=>{setNotice("");edit(row.id);}}>{t("edit")}</UiButton>]
            }))}/>
          {current && <Overlay kind="sheet" open title={current.name} onOpenChange={open=>{if(!open && !pending)edit(undefined);}}>
            <UiStack>
              {notice && <span role="status">{notice}</span>}
              {switches(current.id)}
              <OrganizationProcessing organization={current.id} brands={brands} steps={steps} pending={pending}
                changeStep={toggle?changeStep:undefined} changeBrand={saveBrand?changeBrand:undefined}/>
            </UiStack>
          </Overlay>}
        </UiSection>
      </UiSheet>
    </UiFormGrid>
  </UiPage>;
}

export function OrganizationProcessing({organization,brands,steps,pending,changeStep,changeBrand}:{
  organization:string;brands:BrandProcessing[];steps:StepSetting[];pending:boolean;
  changeStep?:(row:StepSetting,enabled:boolean)=>Promise<void>;changeBrand?:(id:string,enabled:boolean)=>Promise<void>;
}){
  const t=useTranslations("AccountFeatures");
    const rows=brands.filter(row=>row.organization_id===organization);
    const actions=steps.filter(row=>row.organization===organization);
    return <UiSection title={t("automatic.title")}>
      {actions.length?<UiProperties>{actions.map(row=>
        <UiProperty key={row.step} label={t("automatic."+row.step)} action={
          <UiSwitch label={t("automatic."+row.step)} hideLabel disabled={!row.configured||pending||!changeStep}
            checked={row.enabled} onChange={value=>void changeStep?.(row,value)}/>
        }>{t(row.configured?"automatic.configured":"automatic.missing")}</UiProperty>)}</UiProperties>:t("automatic.unavailable")}
      {rows.length?<UiProperties>{rows.map(row=><UiProperty key={row.workspace_id} label={row.name} action={
      <UiSwitch label={t("automatic.switch",{brand:row.name})} hideLabel disabled={pending||!changeBrand} checked={row.enabled}
        onChange={enabled=>void changeBrand?.(row.workspace_id,enabled)}/>
    }>{t("automatic.description")}</UiProperty>)}</UiProperties>:null}
    </UiSection>;
}

export function ReceiptHistory({initial,load,timeZone="America/Mexico_City"}:{timeZone?:string;initial:Awaited<ReturnType<typeof readBusinessSettings>>;load:(req:SpendingRequest)=>Promise<Spending>}) {
  const t=useTranslations("AccountFeatures");
  const [notice,setNotice]=useState("");
  const locale=useLocale();
  const money=usageCurrency(locale);
  const usd=(amount:bigint)=>money.format(Number(amount)/1e6);
  const [summary,setSummary]=useState<Spending & {page:number}>({receipts:initial.receipts,more:initial.more,page:0});
  const [detail,setDetail]=useState<Spending & {page:number;key:string}>();
  const [loading,setLoading]=useState(false);
  const months=useMemo(()=>byMonth(summary.receipts),[summary.receipts]);
  const receipt=months.find(m=>m.key===detail?.key);
  async function show(page:number,group?:typeof receipt){
    if(loading)return;
    setLoading(true);
    setNotice("");
    try{
      if(group){
        const {organization,month,key}=group;
        const slice=await load({page,detail:{organization,month}});
        setDetail({...slice,page,key});
      }else{
        const slice=await load({page});
        setSummary({...slice,page});
        setDetail(undefined);
      }
    }catch{setNotice(t("loadFailed"));}
    finally{setLoading(false);}
  }
  const pager=(data:Spending & {page:number},group?:typeof receipt)=>data.page || data.more?<UiChipRow>
    <UiButton disabled={!data.page||loading} onClick={()=>void show(data.page-1,group)}>{t("previous")}</UiButton>
    <UiButton disabled={!data.more||loading} onClick={()=>void show(data.page+1,group)}>{t("next")}</UiButton>
  </UiChipRow>:null;
  const org=(id:string|null)=>initial.organizations.find(item=>item.id===id)?.name ?? t("unassigned");
  return <>
      {notice && <span role="status">{notice}</span>}
      <UiSection title={t("spend")} description={t("basis")}>
        <UiTable label={t("spend")} columns={[{label:t("organization")+" · "+t("month")},
          ...spendingKeys.map(key=>({label:t(key+".name"),numeric:true})),{label:t("total"),numeric:true}]}
          state={months.length?undefined:t("empty")} rows={months.map(group=>({
            key:group.key,selected:group===receipt,onOpen:()=>group===receipt?setDetail(undefined):void show(0,group),
            tags:<UiTag>{group.month}</UiTag>,
            cells:[org(group.organization),...spendingKeys.map(feature=>usd(group.items.reduce(
              (total,r)=>total+(r.feature===feature?BigInt(r.amount):0n),0n))),usd(group.total)]
          }))}/>
        {pager(summary)}
        {loading && <span role="status">{t("loading")}</span>}
        {receipt && detail && <UiTable caption={org(receipt.organization)+" · "+receipt.month}
          columns={[{label:t("date")},{label:t("function")},{label:t("total"),numeric:true}]}
          state={detail.receipts.length?undefined:t("empty")} rows={detail.receipts.map((r,index)=>({key:String(index),cells:[formatStudioDate(r.at,{locale,timeZone,style:"datetime"}),t(r.feature+".name"),usd(BigInt(r.amount))]}))}/>}
        {receipt && detail && pager(detail,receipt)}
      </UiSection>
    </>;
}

type UsageLimit=Omit<StepCap,"step"> & {step:StepCap["step"]|"source_plan"};
export function StepLimits({caps,organizations,save}:{caps:UsageLimit[];organizations:Settings["organizations"];
  save:(input:unknown)=>Promise<string|null>}){
  const t=useTranslations("AccountFeatures");
  const [rows,setRows]=useState(caps);
  const money=usageCurrency(useLocale());
  const [editing,edit]=useState<string>();
  const current=organizations.find(org=>org.id===editing);
  const [busy,setBusy]=useState(false);
  const limits=organizations.flatMap(org=>{
    const items=rows.filter(row=>row.organization===org.id);
    if(!items.length)return [];
    return [{key:org.id,cells:[org.name,
      <UiStack key="limits">{items.map(row=><span key={row.step}>
        {t("automatic."+row.step)} · {row.cap===null?"—":money.format(Number(row.cap)/1e6)}
      </span>)}</UiStack>,
      <UiButton key="edit" disabled={busy} onClick={()=>{setNotice("");edit(org.id);}}>{t("edit")}</UiButton>
    ]}];
  });
  const [values,setValues]=useState<Record<string,string>>({});

  const [notice,setNotice]=useState("");
  async function update(row:UsageLimit,amount:string){
    if(busy)return;
    setBusy(true);setNotice("");
    try{
      const {organization,step,policy}=row;
      const next=await save({organization,step,policy,amount});
      if(!next)throw Error();
      const cap=String(Math.round(Number(amount.replace(",","."))*1e6));
      setRows(old=>old.map(item=>item.organization===organization && (item.step==="source_plan")===(step==="source_plan")?
        {...item,policy:next,cap:item.step===step?cap:item.cap}:item));
      setNotice(t("saved"));
    }catch{setNotice(t("automatic.refused"));}
    finally{setBusy(false);}
  }
  return <UiSection title={t("automatic.limits")} description={t("automatic.help")}>
    <UiTable label={t("automatic.limits")} state={limits.length?undefined:t("empty")} rows={limits}
      columns={[{label:t("organization")},{label:t("cap"),flexible:true},{label:t("edit"),summary:true}]}/>
    {current && <Overlay kind="sheet" open title={current.name} onOpenChange={open=>{
      if(!open && !busy){edit(undefined);setValues({});}
    }}>
      <UiStack>
        {notice && <span role="status">{notice}</span>}
        <UiProperties>{rows.filter(row=>row.organization===current.id).map(row=>{
          const key=current.id+row.step;
          // Keep the exact value in the editor so saving never rounds a sub-cent policy.
          const value=values[key]??(row.cap===null?"":String(Number(row.cap)/1e6));
          return <UiProperty key={key} label={t("automatic."+row.step)} action={
            <UiButton disabled={busy||!value} onClick={()=>void update(row,value)}>{t("automatic.save")}</UiButton>}>
            <UiLabeledInput label={t("automatic.amount",{step:t("automatic."+row.step)})} value={value}
              onChange={amount=>setValues(old=>({...old,[key]:amount}))}/>
          </UiProperty>;
        })}</UiProperties>
      </UiStack>
    </Overlay>}
  </UiSection>;
}
