// Hand-authored golden data. No database, renderer, formatter or document resolver.
import type { Base } from "./base";
import type { ChartSpec } from "./chart";
import type { Column, Dataset, Row } from "./dataset";
import type { Stories, StudyDocument } from "./layers";
import type { Block, Slide } from "./page";
import type { ResolvedBlock, ResolvedChart, ResolvedPage, ResolvedSlide, ResolvedStories, ResolvedTable } from "./resolved";
import { capaNoisiaBase, resolveLayers } from "./theme";
import type { Quote } from "./tools";

const brand = "Marca Sintética";
const period = { from: "2026-01-01", to: "2026-03-31" };
const base: Base = { label: "conversacion_recolectada", subject: brand, markets: ["MX"], period };
const note = "Conversación recolectada · Marca Sintética · México · 1 de enero – 31 de marzo de 2026";
const motiveNote = note.replace("Conversación recolectada", "Menciones del motivo");
const total = "q_000000000001", motives = "q_000000000002", months = "q_000000000003";
const cells = "q_000000000004", networks = "q_000000000005", gap = "q_000000000006";
const first = "c_000000000001", second = "c_000000000002";
const dimension = (name: string, month = false): Column =>
  ({ name, role: "dimension", type: month ? "month" : "string", format: month ? "mes" : "entero" });
const measure = (name: string, unit: Column["unit"] = "mentions"): Column =>
  ({ name, role: "measure", type: "integer", unit, format: name === "saldo" ? "signo" : "entero" });
const d = (k: string, l: string) => ({ k, l });
const v = (value: number, text = String(value)) => ({ value, text });
const motif = [d("m01", "Facilidad"), d("m02", "Precio"), d("m03", "Tiempo"), d("m04", "Atención"),
  d("m05", "Diseño"), d("m06", "Entrega"), d("m07", "Variedad")];
const month = [d("2026-01", "enero"), d("2026-02", "febrero"), d("2026-03", "marzo")];
const network = [d("foro", "Foro"), d("blog", "Blog"), d("red", "Red sintética")];
const names = [d("cliente", brand), d("a", "Competidor A"), d("b", "Competidor B")];
const fields = [dimension("motivo"), measure("mentions"), measure("up"), measure("down"), measure("saldo", "count")];
const data = (ref: string, columns: Column[], rows: Row[], label: Base["label"] = base.label): Dataset =>
  ({ ref, base: { ...base, label }, columns, rows, total_rows: rows.length });
const directed: Base["label"] = "menciones_del_motivo";
const one = { text: "En este ejemplo imaginario lo encontré al primer intento.", network: "Foro", date: "2026-01-08", url: "https://example.invalid/uno" };
const two = { text: "En mi pedido ficticio faltó saber cuándo llegaría.", network: "Blog", date: "2026-02-06", url: "https://example.invalid/dos" };
const reason = "Voz inventada para el ejemplo.";
export const syntheticRefs = {
  [total]: data(total, [measure("mentions")], [{ mentions: 1200 }]),
  [motives]: data(motives, fields, [
    { motivo: motif[0]!, mentions: 300, up: 240, down: 60, saldo: 180 },
    { motivo: motif[1]!, mentions: 240, up: 90, down: 150, saldo: -60 },
    { motivo: motif[2]!, mentions: 180, up: 120, down: 60, saldo: 60 },
    { motivo: motif[3]!, mentions: 150, up: 80, down: 70, saldo: 10 },
    { motivo: motif[4]!, mentions: 130, up: 80, down: 50, saldo: 30 },
    { motivo: motif[5]!, mentions: 110, up: 40, down: 70, saldo: -30 },
    { motivo: motif[6]!, mentions: 90, up: 50, down: 40, saldo: 10 },
  ], directed),
  [months]: data(months, [dimension("mes", true), measure("mentions")],
    month.map((mes, i) => ({ mes, mentions: [350, 400, 450][i]! }))),
  [cells]: data(cells, [dimension("marca"), dimension("motivo"), measure("mentions")],
    names.flatMap((marca, j) => motif.slice(0, 2).map((motivo, i) => ({ marca, motivo, mentions: [[300, 240], [180, 200], [90, 70]][j]![i]! }))), directed),
  [networks]: data(networks, [dimension("red"), measure("mentions")],
    network.map((red, i) => ({ red, mentions: [600, 400, 200][i]! }))),
  [gap]: data(gap, [measure("preguntas", "count")], [{ preguntas: 2 }], "contexto"),
  [first]: { ...one, id: first, motive: "m01", direction: "up", verified: true, why: reason },
  [second]: { ...two, id: second, motive: "m06", direction: "down", verified: true, why: reason },
} satisfies Record<string, Dataset | Quote>;

