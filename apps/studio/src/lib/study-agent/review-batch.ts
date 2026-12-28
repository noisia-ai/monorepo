import { z } from "zod";
import { canonical } from "@noisia/db/study-book/data-refs";
import type { Revision } from "@noisia/db/study-book/composition-revisions";
import type { Result } from "../agent-tools/managed-turn";
import { charts } from "../study-spec/chart";
import { components, componentIdSchema } from "../study-spec/components";
import { patchSchema, type Patch } from "../study-spec/tools";
import { studyDocumentSchema, type StudyDocument } from "../study-spec/layers";
import { approvalMode } from "../study-spec/theme";
import type { Finding } from "../study-spec/gates";
import type { Draft, Runtime } from "./compose";
import { inspect } from "./gates";
import { gateNotes } from "./notices";

// Parse the envelope separately. One invalid block must not discard its siblings.
const batch = z
  .object({ base_revision: z.number().int().nonnegative().safe(), cambios: z.array(z.unknown()).min(1) })
  .strict();
const target = z.object({ lamina: z.string().regex(/^s\d{2,3}$/) });
type Missing = { lamina: string; detalle: string };
type Group = { ids: Set<string>; links: Set<string>; items: unknown[] };

function groups(doc: StudyDocument, items: unknown[]) {
  const groups: Group[] = [];
  for (const item of items) {
    const parsed = target.safeParse(item);
    const id = parsed.success ? parsed.data.lamina : "?";
    const slide = doc.page.slides.find((s) => s.id === id);
    // Include old and proposed quotes so swaps and removals are atomic too.
    const links = new Set([id, ...(JSON.stringify([slide, item]).match(/c_[0-9a-f]{12}/g) ?? [])]);
    for (const story of doc.stories?.stories ?? [])
      if (story.scenes.some((s) => s.from_slide === id)) links.add("story/" + story.id);
    const group: Group = { ids: new Set([id]), links, items: [] };
    for (const other of groups.slice()) {
      if (![...other.links].some((key) => links.has(key))) continue;
      for (const link of other.links) links.add(link);
      for (const key of other.ids) group.ids.add(key);
      group.items.push(...other.items);
      groups.splice(groups.indexOf(other), 1);
    }
    group.items.push(item);
    groups.push(group);
  }
  return groups;
}
export function limitDetail(value: unknown, es: boolean): string | undefined {
  if (!value || typeof value !== "object") return;
  const v = value as Record<string, unknown>;
  const component = componentIdSchema.safeParse(v.component);
  const fields: Record<string, number> = component.success
    ? components[component.data].text
    : { title: 110, extra: 140 };
  const text = component.success ? v.text : v;
  if (text && typeof text === "object")
    for (const [field, str] of Object.entries(text)) {
      const max = fields[field.replace(/_\d+$/, "")];
      if (typeof str !== "string" || !max) continue;
      const n = Array.from(str.replace(/\{\{ref:[^{}]+\}\}/g, "x")).length;
      if (n > max)
        return (
          field +
          ": " +
          n +
          (es
            ? " de " + max + " caracteres. Acorta el texto."
            : " of " + max + " characters. Shorten the text.")
        );
    }
  for (const child of Object.values(v)) {
    const detail = limitDetail(child, es);
    if (detail) return detail;
  }
}
export function feedback(
  f: Finding,
  es: boolean,
  doc?: StudyDocument,
  sources?: Awaited<ReturnType<Runtime["sources"]>>,
) {
  const block = doc?.page.slides.find((s) => s.id === f.lamina)?.blocks.find((b) => b.id === f.bloque);
  const chart = block && "chart" in block ? block.chart : undefined;
  const ref = chart && "ref" in chart.data ? sources?.refs[chart.data.ref] : undefined;
  const data = ref && typeof ref !== "string" && "rows" in ref ? ref : undefined;
  const field = chart?.encoding.value ?? chart?.encoding.y ?? "mentions";
  const rows = data?.rows.length;
  const max = chart && charts[chart.type].page.rows;
  if (f.id === "limites_tipo" && max && rows !== undefined && rows > max)
    return (
      chart!.type +
      ". " +
      (es
        ? "Filas: " + rows + " de " + max + ". Reduce el corte o cambia a bar."
        : "Rows: " + rows + " of " + max + ". Narrow the data or use bar.")
    );

  if (f.detalle === "base_chica" || f.id === "base_chica")
    return (
      field +
      ". " +
      (es
        ? "Falta una base de 30 menciones para la proporción. Usa conversation_total con un puntero a mentions."
        : "The ratio needs a base of 30 mentions. Use conversation_total with a mentions pointer.")
    );
  if (f.detalle === "empty")
    return (
      field +
      ". " +
      (es
        ? "No quedan filas visibles para la medida. Usa conversation_total con una referencia de corpus.total sin filtros."
        : "No visible rows for the measure. Use conversation_total with an unfiltered corpus.total reference.")
    );
  if (f.id === "limites_tipo")
    return es
      ? "La gráfica supera su límite. Usa bar para comparar categorías o reduce el corte."
      : "Chart limit exceeded. Use bar to compare categories or narrow the selection.";
  return gateNotes([f], [], es ? "es-MX" : "en-US")[0] ?? f.arreglo;
}

// Compare as a multiset. A new second violation on the same slide still counts.
function added(before: Finding[], after: Finding[]) {
  const prior = before.map(canonical);
  return after.filter((f) => {
    const i = prior.indexOf(canonical(f));
    if (i < 0) return true;
    prior.splice(i, 1);
    return false;
  });
}
export function reviewResult(row: Revision): Result {
  const faltan = (row.pending ?? []).flatMap((note) => {
    const match = /^\[(s\d{2,3}|\?)\] (.*)$/u.exec(note);
    return match ? [{ lamina: match[1], detalle: match[2] }] : [];
  });
  return { data: { revision: row.revision, estado: faltan.length ? "parcial" : "guardada", faltan } };
}

