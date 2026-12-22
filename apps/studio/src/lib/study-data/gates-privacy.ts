import type { Finding,Gate } from "../study-spec/gates";
import { assertClientSafe,internalId,isLinkValue,mentionsToolOrProvider } from "../study-spec/privacy";
import { issue,small,tablesOf,texts } from "./gates-numbers";
import type { ResolvedTable } from "../study-spec/resolved";

export const privacyGates:Gate=input=>{
  const findings:Finding[]=[];
  function report(id:Finding["id"],at:string,message:string) {
    findings.push(issue(id,at,message,"privacidad"));
  }
  function table(t:ResolvedTable,at:string) {
    if (/@[\w.]|https?:\/\/|"(?:author|autor|handle)"/i.test(JSON.stringify(t)))
      report("autor_en_grafica",at,"Retira las cuentas y los enlaces de la gráfica.");
    for (const col of t.columns) if (col.unit==="mentions" && t.rows.some(row=>{
      const c=row[col.name];
      return c && "value" in c && small(c.value);
    })) report("celda_menor_5",at,"Agrupa las celdas pequeñas en otros.");
  }
  const check=(value:unknown,at:string)=>{
    if (internalId.test(JSON.stringify(value,(key,v)=>isLinkValue(key,v)?undefined:v)))
      report("id_interno",at,"Aparece un identificador interno.");
    if (input.role==="client") {
      try { assertClientSafe(value); } catch { report("exclusion_cliente",at,"El contenido no se puede publicar."); }
    }
  };
  texts(input,(text,at,method,_block,story)=>{
    if (story && /@[\p{L}\p{N}_]/u.test(text))
      report("exclusion_cliente",at,"Retira la cuenta del texto de la historia.");
    if (!method && mentionsToolOrProvider(text)) report("herramienta_o_proveedor",at,"Hay una referencia a la tecnología interna.");
  });
  if (input.resolved) check(input.resolved,"pagina");
  if (input.stories) check(input.stories,"historias");
  for (const slide of input.resolved?.slides ?? []) {
    tablesOf(slide).forEach(t=>table(t,slide.id));
    for (const b of slide.blocks) {
      if (b.chart && mentionsToolOrProvider(JSON.stringify(b.chart))) report("herramienta_o_proveedor",slide.id,"La gráfica contiene tecnología interna.");
    }
  }
  for (const story of input.stories?.stories ?? []) for (const scene of story.scenes)
    if (scene.type==="chart") table(scene.spec.table,scene.from_slide);
  return findings;
};