const table = (columns: ResolvedTable["columns"], rows: ResolvedTable["rows"], base: string): ResolvedTable => ({ columns, rows, base });
const label = (name: string, label: string, type: "month" | "string" = "string") => ({ name, label, role: "dimension" as const, type });
const number = (name: string, label: string, unit: "count" | "mentions" = "mentions") => ({ name, label, role: "measure" as const, type: "integer" as const, unit });
const mentions = number("mentions", "Menciones");
const motiveTable = table([label("motivo", "Motivo"), mentions, number("up", "Motiva"), number("down", "Desmotiva"), number("saldo", "Saldo", "count")],
  [[300,240,60,180],[240,90,150,-60],[180,120,60,60],[150,80,70,10],[130,80,50,30],[110,40,70,-30],[90,50,40,10]]
    .map(([n, up, down, balance], i) => ({ motivo: motif[i]!, mentions: v(n!), up: v(up!), down: v(down!), saldo: v(balance!, balance! > 0 ? "+" + balance : String(balance)) })), motiveNote);
const context = note.replace("Conversación recolectada", "Contexto");
const charts = {
  bar: { title: "La facilidad abre la conversación", encoding: { label: "motivo", value: "mentions" }, table: motiveTable },
  diverging: { title: "El precio y la entrega restan", encoding: { label: "motivo", value: "saldo" }, table: motiveTable },
  line: { title: "La conversación crece cada mes", encoding: { time: "mes", value: "mentions" },
    table: table([label("mes", "Mes", "month"), mentions], [350,400,450].map((n, i) => ({ mes: month[i]!, mentions: v(n) })), note) },
  heatmap: { title: "La facilidad distingue a la marca", encoding: { x: "marca", y: "motivo", value: "mentions" },
    table: table([label("marca", "Marca"), label("motivo", "Motivo"), mentions], [300,240,180,200,90,70].map((n, i) =>
      ({ marca: names[Math.floor(i / 2)]!, motivo: motif[i % 2]!, mentions: v(n) })), motiveNote) },
  pie: { title: "El foro concentra la conversación", encoding: { label: "red", value: "mentions" },
    table: table([label("red", "Red"), mentions], [600,400,200].map((n, i) => ({ red: network[i]!, mentions: v(n) })), note) },
  kpi: { title: "Quedan preguntas abiertas", encoding: { value: "preguntas" },
    table: table([number("preguntas", "Preguntas", "count")], [{ preguntas: v(2) }], context) },
};
type Kind = keyof typeof charts;
const plotted = (type: Kind): ResolvedChart => ({ type, ...charts[type] });
const origin = { id: "b1", area: "main" } as const;
const slides: Slide[] = [], expected: ResolvedSlide[] = [];
function slide(id: string, title: string, block: Block, result: Partial<ResolvedBlock>, footnote = "", chapter?: string) {
  const common = { id, title, layout: "full", title_kind: "hallazgo", ...(chapter && { chapter }) } as const;
  slides.push({ ...common, blocks: [block] });
  expected.push({ ...common, ...(id==="s01"?{editionLabel:"México · enero–marzo de 2026"}:{}), footnote, blocks: [{ ...origin, component: block.component, values: {}, tables: {}, quotes: {}, assets: {}, text: {}, ...result }] });
}
function plot(id: string, type: Kind, ref: string, chapter: string) {
  const { title, encoding, table } = charts[type];
  const chart: ChartSpec = { type, data: { ref }, encoding, title: { text: title, kind: "hallazgo" } };
  slide(id, title, { ...origin, component: "chart", chart }, { chart: plotted(type) }, table.base, chapter);
}
const totalPointer = total + ".mentions", leading = motives + ".mentions[motivo=m01]";
slide("s01", "Lo fácil abre la puerta", { ...origin, component: "cover", data: {}, text: { brand } }, { text: { brand } });
slide("s02", "Conversación recolectada", { ...origin, component: "conversation_total", data: { total: totalPointer } }, { values: { total: v(1200, "1,200") } }, note);
plot("s03", "bar", motives, "c1");
plot("s04", "diverging", motives, "c1");
slide("s05", "Encontrarlo sin buscar de más", { ...origin, component: "quote_bubble", data: { voice: [first] } }, { quotes: { voice: [one] } }, note, "c1");
plot("s06", "line", months, "c2");
plot("s07", "heatmap", cells, "c2");
slide("s08", "La espera sin noticias pesa", { ...origin, component: "quote_bubble", data: { voice: [second] } }, { quotes: { voice: [two] } }, note, "c2");
plot("s09", "pie", networks, "c3");
plot("s10", "kpi", gap, "c3");
const html = "<p>Elegir con facilidad → recibir con certeza</p>";
slide("s11", "El reto está después de elegir", { ...origin, component: "free", html, reason: "Enlazar dos momentos en una frase visual" }, { html });
const answer = "Conservar la elección sencilla y anunciar la fecha de entrega.";
slide("s12", "Hacer la espera previsible", { ...origin, component: "closing", data: {}, text: { answer } }, { text: { answer } });

