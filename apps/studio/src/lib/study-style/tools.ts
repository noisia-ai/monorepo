import { z } from "zod";
import { layerRows, styleTransaction, type Store } from "@noisia/db/study-book/style-layers";
import {
  approveLogo,
  brandCard,
  comparisonPhotos,
  getAsset,
  plannedScenes,
  proposeRule,
  recentScenes,
  saveAsset,
  savedPhoto,
} from "@noisia/db/study-book/style-assets";
import { billing } from "@noisia/db/study-book/style-usage";
import { compositionTools, styleToolInputs, type Handler, type Scope } from "../study-spec/tools";
import { assetIdSchema } from "../study-spec/ref";
import { changes, prepareRevision, resolveStyle, snapshot } from "./layers";
import { checkedRule } from "./rules";
import { background } from "./backgrounds";
import { metered } from "./config-agent";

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
export function createStyleTools(
  store: () => Promise<Store>,
  resume?: { id: string; attempt: number; png?: string },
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
        const { theme, settings } = resolveStyle(rows);
        return {
          ...theme,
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
    "reglas.proponer": handler(async (data, s, pool) => {
      const { reglas } = compositionTools["reglas.proponer"].parse(data);
      return styleTransaction(pool, s, async (db) => {
        for (const rule of reglas) await proposeRule(db, s, checkedRule.parse({ ...rule, status: "propuesta" }));
        return { proposed: reglas.length };
      });
    }),
    "icono.buscar": handler(async (data, s, pool, rows) => {
      const { termino } = styleToolInputs["icono.buscar"].parse(data);
      const { icon } = await import("./icons");
      const { svg, ...info } = icon(termino, resolveStyle(rows).theme.palette.ink);
      const asset = await styleTransaction(pool, s, (db) =>
        saveAsset(db, s, { kind: "icon", mime: "image/svg+xml", file: Buffer.from(svg), metadata: info }),
      );
      return { asset, ...info };
    }),
    "fondo.generar": handler(async (data, s, pool, rows) => {
      const { lamina } = styleToolInputs["fondo.generar"].parse(data);
      const svg = background(resolveStyle(rows), Number(lamina.slice(1)));
      if (!svg) return null;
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
      await styleTransaction(pool, s, (db) =>
        saveAsset(db, s, { kind: "candidate", mime: "image/svg+xml", file: Buffer.from(svg), metadata: info }),
      );
      return { ...info, confirmationRequired: true };
    }),
    "imagen.generar": handler(async (data, s, pool, rows) => {
      const { generate, imagePlan } = await import("./images");
      const { escena, plan: explicit } = styleToolInputs["imagen.generar"]
        .extend({ plan: imagePlan.optional() })
        .parse(data);
      const style = resolveStyle(rows);
      if (style.theme.image.no_photos || !style.theme.image.count) return { warning: "disabled" };
      const existing = await styleTransaction(pool, s, (db) => savedPhoto(db, s, escena));
      if (existing) return existing;
      const entries: string[] = explicit ? [] : await styleTransaction(pool, s, (db) => plannedScenes(db, s));
      const plan =
        explicit ??
        entries
          .flatMap((item) => {
            try {
              return [imagePlan.parse(JSON.parse(item))];
            } catch {
              return [];
            }
          })
          .find((p) => p.scenes.some((scene) => scene.key === escena));
      if (!plan) return { warning: "scene_plan_required", schema: "image_style.scenes" };
      const past = await styleTransaction(pool, s, (db) => recentScenes(db, s, plan.industry, plan.market));
      const result = await generate(
        { env: process.env, fetch, billing: billing(pool, s, resume?.id) },
        style,
        plan,
        escena,
        {
          photos: await styleTransaction(pool, s, (db) => comparisonPhotos(db, s, escena)),
          published: past.map((p) => p.traits),
          related: past.filter((p) => p.related).map((p) => p.traits),
        },
        undefined,
        resume,
      );
      if (!result.file) return { warning: result.warning };
      return styleTransaction(pool, s, (db) =>
        saveAsset(db, s, { kind: "photo", mime: "image/jpeg", file: result.file, metadata: result.metadata }),
      );
    }),
  };
}
