import {sanitizeFree} from "../study-page/free";
import type {Finding} from "../study-spec/gates";
import {checkBlock,overBudget,safeAsset} from "../study-page/blocks";
import {digest} from "@noisia/db/study-book/data-refs";
import {createHmac,timingSafeEqual} from "node:crypto";
import {baseText} from "../study-spec/base";
import type {ChartSpec} from "../study-spec/chart";
import {datasetSchema,type Column,type Dataset,type Row} from "../study-spec/dataset";
import {formatRef,type Format,type Locale} from "../study-spec/format";
import type {StudyDocument} from "../study-spec/layers";
import type {Block} from "../study-spec/page";
import {assertClientSafe,mentionsToolOrProvider} from "../study-spec/privacy";
import {markers,parsePointer,resolvePointer,strayDigits,toPointer} from "../study-spec/ref";
import {resolvedPageSchema,resolvedStoriesSchema,type ResolvedBlock,type ResolvedChart,type ResolvedPage,
  type ResolvedTable,type ResolvedValue} from "../study-spec/resolved";
import {quoteSchema} from "../study-spec/tools";
import {datasetFor,freeText,numberGates,small,type References} from "./gates-numbers";
import {privacyGates} from "./gates-privacy";
import {quoteText} from "@noisia/db/study-book/quote-text";
import {quoteForRole} from "./project";

export type Options={role:"team"|"client";locale:Locale;theme:ResolvedPage["theme"];drill?:boolean};
type Drill={ref:string;fila:number;rol:Options["role"];vence:number};
function sign({ref,fila,rol,vence}:Drill) {
  const key=process.env.NOISIA_STUDY_DRILL_HMAC_KEY;
  if (!key || Buffer.byteLength(key)<32) throw Error("detalle_no_disponible");
  return createHmac("sha256",key).update(JSON.stringify({ref,fila,rol,vence})).digest("hex");
}
export function verifyDrill(token:string,expected:Omit<Drill,"vence">,now=Date.now()) {
  if (!/^\d{13}\.[a-f0-9]{64}$/.test(token)) return false;
  const [expiry,mac]=token.split("."),vence=Number(expiry);
  return vence>now && timingSafeEqual(Buffer.from(mac!,"hex"),Buffer.from(sign({...expected,vence}),"hex"));
}

