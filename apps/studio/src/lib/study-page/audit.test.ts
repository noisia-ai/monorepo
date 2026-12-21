import assert from "node:assert/strict";
import test from "node:test";
import React, { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { chromium } from "playwright";
import en from "../../../messages/en-US.json";
import { UiStudySlide, StudyBoundary } from "../../components/ui/UiStudySlide";
import { UiStudyFree } from "../../components/ui/UiStudyFree";
import { syntheticDocument, syntheticRefs, syntheticResolvedPage as page } from "../study-spec/fixtures";
import { inspect } from "../study-agent/gates";
import { resolveDocument } from "../study-data/resolve";
import { freeText } from "../study-data/gates-numbers";
import { safeAsset } from "./blocks";
import { embedArtwork, validArtworkPng } from "./embed";
import { sanitizeFree } from "./free";
import { safePage } from "./snapshot";
import { renderStudyDocument } from "./document";
import { findingSchema } from "../study-spec/gates";

Object.assign(globalThis, { React });
const doc = () => structuredClone(syntheticDocument);
const source = { refs: syntheticRefs, theme: page.theme, rules: [] };
const render = (children: React.ReactNode) =>
  renderToStaticMarkup(h(NextIntlClientProvider, { children, messages: en, locale: "en-US", timeZone: "UTC" }));
const free = (html: string, id = "b1") => ({
  id,
  area: "main" as const,
  component: "free" as const,
  reason: "Transición",
  html,
});
const problems = (html: string) => {
  const d = doc();
  d.page.slides[0]!.blocks = [free(html)];
  return inspect(d, source).findings;
};
test("1 · an overfull area and the sum of rows identify the offending block", () => {
  for (const rows of [false, true]) {
    const d = doc(),
      s = d.page.slides[0]!;
    s.layout = rows ? "rows" : "full";
    s.blocks[0]!.area = rows ? "r1" : "main";
    s.blocks.push({ ...free("Hola", "b2"), area: rows ? "r2" : "main" });
    const result = inspect(d, source);
    assert.ok(
      result.findings.some(
        (f) => f.id === "limite_campo" && f.lamina === "s01" && f.bloque === "b2" && f.severidad === "bloquea",
      ),
    );
    assert.ok(!result.page);
  }
});
test("1 · only reading can replace overflow with a status", () => {
  const s = page.slides[0]!,
    slide = { ...s, blocks: [...s.blocks, { ...s.blocks[0]!, id: "b2" }] };
  const show = (mode: "read" | "present" | "print") =>
    render(h(UiStudySlide, { slide, mode, theme: page.theme, index: 0, total: 1 }));
  assert.match(show("read"), /role="status"/);
  for (const mode of ["print", "present"] as const) assert.throws(() => show(mode), /study_area_overflow/);
});
const svg = (geometry: string) =>
  "data:image/svg+xml;base64," +
  Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" ' + geometry + '><circle cx="5" cy="5" r="4"/></svg>').toString(
    "base64",
  );
