import { isDeepStrictEqual } from "node:util";
import tokens from "../../../../../packages/ui-tokens/tokens.json";
import { validateChart, type ChartSpec } from "../study-spec/chart";
import { validateResolvedChart } from "../study-page/gates-chart";
import { columnSchema, type Dataset } from "../study-spec/dataset";
import type { Gate, Finding, gatesByGroup } from "../study-spec/gates";
import { storiesSchema, type Scene, type StudyDocument } from "../study-spec/layers";
import { markers, parsePointer, printPointer, strayDigits, toPointer, type RefValue } from "../study-spec/ref";
import { resolvedStoriesSchema, type ResolvedChart, type ResolvedPage, type ResolvedScene, type ResolvedTable, type ResolvedValue } from "../study-spec/resolved";

type Id = typeof gatesByGroup.historias[number];
type Bindings = ReturnType<typeof bindings>;

function bindings(document: StudyDocument, resolved: ResolvedPage, id: string) {
  const tables = new Map<string, ResolvedTable[]>();
  const points = new Map<string, { value: ResolvedValue; footnote: string }[]>();
  const charts = new Map<string, ChartSpec>();
  // A figure written into a slide's text with a reference marker is on the page too:
  // the page and the story resolve the same pointer from the same refs.
  const written = new Set<string>();
  const scan = (text: unknown) => {
    if (typeof text !== "string") return;
    try {
      for (const m of markers(text)) written.add(samePointer(m.pointer));
    } catch {
      // A malformed marker is reported by the page gates, not here.
    }
  };
  let footnote = "";
  const quotes = resolved.slides.filter(s => s.id === id).flatMap(s => s.blocks.flatMap(b => Object.values(b.quotes).flat()));
  const add = (ref: string, table?: ResolvedTable) => {
    if (table) tables.set(ref, [...(tables.get(ref) ?? []), table]);
  };
  for (const slide of document.page.slides) {
    if (slide.id !== id) continue;
    const page = resolved.slides.find(s => s.id === slide.id);
    if (!page) continue;
    footnote = page.footnote;
    scan(slide.title);
    scan(slide.footnote?.extra);
    for (const block of slide.blocks) {
      const b = page.blocks.find(item => item.id === block.id);
      if (!b || b.component !== block.component) continue;
      if ("text" in block && block.text) for (const text of Object.values(block.text)) scan(text);
      if ("chart" in block && b.chart) {
        charts.set(slide.id + "/" + block.id, block.chart);
        if ("ref" in block.chart.data) add(block.chart.data.ref, b.chart.table);
      } else if ("data" in block) {
        for (const [key, ptr] of Object.entries(block.data)) {
          if (typeof ptr !== "string") continue;
          if (ptr.includes(".") && b.values[key]) points.set(ptr, [...(points.get(ptr) ?? []), { value: b.values[key]!, footnote: page.footnote }]);
          else add(ptr, b.tables[key]);
        }
      }
    }
  }
  return { tables, points, charts, quotes, written, footnote };
}
function samePointer(pointer: string) {
  try {
    return printPointer(parsePointer(pointer));
  } catch {
    return pointer;
  }
}

function values<T extends Scene | ResolvedScene>(scene: T) {
  if (scene.type === "split") return [scene.left.value, scene.right.value];
  if (scene.type === "answers") return scene.items.map(i => i.value);
  return "value" in scene && scene.value ? [scene.value] : [];
}
function same(a: ResolvedValue, b: ResolvedValue) { return a.value === b.value && a.text === b.text; }
function present({ tables, points, written, footnote }: Bindings, item: RefValue, value: ResolvedValue, note?: string) {
  const pointer = toPointer(item);
  if (points.get(pointer)?.some(v => same(v.value, value) && (!note || v.footnote.includes(note)))) return true;
  if (written.has(samePointer(pointer))) return !note || footnote.includes(note);
  const { ref, selector, column } = parsePointer(pointer);
  return tables.get(ref)?.some(table => {
    if (note && table.base !== note) return false;
    const rows = table.rows.filter(row => Object.entries(selector).every(([key, expected]) => {
      const cell = row[key];
      return cell && "k" in cell && cell.k === expected;
    }));
    const cell = rows[0]?.[column];
    return rows.length === 1 && cell && "value" in cell && same(value, cell);
  });
}

