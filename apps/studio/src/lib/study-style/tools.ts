import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import { revisionStore } from "@noisia/db/study-book/composition-revisions";
import type { StudyDocument } from "../study-spec/layers";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { layerRows, styleTransaction, type Store } from "@noisia/db/study-book/style-layers";
import {
  approveLogo,
  archivePhoto,
  assetKey,
  claimPhotoReview,
  releasePhotoReview,
  photoResult,
  notePhoto,
  brandCard,
  briefBrands,
  approvedMarks,
  comparisonPhotos,
  getAsset,
  latestCandidate,
  plannedScenes,
  photoProgress,
  recentScenes,
  saveAsset,
  savedPhoto,
} from "@noisia/db/study-book/style-assets";
import { billing } from "@noisia/db/study-book/style-usage";
import { styleToolInputs, type Handler, type Scope } from "../study-spec/tools";
import { countrySchema } from "../study-spec/base";
import { assetIdSchema } from "../study-spec/ref";
import { changes, prepareRevision, readStyle, snapshot } from "./layers";
import { proposalTools } from "./harvest";
import { background } from "./backgrounds";
import { metered } from "./config-agent";
import { backupPhoto } from "./photo-backup";

// The server bundle rewrites new URL(..., import.meta.url) into a browser
// asset URL. Read the same static file from Studio or the monorepo root.
function noisiaLogo() {
  const root = process.cwd();
  const studio = join(root, "apps", "studio");
  return readFileSync(join(existsSync(studio) ? studio : root, "public", "study-art", "logo_norm.svg"));
}
const normalize = (name: string) => name.trim().toLowerCase();
export function exactBriefMark(names: string[], name: string, source: string) {
  return source === "Simple Icons" && names.some((n) => normalize(n) === normalize(name));
}

