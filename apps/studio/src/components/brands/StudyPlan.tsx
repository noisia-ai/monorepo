"use client";

import {useState} from "react";
import {useTranslations} from "next-intl";
import type {BookEntry,StudyBook} from "@noisia/query-engine";
import {UiTable} from "../ui/UiTable";
import {UiButton} from "../ui/UiButton";
import {UiChipRow} from "../ui/UiTag";
import {UiLabeledInput} from "../ui/UiField";
import {UiNotice} from "../ui/UiFeedback";
import {UiDisclosure,UiFieldset,UiStack,UiFormGrid} from "../ui/UiSheet";
import {UiSelectField} from "../ui/primitives/inputs";
import {useMfpMutation} from "./useMfpResource";

export function StudyPlan({book,name,endpoint,onDone,onDenied}:{
  book:StudyBook;name:string;endpoint:string;onDone:()=>void;onDenied?:()=>void;
}){
  const t=useTranslations("Studies.plan");
  const [items,setItems]=useState(book.motives);
  const [selected,select]=useState(items[0]?.key);
  const [other,mergeWith]=useState("");
  const save=useMfpMutation(endpoint,onDenied);
  const item=items.find(m=>m.key===selected);
  const change=(patch:Partial<BookEntry>)=>setItems(items.map(m=>m===item?{...m,...patch}:m));
  const choices=(options:string[])=>options.map(value=>({value,label:t(value)}));
  const label=(m:BookEntry)=>({value:m.key,label:book.proposed?.includes(m.key)?t("proposed",{name:m.name}):m.name||t("new")});
  const proposed=items.filter(m=>book.proposed?.includes(m.key));
  const pairs=(book.similarity??[]).flatMap(({a,b,jaccard})=>{
    const first=items.find(m=>m.key===a),second=items.find(m=>m.key===b);
    return first && second?[{key:a+":"+b,cells:[label(first).label,label(second).label,Math.round(jaccard*100)+"%"]}]:[];
  });
  const comparison=<UiTable label={t("similarity")} caption={t("similarityHint")}
    columns={[{label:t("motive")},{label:t("compare")},{label:t("similarity"),numeric:true}]} rows={pairs}/>;
  const remove=(into?:BookEntry)=>{
    const rest=items.filter(m=>m!==item).map(m=>m===into && item?{...m,
      definition:[m.definition,item.definition].join(" ").trim(),
      evidence:[...new Set([...m.evidence,...item.evidence])]}:m);
    setItems(rest);
    select(into?.key??rest[0]?.key);
    mergeWith("");
  };
  const valid=items.length>0 && items.every(m=>m.name.trim() && m.definition.trim() && m.rationale.trim()
    && m.definition.length<=700 && m.evidence.length<=50);
  const send=(action:string)=>void save.send({action,revision:book.revision,motives:items}).then(result=>{if(result)onDone();});
  return <UiFieldset title={t("title",{name,revision:book.revision})} disabled={save.busy}>
    <UiStack narrow>
      <UiNotice>{t("waiting")}</UiNotice>
      {proposed.length>0 && <UiNotice>{t("additions",{names:proposed.map(m=>m.name).join(", ")})}</UiNotice>}
      {pairs.length>6?<UiDisclosure title={t("similarity")}>{comparison}</UiDisclosure>:pairs.length>0?comparison:null}
      {item && <>
        <UiSelectField label={t("motive")} options={items.map(label)} value={item.key}
          onChange={key=>{select(key);mergeWith("");}}/>
        <UiLabeledInput label={t("name")} value={item.name} maxLength={120} onChange={name=>change({name})}/>
        <UiLabeledInput label={t("definition")} rows={3} value={item.definition} maxLength={700} onChange={definition=>change({definition})}/>
        <UiFormGrid>
        <UiSelectField label={t("direction")} value={item.direction} options={choices(["trigger","barrier","mixed"])}
          onChange={value=>change({direction:value as BookEntry["direction"]})}/>
        <UiSelectField label={t("target")} value={item.target} options={choices(["category","own_brand","competitor_brand","alternative"])}
          onChange={value=>change({target:value as BookEntry["target"]})}/>
        <UiSelectField label={t("layer")} value={item.layer} options={choices(["personal","psychological","social","cultural"])}
          onChange={value=>change({layer:value as BookEntry["layer"]})}/>
        </UiFormGrid>
        <UiLabeledInput label={t("reason")} rows={2} maxLength={500} value={item.rationale} onChange={rationale=>change({rationale})}/>
        {items.length>1 && <UiSelectField label={t("merge")} value={other} onChange={mergeWith}
          options={[{value:"",label:t("separate")},...items.filter(m=>m!==item).map(label)]}/>}
        <UiChipRow>
          {other && <UiButton onClick={()=>remove(items.find(m=>m.key===other))}>{t("combine")}</UiButton>}
          <UiButton variant="danger" onClick={()=>remove()}>{t("remove")}</UiButton>
        </UiChipRow>
      </>}
      <UiButton disabled={items.length>=32} onClick={()=>{
        const key="human_"+crypto.randomUUID().replaceAll("-","");
        setItems([...items,{key,name:"",definition:"",direction:"trigger",layer:"personal",target:"category",rationale:"",evidence:[]}]);
        select(key);mergeWith("");
      }}>{t("add")}</UiButton>
      {save.error && <UiNotice tone="error">{t("error")}</UiNotice>}
      {save.pending ? <UiButton onClick={()=>void save.send().then(result=>{if(result)onDone();})}>{t("retry")}</UiButton> :
        <UiChipRow>
          <UiButton disabled={!valid} onClick={()=>send("save_plan")}>{t("save")}</UiButton>
          <UiButton variant="primary" disabled={!valid} onClick={()=>send("measure_plan")}>{t("measure")}</UiButton>
        </UiChipRow>}
    </UiStack>
  </UiFieldset>;
}