const labels:Record<string,[string,string]>={
  interacciones:["Interacciones","Interactions"],vistas:["Vistas","Views"],positivas:["Positivas","Positive"],
  neutras:["Neutras","Neutral"],negativas:["Negativas","Negative"],estrellas:["Estrellas","Stars"],
  resena:["Reseña","Review"],fecha:["Fecha","Date"],tienda:["Tienda","Store"],texto:["Texto","Text"],
  motivo:["Motivo","Motive"],mes:["Mes","Month"],marca:["Marca","Brand"],red:["Red","Network"],
  mentions:["Menciones","Mentions"],saldo:["Saldo","Balance"],preguntas:["Preguntas","Questions"],
  cuota:["Cuota","Share"],capa:["Capa","Layer"],permiso:["Permiso","Permission"],tension:["Tensión","Tension"],
  topico:["Tópico","Topic"],pais:["País","Country"],anterior:["Anterior","Previous"],semana:["Semana","Week"],
  definicion:["Definición","Definition"],traduccion:["Traducción","Translation"],consulta:["Consulta","Query"],
};
function hidden(row:Row,columns:Column[]) {
  if (typeof row.mentions==="number") return small(row.mentions);
  // A cross suppresses the single measure before storing the packet.
  const measures=columns.filter(col=>col.role==="measure");
  // Engagement includes only posts reporting at least one metric. Both
  // sums missing together means this group was suppressed at projection.
  if (measures.length && measures.every(col=>(col.unit==="interactions" || col.unit==="views") &&
      row[col.name]===null)) return true;
  if (measures.length===1 && (measures[0]!.unit==="mentions" || measures[0]!.name==="saldo") &&
      row[measures[0]!.name]===null) return true;
  return columns.some(col=>col.unit==="mentions" && small(row[col.name]));
}
function suppress(row:Row,columns:Column[]) {
  const safe={...row};
  // A small day or channel does not erase the whole time series. Withhold
  // complementary values too, so a balance or a total cannot undo suppression.
  for (const col of columns) {
    if (col.unit!=="mentions" || !small(row[col.name])) continue;
    const key=col.name;
    safe[key]=null;
    if (["up","down","tension"].includes(key)) {
      for (const dir of ["up","down","tension","saldo"]) if (Object.hasOwn(row,dir)) safe[dir]=null;
    }
    for (const prefix of ["dia_","red_"]) if (key.startsWith(prefix)) {
      const complement=columns.find(c=>c.name!==key && c.name.startsWith(prefix) && typeof safe[c.name]==="number");
      if (complement) safe[complement.name]=null;
    }
  }
  return safe;
}
function additive(col:Column) {
  return col.type==="integer" && (
    (col.unit==="mentions" && /^(mentions|anterior|up|down|tension|dia_.+|red_.+)$/.test(col.name)) ||
    (["count","views","interactions"].includes(col.unit ?? "") && /^(count|views|interactions|roots)$/.test(col.name))
  );
}
function prepare(data:Dataset,locale:Locale,limit=200,highlight?:string,field?:string) {
  const kept:Row[]=[],other:Row[]=[];
  for (const row of data.rows) (hidden(row,data.columns)?other:kept).push(row);
  let ungrouped=kept;
  if (kept.length+Number(!!other.length)>limit) {
    const reserved=new Set<Row>();
    for (const key of ["cliente",highlight]) {
      if (!key) continue;
      const match=kept.find(row=>Object.values(row).some(cell=>cell && typeof cell==="object" && cell.k===key));
      if (match) reserved.add(match);
    }
    // A focus and the client take precedence over an undersized visual limit.
    const slots=Math.max(0,limit-1-reserved.size);
    const chosen=new Set([...reserved,...kept.filter(row=>!reserved.has(row)).slice(0,slots)]);
    const visible=kept.filter(row=>chosen.has(row));
    other.push(...kept.filter(row=>!chosen.has(row)));
    // Reclaim the last slot when there is no publishable aggregate.
    if (chosen.size<limit) {
      const next=kept.find(row=>!chosen.has(row));
      if (next) chosen.add(next);
    }
    ungrouped=kept.filter(row=>chosen.has(row));
    kept.splice(0,kept.length,...visible);
  }
  if (other.length) {
    const group:Row={};
    for (const col of data.columns) {
      if (col.role==="dimension") group[col.name]={k:"otros",l:locale==="es-MX"?"Otros":"Other"};
      else if (!additive(col) || data.columns.some(c=>c.name==="motivo" || c.name==="topico") || other.some(r=>typeof r[col.name]!=="number")) group[col.name]=null;
      else {
        const value=other.reduce((total,r)=>total+Number(r[col.name]),0);
        group[col.name]=col.unit==="mentions" && small(value)?null:value;
      }
    }
    // A suppressed direction must not be recoverable by subtracting the others.
    if (data.columns.some(c=>c.unit==="mentions" && group[c.name]===null))
      for (const col of data.columns) if (col.role==="measure") group[col.name]=null;
    if (field ? typeof group[field]!=="number" : !data.columns.some(c=>c.role==="measure" && typeof group[c.name]==="number"))
      return {kept:ungrouped,other:[]};
    kept.push(group);
  }
  return {kept,other};
}

// Never return a partial page to a renderer, even when several blocks fail.
export class ResolutionIssues extends Error {
  constructor(message:string,readonly findings:Finding[]) { super(message); }
}

