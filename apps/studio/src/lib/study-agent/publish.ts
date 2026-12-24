import { createHash } from "node:crypto";
import { revisionStore } from "@noisia/db/study-book/composition-revisions";
import { ledger } from "@noisia/db/study-book/composition-units";
import { studyPublication } from "@noisia/db/study-publication";
import { harvest } from "../study-style/harvest";
import { refresh } from "../study-data/refresh";
import { resolveDocument } from "../study-data/resolve";
import type { StudyDataContext } from "../study-data/scope";
import { studyDocumentSchema, type StudyDocument } from "../study-spec/layers";
import { assertClientSafe } from "../study-spec/privacy";
import { gateNotes, missingChapter } from "./notices";
import { inspect, type Sources } from "./gates";
import { exporters, posters, visualChecks } from "./render";
import { scope, sources } from "./compose";
import { advisory, review, blocking } from "./reviewer";

// Client projection omits private queries and samples. Stop before replaying
// or resolving a draft that points to them, leaving the last release intact.
function requireClientReferences(d: StudyDocument, refs: Sources["refs"]) {
  const ids = JSON.stringify(d).match(/q_[0-9a-f]{12}/g) ?? [];
  if (ids.some(id => !Object.hasOwn(refs, id)))
    throw new PublicationGates([d.edition.language === "es-MX"
      ? "Vuelve a vincular la evidencia con datos visibles para el cliente."
      : "Relink the evidence using data visible to the client."]);
}

export function freeze(d: StudyDocument, src: Sources, addPosters = posters) {
  requireClientReferences(d, src.refs);
  const { page, stories } = resolveDocument(d, src.refs, {
    theme: src.theme,
    photos: src.photos,
    role: "client",
    locale: d.edition.language,
  });
  if (!stories || d.stale?.length) throw Error("stories_missing");
  const resolved = { page, stories: addPosters(page, stories) };
  assertClientSafe(resolved);
  return resolved;
}
export { safePage } from "../study-page/snapshot";
export class PublicationGates extends Error {
  constructor(readonly issues: string[]) {
    super("gates");
  }
}
export function requirePublishable(...args: Parameters<typeof gateNotes>) {
  const issues = gateNotes(...args);
  if (issues.length) throw new PublicationGates(issues);
}
export async function publish(ctx: StudyDataContext, id: string) {
  const s = scope(ctx),
    db = ctx.database;
  const head = await revisionStore(db, s).read();
  const last = (await ledger(db, s).state()).at(-1);
  if (!head || head.id !== id || last?.name !== "listo" || last.status !== "done") throw Error("revision_cambio");
  const d = studyDocumentSchema.parse(head.document);
  if (missingChapter(d)) throw new PublicationGates([d.edition.language === "es-MX"
    ? "Completa los capítulos del plan antes de publicar."
    : "Complete the planned chapters before publishing."]);
  const src = await sources(ctx, d, "client");
  requireClientReferences(d, src.refs);
  const assets = Object.fromEntries(
    Object.entries(src.refs).flatMap(([k, v]) => (typeof v === "string" ? [[k, v]] : [])),
  );
  const changes = await refresh(d, ctx, { role: "client", theme: src.theme, photos: src.photos, locale: d.edition.language }, assets);
  if (changes.length) return { kind: "changed" as const, slides: [...new Set(changes.flatMap((c) => c.slides))] };
  const { findings } = inspect(d, src, true);
  requirePublishable(findings, d.page.slides, ctx.locale ?? d.edition.language);
  const resolved = freeze(d, src);
  const { page, stories } = resolved;
  requirePublishable(await visualChecks(page, stories), d.page.slides, ctx.locale ?? d.edition.language);
  let reviewUnavailable = false;
  try {
    const results = await advisory(() => review(ctx, page, head.revision));
    if (blocking(results)) throw Error("review_required");
    reviewUnavailable = results.some((f) => f.regla === "revision_no_disponible");
  } catch (error) {
    if (error instanceof Error && error.message === "review_cap")
      await ledger(db, s).pausePublication(head.revision, Number(process.env.NOISIA_STUDY_REVIEWER_CAP_MICRO_USD));
    throw error;
  }
  const { exportStudyPdf, exportStudyPptx } = exporters();
  const [pdf, pptx] = await Promise.all([exportStudyPdf(page), exportStudyPptx(page)]);
  const snapshot = Buffer.from(JSON.stringify(resolved)),
    fingerprint = createHash("sha256").update(snapshot).digest("hex");
  const manifest = {
    kit: "study-agent-v1",
    theme: "resolved",
    recipe: page.slides.map((slide) => slide.blocks[0]?.component),
    html: null,
    document: fingerprint,
    language: page.language,
    version: 3,
    ...(reviewUnavailable ? { reviewUnavailable } : {}),
  };
  const result = await studyPublication(db, s, {
    op: "publish",
    edition: { manifest, snapshot, fingerprint },
    spec: { id, study: s.study, resolved, pdf, pptx },
  });
  // A failed harvest cannot undo a committed publication. Repeated calls
  // only collect evidence missing for this exact revision.
  if (result?.kind === "done") {
    await harvest(db, ctx.scope, d, id).catch(() => console.warn("study_rule_harvest_unavailable"));
  }
  if (result?.kind !== "done") throw Error("revision_cambio");
  return { kind: "done" as const, reviewUnavailable };
}
