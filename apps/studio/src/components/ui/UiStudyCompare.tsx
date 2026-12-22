import { useLocale, useTranslations } from "next-intl";
import { deck, blockChart, brandMarks, tableRows, type BlockProps } from "../../lib/study-page/blocks";
import { validateResolvedChart } from "../../lib/study-page/gates-chart";
import { SignalSourceIcon } from "./SignalSourceIcon";
import { label } from "../../lib/study-page/chart-data";
import { UiStudyChart } from "./UiStudyChart";
import { UiEmpty } from "./UiEmpty";
import { UiQuote } from "./UiQuote";
import { UiSheet, UiSection, UiStack } from "./UiSheet";

export function UiStudyCompare(props: BlockProps) {
  const { block, theme, width = 1700, height = 690, mode, active, onDrill, poster, logos } = props;
  const locale = useLocale() === "es-MX" ? "es-MX" : "en-US";
  const t = useTranslations("StudyPage");
  const chart = blockChart(block);
  const brands = brandMarks(block, mode === "print" || !!poster);
  const show = logos !== false && brands.length>0 && brands.every(b => b.mark);
  if (chart) {
    if (poster && validateResolvedChart(chart,"page")!=="ok") return <UiEmpty>{t("empty")}</UiEmpty>;
    const field=chart.table.columns.find(c=>["red","network"].includes(c.name))?.name;
    const networks=field && (block.component==="by_network" || chart.type==="heatmap") ?
      [...new Set(chart.table.rows.map(r=>label(r[field])))]:[];
    const legend=show || networks.length>0;
    const h = mode === "read" ? Math.max(300, Math.min(720, chart.table.rows.length * 44)) : height-(legend?deck.stat:0);
    return <div style={{display:"grid",height:"100%",gridTemplateRows:legend?(mode==="read"?"auto ":deck.stat+"px ")+"minmax(0,1fr)":"minmax(0,1fr)"}}>
      {legend && <div style={{display:"flex",gap:deck.gutter,alignItems:"center",justifyContent:"space-evenly",flexWrap:"wrap"}}>
        {show && brands.map(({fields,mark},i)=><span key={i} data-brand-mark="logo" style={{display:"flex",alignItems:"center",gap:"var(--ui-space-2)"}}>
          <img alt={fields?.brand} src={mark} height={mode==="read"?28:deck.icon} style={{maxWidth:100,objectFit:"contain"}}/>
          {fields?.brand}
        </span>)}
        {networks.map(name=><span key={name} style={{display:"flex",alignItems:"center",gap:"var(--ui-space-2)"}}>
          <span style={{display:"grid"}}><SignalSourceIcon platform={name} size={mode==="read"?16:deck.section}/></span>{name}
        </span>)}
      </div>}
      <div data-chart-slot={chart.type} style={{ width: "100%", height: !poster && (chart.type === "kpi" || chart.type === "table") ? "auto" : mode === "read" ? h : "100%", minWidth: 0 }}>
      {poster ? <div data-poster="" style={{width:"100%",height:"100%"}}
        dangerouslySetInnerHTML={{__html: poster(chart, { surface:"page", width, height:h, theme, locale })}}/> :
        <UiStudyChart chart={chart} active={active} theme={theme} onDrill={onDrill} static={mode === "print"}/>}
      </div>
    </div>;
  }
  const data = Object.values(block.tables)[0];
  const rows = data ? tableRows(data) : [];
  const count = brands.length;
  if (!count) return <UiEmpty>{t("empty")}</UiEmpty>;
  return <div data-brand-grid="" style={{ display:"grid",height:"100%",alignContent:"center", gridTemplateColumns: mode === "read" ? "1fr" : `repeat(${count}, minmax(0,1fr))`, gap:"var(--ui-space-4)" }}>
    {brands.map(({fields,mark,quotes},i) => {
      const name = fields?.brand ?? rows[i]?.[0] ?? "";
      return <UiSheet key={i}><UiSection><UiStack>
        <div data-brand-mark={show ? "logo" : "name"}>{show ?
          <div style={{display:"flex",alignItems:"center",gap:deck.gutter}}>
            <img height={mode==="read"?48:deck.stat} style={{maxWidth:"40%",objectFit:"contain"}} alt={name} src={mark} referrerPolicy="no-referrer"/>
            <strong>{name}</strong>
          </div> :
          <strong style={{fontSize:24}}>{name}</strong>}</div>
        {rows[i]?.slice(1).map((value,j) => <div key={j}>
          <span className="ui-secondary">{data?.columns[j+1]?.label}</span>
          <div className="tw:tabular-nums" style={{fontWeight:700,fontSize:mode==="read"?28:deck.logo,color:theme.palette.up}}>{value}</div>
        </div>)}
        {fields?.cause && <p>{fields.cause}</p>}
        {quotes?.map((q,j) => <UiQuote key={j} platform={q.network} date={q.date} source={t("source")}
          href={!poster ? q.url : undefined}>{q.text}</UiQuote>)}
      </UiStack></UiSection></UiSheet>;
    })}
  </div>;
}
