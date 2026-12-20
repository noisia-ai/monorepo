import React from "react";
Object.assign(globalThis, { React });
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright";
import { syntheticDocument, syntheticResolvedPage, syntheticResolvedStories } from "../study-spec/fixtures";
import { approvalMode, type Rule } from "../study-spec/theme";
import { resolvedPageSchema } from "../study-spec/resolved";
import { assertClientSafe } from "../study-spec/privacy";
import { styleRuntime } from "./index";
import { gatesFor, bindRules, ruleGates } from "./gates";
import { checkedRule } from "./rules";
import { prepareRevision, resolveStyle, type Snapshot } from "./layers";
import { suggestStyle, type Services } from "./config-agent";
import { background } from "./backgrounds";
import { allowedUrl, cleanSvg, loadSvg, logoCandidates } from "./logo";
import { icon } from "./icons";

const org: Snapshot = {
  layer: "organizacion",
  tokens: { logo: "ninguno", firma: "Agencia Sintética", palette: { up: "#225599" } },
  locks: ["logo", "firma", "palette.up"],
  rules: [],
  revision: 1,
};
const brand: Snapshot = {
  layer: "marca",
  tokens: { logo: "noisia", firma: "Marca Sintética", palette: { up: "#777777" } },
  rules: [],
  revision: 1,
};
const sql = readFileSync(
  join(import.meta.dirname, "../../../../../infrastructure/db/migrations/0391_study_style_layers.sql"),
  "utf8",
);
const seed = (JSON.parse(sql.split("'Study defaults','")[1]!.split("');")[0]!) as unknown[]).map((r) =>
  checkedRule.parse(r),
);
const input = {
  document: syntheticDocument,
  resolved: syntheticResolvedPage,
  stories: syntheticResolvedStories,
  role: "client" as const,
};
function rule(gate: string, params: Record<string, unknown> = {}): Rule {
  return { id: gate, layer: "noisia", status: "aprobada", text: "Study rule", check: { kind: "gate", gate, params } };
}
test("live runtime registers six handlers and gates without loading credentials", async () => {
  const live = styleRuntime(async () => {
    throw Error("unavailable");
  });
  assert.deepEqual(Object.keys(live.styleTools).sort(), [
    "estilo.tema",
    "fondo.generar",
    "icono.buscar",
    "imagen.generar",
    "logo.buscar",
    "reglas.proponer",
  ]);
  assert.equal(live.ruleGates.length, 1);
  const scope = { organizationId: "a", brandId: "b", actorId: "team", studyId: "study" };
  await assert.rejects(styleRuntime(undefined).loadStudyTheme(scope), /unavailable/);
  await assert.rejects(live.studyRules(scope), /unavailable/);
});
test("locked white label survives the full resolved page and story boundary", () => {
  const { theme } = resolveStyle([brand, org]);
  assert.equal(theme.palette.up, "#225599");
  assert.throws(() => prepareRevision([org], "marca", { tokens: { logo: "noisia" } }), /locked/);
  const resolved = resolvedPageSchema.parse({ ...input.resolved, theme });
  const stories = structuredClone(input.stories);
  const document = structuredClone(input.document);
  for (const surface of [stories, document.stories])
    for (const story of surface?.stories ?? []) {
      for (const scene of story.scenes) if (scene.type === "closing") scene.signature = theme.firma;
    }
  assertClientSafe(resolved);
  assert.doesNotMatch(JSON.stringify([resolved, stories]), /noisia/i);
  const r = rule("logo_noisia_ausente");
  const hits: string[][] = [];
  bindRules(resolved.theme, [r], (ids) => hits.push(ids));
  assert.deepEqual(ruleGates[0]!({ ...input, document, resolved, stories }), []);
  assert.equal(gatesFor([r])[0]!(input)[0]!.id, "regla:logo_noisia_ausente");
  assert.equal(ruleGates[0]!({ ...input, resolved })[0]!.severidad, "bloquea");
  assert.deepEqual(hits, [["logo_noisia_ausente"]]);
  assert.throws(() => ruleGates[0]!(input), /required/);
  assert.equal(
    Reflect.apply(gatesFor([r])[0]!, null, [{ document, resolved, stories, exports: [{ signature: "Noisia" }] }])
      .length,
    1,
  );
});
test("seed defaults and approval changes", () => {
  assert.equal(seed.length, 4);
  assert.equal(gatesFor(seed).length, 2);
  assert.equal(approvalMode(seed, "plan"), "automatico");
  const changed: Rule = {
    ...seed.find((r) => r.id === "aprobacion")!,
    check: { kind: "limit", params: { plan: "una_vez", tres_frases: "una_vez" } },
  };
  assert.equal(approvalMode([changed], "plan"), "una_vez");
  assert.equal(gatesFor([changed])[0]!(input).length, 1);
  assert.deepEqual(gatesFor([seed.find((r) => r.id === "aprobacion")!])[0]!(input), []);
  assert.throws(() => checkedRule.parse({ ...changed, layer: "marca" }));
});
test("rules give a named finding and advice never blocks", () => {
  for (const r of [
    rule("max_laminas", { max: 5 }),
    rule("min_laminas", { min: 15 }),
    rule("palabras_vetadas", { words: ["elegir"] }),
    rule("fuentes_minimas", { min: 2 }),
    rule("cierre_con_recomendaciones"),
  ])
    assert.equal(gatesFor([r])[0]!(input)[0]?.id, "regla:" + r.id);
  for (const r of [
    rule("max_laminas", { max: 20 }),
    rule("min_laminas", { min: 5 }),
    rule("palabras_vetadas", { words: ["qwertyuiop"] }),
    rule("fuentes_minimas", { min: 1 }),
  ])
    assert.deepEqual(gatesFor([r])[0]!(input), []);
  assert.throws(() => checkedRule.parse(rule("made_up")));
  assert.throws(() => prepareRevision([org], "marca", { tokens: { palette: { ink: "#eeeeee" } } }), /contrast/);
});
test("each recommendation needs its own precedent or open territory", () => {
  const gate = gatesFor([rule("cierre_con_recomendaciones")])[0]!;
  const resolved = structuredClone(input.resolved);
  const block = resolved.slides.at(-2)!.blocks[0]!;
  block.component = "recommendations";
  block.text = {
    label_1: "Avisar",
    body_1: "Precedente en las entregas",
    label_2: "Acortar la espera",
    body_2: "Probar hoy",
  };
  assert.equal(gate({ ...input, resolved }).length, 1);
  block.text.body_2 = "Terreno libre";
  assert.deepEqual(gate({ ...input, resolved }), []);
  resolved.slides.at(-1)!.blocks[0]!.text.answer = "Primera frase. Segunda frase.";
  assert.equal(gate({ ...input, resolved }).length, 1);
});
test("configuration returns only a proposal, rejects invalid layers, locks and contrast and pays at most once per dispatch", async () => {
  let calls = 0,
    receipts = 0;
  let change: unknown = { tokens: { palette: { ink: "#112244" } } };
  const env = { ANTHROPIC_API_KEY: "synthetic", NOISIA_STUDY_STYLE_AGENT_CAP_MICRO_USD: "300000" };
  const services: Services = {
    env,
    billing: {
      reserve: async (c) => {
        if (c.reserve > c.cap) throw Error("cap");
        return "id";
      },
      settle: async (_, n) => {
        receipts++;
        assert.equal(n, 120);
      },
    },
    fetch: async (_, init) => {
      calls++;
      const { model } = JSON.parse(String(init?.body));
      assert.equal(model, "claude-sonnet-5-5");
      return Response.json({
        model,
        stop_reason: "end_turn",
        usage: { input_tokens: 10, output_tokens: 10 },
        content: [
          {
            type: "text",
            text: JSON.stringify({ capa: "marca", explicacion: "Cambiar colores", ejemplos: [], cambios: change }),
          },
        ],
      });
    },
  };
  const ask = () => suggestStyle(services, [org], "marca", "Cambia el color", "es-MX");
  assert.equal((await ask()).preview.theme.palette.ink, "#112244");
  change = { tokens: { firma: "Otra" } };
  await assert.rejects(ask(), /locked/);
  change = { tokens: { palette: { ink: "#eeeeee" } } };
  await assert.rejects(ask(), /contrast/);
  change = { rules: [rule("unsupported")] };
  await assert.rejects(ask());
  env.NOISIA_STUDY_STYLE_AGENT_CAP_MICRO_USD = "1";
  await assert.rejects(ask(), /cap/);
  assert.deepEqual([calls, receipts], [4, 4]);
});
test("external marks are bounded before parsing or navigation", async () => {
  const host = "marca.example";
  assert.throws(() => allowedUrl("https://otro.example/mark.svg", host));
  assert.throws(() => allowedUrl("https://127.0.0.1/mark.svg", "127.0.0.1"));
  await assert.rejects(
    loadSvg("https://marca.example/logo.svg", host, async () => new Response("a".repeat(524289))),
    /size/,
  );
  for (const tag of ["script", "foreignObject"]) await assert.rejects(cleanSvg("<svg><" + tag + "/></svg>"), /unsafe/);
  const card = { name: "Marca Sintética", domain: host, parent: "Agencia Sintética" };
  const fail = async () => new Response("missing", { status: 404 });
  assert.equal((await logoCandidates(card, fail, async () => "synthetic")).step, 2);
  assert.equal((await logoCandidates(card, fail, async (n) => (n === card.parent ? "synthetic" : undefined))).step, 3);
  assert.equal((await logoCandidates(card, fail, async () => undefined)).step, 4);
});
test(
  "official SVG is cropped in an isolated browser",
  { skip: process.env.NOISIA_STUDY_BROWSER !== "1" && !existsSync(chromium.executablePath()) },
  async () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect x="10" y="5" width="30" height="16"/></svg>';
    const result = await logoCandidates(
      { name: "Marca Sintética", domain: "marca.example" },
      async () => new Response(svg),
    );
    assert.equal(result.step, 1);
    const remote = await logoCandidates({ name: "Marca Sintética" }, async (url) => {
      if (url.pathname === "/w/api.php")
        return Response.json({
          query: { pages: [{ imageinfo: [{ url: "https://commons.wikimedia.org/synthetic.svg" }] }] },
        });
      return new Response(svg);
    });
    assert.equal(remote.source, "https://commons.wikimedia.org/synthetic.svg");
    assert.match(result.svg!, /viewBox="10 5 30 16"/);
    await assert.rejects(cleanSvg(svg.replace("<rect ", '<rect fill="url(https://other.example)" ')));
  },
);
test("local terms work in both languages and deterministic backgrounds vary by seed", () => {
  assert.equal(icon("Price", "#123456").svg, icon("precio", "#123456").svg);
  assert.equal(icon("reseñas", "#123456").meaning, icon("reviews", "#123456").meaning);
  assert.equal(icon("web", "#123456").family, "SignalSourceIcon");
  const style = resolveStyle([org]);
  assert.equal(background(style, 2), background(style, 2));
  assert.notEqual(background(style, 2), background(style, 3));
  assert.notEqual(background(style, 2), background({ ...style, settings: { seed: 50 } }, 2));
});