const poster = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 16"><rect width="9" height="16"/></svg>';
const totalValue = { ref: total, field: "mentions" }, top = { ref: motives + "[motivo=m01]", field: "mentions" };
const friction = { ref: motives + "[motivo=m06]", field: "down" };
const studyStories = {
  stories: [
    { id: "a", kind: "apertura", title: "Elegir sin vueltas", scenes: [
      { type: "cover", title: brand, from_slide: "s01" },
      { type: "hook", text: "¿Qué pasa después de elegir?", from_slide: "s01" },
      { type: "base", value: totalValue, networks: ["Foro", "Blog", "Red sintética"], note, from_slide: "s02" },
      { type: "answers", items: [{ label: "Facilidad", value: top, suffix: "" }], note: motiveNote, from_slide: "s03" },
    ] as const },
    { id: "b", kind: "capitulo", chapter: "c1", title: "Elegir es fácil", scenes: [
      { type: "stat", label: "Menciones de facilidad", value: top, suffix: "", note: motiveNote, from_slide: "s03" },
      { type: "chart", variant: "story", spec: { block: "s03/b1" }, focus: "La facilidad destaca", note: motiveNote, from_slide: "s03" },
      { type: "quote", text: one.text, platform: one.network, from_slide: "s05" },
      { type: "takeaway", text: "Mostrar el camino corto.", from_slide: "s05" },
    ] as const },
    { id: "c", kind: "capitulo", chapter: "c2", title: "La espera pesa", scenes: [
      { type: "tension", want: "Elegir rápido", but: "Esperar sin fecha", from_slide: "s08" },
      { type: "chart", variant: "story", spec: { block: "s04/b1" }, focus: "La entrega resta", note: motiveNote, from_slide: "s04" },
      { type: "post", text: two.text, platform: two.network, from_slide: "s08" },
      { type: "takeaway", text: "Mostrar la fecha antes de pedir.", from_slide: "s08" },
    ] as const },
    { id: "d", kind: "capitulo", chapter: "c3", title: "La diferencia crece", scenes: [
      { type: "split", left: { label: "Enero", value: { ref: months + "[mes=2026-01]", field: "mentions" }, suffix: "" },
        right: { label: "Marzo", value: { ref: months + "[mes=2026-03]", field: "mentions" }, suffix: "" }, note, from_slide: "s06" },
      { type: "chart", variant: "story", spec: { block: "s06/b1" }, focus: "Marzo reúne más voces", note, from_slide: "s06" },
      { type: "chart", variant: "story", spec: { block: "s07/b1" }, focus: "La facilidad destaca frente a otras opciones", note: motiveNote, from_slide: "s07" },
      { type: "quote", text: one.text, platform: one.network, from_slide: "s05" },
      { type: "takeaway", text: "Proteger la ventaja al elegir.", from_slide: "s07" },
    ] as const },
    { id: "e", kind: "climax", title: "La entrega frena la compra", scenes: [
      { type: "chart", variant: "story", spec: { block: "s04/b1" }, focus: "La entrega pierde lo ganado al elegir", note: motiveNote, from_slide: "s04" },
      { type: "empty", value: friction, bubbles: ["La entrega desmotiva.", "Falta una fecha de llegada."], note: motiveNote, from_slide: "s04" },
      { type: "takeaway", text: "El silencio después del pedido pesa.", from_slide: "s08" },
    ] as const },
    { id: "f", kind: "cierre", title: "La apuesta", scenes: [
      { type: "chart", variant: "story", spec: { block: "s03/b1" }, focus: "La facilidad merece protección", note: motiveNote, from_slide: "s03" },
      { type: "bet", text: "Preservar la facilidad.", open_field: true, value: top, note: motiveNote, from_slide: "s03" },
      { type: "closing", answer, signature: "Noisia", from_slide: "s12" },
    ] as const },
  ] as const,
} satisfies Stories;

