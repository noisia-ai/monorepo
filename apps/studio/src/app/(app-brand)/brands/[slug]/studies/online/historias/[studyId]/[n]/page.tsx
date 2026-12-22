import { requireBrandSection } from "@/lib/auth/app-guards";
import { notFound } from "next/navigation";
import { z } from "zod";
import { StoryReading } from "@/components/StudyReading";
import { pool } from "@/lib/db";
import { drill } from "@/lib/study-agent/drill";
import { readStories } from "@/lib/study-agent/stories";
import { composerEnabled } from "@/lib/study-agent/catalog";
import { scope } from "../../../scope";

export const dynamic = "force-dynamic";
const draft = z.object({
  study: z.string().uuid(),
  revision: z
    .string()
    .regex(/^[1-9]\d{0,8}$/)
    .transform(Number),
});

export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string; studyId: string; n: string }>;
  searchParams: Promise<{ study?: string | string[]; revision?: string | string[] }>;
}) {
  const { slug, studyId, n } = await params;
  const { s } = scope(await requireBrandSection(slug, "deliverables"));
  if (!composerEnabled() || !/^[1-9]\d?$/.test(n)) notFound();
  const query = await searchParams;
  if (query.study !== undefined) notFound();
  const selected = query.revision !== undefined;
  const target = selected ? draft.safeParse({study:studyId, revision:query.revision}).data : undefined;
  if (selected ? !s.team || !target : !/^[a-f0-9]{32}$/.test(studyId)) notFound();

  async function open(token?: string) {
    "use server";
    const { user, s: actor } = scope(await requireBrandSection(slug, "deliverables"));
    if (
      actor.team !== s.team ||
      actor.actor !== s.actor ||
      (token !== undefined && (typeof token !== "string" || !/^[\w-]{43}$/.test(token)))
    )
      return;
    return readStories(pool, actor, user, target, token, studyId).catch(() => undefined);
  }
  async function detail(locator: string, link?: string) {
    "use server";
    const { s: actor } = scope(await requireBrandSection(slug, "deliverables"));
    if (target || actor.team !== s.team || actor.actor !== s.actor) return;
    return drill(pool, actor, locator, link).catch(() => undefined);
  }
  return (
    <StoryReading
      studyId={studyId} team={s.team}
      target={target}
      initial={Number(n)}
      open={open}
      detail={target ? undefined : detail}
    />
  );
}
