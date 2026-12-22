import type { StudyDocument } from "../study-spec/layers";
import type { Slide, Block } from "../study-spec/page";
import { syntheticRefs, syntheticResolvedPage } from "../study-spec/fixtures";
import type { Sources } from "./gates";

export function designFixture(d: StudyDocument) {
  const chapters = d.plan.chapters;
  const competitors = ["Competidor A", "Competidor B", "Competidor C"];
  const refs: Sources["refs"] = structuredClone(syntheticRefs);
  const photos: NonNullable<Sources["photos"]> = {};
  const asset = (i: number) => "a_" + String(i).padStart(12, "0");
  const src: Sources = { refs, theme: syntheticResolvedPage.theme, rules: [], photos, competitors, sample: true };
  const original = Object.fromEntries(d.page.slides.map((s) => [s.id, s]));
  const slides: Slide[] = [];
  const main = { id: "b1", area: "main" } as const;
  function add(id: string, title: string, b: Block, chapter?: string) {
    const s: Slide = {
      id,
      title,
      title_kind: "hallazgo",
      layout: "full",
      blocks: [b],
      ...(chapter ? { chapter } : {}),
    };
    slides.push(s);
    return s;
  }
  const motives = "q_000000000002";
  const count = motives + ".mentions[motivo=m01]",
    down = motives + ".down[motivo=m02]";
  const caption = "{{ref:" + count + "}} menciones sobre facilidad y {{ref:" + down + "}} negativas sobre precio.";
  const questions = [
    "¿Por qué es fácil elegir?",
    "¿Qué dificulta la entrega?",
    "¿Dónde cambia la preferencia?",
    "¿Qué señales anticipan una espera?",
  ];
  d.plan.questions = questions.map((text, i) => ({ id: "q" + (i + 1), text }));
  chapters.push({
    id: "c4",
    question: "q4",
    claim: "La espera deja dudas.",
    proof: [{ tool: "estudio.motivos", params: { estudio: "actual" }, why: "Comparar expectativas" }],
    sources: ["estudio"],
  });
  chapters[0]!.proof.push({
    tool: "estudio.motivo_por_marca",
    params: { estudio: "actual", marcas: ["cliente", ...competitors] },
    why: "Comparar sujetos",
  });
  d.plan.logos.push({ brand: competitors[2]!, source: "texto" });
  d.plan.empty = [{ question: "Región", reason: "El corpus no incluye el estado." }];
  d.plan.image_style = {
    count: 5,
    scenes: ["portada", "c1", "c2", "c3", "c4"].map((key, i) => ({
      key,
      shape: i ? ("divider" as const) : ("cover" as const),
      people: i + 1,
      face: "visible" as const,
      emotion: ["calma", "sorpresa", "duda", "alegría", "satisfacción"][i]!,
      light: ["alba", "mañana", "mediodía", "tarde", "noche"][i]!,
      setting: i % 2 ? ("inside" as const) : ("outside" as const),
      camera: ["perfil", "plano medio", "frontal", "primer plano", "plano abierto"][i]!,
      brief: "Una persona adulta abre una caja",
      finding: "La facilidad decide",
      place: "Una tienda",
      boxes: [[40, 20, 480, 450] as [number, number, number, number]],
    })),
  };
  for (const [i, scene] of d.plan.image_style.scenes.entries()) {
    if (typeof scene === "string") throw Error("scene");
    photos[scene.key] = { asset: asset(i) };
    refs[asset(i)] =
      "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/a9sAAAAASUVORK5CYII=";
  }
  for (const id of ["c_000000000001", "c_000000000002"]) Object.assign(refs[id]!, { country: "MX" });
  const matrix = structuredClone(syntheticRefs.q_000000000004);
  matrix.rows.push(
    ...matrix.rows.slice(0, 2).map((r) => ({ ...r, marca: { k: "c", l: competitors[2]! }, mentions: 60 })),
  );
  matrix.total_rows = matrix.rows.length;
  refs[matrix.ref] = matrix;
  slides.push({ ...original.s01!, image: asset(0) });
  const indexed = (key: string, values: string[]) => Object.fromEntries(values.map((v, i) => [key + "_" + (i + 1), v]));
  add("s13", "Índice", {
    ...main,
    component: "contents",
    text: indexed("label", ["La elección", "La entrega", "La preferencia", "La espera"]),
    data: indexed(
      "image",
      chapters.map((_, i) => asset(i + 1)),
    ),
  });
  add("s14", "Las respuestas, antes del detalle", {
    ...main,
    component: "answers",
    data: indexed("figure", [count, down, motives + ".up[motivo=m03]", motives + ".down[motivo=m06]"]),
    text: {
      ...indexed("label", questions),
      ...indexed("body", [
        "Elegir resulta sencillo.",
        "La entrega genera dudas.",
        "El tiempo importa.",
        "Faltan avisos.",
      ]),
    },
  });
  const reading = original.s02!.blocks[0]!;
  const glossary = reading.component === "glossary";
  slides.push({
    ...original.s02!,
    layout: glossary ? "three" : "two",
    blocks: [
      { ...reading, area: glossary ? "a" : "left" },
      { id: "b2", area: glossary ? "b" : "left", component: "by_network", data: { networks: "q_000000000005" } },
      { id: "b3", area: glossary ? "c" : "right", component: "monthly_compare", data: { months: "q_000000000003" } },
    ],
  });
  slides.push({ ...original.s04!, chapter: undefined });
  const monthly = structuredClone(syntheticRefs.q_000000000003);
  const rows = syntheticRefs.q_000000000002.rows.flatMap((r) =>
    monthly.rows.map((m, i) => ({
      motivo: r.motivo!,
      mes: m.mes!,
      mentions: Math.floor(Number(r.mentions) / 3) + (i === 0 ? Number(r.mentions) % 3 : 0),
    })),
  );
  refs.q_000000000007 = {
    ...monthly,
    ref: "q_000000000007",
    rows,
    total_rows: rows.length,
    columns: [syntheticRefs.q_000000000002.columns[0]!, ...monthly.columns],
  };
  add("s15", "Todos los motivos mes a mes", { ...main, component: "heatmap", data: { series: "q_000000000007" } });
  add("s16", "Las capas de la decisión", {
    ...main,
    component: "layers_frame",
    text: {
      label_1: "Personal",
      body_1: "Encontrar el producto",
      label_2: "Psicológica",
      body_2: "Anticipar la llegada",
    },
    data: { figure_1: count, figure_2: down },
  });
  const pairs = [
    ["s03", "s05"],
    ["s06", "s08"],
    ["s07", "s09"],
    ["s17", "s10"],
  ];
  for (const [i, c] of chapters.entries()) {
    const prefix = "Capítulo 0" + (i + 1);
    d.plan.literals.push(prefix);
    const divider = add(
      "s" + (18 + i),
      prefix + " · " + questions[i],
      { ...main, component: "chapter_divider", data: {}, text: { subtitle: caption.replace("m01", "m0" + (i + 1)) } },
      c.id,
    );
    divider.image = asset(i + 1);
    for (const id of pairs[i]!) {
      if (id === "s17")
        add(
          id,
          "El silencio pesa en la entrega",
          { ...main, component: "chapter_dashboard", data: { waiting: motives + ".down[motivo=m06]" } },
          c.id,
        );
      else slides.push({ ...original[id]!, chapter: c.id });
    }
  }
  d.plan.literals.push("p. 9");
  add("s11", "Acciones para facilitar la compra", {
    ...main,
    component: "recommendations",
    data: { figure_1: count, image_1: asset(1) },
    text: {
      label_1: "Conserva la ruta corta.",
      body_1: "Coloca el acceso en la primera pantalla. Ver p. 9. Precedente Tienda Alfa probó el acceso directo.",
    },
  });
  add("s22", "Método", {
    ...main,
    component: "method",
    data: {},
    text: {
      label_1: "Fuentes",
      body_1: "Foros, blogs y redes. Sin región, búsquedas, ofertas ni consultas a asistentes.",
    },
  });
  add("s12", original.s12!.title, {
    ...main,
    component: "closing",
    data: {},
    text: { answer: d.findings.three.repeat, signature: src.theme.firma },
  });
  // The redesigned recommendation belongs to s11, including in the approved outline.
  for (const items of [d.stories?.stories, d.story_list?.items]) {
    const bet = items?.at(-1)?.scenes.find(scene => scene.type === "bet");
    if (bet) bet.from_slide = "s11";
  }
  d.page.slides = slides;
  return { doc: d, src };
}