test("2 · invalid SVG geometry is discarded before acquiring Chromium", async (t) => {
  const launches = t.mock.method(chromium, "launch", async () => {
    throw Error("unnecessary browser");
  });
  const bad = [
    "width='0' height='10'",
    "width='10' height='0'",
    "width='-1px'",
    "height='oops'",
    "viewBox='0 0 -1 10'",
    "viewBox='0 0 10 0'",
    "viewBox='0 0 10 NaN'",
    "viewBox='0 0 10'",
  ];
  const assets = Object.fromEntries(bad.map((g, i) => [i, svg(g)]));
  assert.deepEqual(await embedArtwork(assets), {});
  assert.equal(launches.mock.callCount(), 0);
});
test("2 · raster errors omit the asset and preserve valid siblings", async (t) => {
  t.mock.method(chromium, "launch", async () => {
    throw Error("unavailable");
  });
  const png = "data:image/png;base64,AAAA";
  assert.deepEqual(await embedArtwork({ png, bad: svg('width="11" height="11"') }), { png });
});
test("2 · a missing theme mark is advisory even on a client page", () => {
  const theme = { ...page.theme, logo: "a_111111111111", co_brand: "a_222222222222" };
  const result = resolveDocument(doc(), syntheticRefs, { role: "client", locale: "es-MX", theme });
  assert.equal(result.page.theme.logo, "ninguno");
  assert.equal(result.page.theme.co_brand, null);
  assert.ok(result.findings.some((f) => f.severidad === "aviso"));
  assert.doesNotMatch(JSON.stringify(result.page), /a_111111111111/);
});
test(
  "2 · identical bytes share a Chromium render across keys, calls and concurrent loads",
  { skip: !process.env.NOISIA_STUDY_BROWSER },
  async (t) => {
    const launches = t.mock.method(chromium, "launch");
    const src = svg('viewBox="-1 -1 14 14"');
    const [a, b] = await Promise.all([
      embedArtwork({ a: src, b: src, wide: svg('width="400" height="10"') }),
      embedArtwork({ c: src }),
    ]);
    assert.match(a.a!, /^data:image\/png;base64,/);
    assert.equal(a.a, b.c);
    assert.equal(a.a, a.b);
    assert.ok(!a.wide);
    assert.equal((await embedArtwork({ d: src })).d, a.a);
    assert.equal(launches.mock.callCount(), 1);
  },
);
test("3 · the live image policy rejects the obsolete host", () => {
  assert.equal(safeAsset("https://assets.noisia.ai/logo.png"), undefined);
  assert.equal(safeAsset("//external.test/mark"), undefined);
});
test("4 · legacy free markup is rebuilt in both readers", () => {
  const block = {
    ...page.slides[10]!.blocks[0]!,
    html: '<p>Safe</p><img src="https://external.test" onerror="bad()"><script>bad()</script>',
  };
  for (const sealed of [true, false]) {
    const html = render(h(UiStudyFree, { block, sealed }));
    assert.match(html, /Safe/);
    assert.doesNotMatch(html, /onerror|external\.test|<script>|&lt;script/);
  }
});
test("5 · a reader boundary reports a safe diagnostic", (t) => {
  const log = t.mock.method(console, "error", () => {});
  const boundary = new StudyBoundary({ content: {}, children: null });
  assert.ok(boundary.componentDidCatch);
  boundary.componentDidCatch(new Error("private content"), { componentStack: "private frame" });
  assert.equal(log.mock.callCount(), 1);
  assert.doesNotMatch(JSON.stringify(log.mock.calls[0]!.arguments), /private/);
});
test("6 · excess depth and length yield a located finding without truncation", () => {
  assert.equal(sanitizeFree("x".repeat(40000)).length, 40000);
  assert.equal(sanitizeFree("<div>".repeat(24)).match(/<div>/g)?.length, 24);
  for (const html of ["x".repeat(40001), "<div>".repeat(25)]) {
    assert.ok(problems(html).some((f) => f.id === "limite_campo" && f.lamina === "s01" && f.bloque === "b1"));
    assert.throws(() => sanitizeFree(html), /limite_campo/);
  }
});
test("7 · named and numeric entities get the same block-level checks", () => {
  for (const [name, number] of [
    ["&frac12;", "&#189;"],
    ["&sup2;", "&#178;"],
    ["&mdash;", "&#8212;"],
  ] as const) {
    assert.equal(freeText(name), freeText(number));
    for (const value of [name, number]) {
      const list = problems("<p>Visible " + value + "</p>");
      const expected = name === "&mdash;" ? "em_dash" : "limite_campo";
      assert.ok(list.some((f) => f.id === expected && f.bloque === "b1" && f.lamina === "s01"));
      assert.ok(!list.some((f) => f.id === "ref_resuelve"));
    }
  }
});
test("8 · one inspection accounts for all failed blocks, text and number checks", () => {
  const d = doc();
  d.page.slides[0]!.blocks = [free("42"), free("Anthropic", "b2")];
  d.page.slides[1]!.blocks = [free("&#52;")];
  d.page.slides[2]!.title = "Pregunta: elección";
  const list = inspect(d, source, true).findings;
  assert.deepEqual(
    list.filter((f) => f.id === "limite_campo").map((f) => [f.lamina, f.bloque]),
    [
      ["s01", "b1"],
      ["s01", "b2"],
      ["s02", "b1"],
    ],
  );
  assert.ok(list.some((f) => f.id === "dos_puntos_titulo"));
  assert.ok(list.some((f) => f.id === "cifra_tecleada"));
});
test("9 · records require a numeric suffix, singular fields stay valid", () => {
  const d = doc();
  d.page.slides[0]!.blocks = [
    { id: "b1", component: "answers", area: "main", text: { label: "Tema", body: "Explicación" }, data: {} },
  ];
  const list = inspect(d, source).findings;
  assert.ok(list.some((f) => f.id === "limite_campo" && f.bloque === "b1" && /sufijo/.test(f.arreglo)));
  Object.assign(d.page.slides[0]!.blocks[0]!, { text: { label_3: "Tema", body_3: "Explicación" } });
  assert.ok(!inspect(d, source).findings.some((f) => f.id === "limite_campo"));
  assert.ok(!inspect(doc(), source).findings.some((f) => f.id === "limite_campo"));
});

