import { isDeepStrictEqual } from "node:util";
import type { Pool } from "pg";
import { studyPublication, type PublicationScope } from "@noisia/db/study-publication";
import { revisionStore } from "@noisia/db/study-book/composition-revisions";
import type { Actor } from "../agent-tools/contract";
import { safeAsset } from "../study-page/blocks";
import { studyDocumentSchema } from "../study-spec/layers";
import { assertClientSafe } from "../study-spec/privacy";
import { resolvedStoriesSchema, type ResolvedPage } from "../study-spec/resolved";
import { composerEnabled } from "./catalog";
import { sources } from "./compose";
import { linkedPage } from "./drill";
import { freeze } from "./publish";
import { context } from "./units";

export type DraftTarget = { study: string; revision: number };
export async function readDraft(pool: Pool, s: PublicationScope, actor: Actor, target: DraftTarget) {
  if (!s.team || !composerEnabled() || actor.id !== s.actor) return;
  const bound = { ...s, study: target.study };
  const row = await revisionStore(pool, bound).read(target.revision);
  if (!row) return;
  const doc = studyDocumentSchema.parse(row.document);
  const ctx = context(pool, bound, actor, doc.edition.language);
  return freeze(doc, await sources(ctx, doc, "client"));
}

// Only locators freshly issued for the exact same visible chart can cross into a story.
export function storyProjection(page: ResolvedPage, raw: unknown, shared: boolean) {
  const resolved = resolvedStoriesSchema.parse(raw);
  const media: Record<string, { cover?: string; logo?: string }> = {};
  for (const story of resolved.stories)
    for (const scene of story.scenes) {
      const slide = page.slides.find((s) => s.id === scene.from_slide);
      if (!slide) throw Error("story_unavailable");
      if (scene.type === "cover" || scene.type === "closing")
        media[slide.id] = { cover: safeAsset(slide.image), logo: safeAsset(page.theme.logo) };
      if (shared && scene.type === "post") delete scene.url;
      if (scene.type !== "chart") continue;
      delete scene.spec.table.drill;
      for (const { chart } of slide.blocks) {
        if (!chart?.table.drill) continue;
        const { drill, ...table } = chart.table;
        if (isDeepStrictEqual({ ...chart, table }, scene.spec)) {
          scene.spec.table.drill = drill;
          break;
        }
      }
    }
  const result = { resolved, media, theme: page.theme };
  assertClientSafe(result);
  return result;
}

// Deliberately separate from select, chat and the legacy authoring path.
// A recipient cannot use a draft selector even with a valid publication link.
export async function readStories(
  pool: Pool,
  s: PublicationScope,
  actor: Actor,
  target?: DraftTarget,
  token?: string,
) {
  if (!composerEnabled() || actor.id !== s.actor) return;
  if (target) {
    if (!s.team || token) return;
    const draft = await readDraft(pool, s, actor, target);
    return draft && storyProjection(draft.page, draft.stories, false);
  }
  if (!s.team && !/^[\w-]{43}$/.test(token ?? "")) return;
  const release = await studyPublication(pool, s, { op: "read", token, includeStories: true });
  if (release?.kind !== "reader" || !release.spec?.stories) return;
  const { study, revision, page: raw, stories } = release.spec;
  const { page } = await linkedPage(pool, { ...s, study, revision, token }, raw);
  return page && storyProjection(page, stories, !s.team);
}
