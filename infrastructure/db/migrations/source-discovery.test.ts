import test from "node:test";
import assert from "node:assert/strict";
import { decide, revert, type Channel } from "../source-discovery";
const channel = (): Channel => ({
  network: "x",
  versions: [{ terms: ["Nube"], backup: false, reason: "brief" }],
  tested: [],
  pending: [],
});
test("an unproductive network changes recipe once and keeps the original query", () => {
  const c = channel(),
    dry = { fresh: 0, relevant: 0, texts: [] };
  assert.equal(decide(c, dry), "retry");
  assert.deepEqual(c.versions.at(-1), { terms: ["Nube"], backup: true, reason: "low_yield" });
  assert.equal(decide(c, dry), "continue");
  assert.equal(c.versions.length, 2);
});
test("an irrelevant sample never enters the query and is not bought again", () => {
  const c = channel();
  assert.equal(decide(c, { fresh: 8, relevant: 1, texts: ["Noise"] }, "#ruido", "cooccurrence"), "reject");
  assert.equal(c.versions.length, 1);
  assert.deepEqual(c.tested, ["#ruido"]);
});
test("a revert appends the selected query without editing history or accepting stale commands", () => {
  const c = channel();
  decide(c, { fresh: 8, relevant: 6, texts: [] }, "#nueva", "cooccurrence");
  revert(c, 1, 2);
  assert.deepEqual(
    c.versions.map((v) => v.terms),
    [["Nube"], ["Nube", "#nueva"], ["Nube"]],
  );
  assert.throws(() => revert(c, 1, 2));
});

import { vocabulary, candidate, collection, queryFor } from "../source-discovery";
test("relevance overrides names and high background frequency, and rejected terms stay out", () => {
  const c = channel();
  decide(c, { fresh: 1, relevant: 0, texts: [] }, "#ruido");
  assert.equal(candidate(c, "#Ruido", "repeat"), false);
  const { include, exclude } = vocabulary(
    [
      { text: "Nube merengue", relevance: "unrelated" },
      { text: "Nube merengue", relevance: "spam" },
      { text: "#helado paisajes", relevance: "relevant" },
      { text: "#helado paisajes", relevance: "relevant" },
    ],
    Array(20).fill({ text: "paisajes" }),
    ["Nube"],
  );
  assert.deepEqual(
    include.map((v) => v.term),
    ["#helado"],
  );
  assert.deepEqual(
    exclude.map((v) => v.term),
    ["merengue"],
  );
  assert.equal(queryFor("instagram", "Nube blanca"), "#Nubeblanca");
  assert.equal(
    collection({ networks: ["google_maps"], history_months: ["m24"] }, "Example", "es-MX").channels[0]?.network,
    "maps",
  );
});

import { sourceGrant } from "../source-processing";
test("editorial interpretation uses the narrowest current allowance, never an open grant", () => {
  assert.equal(sourceGrant([null, null, null]), null);
  assert.equal(sourceGrant([300, "0", 400]), null);
  assert.equal(sourceGrant(["200", "127", 300]), 127);
});
