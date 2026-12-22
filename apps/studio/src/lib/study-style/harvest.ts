import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import { proposeRule } from "@noisia/db/study-book/style-assets";
import {
  decideProposal,
  extendProposal,
  proposals,
  publishedCorrections,
  type Correction,
  type ReviewLayer,
} from "@noisia/db/study-book/style-harvest";
import {
  layerRows,
  lockLayer,
  styleTransaction,
  type Store,
  type StyleScope,
} from "@noisia/db/study-book/style-layers";
import { compositionTools, type Scope } from "../study-spec/tools";
import { layerOrder, ruleSchema, type Rule } from "../study-spec/theme";
import { checkedRule } from "./rules";
import { layerName, levels, saveLayer, snapshot } from "./layers";

type Client = Parameters<typeof layerRows>[0];
const normalize = (value: string) =>
  value
    .normalize("NFKC")
    .trim()
    .replace(/\s+/gu, " ")
    .replace(/[.!?。]+$/u, "")
    .trim()
    .toLowerCase();

// Only explicit, unambiguous instructions become executable. Free-form corrections
// are proposed as guidance and never reach another agent without an admin decision.
function method(text: string): Rule["check"] {
  const expression=/^(proporciones|proportions|metadiscurso|meta-framing)\s*:?\s+["“«]([^"”»]{1,100})["”»]$/u.exec(text);
  if(expression) return {kind:"gate",gate:expression[1]!.startsWith("pro")?"proporciones":"metadiscurso",
    params:{words:[expression[2]!.trim()]}};
  const count =
    /^(máximo de|máximo|como máximo|maximum of|at most|mínimo de|mínimo|como mínimo|minimum of|at least) (\d{1,3}) (láminas|diapositivas|slides|fuentes|sources)$/u.exec(
      text,
    );
  if (count) {
    const max = /máx|max|at most/u.test(count[1]!),
      sources = /fuentes|sources/u.test(count[3]!),
      n = Number(count[2]);
    if (n > 0 && n <= (sources ? 12 : 120) && !(sources && max))
      return {
        kind: "limit",
        gate: sources ? "fuentes_minimas" : max ? "max_laminas" : "min_laminas",
        params: max ? { max: n } : { min: n },
      };
  }
  if (/^(sin logo de noisia|no noisia logo)$/u.test(text)) return { kind: "gate", gate: "logo_noisia_ausente" };
  if (/^(cierre con recomendaciones|close with recommendations)$/u.test(text))
    return { kind: "gate", gate: "cierre_con_recomendaciones" };
  const word = /^(?:evita|no usar|avoid|do not use) ["“«]([^"”»]{1,80})["”»]$/u.exec(text)?.[1]?.trim();
  if (word) return { kind: "gate", gate: "palabras_vetadas", params: { words: [word] } };
  return { kind: "prompt" };
}

function exampleFor(check: Rule["check"], row: Correction, language: string) {
  const en = language === "en-US";
  switch (check.gate) {
    case "proporciones":
      return en ? "Give the figure from a reference in the same sentence." : "Incluye la cifra por referencia en la misma frase.";
    case "metadiscurso":
      return en ? "Move limits to the method slide." : "Explica los límites una vez en el método.";
    case "max_laminas":
      return en
        ? "Finish by slide " + check.params!.max + "."
        : "Termina a más tardar en la lámina " + check.params!.max + ".";
    case "min_laminas":
      return en
        ? "Include slide " + check.params!.min + " before wrapping up."
        : "Incluye la lámina " + check.params!.min + " antes de terminar.";
    case "fuentes_minimas":
      return en
        ? "Use " + check.params!.min + " distinct sources in the plan."
        : "Incluye " + check.params!.min + " fuentes distintas en el plan.";
    case "logo_noisia_ausente":
      return en
        ? "Use only the agency signature on the closing slide."
        : "Firma el cierre sólo con el nombre de la agencia.";
    case "cierre_con_recomendaciones":
      return en
        ? "Open territory. Show the delivery date before checkout."
        : "Terreno libre. Muestra la fecha de entrega antes del pago.";
    default:
      return (en ? "Slide " : "Lámina ") + row.slide.slice(0, 30).replace(/^s0*/, "") + " · " + row.reason.trim();
  }
}

export function groupCorrections(rows: Correction[], language: string) {
  const groups = new Map<string, { rule: Rule; origins: string[] }>();
  for (const row of rows) {
    const phrase = normalize(row.reason);
    if (!phrase) continue;
    const id =
      "edit_" +
      createHash("sha256")
        .update(row.scope + "|" + phrase)
        .digest("hex")
        .slice(0, 24);
    const existing = groups.get(id);
    if (existing) {
      existing.origins.push(row.id);
      continue;
    }
    const text = row.reason.trim();
    const check = method(phrase);
    const example = exampleFor(check, row, language);
    const rule = checkedRule.parse({
      id,
      layer: row.scope === "este_estudio" ? "estudio" : "marca",
      text,
      example,
      check,
      status: "propuesta",
    });
    groups.set(id, { rule, origins: [row.id] });
  }
  return [...groups.values()];
}

