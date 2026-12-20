import {sanitizeFree} from "../study-page/free";
import type { Dataset } from "../study-spec/dataset";
import type { Quote } from "../study-spec/tools";
import type { Finding,Gate } from "../study-spec/gates";
import { markers,parsePointer,resolvePointer,evaluateAssertion,strayDigits,toPointer } from "../study-spec/ref";
import { formatRef } from "../study-spec/format";
import { forbiddenKeys } from "@noisia/db/study-book/forbidden";

export type References = Record<string,Dataset|Quote|string>;
type Input = Parameters<Gate>[0];
export function issue(id:Finding["id"],lamina:string,detalle:string,grupo:Finding["grupo"]="cifras"):Finding {
  return {id,lamina,grupo,severidad:"bloquea",detalle,arreglo:grupo==="cifras"?
    "Vuelve a consultar el dato y usa su referencia.":"Retira el dato privado de la versión visible."};
}
export function datasetFor(ref:string,refs:References) {
  const data=refs[ref];
  if (!data || typeof data==="string" || !("rows" in data) || data.ref!==ref) throw Error("ref_resuelve");
  return data;
}
export function small(n:unknown) { return typeof n==="number" && n>0 && n<5; }
export function tablesOf(slide:NonNullable<Input["resolved"]>["slides"][number]) {
  return slide.blocks.flatMap(b=>[...Object.values(b.tables),...(b.chart?[b.chart.table]:[])]);
}
// The sanitizer rebuilds every tag and escapes literal angle brackets.
// Decode text only after stripping tags so &lt;42&gt; stays visible.
export function freeText(html:string) {
  // Named punctuation can spell tool delimiters or marker braces. Keep
  // unknown names literal so an invalid entity cannot hide digits.
  const punctuation:Record<string,string> = {
    period:".",lowbar:"_",UnderBar:"_",colon:":",lbrace:"{",lcub:"{",rbrace:"}",rcub:"}",
    lt:"<",gt:">",amp:"&",quot:'"',apos:"'",nbsp:" ",Tab:" ",NewLine:" ",
  };
  return html.replace(/<[^>]*>/g," ").replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi,(raw,name:string)=>{
    if (!name.startsWith("#")) return Object.hasOwn(punctuation,name)?punctuation[name]!:raw;
    const code=name[1]?.toLowerCase()==="x"?parseInt(name.slice(2),16):Number(name.slice(1));
    return code>0 && code<=0x10ffff?String.fromCodePoint(code):"\uFFFD";
  }).replace(/[\u200b-\u200d\ufeff]/gu,"");
}
export function texts(input:Input,visit:(text:string,id:string,method?:boolean)=>void) {
  for (const slide of input.document.page.slides) {
    const check=(v:string)=>visit(v,slide.id);
    check(slide.title);
    if (slide.footnote?.extra) check(slide.footnote.extra);
    for (const b of slide.blocks) {
      if ("chart" in b) check(b.chart.title.text);
      if ("html" in b) check(freeText(sanitizeFree(b.html)));
      if ("text" in b) for (const t of Object.values(b.text ?? {})) visit(t,slide.id,String(b.component)==="method");
    }
  }
  for (const claim of input.document.findings.claims) visit(claim.text,claim.id);
  for (const story of input.document.stories?.stories ?? []) {
    visit(story.title,story.id);
    for (const scene of story.scenes) {
      if (scene.type==="post" || scene.type==="quote") continue;
      function walk(value:unknown,key:string) {
        if (typeof value==="string" && !["type","from_slide","ref","field","note","variant","block"].includes(key)) visit(value,scene.from_slide);
        if (value && typeof value==="object") for (const [k,v] of Object.entries(value)) if (k!=="spec") walk(v,k);
      }
      walk(scene,"");
      if (scene.type==="chart" && "title" in scene.spec) visit(scene.spec.title.text,scene.from_slide);
    }
  }
}

