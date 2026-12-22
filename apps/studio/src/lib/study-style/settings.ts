import { z } from "zod";
import { layerRows, styleTransaction, type Store, type StyleScope } from "@noisia/db/study-book/style-layers";
import {
  approvedLogo,
  approvedMarks,
  approveLogo,
  candidates,
  pendingChanges,
} from "@noisia/db/study-book/style-assets";
import { billing, pausedWork, readPause } from "@noisia/db/study-book/style-usage";
import { assetIdSchema } from "../study-spec/ref";
import { proposals, quarterlyLayers, ruleEvidence } from "@noisia/db/study-book/style-harvest";
import { quarterlyReview, reviewCommand, reviewProposal } from "./harvest";
import { checkedRule } from "./rules";
import { previewProposal } from "./preview";
import { suggestStyle } from "./config-agent";
import {
  DescendantContrast,
  changes,
  changeLayer,
  layerName,
  levels,
  readStyle,
  snapshot,
  type Layer,
  type Snapshot,
} from "./layers";

const image = (file: Buffer) => "data:image/svg+xml;base64," + file.toString("base64");
export async function loadScreen(pool: Store, scope: StyleScope) {
  return styleTransaction(pool, scope, async (db, admin) => {
    const history = await layerRows(db, scope, true);
    const latest = history.filter((r, i) => history.findIndex((x) => x.scope === r.scope) === i);
    const snapshots = latest.map(snapshot);
    const layers: Layer[] = scope.brandId ? ["organizacion", "marca"] : ["noisia"];
    const totals = admin ? await ruleEvidence(db, scope) : [];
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
        const effective = readStyle(relevant);
        const logo = effective.theme.logo;
        return {
          layer,
          local,
          effective,
          logo: logo.startsWith("a_") ? await approvedLogo(db, scope, logo) : null,
          evidence: Object.fromEntries(totals.filter((t) => t.layer === layer).map((t) => [t.rule, t.total])) as Record<
            string,
            number
          >,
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
    const review = admin
      ? (await proposals(db, scope)).map(({ id, study, brand, count, rule, study_only }) => ({
          id,
          study,
          brand,
          count,
          rule: checkedRule.parse(rule),
          studyOnly: study_only,
        }))
      : [];
    const quarter = admin && !scope.brandId ? quarterlyReview(await quarterlyLayers(db)) : null;
    return { admin, active, logos, marks, pending, review, quarter, pauses: await pausedWork(db, scope) };
  });
}
export type Screen = Awaited<ReturnType<typeof loadScreen>>;
const command = z.discriminatedUnion("action", [
  reviewCommand,
  z.object({ action: z.literal("continue"), id: z.string().uuid() }).strict(),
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
    const input = command.parse(raw);
    const resume =
      input.action === "continue"
        ? await styleTransaction(pool, scope, (db) => readPause(db, scope, input.id))
        : undefined;
    if (input.action === "continue" && resume?.study_id) {
      const { brandId, organizationId } = scope;
      if (!brandId || !organizationId || !resume.scene || !["image", "review"].includes(resume.kind))
        throw Error("study_forbidden");
      const { createStyleTools } = await import("./tools");
      const { imagePlan } = await import("./images");
      const { attempt, plan, png, candidate } = z
        .object({
          attempt: z.number().int().min(0).max(1),
          plan: imagePlan,
          png: z.string().max(20_000_000).optional(),
          candidate: z
            .string()
            .regex(/^a_[0-9a-f]{12}$/)
            .optional(),
        })
        .strict()
        .parse(resume.pending);
      if ((resume.kind === "review") !== !!png) throw Error("invalid");
      const result = await createStyleTools(async () => pool, { id: input.id, attempt, png, candidate })[
        "imagen.generar"
      ]!({ escena: resume.scene, plan }, { actorId: scope.actorId, studyId: resume.study_id, brandId, organizationId });
      if (typeof result !== "string" && !(result && typeof result === "object" && "asset" in result))
        throw Error("invalid");
      return { screen: await loadScreen(pool, scope) };
    }
    const args = input.action === "continue" ? command.parse({ ...resume?.pending, action: "suggest" }) : input;
    if (args.action === "continue") throw Error("invalid");
    if (args.action === "review") {
      const decision = await reviewProposal(pool, scope, args);
      return { screen: await loadScreen(pool, scope), alreadyApproved: decision?.alreadyApproved ?? false };
    } else if (args.action === "logo" || args.action === "confirm") {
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
        const { rows, admin } = await styleTransaction(
          pool,
          scope,
          async (db, admin) => ({ rows: await layerRows(db, scope), admin }),
          false,
          args.layer === "organizacion",
        );
        const proposal = await suggestStyle(
          {
            billing: billing(pool, scope, input.action === "continue" ? input.id : undefined),
            env: process.env,
            fetch,
          },
          rows.map(snapshot),
          args.layer,
          args.request,
          locale,
        );
        if (!admin && (proposal.cambios.rules || proposal.cambios.locks)) throw Error("study_forbidden");
        const slides = await previewProposal(pool, scope, proposal.preview.theme, locale);
        return {
          proposal: { ...proposal, slides },
          pauses: await styleTransaction(pool, scope, (db) => pausedWork(db, scope)).catch(() => {
            console.warn("study_preview_pauses_unavailable");
            return [];
          }),
        };
      }
      await changeLayer(pool, scope, args.layer, args.revision, args.change, args.reason);
    }
    return { screen: await loadScreen(pool, scope) };
  } catch (error) {
    if (error instanceof DescendantContrast) return { error: "contrast", brand: error.brandName };
    const code = error instanceof Error ? error.message : "";
    if (code === "cap")
      return { error: code, pauses: await styleTransaction(pool, scope, (db) => pausedWork(db, scope)) };
    return {
      error: ["contrast", "locked", "theme_changed", "study_forbidden", "rule_kind", "duplicate_rule"].includes(code)
        ? code
        : "invalid",
    };
  }
}
export type StyleAction = (input: z.infer<typeof command>) => ReturnType<typeof act>;
