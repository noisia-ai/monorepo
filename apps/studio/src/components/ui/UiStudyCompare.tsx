import { useLocale, useTranslations } from "next-intl";
import { blockChart, records, safeAsset, tableRows, type BlockProps } from "../../lib/study-page/blocks";
import { validateResolvedChart } from "../../lib/study-page/gates-chart";
import { UiStudyChart } from "./UiStudyChart";
import { UiEmpty } from "./UiEmpty";
import { UiQuote } from "./UiQuote";
import { UiSheet, UiSection, UiStack } from "./UiSheet";

export function UiStudyCompare(props: BlockProps) {
  const { block, theme, width = 1700, height = 690, mode, active, onDrill, poster, logos } = props;
  const locale = useLocale() === "es-MX" ? "es-MX" : "en-US";
  const t = useTranslations("StudyPage");
  const chart = blockChart(block);
  if (chart) {
    if (poster && validateResolvedChart(chart,"page")!=="ok") return <UiEmpty>{t("empty")}</UiEmpty>;
    const h = mode === "read" ? Math.max(300, Math.min(720, chart.table.rows.length * 44)) : height;
    return <div data-chart-slot={chart.type} style={{ width: "100%", height: !poster && (chart.type === "kpi" || chart.type === "table") ? "auto" : mode === "read" ? h : "100%", minWidth: 0 }}>
      {poster ? <div data-poster="" style={{width:"100%",height:"100%"}}
        dangerouslySetInnerHTML={{__html: poster(chart, { surface:"page", width, height:h, theme, locale })}}/> :
        <UiStudyChart chart={chart} active={active} theme={theme} onDrill={onDrill} static={mode === "print"}/>}
    </div>;
  }
  const data = Object.values(block.tables)[0];
  const brands = records(block);
  const rows = data ? tableRows(data) : [];
  const references = Object.values(block.quotes);
  const marks = Object.values(block.assets).map(asset => safeAsset(asset, !!poster));
  const count = Math.max(brands.length, rows.length);
  if (!count) return <UiEmpty>{t("empty")}</UiEmpty>;
  const show = logos !== false && marks.length === count && marks.every(Boolean);
  return <div data-brand-grid="" style={{ display:"grid", gridTemplateColumns: mode === "read" ? "1fr" : `repeat(${count}, minmax(0,1fr))`, gap:"var(--ui-space-4)" }}>
    {Array.from({length:count}, (_,i) => {
      const name = brands[i]?.brand ?? rows[i]?.[0] ?? "";
      return <UiSheet key={i}><UiSection><UiStack>
        <div data-brand-mark={show ? "logo" : "name"}>{show ?
          <img height={52} style={{maxWidth:"100%",objectFit:"contain"}} alt={name} src={marks[i]} referrerPolicy="no-referrer"/> :
          <strong style={{fontSize:24}}>{name}</strong>}</div>
        {rows[i]?.slice(1).map((value,j) => <div key={j}>
          <span className="ui-secondary">{data?.columns[j+1]?.label}</span>
          <div className="tw:tabular-nums" style={{fontSize:28}}>{value}</div>
        </div>)}
        {brands[i]?.cause && <p>{brands[i].cause}</p>}
        {references[i]?.map((q,j) => <UiQuote key={j} platform={q.network} date={q.date} source={t("source")}
          href={!poster ? q.url : undefined}>{q.text}</UiQuote>)}
      </UiStack></UiSection></UiSheet>;
    })}
  </div>;
}