// The public projection is sufficient for display checks only. Composition
// needs the original column formats to enforce percentage and small-base rules.
function mobile(spec: ChartSpec, chart: ResolvedChart, document: StudyDocument, datasets?: Record<string, Dataset>) {
  if (!("ref" in spec.data) || validateResolvedChart(chart, "story") !== "ok") return false;
  const source = datasets?.[spec.data.ref];
  if (!source || !chart.table.columns.every(c => {
    const column = source.columns.find(item => item.name === c.name);
    return column && column.type === c.type && column.role === c.role && column.unit === c.unit && columnSchema.safeParse(column).success;
  })) return false;
  return validateChart(spec, source, { surface: "story", literals: document.plan.literals }) === "ok";
}

function copyFields(s: Scene | ResolvedScene) {
  switch (s.type) {
    case "split": return [s.left.label, s.right.label, s.caption, s.left.suffix, s.right.suffix];
    case "answers": return s.items.flatMap(i => [i.label, i.suffix]);
    case "hook": case "bet": case "takeaway": return [s.text];
    case "stat": return [s.label, s.context, s.suffix];
    case "cover": return [s.title, s.subtitle];
    case "closing": return [s.answer, s.signature, s.contact];
    case "empty": return s.bubbles;
    case "tension": return [s.want, s.but];
    case "chart": return [s.focus];
    case "post": case "quote": return [s.meta];
    case "base": return s.networks;
  }
}
function prose(s: Scene | ResolvedScene) {
  return [...copyFields(s), "note" in s ? s.note : undefined];
}

function extraNumber(text: string, literals: string[]) {
  try { return text.includes("{{ref:") || strayDigits(text, literals).length > 0; }
  catch { return true; }
}

const callToAction = /\b(?:swipe|tap here|click here|learn more|view (?:the )?(?:full )?study|desliza|toca aqu[ií]|haz clic|ver (?:el |en el )?estudio|ver m[aá]s|volver al inicio)\b|https?:\/\//iu;

