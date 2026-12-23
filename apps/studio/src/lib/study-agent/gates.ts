import { pageDesign } from "./design";
import { datasetFor, numberGates, texts, type References } from "../study-data/gates-numbers";
import { privacyGates } from "../study-data/gates-privacy";
import { ResolutionIssues, resolveDocument } from "../study-data/resolve";
import { chartGates } from "../study-page/gates-chart";
import { storyGates } from "../study-stories/gates";
import { ruleGates } from "../study-style";
import type { ResolvedPage } from "../study-spec/resolved";
import type { Finding, Gate } from "../study-spec/gates";
import type { StudyDocument } from "../study-spec/layers";
import type { Rule, ResolvedTheme, ApprovalStep } from "../study-spec/theme";
import type { Dataset } from "../study-spec/dataset";

export type Sources = {
  refs: References;
  competitors?: string[];
  questions?:string[];
  sample?: boolean;
  photosUnavailable?: boolean;
  photos?: Record<string, {asset?:string; failed?:boolean}>;
  theme: ResolvedTheme;
  rules: Rule[];
  approvals?: Partial<Record<ApprovalStep, boolean>>;
};
export const blocked = (list: Finding[]) => list.some((f) => f.severidad === "bloquea");
export function problem(
  id: Finding["id"],
  lamina: string,
  detalle: string,
  grupo: Finding["grupo"] = "texto",
): Finding {
  return { id, grupo, lamina, detalle, arreglo: detalle, severidad: "bloquea" };
}
export function textGates(document: StudyDocument, page?: ResolvedPage) {
  const seen = new Set<string>(),
    findings: Finding[] = [];
  const normalized = (s: string) => s.trim().replace(/\s+/gu, " ").toLowerCase();
  const subjects = document.plan.logos.map((l) => normalized(l.brand));
  const check = (value: string, id: string, method = false, freeBlock?: string) => {
    if (value.includes("—"))
      findings.push({ ...problem("em_dash", id, "Divide la frase sin raya larga."), ...(freeBlock ? { bloque: freeBlock } : {}) });
    if (/^\p{Lu}[\p{Lu} ]{2,}\n/u.test(value) && !document.page.slides.some(s=>s.id===id &&
      s.blocks.some(b=>b.component==="cover" || b.component==="chapter_divider")))
      findings.push(problem("eyebrow", id, "Retira el rótulo sobre el cuerpo."));
    if (
      !method &&
      /\b(?:clasificador|classifier|pipeline|prompt|embeddings?|corrida|tool call|procesamiento|processing)\b/iu.test(
        value,
      )
    )
      findings.push(problem("vocabulario_proceso", id, "Explica el hallazgo en lenguaje del público."));
    if (
      /\b(?:jugadas?|sinergia|robusto|holístico|potenciar|synergy|delve|pivotal|leverage|additionally|unlock)\b/iu.test(
        value,
      )
    )
      findings.push(problem("palabra_vetada", id, "Sustituye la muletilla por una observación concreta."));
  };
  texts({ document, role: "team" }, (text, id, method, block, story) => {
    const start = findings.length;
    check(text, id, method, block);
    // Keep the slide location while distinguishing scene text from the
    // underlying slide when checking a story edit in one pass.
    if (story) for (let i = start; i < findings.length; i++) findings[i]!.bloque = "historias";
  });
  for (const slide of document.page.slides) {
    const at = slide.id;
    const resolved = page?.slides.find((s) => s.id === at);
    const title = normalized(resolved?.title ?? slide.title);
    if (/\S\s*:\s*\S/u.test(title.replace(/\{\{ref:[^}]+\}\}/g, "x")))
      findings.push(problem("dos_puntos_titulo", at, "Escribe el título en una sola cláusula."));
    if (subjects.some((name) => [" - ", " | ", " · ", ": "].some((sep) => title.startsWith(name + sep))))
      findings.push(problem("sujeto_pegado", at, "Integra el sujeto en la frase."));
    if (
      !["hallazgo", "datos"].includes(slide.title_kind) ||
      slide.blocks.some(
        (b) => "chart" in b && b.chart.title.text === slide.title && b.chart.title.kind !== slide.title_kind,
      )
    )
      findings.push(problem("tipo_titulo", at, "Alinea el tipo de título con el de la gráfica."));
    if (Array.from(title).length > 110 || Array.from(slide.footnote?.extra ?? "").length > 140)
      findings.push(problem("limite_campo", at, "Acorta el título o el pie."));
    const phrases = [
      title,
      ...slide.blocks.flatMap((b) =>
        "text" in b
          ? Object.values(b.text ?? {})
              .map(normalized)
              .filter((t) => t.length > 25)
          : [],
      ),
    ];
    for (const phrase of phrases) {
      if (seen.has(phrase)) findings.push(problem("frase_repetida", at, "Evita repetir una frase en la página."));
      seen.add(phrase);
    }
  }
  return findings;
}
export function inspect(document: StudyDocument, s: Sources, full = false) {
  let findings: Finding[] = [];
  const input = { document, role: "team" as const };
  const datasets: Record<string, Dataset> = {};
  for (const [key, row] of Object.entries(s.refs))
    if (typeof row !== "string" && "rows" in row) datasets[key] = row;
  for (const slide of document.page.slides)
    for (const block of slide.blocks)
      if ("chart" in block) {
        try {
          if (!("ref" in block.chart.data)) throw Error();
          findings.push(
            ...chartGates(block.chart, datasetFor(block.chart.data.ref, s.refs), {
              surface: "page",
              lamina: slide.id,
              bloque: block.id,
              literals: document.plan.literals,
              theme: s.theme,
            }),
          );
        } catch {
          findings.push(
            { ...problem("ref_resuelve", slide.id, "Consulta los datos y vincula su referencia.", "cifras"), bloque: block.id },
          );
        }
      }
  let resolved: ReturnType<typeof resolveDocument> | undefined;
  let issues: Finding[] | undefined;
  if (document.page.slides.length) {
    try {
      resolved = resolveDocument(document, s.refs, { role: "team", locale: document.edition.language, theme: s.theme, photos: s.photos });
    } catch (error) {
      if (error instanceof ResolutionIssues) issues = error.findings;
      else findings.push(
        error instanceof Error && error.message === "celda_menor_5"
          ? problem("celda_menor_5", "pagina", "Agrupa las celdas pequeñas.", "privacidad")
          : problem("ref_resuelve", "pagina", "Comprueba cada referencia y su origen.", "cifras"),
      );
    }
  }
  const { page, stories } = resolved ?? {};
  const prose = textGates(document, page);
  if (issues) {
    // Resolution already checked page and story references, including optional images.
    // Claims and raw text still need their independent checks without a resolved page.
    const claims = new Set(document.findings.claims.map((claim) => claim.id));
    const numbers = numberGates(s.refs)(input).filter((f) => f.id !== "ref_resuelve" || claims.has(f.lamina));
    const unique = (f: Finding) =>
      !issues.some((i) => i.id === f.id && i.lamina === f.lamina && i.bloque === f.bloque);
    findings = [...findings.filter(unique), ...issues, ...numbers, ...privacyGates(input), ...prose.filter(unique)];
  } else {
    findings.push(...(resolved?.findings ?? [...numberGates(s.refs)(input), ...privacyGates(input)]), ...prose);
  }
  const gateInput = { ...input, resolved: page, stories, datasets, rules: s.rules, approvals: s.approvals };
  if (page && (full || stories)) findings.push(...storyGates(gateInput));
  if (full) {
    findings.push(...pageDesign(document,s,page));
    for (const gate of ruleGates as Gate[]) findings.push(...gate(gateInput));
    for (const stale of document.stale ?? [])
      findings.push(
        problem("from_slide_existe", stale.slide, "Actualiza las escenas después de la edición.", "historias"),
      );
  }
  return { page, stories, findings };
}