test("2 · failed artwork is omitted from cover and block without losing the page", () => {
  const d = doc(),
    s = d.page.slides[0]!;
  const assetId = "a_000000000001";
  s.image = assetId;
  Object.assign(s.blocks[0]!, { data: { logo: assetId } });
  const result = resolveDocument(d, syntheticRefs, { role: "client", locale: "es-MX", theme: page.theme });
  assert.equal(result.page.slides[0]!.image, undefined);
  assert.deepEqual(result.page.slides[0]!.blocks[0]!.assets, {});
  assert.ok(result.findings.some((f) => f.lamina === "s01" && f.bloque === "b1" && f.severidad === "aviso"));
});

test("2 · PNG dimension bounds apply to the rendered bytes", async () => {
  const { default: sharp } = await import("sharp");
  for (const [width, height, ok] of [
    [8, 160, true],
    [160, 8, true],
    [7, 7, false],
    [161, 8, false],
    [8, 161, false],
  ] as const) {
    const image = sharp({ create: { width, height, channels: 3, background: "white" } });
    assert.equal(validArtworkPng(await image.png().toBuffer()), ok);
    assert.equal(validArtworkPng(await image.jpeg().toBuffer()), false);
  }
});

test("2 · browser output must be a PNG and failed conversions are retried after expiry", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const { default: sharp } = await import("sharp");
  const img = sharp({ create: { width: 24, height: 24, channels: 3, background: "white" } });
  const png = "data:image/png;base64," + (await img.png().toBuffer()).toString("base64");
  const jpeg = (await img.jpeg().toBuffer()).toString("base64");
  const outputs = ["data:image/jpeg;base64," + jpeg, "data:image/png;base64," + jpeg, png];
  const launches = t.mock.method(chromium, "launch", async () => ({
    newPage: async () => ({
      route: async () => {},
      setContent: async () => {},
      evaluate: async (_: unknown, src?: string) => (src ? outputs.shift() : undefined),
    }),
    close: async () => {},
  }));
  const src = svg('viewBox="0 0 24 24"');
  assert.deepEqual(await embedArtwork({ one: src }), {});
  t.mock.timers.tick(600_000);
  assert.deepEqual(await embedArtwork({ one: src }), {});
  t.mock.timers.tick(600_000);
  const [one, two] = await Promise.all([embedArtwork({ one: src }), embedArtwork({ two: src })]);
  assert.equal(one.one, png);
  assert.equal(two.two, png);
  assert.equal((await embedArtwork({ three: src })).three, png);
  assert.equal(launches.mock.callCount(), 3);
});

test("follow-up 1 · oversize stored HTML leaves the other slides readable and printable", (t) => {
  const log = t.mock.method(console, "warn", () => {});
  for (const html of ["private".repeat(6000), "<div>".repeat(25) + "private"]) {
    const old = structuredClone(page);
    old.slides[10]!.blocks[0]!.html = html;
    const safe = safePage(old);
    assert.equal(safe.slides[10]!.blocks[0]!.html, "");
    assert.deepEqual(safe.slides[2], page.slides[2]);
    assert.equal(old.slides[10]!.blocks[0]!.html, html);
    for (const mode of ["read", "print"] as const) {
      const view = renderStudyDocument(old, { mode, slides: ["s11", "s12"] });
      assert.ok(view.includes(page.slides[11]!.title));
      assert.doesNotMatch(view, /private|limite_campo|study_snapshot/);
    }
    assert.ok(problems(html).some((f) => f.id === "limite_campo"));
  }
  assert.equal(log.mock.callCount(), 6);
  assert.doesNotMatch(JSON.stringify(log.mock.calls), /private/);
});