type Input = Parameters<Gate>[0] & { datasets?: Record<string, Dataset> };
export const storyGates = ({ document, resolved, stories, datasets }: Input): Finding[] => {
  if (!stories && !document.stories) return [];
  const findings: Finding[] = [];
  function fail(id: Id, arreglo: string, slide = "", block?: string, detail = id as string) {
    findings.push({ id, grupo: "historias", severidad: "bloquea", lamina: slide, bloque: block, detalle: detail, arreglo });
  }
  const raw = storiesSchema.safeParse(document.stories);
  const result = resolvedStoriesSchema.safeParse(stories);
  if (!result.success || !raw.success || !resolved) {
    const issues = [...(result.error?.issues ?? []), ...(raw.error?.issues ?? [])];
    for (const issue of issues) {
      const [, i, , j] = issue.path;
      const scene = stories?.stories?.[Number(i)]?.scenes?.[Number(j)];
      if (issue.path.includes("note")) fail("nota_con_base", "Add the source base.", scene?.from_slide);
      fail("limites_escena", "Check the scene contract.", scene?.from_slide, undefined, issue.path.join("."));
    }
    if (!resolved) fail("from_slide_existe", "Resolve the study page first.");
    return findings;
  }
  const items = result.data.stories;
  const bySlide = new Map<string, Bindings>();
  const scenes = items.flatMap(item => item.scenes);
  const ms = scenes.reduce((n, s) => n + parseInt(tokens.scene[s.type]), 0);
  if (items.length < 6 || items.length > 8 || items.some(s => s.scenes.length < 3 || s.scenes.length > 5)
    || ms < 90000 || ms > 150000) fail("conteo", "Use 6–8 stories of 3–5 scenes totaling 90–150 seconds.", "", undefined, String(ms) + " ms");
  if (items.length !== raw.data.stories.length || new Set(items.map(item => item.id)).size !== items.length)
    fail("limites_escena", "Resolve every story once.");
  if (scenes.filter(s => s.type === "base").length !== 1 || items[0]?.scenes[2]?.type !== "base")
    fail("base_una_vez", "Show the complete base once, after the opening hook.");
  for (const [i, item] of items.entries()) {
    const expected = i === 0 ? "apertura" : i === items.length - 1 ? "cierre" : i === items.length - 2 ? "climax" : "capitulo";
    const types = item.scenes.map(s => s.type);
    const slide = item.scenes[0]!.from_slide;
    if (item.kind !== expected ||
      (expected === "apertura" && !/^cover,hook,base(,answers)?$/.test(types.join(","))) ||
      (expected === "climax" && !types.includes("empty")) ||
      (expected === "cierre" && types.slice(-2).join(",") !== "bet,closing") ||
      types.some(type => ((type === "cover" || type === "answers") && i !== 0) ||
        (type === "empty" && expected !== "climax") || (["bet","closing"].includes(type) && expected !== "cierre")))
      fail("orden", "Follow opening, chapters, gap and closing.", slide);
    if (expected === "capitulo" && (!types.some(t => t === "hook" || t === "tension")
      || !types.some(t => t === "stat" || t === "split" || t === "chart")
      || !types.some(t => t === "post" || t === "quote") || !types.includes("takeaway")))
      fail("capitulo_completo", "Include insight, proof, voice and takeaway.", slide);
    const source = raw.data.stories[i];
    if (source?.id !== item.id || source.kind !== item.kind || source.scenes.length !== item.scenes.length)
      fail("limites_escena", "Match the composed story.", slide);
    for (const [j, s] of item.scenes.entries()) {
      const issue = (id: Id, fix: string) => fail(id, fix, s.from_slide, item.id + "/" + (j + 1));
      const original = source?.scenes[j];
      const sources = bySlide.get(s.from_slide) ?? bindings(document, resolved, s.from_slide);
      bySlide.set(s.from_slide, sources);
      if (!resolved.slides.some(p => p.id === s.from_slide) || !document.page.slides.some(p => p.id === s.from_slide))
        issue("from_slide_existe", "Choose a slide on the study page.");
      if (!original || original.type !== s.type || original.from_slide !== s.from_slide) {
        issue("limites_escena", "Match the source scene and slide.");
        continue;
      }
      if ([...prose(s), ...prose(original)].some(text => text && callToAction.test(text))) issue("sin_cta_en_lienzo", "Move navigation outside the canvas.");
      const refs = values(original) as RefValue[];
      const shown = values(s) as ResolvedValue[];
      // A split is one comparison, answers are one list. Never add another metric in prose.
      // Dates in an exact published base or quote are evidence, not added claims.
      const page = resolved.slides.find(p => p.id === s.from_slide);
      const published = new Set([page?.footnote, ...[...sources.tables.values()].flat().map(t => t.base)]);
      const unbound = (item: Scene | ResolvedScene) => {
        const note = "note" in item && item.note && !published.has(item.note) ? item.note : undefined;
        const copy = copyFields(item);
        if ((item.type === "post" || item.type === "quote") && sources.quotes.some(q => q.date === item.meta)) return [];
        return [...copy, note];
      };
      if ([...unbound(original), ...unbound(s)].some(text => text && extraNumber(text, document.plan.literals)) ||
        (s.type !== "split" && s.type !== "answers" && shown.length > 1))
        issue("una_cifra_por_pantalla", s.type === "base"
          ? "Keep numbers in the value slot. The base note must match the source slide's base: write the total with its {{ref:…}} marker on that slide so the slide carries the base."
          : "Keep numbers in the designated value slots.");
      if (refs.length !== shown.length || refs.some((v, k) => !present(sources, v, shown[k]!)))
        issue("cifra_en_pagina", s.type === "base"
          ? "The base scene shows the collected-conversation total. Write that total with its {{ref:…}} marker in the text of the source slide (pagina.guardar), or choose a slide that already shows it."
          : "Show the same pointer on the source slide: in a data slot, a chart, or written in its text with the {{ref:…}} marker. Then use that pointer here.");
      else if ("note" in s && s.note && refs.some((v, k) => !present(sources, v, shown[k]!, s.note)))
        issue("nota_con_base", "Use the base of the page value.");
      if (s.type === "quote" || s.type === "post") {
        const meta = "meta" in original ? original.meta : undefined;
        if (!sources.quotes.some(q => q.text.trim() === s.text.trim() && q.network === s.platform &&
          (!meta || meta === q.date) && (!s.meta || s.meta === q.date) &&
          (!s.translation || q.translation === s.translation) && (s.type !== "post" || !s.url || s.url === q.url)))
          issue("cita_en_pagina", "Use a published quotation and source from the page.");
      }
      if (s.type === "chart" && original.type === "chart") {
        const spec = "block" in original.spec ? sources.charts.get(original.spec.block) : original.spec;
        const ref = spec && "ref" in spec.data ? spec.data.ref : undefined;
        if (!ref || !sources.tables.get(ref)?.some(table =>
          isDeepStrictEqual(table.rows, s.spec.table.rows) && isDeepStrictEqual(table.columns, s.spec.table.columns) && table.base === s.spec.table.base))
          issue("cifra_en_pagina", "Use a chart backed by a page reference.");
        if (!spec || spec.type !== s.spec.type || !isDeepStrictEqual(spec.encoding, s.spec.encoding) || !mobile(spec, s.spec, document, datasets))
          issue("limites_moviles", "Supply the source dataset and check the story chart against mobile limits.");
        if (s.note !== s.spec.table.base) issue("nota_con_base", "Use the chart base.");
      }
    }
  }
  return findings;
};
