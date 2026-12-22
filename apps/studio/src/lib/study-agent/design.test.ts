import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { fixture, simulated } from "./eval";
import { designFixture } from "./design-fixture";
import { sequence } from "./units";
import { inspect, type Sources } from "./gates";
import { compose, type Runtime } from "./compose";
import { groupCorrections } from "../study-style/harvest";
import { checkedRule } from "../study-style/rules";
import type { StudyDocument } from "../study-spec/layers";

const competitors = ["Competidor A", "Competidor B", "Competidor C"];
const fresh = () => designFixture(fixture());
const rule = (d: StudyDocument, s: Sources, n: number) =>
  inspect(d, s, true).findings.filter((f) => f.id === "regla:R" + n);
const negative: Record<number, (doc: StudyDocument, s: Sources) => void> = {
  2: (d) => {
    d.page.slides[2]!.title = "EN BREVE\nLo que cuenta";
  },
  4: (d) => {
    const slide = d.page.slides[2]!;
    slide.title_kind = "datos";
    slide.blocks = [{ id: "b1", area: "main", component: "method", text: { body_1: "Resumen" }, data: {} }];
  },
  5: (d) => {
    d.page.slides[2]!.title = "La mayoría lo elige. El resto suma {{ref:q_000000000001.mentions}}";
  },
  6: (d) => {
    d.plan.chapters[1]!.question = "q50";
  },
  7: (d) => {
    const slide = d.page.slides[2]!;
    slide.blocks = [
      { id: "b1", area: "main", component: "chapter_divider", data: {}, text: { subtitle: "El precio" } },
    ];
  },
  8: (d) => {
    delete d.page.slides[0]!.image;
  },
  10: (d) => {
    d.plan.empty = [];
    for (const c of d.plan.chapters) c.proof = c.proof.filter((p) => p.tool !== "estudio.motivo_por_marca");
  },
  11: (d) => {
    d.page.slides[2]!.blocks = [
      { id: "b1", area: "main", component: "free", html: "<p><strong>Conclusión</strong></p>", reason: "Nota" },
    ];
  },
  12: (d) => {
    d.page.slides[2]!.title = "Pista, no medida";
  },
  13: (d) => {
    d.page.slides[2]!.blocks = [
      {
        id: "b1",
        area: "main",
        component: "three_readings",
        data: {},
        text: { label_1: "Lo que ya parecía obvio", body_1: d.findings.three.obvious },
      },
    ];
  },
  15: (d) => {
    const slide = d.page.slides[2]!;
    slide.claims = ["h1"];
    slide.footnote = { extra: "Noisia" };
  },
  16: (d, s) => {
    const q = s.refs.c_000000000001!;
    assert.ok(typeof q === "object" && "network" in q);
    q.country = "US";
  },
  17: (d) => {
    d.page.slides[2]!.blocks = [
      { id: "b1", area: "main", component: "recommendations", data: {}, text: { body_1: "Territorio abierto." } },
    ];
  },
  18: (d) => {
    const close = d.page.slides.at(-1)!.blocks[0]!;
    if ("data" in close) close.text = { signature: "Una marca" };
  },
  19: (d) => {
    d.page.slides[2]!.title = "Siguiente fase";
  },
  21: (d) => {
    d.page.slides = d.page.slides.slice(0, 10);
  },
  23: (d) => {
    d.page.slides[2]!.blocks = [{ id: "b1", area: "main", component: "answers", data: {}, text: { label_1: "Frena" } }];
  },
};
for (const [n, change] of Object.entries(negative))
  test("R" + n + " blocks the defective study with a repair", () => {
    const { doc, src } = fresh();
    assert.deepEqual(rule(doc, src, +n), []);
    change(doc, src);
    const findings = rule(doc, src, +n);
    assert.ok(findings.some((f) => f.severidad === "bloquea" && f.arreglo.length > 20 && f.lamina));
  });
