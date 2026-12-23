import { blockChart, records } from "../study-page/blocks";
import { key, label, number } from "../study-page/chart-data";
import type { ResolvedBlock, ResolvedChart, ResolvedTable } from "../study-spec/resolved";
import type { Locale } from "../study-spec/format";
import { markers, parsePointer } from "../study-spec/ref";
import type { Block } from "../study-spec/page";

// Bind the labels to the same rows as the numbers. A shared scale is only
// meaningful for comparable measures from the same dataset.
export function answerChart(input:Block,out:ResolvedBlock,read:(ref:string)=>ResolvedTable,locale:Locale) {
  if(input.component!=="answers" || !("data" in input))return;
  const items=records(out);
  if(items.length<2)return;
  const pointers=items.map(({suffix})=>{
    const pointer=Object.entries(input.data).find(([k,v])=>k.endsWith("_"+suffix) && typeof v==="string" && v.includes("."))?.[1]
      ?? markers(input.text?.["body_"+suffix] ?? "")[0]?.pointer;
    if(typeof pointer==="string")return parsePointer(pointer);
  });
  const first=pointers[0];
  if(!first || first.column!=="mentions" || !pointers.every(p=>p?.ref===first.ref && p.column===first.column && p.selector.motivo))return;
  const table=read(first.ref);
  const rows=pointers.flatMap(p=>table.rows.filter(row=>Object.entries(p!.selector).every(([k,v])=>key(row[k])===v)));
  if(rows.length!==items.length || rows.some(row=>number(row.mentions)===null) ||
      new Set(rows.map(row=>key(row.motivo))).size!==rows.length)return;
  const names=rows.map(r=>label(r.motivo));
  if(names.some(n=>!n || n.length>50))return;
  items.forEach(({suffix},i)=>{out.text["label_"+suffix]=names[i]!});
  const title=locale==="es-MX"?"Menciones del motivo":"Motive mentions";
  out.chart={title,type:"bar",encoding:{label:"motivo",value:"mentions"},table:{...table,rows,drill:undefined}};
}

export function honestComparison(block:ResolvedBlock,locale:Locale) {
  const chart=blockChart(block);
  if(!chart)return;
  const {table,encoding}=chart;
  const es=locale==="es-MX";
  const has=(k:string)=>table.columns.some(c=>c.name===k);
  if(!has("motivo"))return;
  const matrix=has("marca") && [encoding.x,encoding.y,encoding.label,encoding.series].includes("marca");
  const available=table.rows.filter(row=>(number(row.mentions) ?? number(row[encoding.value!]) ?? 0)>0);
  const brands=new Set(available.map(row=>key(row.marca)).filter(Boolean));
  const incomplete=["up","down","tension","saldo"].includes(encoding.value ?? "") &&
    table.rows.some(row=>["up","down","tension","saldo"].some(k=>has(k) && number(row[k])===null));
  const single=matrix && brands.size<2;
  if(!single && !incomplete)return;
  const rows=single?available:table.rows;
  const brand=single && label(rows[0]?.marca);
  const heading=es?"Menciones por motivo":"Mentions by motive";
  const title=brand ? heading+" · "+brand : heading;
  const note=single ? (es?"Faltan datos para comparar marcas.":"There is insufficient data to compare brands.") :
    (es?"Falta la dirección de algunos motivos.":"Direction is unavailable for some motives.");
  // Never reinterpret a signed balance as a volume or add overlapping motives.
  if(!rows.length || !has("mentions") || rows.some(row=>number(row.mentions)===null)){
    block.component="free";
    block.html="<p>"+note+"</p>";
    delete block.chart;
    block.tables={};
    return {title:es?"Datos insuficientes":"Insufficient data",note};
  }
  const spec:ResolvedChart={type:matrix && !single?"heatmap":"bar",title,
    encoding:matrix && !single?{x:"marca",y:"motivo",value:"mentions"}:{label:"motivo",value:"mentions"},
    table:{...table,rows,drill:undefined}};
  block.chart=spec;
  return {title,note};
}
