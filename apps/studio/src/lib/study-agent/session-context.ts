import type { Unit } from "@noisia/db/study-book/composition-units";
import type { Draft } from "./compose";

// A group shares useful local history. Never split a live lease or an unresolved
// delivery. Large turns may shorten a group, never extend one.
function group(name: string) {
  if (name === "plan" || name === "hallazgos") return "research";
  if (name.startsWith("capitulo-")) return "chapters";
  if (name === "cierre" || name === "revision") return "review";
  if (["lista", "historias", "listo"].includes(name)) return "stories";
  return name;
}

export function rotateContext(rows: Unit[], name: string) {
  const last = rows.at(-1);
  if (!last || last.status !== "done" || last.actual == null) return false;
  const current = rows.filter((u) => u.thread === last.thread);
  return (
    group(last.name) !== group(name) ||
    current.length >= (group(name) === "stories" ? 3 : 2) ||
    current.reduce((sum, u) => sum + Number(u.context_bytes ?? 0), 0) >= 160 * 1024
  );
}

// Keep recorded decisions, not prior messages, tool transcripts, screenshots
// or raw evidence. The immutable source revision remains available in full.
export function studyHandoff(d: Draft, revision: number, name: string, rows: Unit[]) {
  let partial = false;
  const short = (text: string, max = 160) => {
    if (text.length <= max) return text;
    partial = true;
    // Avoid transferring half of a reference marker or splitting a surrogate pair.
    return text.slice(0, max - 1).replace(/\{\{[^}]*$|[\uD800-\uDBFF]$/u, "") + "…";
  };
  // Give each section a separate UTF-8 budget so large findings cannot
  // displace the slide index. Never cut serialized JSON or a data pointer.
  function section<T>(rows: T[], project: (row: T) => unknown, budget: number) {
    const values = [];
    for (const row of rows) {
      const item = project(row);
      budget -= Buffer.byteLength(JSON.stringify(item)) + 1;
      if (budget < 0) {
        partial = true;
        break;
      }
      values.push(item);
    }
    return values;
  }
  const chapter = name.startsWith("capitulo-") ? name.slice(9) : undefined;
  const claims = d.findings?.claims ?? [];
  const focus = chapter
    ? [...claims.filter((c) => c.chapter === chapter), ...claims.filter((c) => c.chapter !== chapter)]
    : claims;
  const done = new Set(rows.filter((u) => u.status === "done").map((u) => u.name));
  const data = {
    revision,
    plan: done.has("plan") ? "aprobado" : d.plan.status,
    findingsClosed: done.has("hallazgos"),
    questions: section(d.plan.questions, (q) => ({ id: q.id, text: short(q.text) }), 1024),
    chapters: section(
      d.plan.chapters,
      (c) => ({
        id: c.id,
        question: short(c.question),
        claim: short(c.claim),
        tools: c.proof.slice(0, 4).map((p) => p.tool),
      }),
      3072,
    ),
    photos: section<string | { key: string; shape: string }>(
      d.plan.image_style.scenes,
      (scene) => (typeof scene === "string" ? { legacy: true } : { key: scene.key, shape: scene.shape }),
      1024,
    ),
    three: d.findings && {
      repeat: short(d.findings.three.repeat, 240),
      obvious: short(d.findings.three.obvious, 240),
      cannot: short(d.findings.three.cannot, 240),
    },
    claims: section(
      focus,
      (c) => ({
        id: c.id,
        chapter: c.chapter,
        kind: c.kind,
        text: short(c.text),
        refs: c.refs.slice(0, 2),
      }),
      4096,
    ),
    slides: section(
      d.page.slides,
      (s) => ({ id: s.id, chapter: s.chapter, title: short(s.title, 90) }),
      5120,
    ),
    storyList: done.has("lista") ? "aprobada" : d.story_list?.status,
    stories: section(
      d.story_list?.items ?? [],
      (s) => ({
        claim: s.claim,
        question: short(s.question),
        slides: s.scenes.map((scene) => scene.from_slide),
      }),
      1024,
    ),
    stale: !!d.stale?.length,
    partial:
      partial || focus.some((c) => c.refs.length > 2) || d.plan.chapters.some((c) => c.proof.length > 4),
  };
  return data;
}
