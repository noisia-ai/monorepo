import { notFound } from "next/navigation";
import { requireTeamUser } from "@/lib/auth/app-guards";
import { syntheticResolvedStories } from "@/lib/study-spec/fixtures";
import type { ResolvedStories, ResolvedScene } from "@/lib/study-spec/resolved";
import { UiStoryPlayer } from "@/components/ui/UiStoryPlayer";

export const dynamic = "force-dynamic";
const path = "/ui/study-stories";

// Split the synthetic comparisons into five short chapters for the eight-story walk.
const [opening, first, second, third, climax, closing] = syntheticResolvedStories.stories;
function chapter(id: string, title: string, proof: ResolvedScene, voice: ResolvedScene, takeaway: ResolvedScene,
  insight: ResolvedScene = { type: "hook", text: title, from_slide: proof.from_slide }) {
  return { id, title, kind: "capitulo" as const, scenes: [insight, proof, voice, takeaway] };
}
const a = first!.scenes, b = second!.scenes, c = third!.scenes;
const resolved: ResolvedStories = { stories: [opening!,
  chapter("b", first!.title, a[0]!, a[2]!, a[3]!),
  chapter("c", second!.title, a[0]!, b[2]!, b[3]!, b[0]!),
  chapter("d", third!.title, c[0]!, c[3]!, c[4]!),
  chapter("e", a[1]!.type === "chart" ? a[1]!.focus : first!.title, a[0]!, a[2]!, a[3]!),
  chapter("f", c[1]!.type === "chart" ? c[1]!.focus : third!.title, c[0]!, b[2]!, c[4]!),
  { ...climax!, id: "g" }, { ...closing!, id: "h" },
] };

export default async function StudyStoriesPage({ params }: { params: Promise<{ n?: string[] }> }) {
  await requireTeamUser(path);
  const { n } = await params;
  if (n && (n.length !== 1 || !/^[1-8]$/.test(n[0]!))) notFound();
  return <UiStoryPlayer resolved={resolved} role="client" shared studyHref="/ui/study" storiesHref={path}
    initialStory={Number(n?.[0] ?? 1) - 1} media={{ s12: { logo: "/assets/logos/logo_black.svg" } }} />;
}