test("profile and staged author both specify the study structure", () => {
  const profile = readFileSync("../../infrastructure/claude-platform/agents/estudio.md", "utf8").split("---\n").at(-1)!;
  for (const instruction of [
    profile,
    sequence(fixture())
      .map((s) => s.prompt)
      .join(" "),
  ])
    for (const phrase of [
      "panorama",
      "mes a mes",
      "capas",
      "motivo_por_marca",
      "subportada",
      "tablero",
      "evidencia",
      "recomendaciones",
      "cierre firmado",
      "GEO",
      "región",
      "miniaturas",
    ])
      assert.ok(instruction.toLowerCase().includes(phrase.toLowerCase()), phrase);
});
test("the plan needs proof or a named, reasoned gap per brief competitor", async (t) => {
  const old = process.env.NOISIA_STUDY_AGENT_ENABLED;
  process.env.NOISIA_STUDY_AGENT_ENABLED = "true";
  t.after(() => {
    if (old === undefined) delete process.env.NOISIA_STUDY_AGENT_ENABLED;
    else process.env.NOISIA_STUDY_AGENT_ENABLED = old;
  });
  const { doc, src } = fresh();
  negative[10]!(doc, src);
  const env: Runtime = {
    edition: doc.edition,
    sources: async () => src,
    store: {
      read: async () => undefined,
      replay: async () => undefined,
      save: async (v) => ({ ...v, id: "r", revision: 1 }),
    },
  };
  const { questions, chapters, empty, image_style, literals, logos } = doc.plan;
  const plan = { questions, chapters, empty, image_style, literals, logos };
  const save = () => compose(env, "plan.proponer", plan, "plan");
  assert.match(JSON.stringify((await save()).data), /regla:R10/);
  chapters[0]!.proof.push({
    tool: "estudio.motivo_por_marca",
    params: { estudio: "actual", marcas: competitors.slice(0, 2) },
    why: "Contrastar marcas",
  });
  empty.push({ question: competitors[2]!, reason: "No disponible" });
  assert.match(JSON.stringify((await save()).data), /regla:R10/);
  empty.at(-1)!.reason = "El estudio cerrado no contiene ese sujeto.";
  assert.equal((await save()).error, undefined);
});
for (const [n, gate, command] of [
  [5, "proporciones", "Proporciones"],
  [12, "metadiscurso", "Metadiscurso"],
] as const)
  test("editable R" + n + " defaults and harvested additions", () => {
    const { doc, src } = fresh();
    const ruleText = command + " «frase de prueba»";
    const harvested = groupCorrections(
      [{ id: "one", slide: "s03", reason: ruleText, scope: "este_estudio" }],
      "es-MX",
    )[0]!.rule;
    assert.equal(harvested.check.gate, gate);
    doc.page.slides[2]!.title = "Frase de prueba";
    assert.equal(rule(doc, src, n).length, 0);
    src.rules.push(checkedRule.parse({ ...harvested, status: "aprobada" }));
    assert.ok(rule(doc, src, n).length > 0);
    src.rules = [
      checkedRule.parse({
        ...harvested,
        id: gate,
        check: { kind: "gate", gate, params: { words: [] } },
        status: "aprobada",
      }),
    ];
    doc.page.slides[2]!.title = n === 5 ? "La mayoría lo elige" : "Pista, no medida";
    assert.equal(rule(doc, src, n).length, 0);
  });
test("four questions, three competitors, no memo slides and at least half quantitative", async () => {
  const r = await simulated();
  assert.equal(r.questions, 4);
  assert.equal(r.competitors, 3);
  assert.equal(r.blockers, 0);
  assert.ok(r.chapters >= 3 && r.chapters <= 5);
  assert.ok(r.quantitative >= r.content / 2 && r.content > 0);
  assert.equal(r.memos, 0);
  assert.ok(r.slides >= 15 && r.slides <= 22);
});

test("only documented failure permits a theme background with a notice and no thumbnail", () => {
  const { doc, src } = fresh(),
    s = doc.page.slides[7]!;
  delete s.image;
  const index = doc.page.slides[1]!.blocks[0]!;
  assert.ok("data" in index);
  delete index.data.image_1;
  s.background = "tema";
  assert.ok(rule(doc, src, 7).some((f) => f.severidad === "bloquea"));
  src.photos!.c1 = { failed: true };
  assert.deepEqual(
    rule(doc, src, 7).map((f) => f.severidad),
    ["aviso"],
  );
  index.data.image_1 = "a_000000000002";
  assert.ok(rule(doc, src, 7).some((f) => f.severidad === "bloquea"));
});
test("a forged question cannot replace an available brief question", () => {
  const { doc, src } = fresh();
  Object.assign(src, { questions: doc.plan.questions.map((q) => q.text) });
  doc.plan.questions[1]!.text = "¿Qué pasa en otra red?";
  assert.ok(rule(doc, src, 6).length);
});

