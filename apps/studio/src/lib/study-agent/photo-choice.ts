import { revisionStore, type Revision } from "@noisia/db/study-book/composition-revisions";
import { assetKey, photoInventory, photoCandidate, saveAsset, notePhoto } from "@noisia/db/study-book/style-assets";
import { styleTransaction } from "@noisia/db/study-book/style-layers";
import { digest } from "../agent-tools/contract";
import type { StudyDataContext } from "../study-data/scope";
import { sceneHash } from "../study-style/images";
import { bakePhoto } from "../study-style/media";
import { studyDocumentSchema, type StudyDocument } from "../study-spec/layers";
import { dividerCards } from "./design";
import { patch, scope } from "./compose";

function sceneFor(doc: StudyDocument, key: unknown) {
  const scenes = doc.plan.image_style.scenes.filter((s) => typeof s !== "string");
  const scene = scenes.find((s) => s.key === key);
  if (!scene) throw Error("theme_changed");
  const index = scene.shape === "divider" ? dividerCards(doc.plan).indexOf(scene) : 0;
  const chapter = doc.plan.chapters[index]?.id;
  const target =
    scene.shape === "portrait" || index < 0
      ? undefined
      : doc.page.slides.find((s) =>
          scene.shape === "cover"
            ? s.blocks.some((b) => b.component === "cover")
            : s.chapter === chapter && s.blocks.some((b) => b.component === "chapter_divider"),
        );
  return { target, scene, index };
}
export async function photoOptions(ctx: StudyDataContext, doc: StudyDocument) {
  scope(ctx);
  const rows = await styleTransaction(ctx.database, ctx.scope, (db) => photoInventory(db, ctx.scope));
  return rows.flatMap((r) => {
    if (r.kind !== "candidate" || r.reason === "pending") return [];
    try {
      sceneFor(doc, r.scene);
      return [{ key: r.key, scene: r.scene, reason: r.reason, defects: r.defects ?? [] }];
    } catch {
      return [];
    }
  });
}
type Candidate = Awaited<ReturnType<typeof photoCandidate>>;
export async function preparePhoto(doc: StudyDocument, key: string, candidate: Candidate) {
  const { metadata, file } = candidate;
  const { scene } = sceneFor(doc, metadata.scene);
  if (
    candidate.kind !== "candidate" ||
    candidate.mime !== "image/png" ||
    metadata.approved ||
    metadata.reason === "pending"
  )
    throw Error("theme_changed");
  const jpeg = await bakePhoto(file.toString("base64"), scene.shape, scene.boxes);
  return {
    kind: "photo" as const,
    mime: "image/jpeg",
    file: jpeg,
    metadata: { ...metadata, sceneHash: sceneHash(scene), bakedBoxes: scene.boxes, baked: true, candidate: key, manual: true },
  };
}
export function applyPhoto(doc: StudyDocument, key: unknown, asset: string) {
  const updated = structuredClone(doc);
  const { scene, index, target } = sceneFor(updated, key);
  // A portrait, or a divider approved before its page is written, stays in the study library.
  if (!target) return updated;
  target.image = asset;
  delete target.background;
  const edits = [target];
  if (scene.shape === "divider") {
    const contents = updated.page.slides.find((s) => s.blocks.some((b) => b.component === "contents"));
    const block = contents?.blocks.find((b) => b.component === "contents");
    if (contents && block && "data" in block) {
      block.data["image_" + (index + 1)] = asset;
      edits.push(contents);
    }
  }
  patch(
    updated,
    edits.map((valor) => ({ op: "reemplazar", lamina: valor.id, valor })),
  );
  return updated;
}
export async function choosePhoto(ctx: StudyDataContext, head: Revision, key: string, action: "view" | "approve") {
  const s = scope(ctx);
  const doc = studyDocumentSchema.parse(head.document);
  const candidate = await styleTransaction(ctx.database, ctx.scope, (db) => photoCandidate(db, ctx.scope, key));
  const { scene } = sceneFor(doc, candidate.metadata.scene);
  if (candidate.metadata.reason === "pending") throw Error("theme_changed");
  if (action === "view") return { key, src: "data:image/png;base64," + candidate.file.toString("base64") };
  // Chromium runs outside the write transaction. Check the revision and the
  // candidate again under the study lock before recording either change.
  let photo;
  try {
    photo = await preparePhoto(doc, key, candidate);
  } catch (error) {
    if (error instanceof Error && error.message.includes("low_luminance"))
      return { kind: "photo_repair", arreglo: "photo_low_luminance" } as const;
    throw error;
  }
  const approved = assetKey(ctx.scope, photo);
  const document = applyPhoto(doc, scene.key, approved);
  const authorship = { ...head.authorship };
  for (const [i, slide] of document.page.slides.entries()) {
    if (JSON.stringify(slide) !== JSON.stringify(doc.page.slides[i])) authorship["slide:" + slide.id] = "persona";
  }
  const input = { candidate: key, revision: head.id };
  await revisionStore(ctx.database, s).save(
    {
      key: digest(["photo", input]),
      input,
      base: head.revision,
      origin: "persona",
      reason: "foto.aprobar",
      document,
      authorship,
      suggestions: head.suggestions,
      degraded: head.degraded,
      pending: head.pending,
    },
    async (db) => {
      await notePhoto(db, ctx.scope, key, { approved, approvedBy: s.actor, manual: true });
      await saveAsset(db, ctx.scope, photo);
    },
  );
}
