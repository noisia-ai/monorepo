import { useTranslations } from "next-intl";
import { ArrowRight, CheckCircle, Stack, BookOpen, Compass, Lightbulb, ListNumbers, Path } from "@phosphor-icons/react/ssr";
import { components } from "../../lib/study-spec/components";
import { evidenceBySuffix, records, safeAsset, tableRows, type BlockProps } from "../../lib/study-page/blocks";
import { UiStudyCompare } from "./UiStudyCompare";
import { UiStudyFree } from "./UiStudyFree";
import { UiStudyEvidence } from "./UiStudyEvidence";
import { UiSheet, UiSection, UiStack } from "./UiSheet";
import { UiMetric, UiMetrics } from "./UiMetric";
import { UiQuote } from "./UiQuote";
import { UiTable } from "./UiTable";
import { SignalSourceIcon } from "./SignalSourceIcon";
import { UiEmpty } from "./UiEmpty";

export function UiStudyBlocks(props: BlockProps) {
  const t = useTranslations("StudyPage");
  const { block, mode, theme, poster } = props;
  const { component: id, text, values } = block;
  const read = mode === "read";
  const { palette } = theme;
  const table = Object.values(block.tables)[0];
  const rows = table ? tableRows(table) : [];
  const groups = records(block);
  const amounts = Object.values(values);
  const evidence = evidenceBySuffix(block);
  const body = read ? 16 : 24;
  if (id === "free") return <UiStudyFree block={block} sealed={!!poster}/>;
  if (id === "brand_cards" || id === "chart" || components[id].preset)
    return id === "brand_cards" || table || block.chart ? <UiStudyCompare {...props}/> : <UiEmpty>{t("empty")}</UiEmpty>;
  if (["in_real_life","quote_bubble","quote_capture","review_card","ad_card"].includes(id))
    return <UiStudyEvidence {...props}/>;
  if (id === "cover" || id === "chapter_divider" || id === "closing") {
    return <div style={{ maxWidth:read ? "100%" : "64%", display:"grid", gap:"var(--ui-space-5)", alignContent:"center" }}>
      {text.brand && <strong style={{fontSize:read ? 21 : 34, color:palette.up}}>{text.brand}</strong>}
      {(text.subtitle || text.answer) && <p style={{fontSize:read ? 22 : 42, lineHeight:1.3, margin:0}}>{text.subtitle ?? text.answer}</p>}
      {id === "closing" && <span>{text.signature ?? theme.firma}</span>}
    </div>;
  }
  if (id === "conversation_total") return <div style={{display:"grid", alignContent:"center", height:"100%"}}>
    {text.label && <strong>{text.label}</strong>}
    <strong aria-label={t("total")} style={{fontSize:read ? 54 : 124, lineHeight:1.3, color:palette.up}}>
      {values.total?.text ?? amounts[0]?.text}</strong>
  </div>;
  if (table && ["geo_table","sources_list","topic_map"].includes(id)) {
    return <UiTable label={text.caption ?? table.base} caption={text.note}
      columns={table.columns.map(c => ({label:c.label, numeric:c.role === "measure"}))}
      rows={rows.map((row,i) => ({key:String(i), cells:row.map((value,j) =>
        ["red","network"].includes(table.columns[j]!.name) ? <span key={j}><SignalSourceIcon platform={value} size={12}/> {value}</span> : value)}))}/>;
  }
  if (id === "chapter_dashboard") return <div style={{display:"grid",gap:"var(--ui-space-4)",height:"100%",gridTemplateRows:read ? "auto auto" : "auto minmax(0,1fr)"}}>
    <UiMetrics>{Object.entries(values).map(([k,v]) => <UiMetric key={k} headline={v.text} label={table?.columns.find(c => c.name === k)?.label ?? text.caption ?? t("total")}
      footer={table?.base}/>)}</UiMetrics>
    {table && <UiStudyCompare {...props} height={Math.max(160,(props.height ?? 690)-160)} block={{...block, component:table.columns.some(c => c.type === "month") ? "monthly_compare" : "brand_share"}}/>}
  </div>;
  const items = Array.from({length:Math.max(groups.length, rows.length)}, (_,i) => {
    const fields = groups[i]?.fields ?? {};
    const suffix = groups[i]?.suffix ?? String(i+1);
    const extra = Object.entries(fields).filter(([k]) => !["label","body","caption"].includes(k)).map(([,v]) => v);
    return { suffix, title: fields.label ?? rows[i]?.[0], body: fields.body ?? rows[i]?.slice(1).join(" · "), extra };
  });
  if (!items.length) return <UiEmpty>{t("empty")}</UiEmpty>;
  const list = ["answers","where_to_act","next_phase","offers_list"].includes(id);
  if (list) return <UiTable label={t(id as "answers" | "where_to_act" | "next_phase" | "offers_list")}
    columns={[{label:t("subject")},{flexible:true,label:t(id as "answers" | "where_to_act" | "next_phase" | "offers_list")}, ...(amounts.length ? [{label:t("figure"),numeric:true}] : [])]}
    rows={items.map(({suffix,title,body,extra}) => ({ key:suffix,cells:[title,body,...(amounts.length ? [extra.join(" · ")] : [])]}))}/>;
  const Icon = id === "layers_frame" ? Stack : id === "glossary" ? BookOpen : id === "method" ? Compass :
    id === "recommendations" ? Lightbulb : id === "journey" ? Path : id === "contents" ? ListNumbers :
      id === "before_after" ? ArrowRight : CheckCircle;
  const count = id === "glossary" || id === "layers_frame" ? 2 : id === "contents" ? Math.ceil(items.length/2) :
    id === "journey" ? items.length : Math.min(4,items.length);
  return <div style={{display:"grid", gap:"var(--ui-space-4)", gridTemplateColumns:read ? "1fr" : `repeat(${count},minmax(0,1fr))`, alignContent:"center",height:"100%"}}>
    {items.map(({suffix,title,body:copy,extra}) => {
      const entry = evidence.get(suffix);
      const src = safeAsset(entry?.photos[0], mode === "print" || !!poster);
      return <UiSheet key={suffix}><UiSection><UiStack gap={4}>
        {src && <img src={src} alt={title ?? ""} referrerPolicy="no-referrer" style={{width:"100%",height:read ? 160 : 148,objectFit:"cover"}}/>}
        {extra.length > 0 && <strong style={{fontSize:read ? 32 : 44, lineHeight:1.3,color:palette.up}}>{extra.join(" · ")}</strong>}
        {title && <div style={{display:"flex", alignItems:"baseline",gap:"var(--ui-space-2)",fontSize:read ? 18 : 30,lineHeight:1.25}}>
          <Icon size={read ? 14 : 22} color={palette.up}/><strong>{title}</strong></div>}
        {copy && <p style={{fontSize:body,lineHeight:1.4,margin:0}}>{copy}</p>}
        {entry?.quotes.map((q,j) => <UiQuote key={j} platform={q.network} date={q.date} source={t("source")} href={poster ? undefined : q.url}>{q.text}</UiQuote>)}
      </UiStack></UiSection></UiSheet>;
    })}
  </div>;
}