test("R5 a small base needs a directional reading and linked count", () => {
  const { doc, src } = fresh();
  const ref = src.refs.q_000000000002!;
  assert.ok(typeof ref === "object" && "rows" in ref);
  ref.flags = ["base_chica"];
  const slide = doc.page.slides[2]!;
  slide.title = "La mayoría prefiere elegir con {{ref:q_000000000002.mentions[motivo=m01]}} menciones";
  assert.ok(rule(doc, src, 5).some((f) => f.lamina === slide.id));
  slide.title = "Lectura direccional con {{ref:q_000000000002.mentions[motivo=m01]}} menciones";
  assert.ok(!rule(doc, src, 5).some((f) => f.lamina === slide.id));
});
test("R5 a small base cannot borrow the size of a different table", () => {
  const { doc, src } = fresh();
  const ref = src.refs.q_000000000002!;
  assert.ok(typeof ref === "object" && "rows" in ref);
  ref.flags = ["base_chica"];
  const slide = doc.page.slides[2]!;
  slide.title = "Lectura direccional con {{ref:q_000000000001.mentions}} menciones";
  assert.ok(
    rule(doc, src, 5).some((f) => f.lamina === slide.id),
    "the linked total belongs to another dataset",
  );
});

test("R5 a label is not a number in the same sentence", () => {
  const { doc, src } = fresh();
  const slide = doc.page.slides[2]!;
  slide.title = "La mayoría elige {{ref:q_000000000002.motivo[motivo=m01]}}";
  assert.ok(
    rule(doc, src, 5).some((f) => f.lamina === slide.id),
    "the linked value is a label",
  );
  slide.title += " con {{ref:q_000000000002.mentions[motivo=m01]}} menciones";
  assert.equal(rule(doc, src, 5).length, 0);
});

for (const second of [
  "q_000000000002.mentions[motivo=m01]|entero",
  "q_000000000002.motivo[motivo=m01]",
  "q_000000000002.down[motivo=m02]",
]) {
  test("R7 requires two distinct, nonempty measures alongside the question · " + second, () => {
    const { doc, src } = fresh();
    const slide = doc.page.slides[7]!;
    const block = slide.blocks[0]!;
    assert.ok("text" in block && block.text);
    const ref = src.refs.q_000000000002!;
    assert.ok(typeof ref === "object" && "rows" in ref);
    ref.rows[1]!.down = null;
    block.text.subtitle = "{{ref:q_000000000002.mentions[motivo=m01]}} y {{ref:" + second + "}}";
    assert.ok(
      rule(doc, src, 7).some((f) => f.lamina === slide.id),
      "only one distinct numeric cell was linked",
    );
    block.text.subtitle = "{{ref:q_000000000002.mentions[motivo=m01]}} y {{ref:q_000000000002.up[motivo=m01]}}";
    assert.ok(!rule(doc, src, 7).some((f) => f.lamina === slide.id));
  });
}

test("R15 arbitrary extra copy cannot stand in for the base", () => {
  const { doc, src } = fresh();
  const slide = doc.page.slides[9]!;
  slide.claims = ["h1"];
  slide.footnote = { extra: "Fuente editorial" };
  assert.ok(rule(doc, src, 15).some((f) => f.lamina === slide.id));
});
test("R16 checks source, repeated credits and encoded quotes", () => {
  const { doc, src } = fresh();
  const q = src.refs.c_000000000001!;
  assert.ok(typeof q === "object" && "network" in q);
  q.text = "Una opci&oacute;n";
  assert.equal(rule(doc, src, 16).length, 0);
  q.text = "Una opci&amp;oacute;n";
  assert.ok(rule(doc, src, 16).length);
  q.text = "Una opción";
  doc.plan.chapters[0]!.sources = ["resenas", "citas"];
  assert.ok(rule(doc, src, 16).length);
  doc.plan.chapters[0]!.sources = ["estudio"];
  const b = doc.page.slides[9]!.blocks[0]!;
  if ("data" in b) b.data.copies = ["c_000000000001"];
  assert.ok(rule(doc, src, 16).length);
});
test("R23 direction labels in titles also follow the edition", () => {
  const { doc, src } = fresh();
  doc.page.slides[4]!.title = "Qué empuja y qué frena";
  assert.ok(rule(doc, src, 23).length);
  doc.page.slides[4]!.title = "Qué motiva y qué desmotiva";
  assert.equal(rule(doc, src, 23).length, 0);
});
test("R21 full studies allow room for further evidence", () => {
  const { doc, src } = fresh();
  doc.page.slides.splice(3, 0, { ...doc.page.slides[3]!, id: "s31" });
  assert.ok(rule(doc, src, 21).length);
  src.sample = false;
  assert.equal(rule(doc, src, 21).length, 0);
});
test("manual approval updates the chapter and the matching thumbnail alone", async () => {
  const { applyPhoto } = await import("./photo-choice");
  const { doc } = fresh();
  const after = applyPhoto(doc, "c2", "a_123456789abc");
  assert.equal(after.page.slides[10]!.image, "a_123456789abc");
  const block = after.page.slides[1]!.blocks[0]!;
  assert.ok("data" in block);
  assert.equal(block.data.image_2, "a_123456789abc");
  assert.equal(block.data.image_1, doc.page.slides[7]!.image);
  assert.notEqual(doc.page.slides[10]!.image, after.page.slides[10]!.image);
});

