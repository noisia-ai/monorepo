import tokens from "../../../../../packages/ui-tokens/tokens.json";
import { quoteForRole } from "../study-data/project";
import type { References } from "../study-data/gates-numbers";
import { storyLiteral } from "../study-spec/layers";
import type { Patch, Quote } from "../study-spec/tools";
import { parsePointer } from "../study-spec/ref";
import type { Draft } from "./compose";

export function pageVoices(doc:Draft,refs:References) {
  return doc.page.slides.flatMap(slide=>slide.blocks.flatMap(block=>{
    if(!("data" in block))return [];
    return Object.values(block.data).flatMap(ids=>Array.isArray(ids)?ids.flatMap(id=>{
      const q=refs[id];
      if(!q || typeof q==="string" || !("verified" in q) || !q.verified || q.id!==id ||
         !q.network.trim() || q.network.length>30 || q.date<doc.edition.period.from || q.date>doc.edition.period.to ||
         (doc.edition.markets.length && (!q.country || !doc.edition.markets.includes(q.country))))return [];
      const visible=quoteForRole(q,"client");
      if(!storyLiteral.safeParse(visible.text).success)return [];
      return [{id,chapter:slide.chapter,slide:slide.id,text:visible.text,platform:visible.network,motive:q.motive}];
    }):[]);
  }));
}

// Only the automatic composition turn can amend its own list. Never source
// a scene from a tool result that the page did not actually publish.
export function fillStoryVoices(doc:Draft,refs:References) {
  const voices=pageVoices(doc,refs);
  if(!voices.length || !doc.stories || !doc.story_list)return;
  let duration=doc.stories.stories.flatMap(story=>story.scenes).reduce((n,s)=>n+parseInt(tokens.scene[s.type]),0);
  const used=new Set(doc.stories.stories.flatMap(story=>story.scenes.flatMap(s=>s.type==="quote" || s.type==="post"?[s.text]:[])));
  for(const [i,story] of doc.stories.stories.entries()){
    const listed=doc.story_list.items[i];
    if(!listed || !["apertura","capitulo"].includes(story.kind) || story.scenes.some(s=>s.type==="quote" || s.type==="post"))continue;
    const claim=doc.findings?.claims.find(c=>c.id===listed.claim);
    const related=voices.filter(v=>claim?.quotes.includes(v.id) || v.chapter && v.chapter===(story.chapter ?? claim?.chapter));
    const voice=related.find(q=>!used.has(q.text)) ?? related[0];
    if(!voice)continue;
    const scenes=story.scenes;
    const at=story.kind==="apertura"?scenes.length:scenes.findIndex(s=>s.type==="takeaway");
    if(at<0 || scenes.length>=5 || duration+parseInt(tokens.scene.quote)>150000)continue;
    const scene={type:"quote" as const,from_slide:voice.slide};
    scenes.splice(at,0,{...scene,text:voice.text,platform:voice.platform});
    listed.scenes.splice(at,0,scene);
    duration+=parseInt(tokens.scene.quote);
    used.add(voice.text);
  }
}

// A chapter can lack a voice because no literal was ever put on the page.
// Only pair a quote with the exact motive source cited in that chapter.
export async function voiceChanges(doc:Draft,refs:References,authorship:Record<string,"persona">,
  candidates:(motive:string)=>Promise<Quote[]>) {
  const changes:Patch[]=[];
  const covered=new Set(pageVoices(doc,refs).map(q=>q.chapter));
  const used=new Set<string>();
  for(const claim of doc.findings?.claims ?? []){
    if(covered.has(claim.chapter))continue;
    const chapter=doc.plan.chapters.find(c=>c.id===claim.chapter);
    if(!chapter?.sources.includes("estudio"))continue;
    for(const pointer of claim.refs){
      const {ref,selector}=parsePointer(pointer);
      const motive=selector.motivo;
      if(!motive || !/^m\d+$/.test(motive))continue;
      const slide=doc.page.slides.find(s=>s.chapter===claim.chapter && !authorship["slide:"+s.id] &&
        s.layout==="full" && s.blocks.length===1 && s.blocks.some(b=>"chart" in b && "ref" in b.chart.data &&
          b.chart.data.ref===ref && b.chart.encoding.label==="motivo"));
      if(!slide)continue;
      const networks=chapter.proof.flatMap(p=>[p.params.red,p.params.redes].flat()).filter(v=>typeof v==="string");
      const list=await candidates(motive);
      for(const q of list){
        if(q.motive!==motive || used.has(q.id) || networks.length && !networks.includes(q.network))continue;
        const valor=structuredClone(slide);
        valor.layout="main_side";
        valor.blocks.push({id:valor.blocks[0]!.id==="b2"?"b3":"b2",area:"side",component:"quote_bubble",data:{voice:[q.id]}});
        if(!pageVoices({...doc,page:{slides:[valor]}},{[q.id]:q}).length)continue;
        changes.push({op:"reemplazar",lamina:valor.id,valor});
        used.add(q.id);
        covered.add(claim.chapter);
        break;
      }
      if(covered.has(claim.chapter))break;
    }
  }
  return changes;
}