const claims = ["La facilidad suma {{ref:" + leading + "}} menciones.", "La entrega resta.", "La conversación crece."];
const pointers = [leading, motives + ".saldo[motivo=m06]", months + ".mentions[mes=2026-03]"];
const questionsText = ["¿Qué destaca?", "¿Qué frena?", "¿Qué cambia?"];
export const syntheticDocument: StudyDocument = {
  version: "study-agent-v1", edition: { language: "es-MX", markets: ["MX"], period, verbs: { up: "Motiva", down: "Desmotiva" } },
  plan: { status: "aprobado", literals: [], image_style: { count: 0, scenes: [] },
    logos: names.map(item => ({ brand: item.l, source: "texto" })),
    questions: questionsText.map((text, i) => ({ id: "q" + (i + 1), text })),
    chapters: claims.map((claim, i) => ({ id: "c" + (i + 1), question: "q" + (i + 1), claim,
      sources: ["estudio"], proof: [{ tool: "estudio.motivos", params: { estudio: "demo" }, why: "Comparar motivos" }] })),
    empty: [{ question: "¿Cuándo llega?", reason: "Falta seguimiento." }, { question: "¿Quién avisa?", reason: "Falta el contacto." }] },
  findings: {
    claims: claims.map((text, i) => ({ id: "h" + (i + 1), chapter: "c" + (i + 1), text, kind: "medido", refs: i === 1 ? [pointers[i]!, motives + ".down[motivo=m06]"] : [pointers[i]!],
      quotes: i === 1 ? [second] : [first], asserts: i === 0 ? [{ expr: "a / b >= 0.25", vars: { a: leading, b: totalPointer } }] : [] })),
    three: { repeat: answer, obvious: "La facilidad importa.", cannot: "La espera exacta se desconoce." },
  },
  page: { slides }, stories: studyStories,
  story_list: { status: "aprobada", items: studyStories.stories.map(({ id, kind, title, scenes }, i) => ({
    id, kind, question: title, claim: ["h1","h1","h2","h3","h2","h1"][i]!, scenes: scenes.map(({ type, from_slide }) => ({ type, from_slide })),
  })) },
};
export const syntheticResolvedPage: ResolvedPage = { language: "es-MX", theme: resolveLayers([capaNoisiaBase]), slides: expected };

// Keep the expected values independent of pointer parsing and story resolution.
const [a,b,c,draft,e,f] = studyStories.stories;
export const syntheticResolvedStories: ResolvedStories = { stories: [
  { ...a, scenes: [a.scenes[0], a.scenes[1],
    { ...a.scenes[2], value: v(1200, "1,200") },
    { ...a.scenes[3], items: [{ label: "Facilidad", suffix: "", value: v(300) }] }] },
  { ...b, scenes: [{ ...b.scenes[0], value: v(300) }, { ...b.scenes[1], spec: plotted("bar"), poster }, b.scenes[2], b.scenes[3]] },
  { ...c, scenes: [c.scenes[0], { ...c.scenes[1], spec: plotted("diverging"), poster }, c.scenes[2], c.scenes[3]] },
  { ...draft, scenes: [
    { ...draft.scenes[0], left: { label: "Enero", value: v(350), suffix: "" }, right: { label: "Marzo", value: v(450), suffix: "" } },
    { ...draft.scenes[1], spec: plotted("line"), poster }, { ...draft.scenes[2], spec: plotted("heatmap"), poster }, draft.scenes[3], draft.scenes[4]] },
  { ...e, scenes: [{ ...e.scenes[0], spec: plotted("diverging"), poster }, { ...e.scenes[1], value: v(70) }, e.scenes[2]] },
  { ...f, scenes: [{ ...f.scenes[0], spec: plotted("bar"), poster }, { ...f.scenes[1], value: v(300) }, f.scenes[2]] },
] };