// The study tool and the publication callback share one input contract. Only
// server-read corrections can supply provenance, never an argument from the model.
export function proposalTools(db: Client, s: Scope, origins = new Map<string, string[]>()) {
  return {
    "reglas.proponer": async (data: unknown) => {
      const { reglas } = compositionTools["reglas.proponer"].parse(data);
      for (const raw of reglas) {
        const rule = checkedRule.parse({ ...raw, status: "propuesta" });
        const ids = origins.get(rule.id);
        if (ids && (await extendProposal(db, s.studyId!, rule.id, ids))) continue;
        await proposeRule(db, s, rule, ids);
      }
      return { proposed: reglas.length };
    },
  };
}
export async function harvest(pool: Store, s: Scope, document: { edition: { language: string } }, revisionId?: string) {
  if (!s.studyId || !s.workspaceId) return;
  return styleTransaction(pool, s, async (db) => {
    const groups = groupCorrections(await publishedCorrections(db, s, document, revisionId), document.edition.language);
    if (!groups.length) return;
    const tools = proposalTools(db, s, new Map(groups.map((g) => [g.rule.id, g.origins])));
    return tools["reglas.proponer"]({ reglas: groups.map((g) => g.rule) });
  });
}

export const reviewCommand = z
  .object({
    action: z.literal("review"),
    id: z.string().uuid(),
    approve: z
      .object({
        layer: layerName,
        text: z.string().trim().min(1).max(600),
        example: z.string().trim().max(600),
        check: ruleSchema.shape.check,
      })
      .strict()
      .nullable(),
  })
  .strict();

export async function reviewProposal(pool: Store, s: StyleScope, { id, approve }: z.infer<typeof reviewCommand>) {
  return styleTransaction(
    pool,
    s,
    async (db) => {
      const row = (await proposals(db, s, id))[0];
      if (!row) throw Error("theme_changed");
      if (!approve) return decideProposal(db, s, id, "descartada");
      const original = checkedRule.parse(row.rule);
      const layer = approve.layer;
      if ((s.brandId && layer === "noisia") || (row.study_only && layer !== "estudio")) throw Error("study_forbidden");
      const target: StyleScope = { actorId: s.actorId };
      if (layer !== "noisia") Object.assign(target, { organizationId: row.organization_id, brandId: row.brand_id });
      if (layer === "estudio") Object.assign(target, { studyId: row.study_id, workspaceId: row.workspace_id });
      const rule = checkedRule.parse({ ...original, ...approve, status: "aprobada" });
      if (!rule.example) delete rule.example;
      await lockLayer(db, target, levels[layer]);
      const rows = (await layerRows(db, target)).map(snapshot);
      const local = rows.find((r) => r.layer === layer);
      const existing = rows
        .filter((r) => layerOrder.indexOf(r.layer) <= layerOrder.indexOf(layer))
        .flatMap((r) => r.rules)
        .find((other) => other.id === rule.id);
      if (existing) {
        // Only harvested corrections carry trusted origins. A matching id from
        // a manual suggestion must never overwrite a rule or count as evidence.
        if (
          !row.count ||
          existing.status !== "aprobada" ||
          existing.layer !== layer ||
          normalize(existing.text) !== normalize(rule.text) ||
          !isDeepStrictEqual(existing.check, rule.check)
        )
          throw Error("duplicate_rule");
        await decideProposal(db, s, id, "aprobada", layer);
        return { alreadyApproved: true };
      }
      const modified =
        layer !== original.layer ||
        rule.text !== original.text ||
        (rule.example ?? "") !== (original.example ?? "") ||
        !isDeepStrictEqual(rule.check, original.check);
      await saveLayer(db, target, layer, local?.revision ?? 0, { rules: [...(local?.rules ?? []), rule] }, rule.text);
      await decideProposal(db, s, id, modified ? "editada" : "aprobada", layer);
    },
    false,
    true,
  );
}

export function contradictions(a: Rule, b: Rule) {
  if (a.id === b.id)
    return (
      !isDeepStrictEqual(a.check, b.check) || (a.check.kind === "prompt" && normalize(a.text) !== normalize(b.text))
    );
  const [min, max] = (a.check.gate ?? a.id) === "min_laminas" ? [a, b] : [b, a];
  return (
    (min.check.gate ?? min.id) === "min_laminas" &&
    (max.check.gate ?? max.id) === "max_laminas" &&
    Number(min.check.params?.min) > Number(max.check.params?.max)
  );
}
export function quarterlyReview(rows: ReviewLayer[]) {
  type Entry = { name: string | null; rule: Rule };
  type Branch = { locks: Set<string>; active: Map<string, Entry> };
  const paths = new Map<string, Branch>();
  const inactive: Entry[] = [],
    conflicts: { parent: Entry; child: Entry }[] = [];
  for (const row of rows) {
    const parent =
      (row.scope === "study" && paths.get("brand:" + row.brand_id)) ||
      ((row.scope === "brand" || row.scope === "study") && paths.get("organization:" + row.organization_id)) ||
      paths.get("noisia");
    const locks = new Set(parent?.locks),
      active = new Map(parent?.active);
    for (const raw of row.rules) {
      const rule = checkedRule.parse(raw);
      if (rule.status !== "aprobada" || locks.has("rules") || locks.has("rules." + rule.id)) continue;
      const child = { name: row.name, rule };
      if (row.inactive.includes(rule.id) && rule.check.kind !== "prompt") inactive.push(child);
      for (const entry of parent?.active.values() ?? []) {
        if (contradictions(entry.rule, rule)) conflicts.push({ parent: entry, child });
      }
      active.set(rule.id, child);
    }
    row.locks.forEach((k) => locks.add(k));
    if (row.scope !== "study")
      paths.set(row.scope === "noisia" ? "noisia" : row.scope + ":" + (row.brand_id ?? row.organization_id), {
        locks,
        active,
      });
  }
  return { inactive, conflicts };
}
