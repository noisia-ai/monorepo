import { canonical,getRefs,rerunInputs,type Entry } from "@noisia/db/study-book/data-refs";
import { datasetSchema } from "../study-spec/dataset";
import { dataToolNameSchema,quoteSchema } from "../study-spec/tools";
import type { StudyDocument } from "../study-spec/layers";
import { resolveDocument,type Options } from "./resolve";
import { evaluate,publicError } from "./run";
import { teamScope,type StudyDataContext } from "./scope";
import type { References } from "./gates-numbers";

export function references(rows:Entry[],role:Options["role"]):References {
  const refs:References={};
  for (const e of rows) {
    if (e.kind==="cita") {
      const quote=quoteSchema.parse(e.snapshot);
      const source=e.internal[e.ref_id];
      if (role==="team" && source && typeof source==="object" && "writer" in source && typeof source.writer==="string")
        quote.author=source.writer;
      refs[e.ref_id]=quote;
    } else if (e.snapshot && typeof e.snapshot==="object" && "rows" in e.snapshot)
      refs[e.ref_id]=datasetSchema.parse(e.snapshot);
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
    const old=references(await getRefs(ctx.database,scope,ids),options.role);
    const inputs=await rerunInputs(ctx.database,scope,ids);
    const fresh:Entry[]=[];
    const seen=new Set<string>();
    for (const row of inputs) {
      const key=canonical([row.tool,row.params,row.tool_version]);
      if (seen.has(key)) continue;
      seen.add(key);
      const locale=row.params.locale;
      if (row.tool_version!==1 || locale!=="es-MX" && locale!=="en-US") throw Error("referencia_cambiada");
      const {entries}=await evaluate(dataToolNameSchema.parse(row.tool),row.params.input,{...ctx,locale});
      fresh.push(...entries);
    }
    const current=references(fresh,options.role);
    if (ids.some(id=>!current[id])) throw Error("referencia_cambiada");
    return changes(document,{...old,...assets},{...current,...assets},options);
  } catch (e) { throw publicError(e); }
}