export function numberGates(refs:References):Gate {
  return input=>{
    const {document,resolved}=input;
    const out:Finding[]=[];
    const report=(id:Finding["id"],at:string,why:string)=>out.push(issue(id,at,why));
    const value=(p:string)=>resolvePointer(p,datasetFor(parsePointer(p).ref,refs));
    const check=(p:string,at:string)=>{
      try { value(p); } catch { report("ref_resuelve",at,"La referencia no identifica un valor único."); }
    };
    texts(input,(text,at)=>{
      try {
        if (strayDigits(text,document.plan.literals).length) report("cifra_tecleada",at,"Hay una cifra escrita a mano.");
        for (const m of markers(text)) check(m.pointer,at);
      } catch { report("ref_resuelve",at,"El marcador no es válido."); }
      if (/κ|\b(?:kappa|muestra|analizad[ao]s?|procesad[ao]s?|sample size|processed|analyzed)\b/iu.test(text))
        report("cifra_prohibida",at,"La cifra describe un proceso interno.");
      if (/embudo|funnel|(?:recolectad\w*|collected).*(?:→|->).*(?:→|->)/iu.test(text))
        report("embudo_conteos",at,"Hay un embudo interno de conteos.");
    });
    for (const claim of document.findings.claims) {
      claim.refs.forEach(p=>check(p,claim.id));
      for (const assertion of claim.asserts) {
        try {
          if (!evaluateAssertion(assertion,p=>{
            const n=value(p);
            if (typeof n!=="number") throw Error();
            return n;
          })) throw Error();
        } catch { report("asercion",claim.id,"La comparación no se sostiene con los datos."); }
      }
    }
    function scan(x:unknown,id:string) {
      if (typeof x==="string" && /^q_[\da-f]{12}\./.test(x)) check(x,id);
      if (typeof x==="string" && /^[qca]_[\da-f]{12}$/.test(x) && !Object.hasOwn(refs,x))
        report("ref_resuelve",id,"Falta una referencia guardada.");
      if (x && typeof x==="object") {
        if ("reference_line" in x && x.reference_line && typeof x.reference_line==="object" &&
            Object.values(x.reference_line).some(v=>typeof v==="number"))
          report("cifra_tecleada",id,"La línea de referencia necesita un puntero.");
        if ("ref" in x && "field" in x) {
          try { check(toPointer(x as {ref:string;field:string}),id); } catch { report("ref_resuelve",id,"Falta un valor de historia."); }
        }
        for (const v of Object.values(x)) scan(v,id);
      }
    }
    for (const slide of document.page.slides) {
      scan(slide.blocks,slide.id);
      const rendered=resolved?.slides.find(s=>s.id===slide.id);
      for (const b of slide.blocks) {
        if ("chart" in b && "ref" in b.chart.data && b.chart.type==="funnel") {
          const data=refs[b.chart.data.ref];
          if (data && typeof data!=="string" && "rows" in data && data.base.label==="conversacion_recolectada")
            report("embudo_conteos",slide.id,"No se admite un embudo de conversación recolectada.");
        }
        if (!rendered || !("data" in b)) continue;
        const view=rendered.blocks.find(x=>x.id===b.id);
        for (const [key,p] of Object.entries(b.data)) if (typeof p==="string" && p.includes(".")) {
          try {
            const {ref,column}=parsePointer(p);
            const col=datasetFor(ref,refs).columns.find(c=>c.name===column)!;
            const n=value(p);
            const display=view?.values[key];
            if (typeof n==="number" && (!display || display.value!==n || display.text!==formatRef(n,col.format,resolved!.language)))
              report("formato_mercado",slide.id,"El valor no coincide con la referencia en su formato de mercado.");
          } catch { report("ref_resuelve",slide.id,"No se pudo comprobar el valor."); }
        }
      }
    }
    for (const story of document.stories?.stories ?? []) scan(story,story.id);
    for (const data of Object.values(refs)) {
      if (typeof data==="string" || !("rows" in data)) continue;
      if (data.columns.some(c=>forbiddenKeys.some(k=>k===c.name.toLowerCase()))) report("cifra_prohibida",data.ref,"Hay una medida privada.");
      if (data.columns.some(c=>c.type==="ratio" || c.unit==="percent" || c.format.startsWith("pct")) && !data.flags?.includes("base_chica") &&
          data.rows.some(row=>typeof row.mentions!=="number" || row.mentions<30)) report("base_chica",data.ref,"La proporción necesita una advertencia de base pequeña.");
    }
    if (resolved && resolved.language!==document.edition.language) report("formato_mercado","pagina","El idioma no coincide con la edición.");
    for (const slide of resolved?.slides ?? []) {
      const tables=tablesOf(slide);
      if ((tables.length || slide.blocks.some(b=>Object.keys(b.values).length)) && !slide.footnote.trim() ||
          tables.some(t=>!t.base.trim() || !slide.footnote.includes(t.base))) report("base_presente",slide.id,"Falta la base de una cifra.");
      for (const table of tables) for (const row of table.rows) for (const col of table.columns) {
        const cell=row[col.name];
        if (!cell || !("value" in cell)) continue;
        const formats=["entero","decimal1","pct","pct1","pp","signo","veces","compacto"] as const;
        if (!formats.some(f=>formatRef(cell.value,f,resolved!.language)===cell.text))
          report("formato_mercado",slide.id,"La cifra no está formateada para el mercado.");
      }
    }
    return out;
  };
}