test("follow-up 2 · free text accepts metric units but still detects fractions and stray superscripts", () => {
  for (const html of ["Área en m² y km²", "cm&sup2; o m&#179;", "m³", "Figura ①"]) {
    const d = doc();
    d.page.slides[0]!.blocks = [free(html)];
    assert.equal(inspect(d, source).page?.slides[0]!.blocks[0]!.html, html);
  }
  for (const value of ["¼", "¾", "⅓", "⅞", "↉", "²", "⁷", "spam²", "mm²", "m½", "cm²³"])
    assert.ok(
      problems(value).some((f) => f.id === "limite_campo" && f.bloque === "b1"),
      value,
    );
});

test("follow-up 3 · a dash in HTML gives exactly one actionable finding at its block", () => {
  for (const dash of ["—", "&mdash;", "&#8212;"]) {
    const list = problems("<p>Uno " + dash + " dos</p>").filter((f) => f.lamina === "s01");
    assert.deepEqual(
      list.map((f) => [f.id, f.bloque, f.arreglo]),
      [["em_dash", "b1", "Divide la frase sin raya larga."]],
    );
  }
});

test("follow-up 4 · resolution keeps independent checks without duplicate blocking references", () => {
  const d = doc();
  d.page.slides[0]!.blocks = [free("42")];
  d.page.slides[0]!.image = "a_999999999999";
  d.page.slides[1]!.title = "{{ref:q_999999999999.mentions}}";
  d.findings.claims[0]!.refs.push("q_999999999999.mentions");
  const list = inspect(d, source).findings;
  assert.ok(list.some((f) => f.id === "cifra_tecleada"));
  const refs = list.filter((f) => f.id === "ref_resuelve");
  assert.deepEqual(
    refs.map((f) => [f.lamina, f.severidad]),
    [
      ["s01", "aviso"],
      ["s02", "bloquea"],
      ["h1", "bloquea"],
    ],
  );
});

test("follow-up 5 · one pass locates page schema, blocks, story scenes and both nested references", () => {
  const d = doc();
  d.page.slides[0]!.blocks = [free("42")];
  d.page.slides[1]!.title = "";
  d.page.slides[9]!.blocks[0]!.id = "invalid";
  const [a, b, c, split] = d.stories!.stories;
  a!.title = "{{ref:q_999999999999.mentions}}";
  Object.assign(b!.scenes[1]!, { spec: { block: "s99/b1" } });
  Object.assign(b!.scenes[2]!, { text: "Una cita ausente" });
  Object.assign(c!.scenes[3]!, { text: "x".repeat(141) });
  const scene = split!.scenes[0]!;
  assert.ok(scene.type === "split");
  scene.left.value.field = scene.right.value.field = "missing";
  const { page: resolved, stories, findings } = inspect(d, source, true);
  assert.ok(!resolved && !stories);
  for (const issue of findings) findingSchema.parse(issue);
  const at = (location: string, block?: string) => findings.filter((f) => f.lamina === location && f.bloque === block);
  assert.ok(at("s01", "b1").some((f) => f.id === "limite_campo"));
  assert.ok(at("s02").some((f) => f.id === "limite_campo" && /title/.test(f.detalle)));
  assert.ok(at("s10", "invalid").some((f) => f.id === "limite_campo"));
  assert.ok(at("a").some((f) => f.id === "ref_resuelve" && /title/.test(f.detalle)));
  assert.ok(at("s03", "b/2").some((f) => f.id === "ref_resuelve"));
  assert.ok(at("s05", "b/3").some((f) => f.id === "ref_resuelve"));
  assert.ok(at("s08", "c/4").some((f) => f.id === "limites_escena"));
  assert.equal(at("s06", "d/1").length, 2);
  for (const field of ["left", "right"]) assert.ok(at("s06", "d/1").some((f) => f.detalle.includes(field)));
  assert.ok(!findings.some((f) => f.lamina === "pagina" && f.id === "ref_resuelve"));
});

test("follow-up 6 · failed bytes share a ten-minute cooldown across keys, independent of siblings", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const launches = t.mock.method(chromium, "launch", async () => {
    throw Error("timeout");
  });
  const src = svg('width="77" height="77"');
  await Promise.all([embedArtwork({ a: src }), embedArtwork({ b: src })]);
  t.mock.timers.tick(599_999);
  assert.deepEqual(await embedArtwork({ c: src }), {});
  assert.equal(launches.mock.callCount(), 1);
  await embedArtwork({ c: svg('width="79" height="79"') });
  assert.equal(launches.mock.callCount(), 2);
  t.mock.timers.tick(1);
  await embedArtwork({ d: src });
  assert.equal(launches.mock.callCount(), 3);
});
