import { decodeHTMLStrict } from "entities";
import { canonical,getRefs,type Entry } from "@noisia/db/study-book/data-refs";
import { datasetSchema } from "../study-spec/dataset";
import { dataToolNameSchema,quoteSchema } from "../study-spec/tools";
import type { StudyDocument } from "../study-spec/layers";
import { resolveDocument,type Options } from "./resolve";
import { evaluate,publicError } from "./run";
import { teamScope,type StudyDataContext } from "./scope";
import type { References } from "./gates-numbers";

function privateReading(e:Entry) {
  return e.tool==="menciones.muestra" ||
    (e.params.input as {agrupar_por?:string} | undefined)?.agrupar_por==="consulta";
}

export function references(rows:Entry[],role:Options["role"]):References {
  const refs:References={};
  for (const e of rows) {
    // Sample packets are working evidence only, never a renderable dataset or quote.
    if (e.tool==="menciones.muestra") continue;
    if (role==="client" && privateReading(e)) continue;
    if (e.kind==="cita") {
      const quote=quoteSchema.parse(e.snapshot);
      // Decode the display copy only. Literal verification uses the original stored snapshot.
      quote.text=decodeHTMLStrict(quote.text);
      if(quote.translation)quote.translation=decodeHTMLStrict(quote.translation);
      const source=e.internal[e.ref_id];
      if (role==="team" && source && typeof source==="object" && "writer" in source && typeof source.writer==="string")
        quote.author=source.writer;
      refs[e.ref_id]=quote;
    } else if (e.snapshot && typeof e.snapshot==="object" && "rows" in e.snapshot) {
      const data=datasetSchema.parse(e.snapshot);
      // Older snapshots can omit units. Restore the semantics on the parsed copy.
      if (e.tool==="sentimiento.resumen") for (const col of data.columns) {
        if (["positivas","neutras","negativas"].includes(col.name)) col.unit="mentions";
      }
      if (role==="client" && e.tool==="engagement.resumen") {
        const {clientSources,clientReporting}=e.internal;
        // A legacy packet has no proof of independent thresholds. Do not
        // publish its sums until the reading has been refreshed.
        if (!Array.isArray(clientSources) || !Array.isArray(clientReporting)) continue;
        data.base.sources=data.base.sources?.filter(n=>clientSources.includes(n));
        data.engagement_networks=data.engagement_networks?.filter(n=>clientReporting.includes(n));
        if (!data.base.sources?.length && data.base.filters) delete data.base.filters.network;
        // Preserve row indices used by signed drill links.
        for (const row of data.rows) if (row.red && row.interacciones===null && row.vistas===null) row.red=null;
      }
      refs[e.ref_id]=data;
    }
  }
  return refs;
}

// Compare only rendered strings, labels and visible attributes. Raw precision
// and time-dependent detail signatures do not constitute editorial changes.
function visible(x:unknown) {
  return JSON.stringify(x,(key,v)=>key==="drill" || key==="value" && typeof v==="number" ? undefined : v);
}
export function changes(document:StudyDocument,old:References,current:References,options:Options) {
  const resolve=(refs:References)=>resolveDocument(document,refs,{...options,drill:false,role:"team"});
  const before=resolve(old);
  return Object.keys(old).flatMap(ref=>{
    if (canonical(old[ref])===canonical(current[ref])) return [];
    const after=resolve({...old,[ref]:current[ref]!});
    const slides=new Set(before.page.slides.flatMap((s,i)=>visible(s)===visible(after.page.slides[i])?[]:[s.id]));
    const stories:string[]=[];
    before.stories?.stories.forEach((story,i)=>{
      const next=after.stories?.stories[i];
      if (visible(story)===visible(next)) return;
      stories.push(story.id);
      story.scenes.forEach((scene,j)=>{ if (visible(scene)!==visible(next?.scenes[j])) slides.add(scene.from_slide); });
    });
    return slides.size || stories.length ? [{ref,slides:[...slides],stories}] : [];
  });
}

export async function refresh(document:StudyDocument,ctx:StudyDataContext,options:Options,assets:Record<string,string>={}) {
  try {
    const scope=teamScope(ctx.actor,ctx.scope);
    const ids=[...new Set(JSON.stringify(document).match(/[qc]_[0-9a-f]{12}/g) ?? [])];
    const saved=await getRefs(ctx.database,scope,ids);
    if (options.role==="client" && saved.some(privateReading)) throw Error("referencia_privada");
    const old=references(saved,options.role);
    const current:References={};
    const cache=new Map<string,Entry[]>();
    for (const row of saved) {
      const key=canonical([row.tool,row.params,row.tool_version]);
      const locale=row.params.locale;
      if (row.tool_version!==1 || locale!=="es-MX" && locale!=="en-US") throw Error("referencia_cambiada");
      let entries=cache.get(key);
      if (!entries) {
        entries=(await evaluate(dataToolNameSchema.parse(row.tool),row.params.input,{...ctx,locale})).entries;
        cache.set(key,entries);
      }
      // For comparison only, bind the new revision to the original pointer.
      // A quote must still refer to the same verified source and position.
      const match=entries.find(e=>e.kind===row.kind && (row.kind==="dato" ||
        canonical(e.internal[e.ref_id])===canonical(row.internal[row.ref_id])));
      if (!match) throw Error("referencia_cambiada");
      const value=references([match],options.role)[match.ref_id];
      if (!value || typeof value==="string") throw Error("referencia_cambiada");
      current[row.ref_id]="rows" in value ? {...value,ref:row.ref_id} : {...value,id:row.ref_id};
    }
    return changes(document,{...old,...assets},{...current,...assets},options);
  } catch (e) { throw publicError(e); }
}
