import { charts } from "../study-spec/chart";
import { formatRef, type Locale } from "../study-spec/format";
import type { ResolvedChart, ResolvedTable } from "../study-spec/resolved";

export const phoneBars = charts.bar.mobile!.rows!;

// Work on the client-visible slide, after privacy suppression. Never sum
// ratios, dates or multiple series. Never borrow a drill token.
export function mobileChart(chart:ResolvedChart, locale:Locale):ResolvedChart {
  const {table,encoding:{label,value}}=chart;
  if (!label || !value || !table.columns.some(c=>c.name===label && c.type==="string") ||
      chart.encoding.series || chart.encoding.panel) return chart;
  const rows=table.rows;
  const limit=charts[chart.type].mobile?.rows ?? 0;
  if (rows.length<=limit) return chart;
  const measure=table.columns.find(c=>c.name===value);
  if (!measure || measure.type!=="integer" ||
      !["mentions","count","interactions","views"].includes(measure.unit ?? "") ||
      !/^(mentions|up|down|tension|saldo|count|views|interactions|roots)$/.test(value)) return chart;
  const keys=new Set<string>();
  for (const row of rows) {
    const category=row[label], cell=row[value];
    if (!category || !("k" in category) || keys.has(category.k) ||
        !cell || !("value" in cell) || cell.value===null || !Number.isSafeInteger(cell.value) || (cell.value<0 && value!=="saldo"))
      return chart;
    keys.add(category.k);
  }
  const score=(row:typeof rows[number])=>{
    const cell=row[value];
    return cell && "value" in cell ? cell.value! : 0;
  };
  const ordered=[...rows].sort((a,b)=>score(b)-score(a));
  const group=rows.length>phoneBars;
  const visible=group?ordered.slice(0,phoneBars-1):ordered;
  const short:ResolvedTable["rows"]=visible.map(row=>{
    const category=row[label]!;
    if (!("l" in category)) return row;
    const chars=Array.from(category.l);
    const l=chars.length>24 ? chars.slice(0,23).join("").trimEnd()+"…" : category.l;
    return {[label]:{...category,l},[value]:row[value]!};
  });
  if (group) {
    if (visible.some(row=>{const c=row[label];return c && "k" in c && c.k==="otros"})) return chart;
    const sum=ordered.slice(visible.length).reduce((total,row)=>{
      const cell=row[value];
      return total+(cell && "value" in cell ? cell.value ?? 0 : 0);
    },0);
    if (!Number.isSafeInteger(sum)) return chart;
    if (sum!==0 || value==="saldo") short.push({[label]:{k:"otros",l:locale==="es-MX"?"Otros":"Other"},
      [value]:{value:sum,text:formatRef(sum,value==="saldo"?"signo":"entero",locale)}});
  }
  const flags=new Set(table.flags);
  if(group && short.length>visible.length)flags.add("agrupado_otros");
  return {type:"bar",title:chart.title,encoding:{label,value},
    table:{base:table.base,columns:table.columns.filter(c=>c.name===label || c.name===value),
      rows:short,flags:[...flags]}};
}
