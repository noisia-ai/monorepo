import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { cases, budget, profiles, evaluationModel } from "./conversaciones.mjs";

test("six profiles, distinct conversations and two independent judgments per case", () => {
  const rows = cases();
  assert.equal(new Set(rows.map(row => row.turns.map(t => t.send).join("|"))).size, rows.length);
  assert.equal(budget(rows).judgments,rows.length*2);
  assert.deepEqual(budget(rows.filter(row=>Number(row.id.split("-")[1])<=10)), {
    conversations: 60, judgments: 120, reviews: 40, nominalUSD: 11.98784, withMarginUSD: 15.59
  });
});

test("fixture state and judging criteria never become human instructions", () => {
  const study = cases().find(row => row.id === "estudio-03");
  assert.deepEqual(study.turns[1], { setup: "pausa", send: "Continuar" });
  assert.equal(study.turns[0].send, "Quiero el informe completo");
  assert.ok(cases().every(row => row.turns.every(t => !t.send.includes(row.criterion))));
});

test("reject missing or duplicate conversations and incomplete turns", () => {
  const text = readFileSync(new URL("../../docs/product/PROMPT_LOOPING/EVALUACION_AGENTES_CONVERSAN.md", import.meta.url), "utf8");
  assert.throws(() => cases(text.replace("alta-01", "alta-02")));
  assert.throws(() => cases(text.replace("cliente-10", "missing")));
  assert.throws(() => cases(text.replace(" → La cafetería de Monterrey", "")));
});

test("planning and the session contract keep the six pinned profile models", () => {
  assert.deepEqual(profiles.filter(p => evaluationModel(p) === "claude-opus-5-5"), ["estudio", "redactor"]);
  assert.throws(() => evaluationModel("unknown"));
});