test("R2 reserves eyebrows for the cover and chapter dividers", async () => {
  const { studyDocumentSchema } = await import("../study-spec/layers");
  const { doc, src } = fresh();
  const cover = doc.page.slides[0]!;
  const divider = doc.page.slides[7]!;
  cover.title = "APERTURA\n" + cover.title;
  const block = divider.blocks[0]!;
  assert.ok("data" in block && block.text);
  block.text.subtitle = "DETALLE\n" + block.text.subtitle;
  assert.ok(studyDocumentSchema.safeParse(doc).success);
  const all = inspect(doc, src, true).findings;
  assert.deepEqual(
    all.filter((f) => ["eyebrow", "regla:R2"].includes(f.id)),
    [],
  );
});

for (const count of [1, 2])
  test("R6 uses the " + count + " questions in a short brief and accepts its index", async () => {
    const { doc, src } = fresh();
    doc.plan.chapters.length = doc.plan.questions.length = count;
    src.questions = doc.plan.questions.map((q) => q.text);
    assert.deepEqual(rule(doc, src, 6), []);
    doc.page.slides.length = count * 5;
    const lengthErrors = () => rule(doc, src, 21).filter((item) => item.lamina === "pagina");
    assert.deepEqual(lengthErrors(), []);
    doc.page.slides.pop();
    assert.equal(lengthErrors().length, 1);
    const { components } = await import("../study-spec/components");
    assert.ok(components.contents.min <= count, "an index must fit the brief");
    doc.plan.chapters.pop();
    assert.ok(rule(doc, src, 6).length, "one chapter per available question");
  });
test("R21 permits the same fifth chapter as R6 within the slide limit", () => {
  const { doc, src } = fresh();
  doc.plan.questions.push({ id: "q5", text: "¿Qué opciones quedan?" });
  doc.plan.chapters.push({ ...doc.plan.chapters[0]!, id: "c5", question: "q5" });
  const fifth = structuredClone(doc.page.slides[7]!);
  fifth.chapter = "c5";
  fifth.id = "s28";
  doc.page.slides.splice(4, 1, fifth);
  assert.deepEqual(rule(doc, src, 21), []);
});
test("R10 ignores no-competitor answers and accepts accented names and aliases in both directions", () => {
  const { doc, src } = fresh();
  src.competitors = ["Ninguno", "NONE", "N/A", "No aplica", "  ", "Café de la Plaza (CaféP)", "Té del Río"];
  doc.plan.chapters[0]!.proof.push({
    tool: "estudio.motivo_por_marca",
    params: { estudio: "actual", marcas: ["cafep", "TDR (TE DEL RIO)"] },
    why: "Contrastar",
  });
  assert.deepEqual(rule(doc, src, 10), []);
  src.competitors.push("Café de otro lugar");
  assert.equal(rule(doc, src, 10).length, 1);
});
test("R7 missing divider card can fall back without hiding a missing thumbnail for an approved photo", () => {
  const { doc, src } = fresh();
  const slide = doc.page.slides.find((s) => s.chapter === "c4" && s.image)!;
  doc.plan.image_style.scenes.pop();
  doc.plan.image_style.count--;
  delete slide.image;
  slide.background = "tema";
  const block = doc.page.slides[1]!.blocks[0]!;
  assert.ok("data" in block);
  delete block.data.image_4;
  assert.deepEqual(
    rule(doc, src, 7).map((f) => f.severidad),
    ["aviso"],
  );
});

test("manual approval cannot shift the next chapter when a divider card is missing", async () => {
  const { applyPhoto } = await import("./photo-choice");
  const { doc } = fresh();
  doc.plan.image_style.scenes.splice(1, 1);
  doc.plan.image_style.count--;
  const after = applyPhoto(doc, "c2", "a_123456789abc");
  assert.equal(after.page.slides[10]!.image, "a_123456789abc");
  assert.equal(after.page.slides[7]!.image, doc.page.slides[7]!.image);
});
