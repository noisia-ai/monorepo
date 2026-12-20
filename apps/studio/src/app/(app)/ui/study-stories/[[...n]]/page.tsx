import { notFound } from "next/navigation";
import { requireTeamUser } from "@/lib/auth/app-guards";
import { syntheticResolvedStories } from "@/lib/study-spec/fixtures";
import type { ResolvedStories, ResolvedScene } from "@/lib/study-spec/resolved";
import { chartPoster } from "@/lib/study-page/poster";
import { StoryExample } from "@/components/ui/UiStoryPlayer";

export const dynamic = "force-dynamic";
const path = "/ui/study-stories";

// Split the synthetic comparisons into five short chapters for the eight-story walk.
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
  return { stories: [
    opening!,
    chapter("b", first!.title, chart(a[1]!), a[2]!, a[3]!),
    chapter("c", second!.title, chart(b[1]!), b[2]!, b[3]!, b[0]!),
    chapter("d", third!.title, chart(c[1]!), c[3]!, c[4]!),
    chapter("e", comparison.focus, comparison, a[2]!, a[3]!),
    { id: "f", kind: "capitulo", title: third!.title,
      scenes: [opening!.scenes[1]!, a[0]!, c[0]!, b[2]!, c[4]!] },
    { ...climax!, id: "g" }, { ...closing!, id: "h" },
  ] };
}

export default async function StudyStoriesPage({ params }: { params: Promise<{ n?: string[] }> }) {
  await requireTeamUser(path);
  const { n } = await params;
  if (n && (n.length !== 1 || !/^[1-8]$/.test(n[0]!))) notFound();
  return <StoryExample groups={groups} resolved={example()} role="client" shared studyHref="/ui/study" storiesHref={path}
    initialStory={Number(n?.[0] ?? 1) - 1} media={{ s12: { logo: "/assets/logos/logo_black.svg" } }} />;
}