export function resolveDocument(document:StudyDocument,refs:References,options:Options) {
  const {locale,theme,role}=options;
  const issues:Finding[]=[];
  let firstError="";
  function report(error:unknown,lamina:string,bloque?:string,free=false,path?:string) {
    const code=error instanceof Error ? error.message : "ref_resuelve";
    firstError ||= code;
    if (code==="em_dash") {
      const fix="Divide la frase sin raya larga.";
      issues.push({id:"em_dash",grupo:"texto",severidad:"bloquea",lamina,bloque,detalle:fix,arreglo:fix});
      return;
    }
    if (code==="limites_escena") {
      issues.push({id:"limites_escena",grupo:"historias",severidad:"bloquea",lamina,bloque,
        detalle:path ?? "historias",arreglo:"Revisa el campo señalado en la historia."});
      return;
    }
    const limit=free || ["limite_campo","limites_tipo","study_area_overflow","invalid_study_variant","missing_record_suffix"].includes(code);
    const small=code==="celda_menor_5";
    const detail=code==="study_area_overflow" ? "Reduce la altura del área o mueve el bloque a otra lámina." :
      code==="missing_record_suffix" ? "Añade un sufijo numérico común a las llaves de cada elemento." :
      small ? "Agrupa las celdas pequeñas." : limit ? "Ajusta el contenido del bloque al contrato." :
      "Comprueba la referencia y su origen.";
    issues.push({id:small?"celda_menor_5":limit?"limite_campo":"ref_resuelve",grupo:small?"privacidad":limit?"texto":"cifras",
      severidad:"bloquea",lamina,...(bloque?{bloque}:{}),detalle:path ? path+". "+detail : detail,arreglo:detail});
  }
  const vence=Date.now()+5*60*1000;
  const derivedRefs:Record<string,Dataset>={};
  const charts=new Map<string,ResolvedChart>();
  let bases=new Set<string>();
  function source(ref:string) {
    const data=datasetSchema.parse(datasetFor(ref,refs));
    const base=baseText(data.base,locale)+(data.flags?.includes("base_chica") ?
      locale==="es-MX"?" · Base chica":" · Small base":"");
    bases.add(base);
    return {data,base};
  }
  function pointer(p:string,format?:Format):ResolvedValue {
    const {ref,column,selector}=parsePointer(p);
    const {data}=source(ref);
    const raw=resolvePointer(p,data);
    const row=data.rows.find(r=>Object.entries(selector).every(([key,k])=>{
      const cell=r[key];return cell && typeof cell==="object" && cell.k===k;
    }));
    if (!row || hidden(row,data.columns) || raw!==null && suppress(row,data.columns)[column]===null) throw Error("celda_menor_5");
    const col=data.columns.find(c=>c.name===column)!;
    if (raw && typeof raw==="object") return {value:null,text:format?formatRef(raw.k,format,locale):raw.l};
    return {value:raw,text:formatRef(raw,format ?? col.format,locale)};
  }
  function text(t:string,html=false) {
    for (const m of markers(t)) {
      const v=pointer(m.pointer,m.format).text;
      t=t.replace(m.raw,()=>html?v.replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;")
        .replaceAll('"',"&quot;").replaceAll("'","&#39;"):v);
    }
    return t;
  }
  function freeHtml(raw:string) {
    const html=sanitizeFree(raw);
    // Only literal markers in a single text node are references. Decoding
    // entities first could let encoded braces impersonate a resolved value.
    for (const node of html.split(/<[^>]*>/)) {
      if (!node) continue;
      let prose=node;
      for (const m of markers(node)) prose=prose.replace(m.raw," ");
      const visible=freeText(prose);
      if (visible.includes("—")) throw Error("em_dash");
      // Only a standalone metric unit can carry a superscript digit.
      const unitsRemoved=visible.replace(/(?<![\p{L}\p{N}_])(?:km|cm|m)[⁰¹²³⁴⁵⁶⁷⁸⁹]/gu," ");
      if (/[¼-¾⅐-⅟↉⁰¹²³⁴⁵⁶⁷⁸⁹]/u.test(unitsRemoved) || visible.includes("{{") || visible.includes("}}") || strayDigits(visible,document.plan.literals).length) throw Error("cifra_tecleada");
    }
    const resolved=text(html,true);
    // Check both individual nodes and words split by inline formatting.
    const joined=resolved.replace(/<\/?(?:b|i|em|strong|span|small)\b[^>]*>/g,"");
    if (mentionsToolOrProvider(freeText(resolved)) || mentionsToolOrProvider(freeText(joined)))
      throw Error("herramienta_o_proveedor");
    return resolved;
  }
  function table(ref:string,spec?:ChartSpec):ResolvedTable {
    const {data,base}=source(ref);
    const order=spec?.options?.sort;
    let rows=data.rows;
    if (spec && (order==="asc" || order==="desc")) {
      const {value,y,x,size}=spec.encoding;
      const key=[value,y,x,size].find(k=>data.columns.some(c=>c.name===k && c.role==="measure"));
      if (!key) throw Error("ref_resuelve");
      // Never reorder the source. Its original row number is part of the signature.
      rows=[...rows].sort((a,b)=>{
        const left=a[key],right=b[key];
        if (typeof left!=="number") return typeof right==="number"?1:0;
        if (typeof right!=="number") return -1;
        return order==="desc"?right-left:left-right;
      });
    }
    const {kept,other}=prepare({...data,rows},locale,spec?.options?.limit,spec?.options?.highlight?.key,spec?.encoding.value);
    const columns=data.columns.map(({name,role,type,unit})=>{
      const col={name,role,type,...(unit?{unit}:{})};
      const key=col.name;
      const label=key==="up" || key==="down"?document.edition.verbs[key]:
        labels[key]?.[locale==="es-MX"?0:1] ?? key.replaceAll("_"," ");
      return {...col,label};
    });
    const flags=data.flags?.slice() ?? [];
    if (other.length) {
      if (!flags.includes("agrupado_otros")) flags.push("agrupado_otros");
      if (role==="team") {
        const group=kept.at(-1)!;
        const members=other.map(row=>data.rows.indexOf(row)).sort((a,b)=>a-b);
        const id="q_"+digest({ref,members,group}).slice(0,12);
        derivedRefs[id]={ref:id,base:data.base,columns:data.columns,rows:[group],total_rows:1,flags};
      }
    }
    const drill:Record<string,string>={};
    const displayed=kept.map((row,i)=>{
      const fila=data.rows.indexOf(row);
      if (options.drill && fila>=0) drill[i]=vence+"."+sign({ref,fila,rol:role,vence});
      const safe=suppress(row,data.columns);
      return Object.fromEntries(data.columns.map(col=>{
        const value=safe[col.name]!;
        return [col.name,typeof value==="number"?{value,text:formatRef(value,col.format,locale)}:value];
      }));
    });
    return {base,columns,rows:displayed,...(flags.length?{flags}:{}),...(Object.keys(drill).length?{drill}:{})};
  }
  function chart(spec:ChartSpec):ResolvedChart {
    const {title,data,options,...rest}=spec;
    if (!("ref" in data)) throw Error("ref_resuelve");
    const result:ResolvedChart={...rest,title:text(title.text),table:table(data.ref,spec)};
    if (options) {
      const {reference_line,...other}=options;
      result.options=other;
      if (reference_line) {
        const line:Record<string,number>={};
        for (const [k,v] of Object.entries(reference_line)) {
          if (typeof v==="number") throw Error("cifra_tecleada");
          const n=v===undefined?null:pointer(v).value;
          if (n==null) throw Error("ref_resuelve");
          line[k]=n;
        }
        result.options.reference_line=line;
      }
    }
    return result;
  }
  function asset(id:string,lamina:string,bloque?:string) {
    const url=refs[id];
    if (typeof url==="string" && safeAsset(url,true)) return url;
    issues.push({id:"ref_resuelve",grupo:"cifras",severidad:"aviso",lamina,...(bloque?{bloque}:{}),
      detalle:"No se pudo incrustar una imagen.",arreglo:"Revisa la imagen o elige otra."});
  }
  function block(b:Block,id:string):ResolvedBlock {
    const out:ResolvedBlock={id:b.id,area:b.area,component:b.component,values:{},tables:{},text:{},quotes:{},assets:{}};
    if ("chart" in b) {
      out.chart=chart(b.chart);
      charts.set(id+"/"+b.id,out.chart);
    } else if ("html" in b) out.html=freeHtml(b.html);
    else {
      if (b.variant) out.variant=b.variant;
      out.text=Object.fromEntries(Object.entries(b.text ?? {}).map(([k,v])=>[k,text(v)]));
      for (const [k,v] of Object.entries(b.data)) {
        if (Array.isArray(v)) out.quotes[k]=v.map(key=>{
          const q=quoteSchema.parse(refs[key]);
          if (key!==q.id || !/^https?:\/\//i.test(q.url)) throw Error("ref_resuelve");
          return quoteForRole(q,role);
        });
        else if (v.startsWith("a_")) {
          const src=asset(v,id,b.id);
          if (src) out.assets[k]=src;
        }
        else if (v.includes(".")) out.values[k]=pointer(v);
        else out.tables[k]=table(v);
      }
    }
    checkBlock(out);
    return out;
  }
  function mark(id:string) {
    const src=id.startsWith("a_")?refs[id]:id;
    if (typeof src==="string" && safeAsset(src,true)) return src;
    issues.push({id:"ref_resuelve",grupo:"cifras",severidad:"aviso",lamina:document.page.slides[0]?.id ?? "pagina",
      detalle:"No se pudo mostrar un logo.",arreglo:"Revisa el logo aprobado en la configuración del estudio."});
    return null;
  }
  const resolvedTheme={...theme,logo:["noisia","ninguno"].includes(theme.logo)?theme.logo:mark(theme.logo) ?? "ninguno",
    co_brand:theme.co_brand && mark(theme.co_brand)};
  const slides=document.page.slides.map(s=>{
    bases=new Set();
    for (const b of overBudget(s.layout,s.blocks)) report(Error("study_area_overflow"),s.id,b.id);
    const field=(v:string,resolve:(v:string)=>string)=>{
      try { return resolve(v); } catch (error) { report(error,s.id); return v; }
    };
    const title=field(s.title,text);
    const blocks:ResolvedBlock[]=[];
    for (const b of s.blocks) {
      try { blocks.push(block(b,s.id)); }
      catch (error) { report(error,s.id,b.id,"html" in b); }
    }
    const extra=s.footnote?.extra && field(s.footnote.extra,text);
    const image=s.image && asset(s.image,s.id);
    const background=s.background?.startsWith("a_") && asset(s.background,s.id);
    return {id:s.id,...(s.chapter?{chapter:s.chapter}:{}),title,title_kind:s.title_kind,layout:s.layout,blocks,
      footnote:[...bases,extra].filter(Boolean).join(" · "),...(image?{image}:{}),...(background?{background}:{})};
  });
  const parsedPage=resolvedPageSchema.safeParse({language:locale,theme:resolvedTheme,slides});
  for (const {path} of parsedPage.error?.issues ?? []) {
    const [,i,field,j]=path;
    const slide=slides[Number(i)];
    // All blocks may have failed individually. Don't also report an empty list.
    if (field==="blocks" && path.length===3 && !slide?.blocks.length && document.page.slides[Number(i)]?.blocks.length) continue;
    const block=field==="blocks"?slide?.blocks[Number(j)]:undefined;
    report(Error("limite_campo"),slide?.id ?? "pagina",block?.id,false,"page."+path.join("."));
  }
  const rawStories=document.stories?.stories;
  function location(i:number,j?:number) {
    const story=rawStories?.[i];
    if (story && j!==undefined && story.scenes[j])
      return {lamina:story.scenes[j].from_slide,bloque:story.id+"/"+(j+1)};
    return {lamina:story?.id ?? "historias",bloque:undefined};
  }
  // Recover at the individual field so a broken reference on the left of a
  // comparison does not hide the one on the right. Nothing partial is returned.
  const failed=new Set<string>();
  function attempt<T>(fn:()=>T,fallback:T,i:number,j:number|undefined,path:string):T {
    try { return fn(); } catch (error) {
      failed.add(path);
      const {lamina,bloque}=location(i,j);
      report(error,lamina,bloque,false,path);
      return fallback;
    }
  }
  function resolveTree(v:unknown,i:number,j:number,path:string):unknown {
    if (typeof v==="string") return attempt(()=>text(v),v,i,j,path);
    if (Array.isArray(v)) return v.map((x,k)=>resolveTree(x,i,j,path+"."+k));
    if (!v || typeof v!=="object") return v;
    if ("ref" in v && "field" in v && typeof v.ref==="string" && typeof v.field==="string") {
      const {ref,field}=v;
      return attempt(()=>pointer(toPointer({ref,field})),undefined,i,j,path);
    }
    return Object.fromEntries(Object.entries(v).map(([key,value])=>[key,resolveTree(value,i,j,path+"."+key)]));
  }
  const parsedStories=rawStories && resolvedStoriesSchema.safeParse({stories:rawStories.map((story,i)=>({
    ...story,title:attempt(()=>text(story.title),story.title,i,undefined,"stories."+i+".title"),
    scenes:story.scenes.map((scene,j)=>{
      bases=new Set();
      const path="stories."+i+".scenes."+j;
      if (scene.type==="chart") {
        const spec=attempt(()=>{
          const result="block" in scene.spec?charts.get(scene.spec.block):chart(scene.spec);
          if (!result) throw Error("ref_resuelve");
          return result;
        },undefined,i,j,path+".spec");
        const focus=attempt(()=>text(scene.focus),scene.focus,i,j,path+".focus");
        return {...scene,spec,focus,note:spec?.table.base ?? scene.note};
      }
      if (scene.type==="post" || scene.type==="quote") {
        const safe={...scene,text:quoteText(scene.text)};
        if (scene.translation) safe.translation=quoteText(scene.translation);
        const original=slides.find(s=>s.id===scene.from_slide)?.blocks.flatMap(b=>Object.values(b.quotes).flat())
          .find(q=>q.text===safe.text && q.network===scene.platform);
        if (!original || safe.translation && safe.translation!==original.translation ||
            scene.type==="post" && scene.url && scene.url!==original.url)
          report(Error("ref_resuelve"),scene.from_slide,story.id+"/"+(j+1),false,path);
        delete safe.meta;
        return safe;
      }
      const resolved=resolveTree(scene,i,j,path) as Record<string,unknown>;
      if ("note" in scene && bases.size) resolved.note=[...bases].join(" · ");
      return resolved;
    }),
  }))});
  for (const {path} of parsedStories?.error?.issues ?? []) {
    const key=path.join(".");
    if (failed.has(key)) continue;
    const {lamina,bloque}=location(Number(path[1]),Number(path[3]));
    report(Error("limites_escena"),lamina,bloque,false,key);
  }
  if (firstError || !parsedPage.success || parsedStories?.success===false) throw new ResolutionIssues(firstError,issues);
  const page=parsedPage.data,stories=parsedStories?.data;
  const input={document,resolved:page,stories,role};
  const findings=[...issues,...numberGates(refs)(input),...privacyGates(input)];
  if (role==="client") {
    assertClientSafe({page,stories});
    if (findings.some(f=>f.severidad==="bloquea")) throw Error("publicacion_no_disponible");
  }
  return {page,...(stories?{stories}:{}),findings,...(Object.keys(derivedRefs).length?{derivedRefs}:{})};
}
