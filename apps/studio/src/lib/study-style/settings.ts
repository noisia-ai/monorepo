import { z } from "zod";
import { layerRows, styleTransaction, type Store, type StyleScope } from "@noisia/db/study-book/style-layers";
import {
  approvedLogo,
  approvedMarks,
  approveLogo,
  candidates,
  pendingChanges,
} from "@noisia/db/study-book/style-assets";
import { billing } from "@noisia/db/study-book/style-usage";
import { assetIdSchema } from "../study-spec/ref";
import { suggestStyle } from "./config-agent";
import { changes, changeLayer, layerName, levels, resolveStyle, snapshot, type Layer, type Snapshot } from "./layers";

const image = (file: Buffer) => "data:image/svg+xml;base64," + file.toString("base64");
export async function loadScreen(pool: Store, scope: StyleScope) {
  return styleTransaction(pool, scope, async (db) => {
    const history = await layerRows(db, scope, true);
    const latest = history.filter((r, i) => history.findIndex((x) => x.scope === r.scope) === i);
    const snapshots = latest.map(snapshot);
    const layers: Layer[] = scope.brandId ? ["organizacion", "marca"] : ["noisia"];
    const active = await Promise.all(
      layers.map(async (layer) => {
        const local: Snapshot = snapshots.find((x) => x.layer === layer) ?? {
          layer,
          revision: 0,
          tokens: {},
          locks: [],
          rules: [],
        };
        const relevant = snapshots.filter((row) => layer !== "organizacion" || row.layer !== "marca");
        const effective = resolveStyle(relevant);
        const logo = effective.theme.logo;
        return {
          layer,
          local,
          effective,
          logo: logo.startsWith("a_") ? await approvedLogo(db, scope, logo) : null,
          hits: Object.fromEntries(
            effective.rules.flatMap((rule) => {
              const hit = latest.find((row) => row.scope === levels[rule.layer])?.hits[rule.id];
              return hit ? [[rule.id, hit]] : [];
            }),
          ) as Record<string, string>,
          history: history
            .filter((r) => r.scope === levels[layer])
            .map((r) => ({ revision: r.revision, reason: r.reason, date: r.created_at.toISOString() })),
        };
      }),
    );
    const logos = scope.brandId
      ? (await candidates(db, scope)).map((c) => ({
          key: c.key,
          name: c.name,
          step: c.step,
          source: c.source,
          url: image(c.file),
        }))
      : [];
    const marks = scope.brandId
      ? (await approvedMarks(db, scope)).map((c) => ({ key: c.key, name: c.name, url: image(c.file) }))
      : [];
    const pending = scope.brandId
      ? (await pendingChanges(db, scope)).map((c) => ({
          key: c.key,
          name: c.name,
          change: changes.parse(JSON.parse(c.file.toString())),
        }))
      : [];
    return { active, logos, marks, pending };
  });
}
export type Screen = Awaited<ReturnType<typeof loadScreen>>;
const command = z.discriminatedUnion("action", [
  z.object({ action: z.literal("logo"), key: assetIdSchema }).strict(),
  z.object({ action: z.literal("confirm"), key: assetIdSchema }).strict(),
  z.object({ action: z.literal("suggest"), layer: layerName, request: z.string().trim().min(1).max(2000) }).strict(),
  z
    .object({
      action: z.literal("apply"),
      layer: layerName,
      revision: z.number().int().nonnegative(),
      reason: z.string().trim().min(1).max(500),
      change: z.union([changes, z.number().int().positive()]),
    })
    .strict(),
]);
export async function act(pool: Store, scope: StyleScope, locale: string, raw: unknown) {
  try {
    const args = command.parse(raw);
    if (args.action === "logo" || args.action === "confirm") {
      if (!scope.brandId) throw Error("study_forbidden");
      if (args.action === "logo") await styleTransaction(pool, scope, (db) => approveLogo(db, scope, args.key));
      else {
        const item = await styleTransaction(pool, scope, async (db) =>
          (await pendingChanges(db, scope)).find((c) => c.key === args.key),
        );
        if (!item) throw Error("theme_changed");
        await changeLayer(
          pool,
          { ...scope, studyId: item.study_id },
          "estudio",
          item.revision,
          changes.parse(JSON.parse(item.file.toString())),
          "Confirmed study theme",
        );
      }
    } else {
      if (!(scope.brandId ? ["organizacion", "marca"] : ["noisia"]).includes(args.layer)) throw Error("wrong_layer");
      if (args.action === "suggest") {
        const rows = await styleTransaction(pool, scope, (db) => layerRows(db, scope));
        const proposal = await suggestStyle(
          { billing: billing(pool, scope), env: process.env, fetch },
          rows.map(snapshot),
          args.layer,
          args.request,
          locale,
        );
        return { proposal };
      }
      await changeLayer(pool, scope, args.layer, args.revision, args.change, args.reason);
    }
    return { screen: await loadScreen(pool, scope) };
  } catch (error) {
    const code = error instanceof Error ? error.message : "";
    return { error: ["cap", "contrast", "locked", "theme_changed"].includes(code) ? code : "invalid" };
  }
}
export type StyleAction = (input: z.infer<typeof command>) => ReturnType<typeof act>;