// Offline composition uses only previously approved marks and exact local
// matches. Network candidates still go through logo.buscar and human review.
export async function studyMarks(pool: Store, scope: Scope) {
  const { simpleMark } = await import("./logo");
  const { names, approved } = await styleTransaction(pool, scope, async (db) => ({
    names: await briefBrands(db, scope),
    approved: await approvedMarks(db, scope),
  }));
  const result: Record<string, string> = {};
  for (const name of names) {
    const normalized = normalize(name);
    const mark = approved.find((item) => normalize(item.name) === normalized);
    const svg = mark?.file ?? (await simpleMark(name));
    if (svg) result["brand:" + normalized] = "data:image/svg+xml;base64," + Buffer.from(svg).toString("base64");
  }
  return result;
}
export async function assetForStudy(pool: Store, scope: Scope, id: string) {
  return styleTransaction(pool, scope, (db) => getAsset(db, scope, assetIdSchema.parse(id)));
}
export async function approveStudyLogo(pool: Store, scope: Scope, key: string) {
  return styleTransaction(pool, scope, (db) => approveLogo(db, scope, assetIdSchema.parse(key)));
}
export async function uploadStudyPhoto(pool: Store, scope: Scope, file: Buffer, remoteFile?: string) {
  const mime =
    file.subarray(0, 8).toString("hex") === "89504e470d0a1a0a"
      ? "image/png"
      : file.subarray(0, 3).toString("hex") === "ffd8ff"
        ? "image/jpeg"
        : null;
  if (!mime || file.length > 12 * 1024 * 1024) throw Error("invalid_upload");
  return styleTransaction(pool, scope, (db) =>
    saveAsset(db, scope, { kind: "upload", file, mime, metadata: { remoteFile } }),
  );
}
function validation(codigo: string, arreglo: string) {
  return { estado: "validacion", codigo, arreglo };
}
export function createStyleTools(
  store: () => Promise<Store>,
  resume?: { id: string; attempt: number; png?: string; candidate?: string },
): Record<string, Handler> {
  const handler =
    (run: (data: unknown, s: Scope, pool: Store, rows: ReturnType<typeof snapshot>[]) => Promise<unknown>): Handler =>
    async (data, s) => {
      if (!s.brandId || !s.organizationId || !s.studyId) throw Error("study_required");
      const pool = await store();
      const rows = await styleTransaction(pool, s, (db) => layerRows(db, s));
      return run(data, s, pool, rows.map(snapshot));
    };
  return {
    "estilo.tema": handler(async (data, s, pool, rows) => {
      const { cambios } = z.object({ cambios: changes.optional() }).strict().parse(data);
      if (!cambios) {
        const { theme, settings } = readStyle(rows);
        const logo =
          theme.logo === "noisia"
            ? await styleTransaction(pool, s, (db) =>
                saveAsset(db, s, {
                  kind: "icon",
                  mime: "image/svg+xml",
                  file: noisiaLogo(),
                  metadata: { source: "study-kit", name: "Noisia" },
                }),
              )
            : theme.logo;
        return {
          ...theme,
          logo,
          contact: settings.contact,
          seed: settings.seed,
          blur: settings.blur,
          strength: settings.strength,
        };
      }
      const { candidate, preview } = prepareRevision(rows, "estudio", cambios);
      await styleTransaction(pool, s, (db) =>
        saveAsset(db, s, {
          kind: "proposal",
          file: Buffer.from(JSON.stringify(cambios)),
          mime: "application/json",
          metadata: { revision: candidate.revision - 1 },
        }),
      );
      return { preview: preview.theme, confirmationRequired: true };
    }),
    "reglas.proponer": handler(async (data, s, pool) =>
      styleTransaction(pool, s, (db) => proposalTools(db, s)["reglas.proponer"](data)),
    ),
    "icono.buscar": handler(async (data, s, pool, rows) => {
      const { termino } = styleToolInputs["icono.buscar"].parse(data);
      const { icon } = await import("./icons");
      const { svg, ...info } = icon(termino, readStyle(rows).theme.palette.ink);
      const asset = await styleTransaction(pool, s, (db) =>
        saveAsset(db, s, { kind: "icon", mime: "image/svg+xml", file: Buffer.from(svg), metadata: info }),
      );
      return { asset, ...info };
    }),
    "fondo.generar": handler(async (data, s, pool, rows) => {
      const { lamina } = styleToolInputs["fondo.generar"].parse(data);
      const slide = Number(lamina.slice(1));
      const svg = background(readStyle(rows), slide);
      if (!svg)
        return slide < 2
          ? validation("portada_sin_fondo", "Usa imagen.generar con la key de portada o deja la portada sin foto.")
          : validation("fondos_desactivados", "Omite el fondo de esta lámina. El tema no usa fondos.");
      return styleTransaction(pool, s, (db) =>
        saveAsset(db, s, { kind: "background", mime: "image/svg+xml", file: Buffer.from(svg), metadata: { lamina } }),
      );
    }),
    "logo.buscar": handler(async (data, s, pool) => {
      const { marca } = styleToolInputs["logo.buscar"].parse(data);
      const card = await styleTransaction(pool, s, (db) => brandCard(db, s, marca));
      if (card.key) return { asset: card.key, approved: true };
      const { logoCandidates } = await import("./logo");
      const { svg, ...info } = await metered(
        { billing: billing(pool, s), env: process.env, fetch },
        { kind: "logo", model: "logo", reserve: 0, cap: Number.MAX_SAFE_INTEGER },
        () => logoCandidates(card),
      );
      if (!svg) return info;
      if (info.source === "Simple Icons") {
        const asset = await styleTransaction(pool, s, async (db) => {
          if (!exactBriefMark(await briefBrands(db, s), info.name, info.source)) return;
          return saveAsset(db, s, { kind: "icon", mime: "image/svg+xml", file: Buffer.from(svg), metadata: info });
        });
        if (asset) return { ...info, asset, approved: true };
      }
      await styleTransaction(pool, s, (db) =>
        saveAsset(db, s, { kind: "candidate", mime: "image/svg+xml", file: Buffer.from(svg), metadata: info }),
      );
      return { ...info, confirmationRequired: true };
    }),
    "imagen.generar": handler(async (data, s, pool, rows) => {
      const { generate, imagePlan, sceneHash } = await import("./images");
      const input = styleToolInputs["imagen.generar"];
      // Only the server can resume a previously reserved request with its frozen plan.
      const { escena, plan: frozen } = resume
        ? input.extend({ plan: imagePlan }).parse(data)
        : { ...input.parse(data), plan: undefined };
      const style = readStyle(rows);
      if (style.theme.image.no_photos || !style.theme.image.count) return { warning: "disabled" };
      let plan = frozen;
      if (!plan) {
        const row = await styleTransaction(pool, s, (db) => plannedScenes(db, s));
        if (Array.isArray(row?.scenes) && row.scenes.some((entry) => typeof entry === "string"))
          return validation(
            "plan_de_imagenes_antiguo",
            "El plan usa frases. En plan.proponer envía fichas completas en image_style.scenes con una key única por escena. Si el plan ya está cerrado, inicia una nueva edición.",
          );
        const markets = z.array(countrySchema).safeParse(row?.markets);
        const parsed = imagePlan.safeParse({
          title: row?.title,
          dek: row?.dek,
          industry: row?.industry?.trim() || "Sin sector",
          market: markets.success ? markets.data.join(", ") || "Global" : undefined,
          scenes: row?.scenes,
        });
        if (!parsed.success)
          return validation(
            "plan_de_imagenes_invalido",
            "Revisa el estudio y la edición. Propón al menos una ficha completa en plan.proponer, en image_style.scenes.",
          );
        plan = parsed.data;
      }
      const scene = plan.scenes.find((entry) => entry.key === escena);
      if (!scene)
        return validation(
          "escena_desconocida",
          "Usa una key del plan en escena. Opciones disponibles " + plan.scenes.map((scene) => scene.key).join(", "),
        );
      const hash = sceneHash(scene);
      const existing = await styleTransaction(pool, s, async (db) => {
        if (frozen) {
          const latest = imagePlan.shape.scenes.safeParse((await plannedScenes(db, s))?.scenes);
          const current = latest.data?.find((entry) => entry.key === escena);
          if (!current || sceneHash(current) !== hash) throw Error("theme_changed");
        }
        const cached = await savedPhoto(db, s, escena, hash, scene);
        return cached && ((await photoResult(db, s, escena, hash)) ?? cached);
      });
      if (existing) return existing;
      // A paid original can be baked again with the current card. A rejected
      // re-review ends here instead of implicitly buying another image.
      const paid = resume?.png ? undefined : await styleTransaction(pool, s, (db) => latestCandidate(db, s, escena));
      // Wait outside the transaction. The owner archives before settlement,
      // then publishes its derivative after review. Never race it with a new purchase.
      const followPurchase = async () => {
        const deadline = Date.now() + 90000;
        for (let delay = 100; Date.now() < deadline; delay = Math.min(delay * 2, 2000)) {
          const state = await styleTransaction(pool, s, async (db) => {
            const reason = await photoProgress(db, s, escena);
            return { reason, asset: await photoResult(db, s, escena, hash) };
          });
          if (state.asset) return state.asset;
          if (state.reason !== "pending") break;
          await new Promise((resolve) => setTimeout(resolve, delay));
        }
        return validation(
          "escena_en_proceso",
          "Vuelve a consultar la escena con la misma clave para reutilizar la foto. No pidas una toma nueva.",
        );
      };
      if (paid?.reason === "pending" && !resume) {
        const progress = await styleTransaction(pool, s, (db) => photoProgress(db, s, escena));
        if (progress === "pending") return followPurchase();
        const approved = await styleTransaction(pool, s, (db) => photoResult(db, s, escena, hash));
        if (approved) return approved;
      }
      const reviewing = paid?.key ?? resume?.candidate;
      const owner = randomUUID();
      if (reviewing && !(await styleTransaction(pool, s, (db) => claimPhotoReview(db, s, reviewing, escena, owner))))
        return followPurchase();
      try {
        const past = await styleTransaction(pool, s, (db) => recentScenes(db, s, plan.industry, plan.market));
        const result = await generate(
          { env: process.env, fetch, billing: billing(pool, s, resume?.id) },
          style,
          plan,
          escena,
          {
            archive: {
              backup: (file, metadata) => backupPhoto(s, file, metadata),
              save: (file, metadata, receipt) => archivePhoto(pool, s, file, metadata, receipt),
              note: (candidate, fields) => styleTransaction(pool, s, (db) => notePhoto(db, s, candidate, fields)),
            },
            photos: await styleTransaction(pool, s, (db) => comparisonPhotos(db, s, escena)),
            published: past.map((p) => p.traits),
            related: past.filter((p) => p.related).map((p) => p.traits),
          },
          undefined,
          paid ? { attempt: 1, png: paid.file.toString("base64"), candidate: paid.key } : resume,
        );
        if ("codigo" in result || result.warning) return result;
        const moved = result.metadata.sceneHash !== hash;
        const photo = {
          kind: "photo" as const,
          mime: "image/jpeg",
          file: result.file,
          metadata: { ...result.metadata, ...(moved ? { originalHash: hash } : {}) },
        };
        const key = assetKey(s, photo);
        const approve = async (db: PoolClient) => {
          await saveAsset(db, s, photo);
          await notePhoto(db, s, result.metadata.candidate, {
            approved: key,
            reason: "approved",
            warnings: result.metadata.warnings,
          });
        };
        if (moved) {
          if (!s.workspaceId || !s.studyId) throw Error("study_required");
          const revisions = revisionStore(pool, {
            actor: s.actorId,
            organization: s.organizationId,
            brand: s.brandId,
            workspace: s.workspaceId,
            study: s.studyId,
            team: true,
          });
          const head = await revisions.read();
          if (!head) throw Error("theme_changed");
          // A plan may precede findings and pages. Preserve every other draft field.
          const document = structuredClone(head.document as Pick<StudyDocument, "plan">);
          const card = document.plan.image_style.scenes
            .filter((c) => typeof c !== "string")
            .find((c) => c.key === escena);
          if (!card || sceneHash(card) !== hash) throw Error("theme_changed");
          card.boxes = result.metadata.bakedBoxes;
          await revisions.save(
            {
              base: head.revision,
              origin: "turno",
              reason: "imagen.generar",
              key: "photo:" + key,
              input: { key, hash },
              document,
              authorship: head.authorship,
              suggestions: head.suggestions,
              pending: head.pending,
              degraded: head.degraded,
            },
            approve,
          );
        } else await styleTransaction(pool, s, approve);
        return result.metadata.warnings.length ? { asset: key, warnings: result.metadata.warnings } : key;
      } catch (error) {
        if (error instanceof Error && error.message === "scene_busy") return followPurchase();
        if (error instanceof Error && error.message === "scene_limit")
          return validation(
            "limite_intentos_escena",
            "Esta escena ya agotó sus tres intentos. Continúa sin foto y no vuelvas a pedirla.",
          );
        throw error;
      } finally {
        if (reviewing) await styleTransaction(pool, s, (db) => releasePhotoReview(db, s, reviewing, owner));
      }
    }),
  };
}
