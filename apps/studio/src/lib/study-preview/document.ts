import {editionSchema,validateStory} from "./author";
import {visibleProse} from "../agent-tools/conversation-prose";
import type {Facts,Chapter,Metric} from "./evidence";
import lock from "./kit.lock.json";

type Tile={label:string;body:string;metric?:Metric;quote?:Chapter["quotes"][number]};
export type Slide={
  layout:string;title:string;text:string[];tiles:Tile[];
  curve?:Chapter["curve"];question?:number;finding?:string;
};
export const studyRecipe=[...lock.studyXL.sequence.slice(0,8),...lock.studyXL.sequence.slice(2)];
export function compileStudy(facts:Facts,raw:unknown){
  const version=editionSchema.parse(raw);
  if(version.facts!==facts.digest)throw Error("stale_edition");
  const story=validateStory(facts,version.story,version.revision===1?"author":"editor");
  const es=facts.language==="es-MX";
  const t=(en:string,mx:string)=>es?mx:en;
  const subject=facts.subject;
  const pages:Slide[]=[];
  const volume=facts.volume.value+" "+facts.volume.baseLabel;
  const add=(layout:string,title:string,tiles:Tile[],extra:Partial<Pick<Slide,"curve"|"question"|"finding">>={})=>{
    if(studyRecipe[pages.length]!==layout || !title.trim() || !tiles.length)throw Error("incomplete_recipe");
    const text=tiles.flatMap(({label,body,metric,quote})=>[
      label,body===metric?.baseLabel?"":body,...(metric?[metric.value+"% "+metric.baseLabel]:[]),
      ...(quote?[quote.text,quote.network+" · "+quote.date]:[])
    ].filter(Boolean));
    if(extra.curve)text.push(...extra.curve.map(p=>p.period+" · "+p.value+"% "+p.baseLabel));
    pages.push({layout,title,tiles,text,...extra});
  };
  const labels=[t("Share","Peso"),t("Trigger","Impulso"),t("Barrier","Freno"),t("Tension","Tensión")];
  const comparison=t("Comparison","Comparación");
  const action=t("Next steps","Próximos pasos");
  const compareQuestion=t("Which motive creates the strongest barrier?","¿Qué motivo presenta el mayor freno?");
  const actionQuestion=t("Which change is worth testing first?","¿Qué cambio conviene probar primero?");
  const directions=(m:Chapter)=>m.balance==="even"?t("Triggers and barriers carry equal weight","El impulso y el freno pesan igual"):
    m.balance==="trigger"?t("Triggers outweigh barriers","El impulso pesa más que el freno"):t("Barriers outweigh triggers","El freno pesa más que el impulso");
  const request=(i:number)=>facts.questions[story.chapters[i]!.question]!;
  const layer=(m:Chapter)=>({
    personal:t("Personal","Personal"),social:t("Social","Social"),psychological:t("Psychological","Psicológica"),
    cultural:t("Cultural","Cultural")
  } as Record<string,string>)[m.layer]??t("Insufficient evidence","Sin evidencia suficiente");
  add("cover-study",story.title,[{label:subject,body:story.summary},{label:volume,body:t("Directional study","Estudio direccional")}]);
  add("index",t("Findings for ","Hallazgos sobre ")+subject,[
    ...facts.chapters.map((m,i)=>({label:m.name,body:story.chapters[i]!.finding})),
    {label:comparison,body:compareQuestion},{label:action,body:actionQuestion}
  ]);
  for(const [i,m] of facts.chapters.entries()){
    const ch=story.chapters[i]!;
    const link={question:ch.question,finding:m.key};
    const base=m.metrics[0]!;
    const indicators=m.metrics.map((metric,j)=>({metric,label:labels[j]!,body:metric.baseLabel}));
    const direction=directions(m);
    const support={label:m.name,body:ch.finding};
    const heading=version.headings?.[i]??m.name;
    if(version.headings?.[i]!=null && !visibleProse(heading,facts))throw Error("invalid_chapter_heading");
    add("subcover",heading,[{label:subject,body:request(i)},support],link);
    add("chapter-dashboard",t("Share and direction of ","Peso y dirección de ")+m.name+" · "+subject,
      [...indicators,support,{label:direction,body:ch.interpretation}],{...link,curve:m.curve});
    add("journey",t("Monthly distribution of ","Distribución mensual de ")+m.name+" · "+subject,[
      {label:m.name,body:m.curve.length>1?ch.contrast:t("One month does not establish a trend.","Un mes no permite inferir una tendencia.")},
      {label:t("Reading limits","Límites de la lectura"),body:ch.limit}
    ],{...link,curve:m.curve});
    add("three-readings",direction+" · "+m.name,[
      {label:labels[1]!,body:direction,metric:m.metrics[1]},
      {label:labels[2]!,body:ch.contrast,metric:m.metrics[2]},
      {label:labels[3]!,body:ch.limit,metric:m.metrics[3]}
    ],link);
    add("three-readings",ch.finding,[
      {label:m.name,body:ch.interpretation,metric:base},
      {label:layer(m),body:request(i),quote:m.quotes[0]},
      {label:direction,body:ch.contrast,quote:m.quotes[1]}
    ],link);
    add("campaign-panel",t("Tests suggested by ","Pruebas a partir de ")+m.name,[
      support,...ch.actions.map(a=>({label:a.test,body:a.how}))
    ],link);
  }
  const pair=facts.chapters.map((m,i)=>({label:m.name,body:story.chapters[i]!.finding,metric:m.metrics[0]}));
  add("subcover",comparison,[{label:subject,body:compareQuestion},...pair]);
  add("brand-cards",t("Share of the conversation about ","Peso en la conversación sobre ")+subject,pair);
  add("brand-heatmap",t("Direction by motive for ","Dirección por motivo de ")+subject,
    facts.chapters.flatMap(m=>m.metrics.slice(1).map((metric,j)=>({label:m.name,body:labels[j+1]!,metric}))));
  add("subcover",action,[{label:subject,body:actionQuestion},...pair]);
  add("where-to-act",t("Testable changes for ","Cambios a probar para ")+subject,
    facts.chapters.map((m,i)=>({label:layer(m)+" · "+m.name,body:story.chapters[i]!.actions[0]!.test})));
  add("next-phase",t("Questions to test with ","Preguntas a validar con ")+subject,
    story.chapters.flatMap((ch,i)=>ch.actions.slice(1).map(a=>({label:a.test,body:a.how+" · "+facts.chapters[i]!.name}))));
  add("closing-light",story.summary,[{label:subject,body:story.chapters[0]!.actions[0]!.how}]);
  if(pages.length!==studyRecipe.length)throw Error("incomplete_recipe");
  // The survey has its own scale, labels and denominator. It cannot
  // contribute to listening metrics, evidence or the study's volume.
  if(version.survey){
    const {chapter,percent}=version.survey;
    const labels=[t("Score 9–10","Puntuación 9–10"),t("Score 7–8","Puntuación 7–8"),t("Score 0–6","Puntuación 0–6")];
    const tiles=labels.map((label,i)=>({label,body:percent[i]+t("% of rated survey responses","% de las respuestas de encuesta con puntuación")}));
    pages.splice(2+chapter*6,0,{layout:"next-phase",title:t("Survey · Separate comparison","Encuesta · Comparación independiente"),
      tiles,text:tiles.flatMap(v=>[v.label,v.body])});
  }
  return {pages,revision:version.revision,accent:version.accent,language:facts.language,
    provenance:{volume:facts.volume,source:facts.digest,questions:facts.questions}};
}
