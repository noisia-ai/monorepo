import { chartTypeSchema } from "../../study-spec/chart";
import { resolvedChartSchema } from "../../study-spec/resolved";
import { z } from "zod";
import { tool, check } from "../contract";

export const enabled = () => process.env.NOISIA_AGENT_INSIGHTS_ENABLED === "true" &&
  process.env.NOISIA_AGENT_TOOLS_ENABLED === "true";
const count=z.number().int().nonnegative().safe();
const evidence=z.object({network:z.string(),date:z.string(),text:z.string().max(320)}).strict();
const publicAnswer={
  chart:resolvedChartSchema.optional(),
  suggestion:chartTypeSchema.optional(),
  kind:z.enum(["metric","topic","summary","change","topics","mentions","weekday","position","report","clarify","unavailable"]),
  total:count.nullable(), previous:count.nullable(),dataThrough:z.string().date().optional(),
  href:z.string().regex(/^\/brands\/[a-z0-9-]+\/(?:listening(?:\/(?:topics|mentions))?|studies)(?:\?|$)/u),
  evidenceHref:z.string().regex(/^\/brands\/[a-z0-9-]+\/listening\/topics\?/u).optional(),
  exampleTopic:z.string(),period:z.string(), timezone:z.string(), subject:z.string(),
  rows:z.array(z.object({name:z.string(),value:count,previous:count.optional()}).strict()).max(1097),
  examples:z.array(evidence).max(3)
};
export const answer=z.object(publicAnswer).strict();
export type Answer=z.infer<typeof answer>;
export type ReadName="datos.resumir"|"datos.topicos"|"datos.evidencia"|"estudio.leer"|"datos.presentar";
export type InsightGrant={workspace:string;brand:string;run:(name:ReadName)=>Promise<Answer>};

// The server binds one validated request to one read. There are no identifiers or free predicates in model arguments.
function read(name:ReadName,title:string){
  return tool(title,"read","step",{},publicAnswer,{},async({grant,draft})=>{
    const bound=grant.insight;
    check(enabled() && bound && draft.monitoring?.brand===bound.brand &&
      draft.monitoring.workspace===bound.workspace,"sin_acceso");
    return answer.parse(await bound.run(name));
  });
}
export const insights={
  "datos.resumir":read("datos.resumir","Conversación recolectada"),
  "datos.topicos":read("datos.topicos","Cambios por tópico"),
  "datos.evidencia":read("datos.evidencia","Menciones visibles"),
  "estudio.leer":read("estudio.leer","Informe publicado"),
  "datos.presentar":read("datos.presentar","Gráfica y filtros")
};