export async function reviewBatch(
  env: Runtime,
  raw: unknown,
  key: string,
  apply: (d: Draft, p: Patch[]) => void,
): Promise<Result> {
  const call = batch.parse(raw),
    current = await env.store.read();
  if (!current || current.revision !== call.base_revision) throw Error("revision_cambio");
  let doc = studyDocumentSchema.parse(current.document);
  const es = doc.edition.language === "es-MX";
  let sources = await env.sources(doc);
  if (doc.plan.status !== "aprobado" && !sources.approvals?.plan) throw Error("plan_sin_aprobar");
  if (approvalMode(sources.rules, "tres_frases") !== "automatico" && !sources.approvals?.tres_frases)
    throw Error("hallazgos_pendientes");
  const check = (d: StudyDocument, s: typeof sources) =>
    inspect(d, s, true).findings.filter((f) => f.severidad === "bloquea");
  let blockers = check(doc, sources);
  const missing: Missing[] = [];
  let changed = false;
  for (const group of groups(doc, call.cambios)) {
    const reject = (id: string, detail: string) => {
      for (const lamina of group.ids)
        missing.push({
          lamina,
          detalle:
            lamina === id
              ? detail
              : es
                ? "Cambio dependiente de " + id + ". Corrígelos juntos."
                : "Depends on " + id + ". Fix both together.",
        });
    };
    const outside = [...group.ids].find((id) => !env.reviewSlides?.includes(id));
    if (outside) {
      reject(outside, es ? "Lámina sin hallazgo. Omítela." : "No finding for this slide. Omit it.");
      continue;
    }
    const protectedId = [...group.ids].find((id) => current.authorship?.["slide:" + id] === "persona");
    if (protectedId) {
      reject(protectedId, es ? "Conserva la edición de la persona." : "Keep the human edit.");
      continue;
    }
    const edits: Patch[] = [];
    for (const item of group.items) {
      const parsed = patchSchema.safeParse(item);
      if (!parsed.success || (!parsed.data.bloque && parsed.data.op !== "reemplazar")) {
        reject(
          target.safeParse(item).data?.lamina ?? "?",
          limitDetail(item, es) ??
            (es
              ? "Reemplaza la lámina existente y conserva su id."
              : "Replace the existing slide and keep its id."),
        );
        break;
      }
      edits.push(parsed.data);
    }
    if (edits.length !== group.items.length) continue;
    const candidate = structuredClone(doc);
    const id = edits[0]!.lamina;
    try {
      apply(candidate, edits);
      if (canonical(candidate.page) === canonical(doc.page)) continue;
      if (canonical(candidate.stale) !== canonical(doc.stale)) {
        reject(
          id,
          es
            ? "La historia depende de esta lámina. Revisa ambas juntas."
            : "A story depends on this slide. Review both together.",
        );
        continue;
      }
      if (
        edits.some(
          (p) =>
            candidate.page.slides.find((s) => s.id === p.lamina)?.chapter !==
            doc.page.slides.find((s) => s.id === p.lamina)?.chapter,
        )
      ) {
        reject(id, es ? "Mantén la lámina en su capítulo." : "Keep the slide in its chapter.");
        continue;
      }
      studyDocumentSchema.parse(candidate);
    } catch {
      reject(
        id,
        es ? "Revisa el bloque, el área y el id de la lámina." : "Check the block, area and slide id.",
      );
      continue;
    }
    // Reuse the same snapshot for text and layout corrections. Load new
    // bindings through the authorized reader, never from the tool arguments.
    const refs = JSON.stringify(edits).match(/[acq]_[0-9a-f]{12}/g) ?? [];
    let next = sources;
    if (refs.some((k) => !Object.hasOwn(sources.refs, k))) {
      try {
        next = await env.sources(candidate);
      } catch (e) {
        // A missing or out-of-scope ref has the same public error as a revoked
        // grant. Reauthorize the unchanged draft before isolating the group.
        if (e instanceof Error && e.message === "acceso_denegado") await env.sources(doc);
        else if (
          !(e instanceof Error) ||
          !["referencia_ausente", "referencia_cambiada", "asset_missing"].includes(e.message)
        )
          throw e;
        reject(id, es ? "Vuelve a consultar la referencia." : "Fetch the reference again.");
        continue;
      }
    }
    const remaining = check(candidate, next);
    const issue = added(blockers, remaining)[0];
    if (issue) {
      reject(group.ids.has(issue.lamina) ? issue.lamina : id, feedback(issue, es, candidate, next));
      continue;
    }
    changed = true;
    doc = candidate;
    sources = next;
    blockers = remaining;
  }
  if (!changed)
    return {
      error: !!missing.length,
      data: {
        estado: missing.length ? "rechazada" : "sin_cambios",
        revision: current.revision,
        faltan: missing,
      },
    };
  const pending = [
    ...missing.map((m) => "[" + m.lamina + "] " + m.detalle.slice(0, 190)),
    ...gateNotes(blockers, doc.page.slides, doc.edition.language),
  ];
  const row = await env.store.save({
    key,
    base: current.revision,
    reason: "pagina.guardar",
    origin: "turno",
    input: { name: "pagina.guardar", input: raw },
    document: doc,
    pending,
    degraded: pending.length > 0,
    authorship: current.authorship,
    suggestions: current.suggestions,
  });
  return reviewResult(row);
}
