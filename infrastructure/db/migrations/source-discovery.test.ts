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
  const {changedAt,...change}=c.versions.at(-1)!;
  assert.ok(changedAt && Number.isFinite(Date.parse(changedAt)));
  assert.deepEqual(change, { terms: ["Nube"], backup: true, reason: "low_yield", added: [] });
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

import { nextSteps, type Capture } from "../source-discovery";
test("brief validation shares the strict collection format", () => {
  assert.throws(() => collection({ history_months: 3, keywords: ["x"] }, "Marca", "es-MX"));
  assert.throws(() => collection({ networks: ["x", "x"] }, "Marca", "es-MX"));
});
test("a network uses at most thirty brief terms and twenty adopted terms", () => {
  const c = collection(
    { networks: ["x"], keywords: Array.from({ length: 40 }, (_, i) => "t" + i).join(",") },
    "Nube",
    "es-MX",
  ).channels[0]!;
  assert.equal(c.versions[0]!.terms.length, 30);
  for (let n = 0; n < 21; n++) decide(c, { fresh: 5, relevant: 4, texts: [] }, "added" + n);
  assert.equal(c.versions.at(-1)!.terms.length, 50);
  assert.equal(candidate(c, "extra", "sample"), false);
});
test("a candidate needs five new rows and a strict majority", () => {
  assert.equal(decide(channel(), { fresh: 4, relevant: 4, texts: [] }, "term"), "reject");
  assert.equal(decide(channel(), { fresh: 5, relevant: 3, texts: [] }, "term"), "continue");
});
test("a productive page of duplicates avoids the fallback", () => {
  const p = { raw: 6, fresh: 0, relevant: 0, texts: [] };
  assert.equal(decide(channel(), p), "continue");
});
test("a failed term backs off three times, then leaves the window incomplete", () => {
  const plan = { channels: [channel()], windows: [{ from: "2026-01-01", until: "2026-01-31" }], language: "es" };
  const runs: Capture[] = [];
  for (let n = 0; n <= 3; n++) {
    const step = nextSteps(plan, runs)[0];
    assert.ok(step);
    if (n) assert.equal(step.retry, n);
    runs.push({ id: String(n), status: "failed", reason: "server", step });
  }
  assert.deepEqual(nextSteps(plan, runs), []);
});

test("the approved market drives sampling across networks, independently of the editor language", () => {
  for (const [markets, locale, language] of [
    ["México", "en-US", "es"], ["Mexico", "en-US", "es"], ["MX", "en-US", "es"],
    ["es-MX", "en-US", "es"], ["Colombia", "en-US", "es"], ["US", "es-MX", "en"],
    ["Estados Unidos", "es-MX", "en"], ["Brasil", "en-US", "pt"], ["", "es-MX", "es"],
    ["MX, US", "en-US", "en"], ["Sin definir", "en-US", "en"],
  ] as const) {
    const config = collection({ markets, networks: ["x", "google_maps"] }, "Demo", locale);
    const steps = nextSteps({ ...config, windows: [{ from: "2026-01-01", until: "2026-01-31" }] }, []);
    assert.deepEqual(steps.map(s => s.language), [language, language], markets);
  }
});

test("automatic candidates need focus, brief language and a category or approved query anchor", () => {
  const batch = ["about","about","passing","other_sense","about","about"].map((focus,i)=>({
    focus,language:i>=4?"en":"es",text:"Nube "+(i<2?
      "cosas vingadores joke logistics #Benito #nubehorno panadería hola":i<4?"#nubemuseo":"#nubeenglish")
  }));
  const {include}=vocabulary(batch,[],["Nube"],{language:"es",lexicon:["panadería","cosas"]});
  assert.deepEqual(include.map(x=>x.term).sort(),["#nubehorno","panadería"]);
});

test("TikTok prioritizes the observed share in the brief language without removing terms", async () => {
  const { prioritizeTikTok }=await import("../source-discovery");
  const terms=["Mixed","Unseen","Local","Other"];
  const rows=[
    {term:"Mixed",received:10,matches:2},{term:"Local",received:7,matches:6},
    {term:"Mixed",received:2,matches:2},{term:"Other",received:5,matches:0},
  ];
  assert.deepEqual(prioritizeTikTok(terms,rows),["Local","Mixed","Unseen","Other"]);
  assert.deepEqual(prioritizeTikTok(terms,[]),terms);
  assert.deepEqual(terms,["Mixed","Unseen","Local","Other"]);
});
