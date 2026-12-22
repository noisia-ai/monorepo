import { notFound } from "next/navigation";
import { requireTeamUser } from "@/lib/auth/app-guards";
import { sceneMedia } from "@/lib/study-stories/media";
import { syntheticResolvedStories, syntheticResolvedPage } from "@/lib/study-spec/fixtures";
import type { ResolvedStories, ResolvedScene } from "@/lib/study-spec/resolved";
import { chartPoster } from "@/lib/study-page/poster";
import { StoryExample } from "@/components/ui/UiStoryPlayer";

export const dynamic = "force-dynamic";
const path = "/ui/study-stories";

// One question per chapter, with the chart as its first frame.
const [opening, first, second, third, climax, closing] = syntheticResolvedStories.stories;
function chapter(id: string, title: string, proof: ResolvedScene, voice: ResolvedScene, takeaway: ResolvedScene,
  insight: ResolvedScene = { type: "hook", text: title, from_slide: proof.from_slide }) {
  return { id, title, kind: "capitulo" as const, scenes: [proof, insight, voice, takeaway] };
}
const a = first!.scenes, b = second!.scenes, c = third!.scenes;
function chart(scene: ResolvedScene) {
  if (scene.type !== "chart") throw Error("missing_synthetic_chart");
  const spec = { ...scene.spec, table: { ...scene.spec.table, drill: { 0: "demo-first" } } };
  return { ...scene, spec, poster: chartPoster(spec, { surface: "story", width: 912, height: 853, locale: "es-MX" }) };
}
const groups = { "demo-first": [a[2]!, b[2]!].map(s => {
  if (s.type !== "quote" && s.type !== "post") throw Error("missing_synthetic_voice");
  return { text: s.text, network: s.platform, date: s.meta ?? "" };
}) };
function example(): ResolvedStories {
  const comparison = chart(c[2]!);
  const motives = chart(a[1]!);
  function amount(i:number, key:string) {
    const cell=motives.spec.table.rows[i]?.[key];
    if (!cell || !("value" in cell)) throw Error("missing_synthetic_amount");
    return cell;
  }
  return { stories: [
    { ...opening!, scenes: [
      {type:"cover",title:"¿Qué pasa después de elegir?",subtitle:"Una compra de principio a fin",from_slide:"s01"},
      {type:"hook",text:"Elegir fue fácil. ¿Y la entrega?",from_slide:"s01"},...opening!.scenes.slice(2)] },
    { id:"b", kind:"capitulo", title:first!.title, scenes:[
      motives, {type:"hook",text:"¿Qué abre la puerta a la compra?",from_slide:"s03"},a[0]!,a[2]!,a[3]!] },
    chapter("c", second!.title, chart(b[1]!), b[2]!, b[3]!, b[0]!),
    { id:"d", kind:"capitulo", title:"La conversación crece", scenes:[
      chart(c[1]!), {type:"hook",text:"¿Cuándo se suman más voces?",from_slide:"s06"},c[0]!,c[3]!,
      {type:"takeaway",text:"Marzo reúne más menciones que enero.",from_slide:"s06"}] },
    chapter("e", "La ventaja al elegir", comparison, a[2]!, c[4]!,
      {type:"hook",text:"¿Qué distingue a la marca?",from_slide:"s07"}),
    { ...climax!, id:"f", scenes:[{type:"hook",text:"¿Dónde se pierde esa ventaja?",from_slide:"s04"},
      climax!.scenes[1]!,climax!.scenes[2]!] },
    { ...closing!, id:"g", scenes:[
      {type:"bet",text:"Conserva el acceso directo al catálogo.",from_slide:"s03",
        value:amount(0,"mentions"),note:motives.note,precedent:"La búsqueda rápida ya permite elegir al primer intento."},
      {type:"bet",text:"Anticipa el costo antes de pagar.",from_slide:"s03",
        value:amount(1,"mentions"),note:motives.note,open_field:true},
      {type:"bet",text:"Anuncia la fecha de entrega al confirmar.",from_slide:"s04",
        value:amount(5,"down"),note:motives.note,open_field:true},
      closing!.scenes[2]!] },
  ] };
}

export default async function StudyStoriesPage({ params }: { params: Promise<{ n?: string[] }> }) {
  await requireTeamUser(path);
  const { n } = await params;
  if (n && (n.length !== 1 || !/^[1-7]$/.test(n[0]!))) notFound();
  const resolved=example();
  const page=structuredClone(syntheticResolvedPage);
  for (const slide of page.slides) {
    if (slide.id==="s01") slide.image="/study-art/story-example.png";
    if (slide.id==="s04") slide.image="/study-art/story-delivery.png";
    if (slide.id==="s08") {
      slide.blocks[0]!.component="quote_capture";
      slide.blocks[0]!.assets.capture="/study-art/story-post.png";
    }
  }
  const media=Object.fromEntries(resolved.stories.flatMap(story=>story.scenes.map((scene,i)=>
    [story.id+"/"+i,sceneMedia(page,scene)])));
  return <StoryExample groups={groups} resolved={resolved} role="client" shared studyHref="/ui/study" storiesHref={path}
    initialStory={Number(n?.[0] ?? 1) - 1} media={media} />;
}
