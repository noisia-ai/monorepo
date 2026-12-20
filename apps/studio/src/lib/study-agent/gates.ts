import { datasetFor, numberGates, texts, type References } from "../study-data/gates-numbers";
import { privacyGates } from "../study-data/gates-privacy";
import { resolveDocument } from "../study-data/resolve";
import { chartGates } from "../study-page/gates-chart";
import { checkBlock } from "../study-page/blocks";
import { storyGates } from "../study-stories/gates";
import { ruleGates } from "../study-style";
import type { ResolvedPage } from "../study-spec/resolved";
import type { Finding, Gate } from "../study-spec/gates";
import type { StudyDocument } from "../study-spec/layers";
import type { Rule, ResolvedTheme, ApprovalStep } from "../study-spec/theme";
import type { Dataset } from "../study-spec/dataset";

export type Sources = {
  refs: References;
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
  const check = (value: string, id: string, method = false) => {
    if (value.includes("—")) findings.push(problem("em_dash", id, "Divide la frase sin raya larga."));
    if (/^\p{Lu}[\p{Lu} ]{2,}\n/u.test(value))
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
  texts({ document, role: "team" }, check);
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
    for (const block of resolved?.blocks ?? []) {
      try {
        checkBlock(block);
      } catch {
        findings.push({ ...problem("limite_campo", at, "Ajusta el contenido al contrato."), bloque: block.id });
      }
    }
  }
  return findings;
}
export function inspect(document: StudyDocument, s: Sources, full = false) {
  const findings: Finding[] = [];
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
            problem("ref_resuelve", slide.id, "Consulta los datos y vincula su referencia.", "cifras"),
          );
        }
      }
  if (!document.page.slides.length)
    return {
      findings: [...findings, ...textGates(document), ...numberGates(s.refs)(input), ...privacyGates(input)],
    };
  try {
    const {
      page,
      stories,
      findings: base,
    } = resolveDocument(document, s.refs, { role: "team", locale: document.edition.language, theme: s.theme });
    findings.push(...base, ...textGates(document, page));
    const gateInput = { ...input, resolved: page, stories, datasets, rules: s.rules, approvals: s.approvals };
    if (full || stories) findings.push(...storyGates(gateInput));
    if (full) {
      for (const gate of ruleGates as Gate[]) findings.push(...gate(gateInput));
      for (const stale of document.stale ?? [])
        findings.push(
          problem("from_slide_existe", stale.slide, "Actualiza las escenas después de la edición.", "historias"),
        );
    }
    return { page, stories, findings };
  } catch (error) {
    const small = error instanceof Error && error.message === "celda_menor_5";
    findings.push(
      ...numberGates(s.refs)(input),
      ...privacyGates(input),
      ...textGates(document),
      small
        ? problem("celda_menor_5", "pagina", "Agrupa las celdas pequeñas.", "privacidad")
        : problem("ref_resuelve", "pagina", "Comprueba cada referencia y su origen.", "cifras"),
    );
    return { findings };
  }
}
