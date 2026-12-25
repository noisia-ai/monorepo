import test from "node:test";
import assert from "node:assert/strict";
import { signalListeningBaseConfigurationV1, SIGNAL_STUDY_DEFAULT_TEMPLATE_V1 } from "@noisia/query-engine";
import { stepSignalStudyV1 } from "./signal-study-job";

test("checked study to private v1 output and both existing Studio projections, without providers", async () => {
  const proof = "after dinner";
  const keys = ["delivery", "hours", "service", "price"];
  const configuration = signalListeningBaseConfigurationV1({ category: "food", lexicon_terms: ["food"], candidate_language: "en", defined_topics: [] });
  const study = {
    id: "study", lease_token: "lease", status: "running", step: "checked", workspace_id: "workspace", base_map_id: "map",
    configuration_id: "configuration", lexicon_revision: 1, methodology: SIGNAL_STUDY_DEFAULT_TEMPLATE_V1,
    subject: { kind: "own_brand", name: "One", own_brand: "One", category: "food", competitors: ["Two", "Three"], alternatives: [] },
    cut: { language: "es-MX", quote_countries: ["MX"], voice: "individual", promotion_max: .5, start_at: null, end_at: null },
    state: { layer_sources: [{ motive: keys[0], layer: "personal", proof, root_id: "0" }] }, spent_micro_usd: 0,
  };
  const motives = keys.map(name => {
    const words = { name, definition: name + " reason" };
    return { motive_key: name, wording: { en: words, es: words }, layer: "personal", permission: "movable",
      layer_record: { proofs: [proof], votes: 3 } };
  });
  const roots = Array.from({ length: 62 }, (_, i) => ({
    root_id: String(i), target: i === 60 ? "competitor_brand_s02" : i === 61 ? "competitor_brand_s03" : "own_brand",
    direction: i < 30 || i === 60 ? "trigger" : "barrier", use: "literal", direction_probability: 1,
    author: "private person", engagement: i, category_focus: "about", country_source: "provider", country: i % 2 ? "MX" : "CL",
    language: i <= 3 ? "es" : "en", voice: "individual", url: "https://example.test/post/" + i, platform: "Web", published_at: "2026-12-01T00:00:00Z",
    text: "I can still pick up food after dinner because the shop stays open late on the way home from stop " + i
  }));
  const memberships = roots.map(({ root_id }, i) => ({ root_id, motive_key: keys[i < 60 ? Math.floor(i / 15) : 0] }));
  let written = "";
  const query = async (sql: string, params: unknown[] = []) => {
    const answer = (rows: unknown[]) => ({ rows, rowCount: rows.length });
    if (sql.includes("FROM signal_studies WHERE id=$1")) return answer([study]);
    if (sql.includes("FROM signal_listening_configurations")) return answer([{ configuration }]);
    if (sql.includes("FROM signal_listening_questions"))
      return answer((params[1] as string[]).map((question_digest, i) => ({ question_digest, id: String(i + 1) })));
    if (sql.startsWith("SELECT count(*)::int roots")) return answer([{ roots: roots.length }]);
    if (sql.startsWith("SELECT study_id,motive_key")) return answer(motives);
    if (sql.startsWith("SELECT item.root_id,direction.choice")) return answer(roots);
    if (sql.startsWith("SELECT item.root_id,motive.motive_key")) return answer(memberships);
    if (sql.startsWith("SELECT coalesce(a.country")) return answer(["CL", "MX"].map(country => ({ country, mentions: 31 })));
    if (sql.startsWith("SELECT i.root_id,m.platform")) {
      assert.match(sql, /r.metrics AND r.evidence AND r.llm AND r.text_valid/);
      assert.match(sql, /voice.input_sha=decode/);
      assert.deepEqual(params.slice(0, 2), ["workspace", "map"]);
      return answer(roots);
    }
    if (sql.startsWith("SELECT root_id,concept_key")) return answer(roots.map(({ root_id }) => ({ root_id, topic_key: "food" })));
    if (sql.startsWith("UPDATE signal_studies SET status")) written = String(params[4]);
    return answer([{}]);
  };
  const database = { query, connect: async () => ({ query, release() {} }) } as never;
  assert.equal(await stepSignalStudyV1({ database, study: study as never, agent: async () => assert.fail("paid step") }), "done");
  const output = JSON.parse(written);
  assert.equal(output.contract_version, "signal-study-output-v1");
  assert.deepEqual(output.features.sort(), ["both_directions", "layer_proofs", "quotes_by_country", "quotes_v2", "subjects", "topic_direction"]);
  assert.equal(output.subjects.length, 3);
  const first = output.motives[0];
  assert.equal(first.by_subject.s01.mentions, 15);
  assert.equal(first.by_subject.s02.trigger, 1);
  assert.equal(first.by_subject.s03.barrier, 1);
  assert.equal(first.layer_proofs[0].url, roots[0]!.url);
  assert.deepEqual(first.verbatims.slice(0,4).map((v: {engagement:number}) => v.engagement), [3,1,2,0]);
  assert.equal(first.verbatims[4].language_fallback, true);
  assert.equal(first.verbatims[0].author, "private person");
  assert.equal(output.verbatims_by_country.MX.delivery[0].country, "MX");
  assert.equal(output.topic_direction[0].trigger, 30);
  assert.equal(output.topic_direction[0].barrier, 30);
  const load = (file: string) => import(new URL("../../../../apps/studio/src/lib/" + file, import.meta.url).href);
  const { finishedStudiesForClient } = await load("data-os/signal-study-api.ts");
  const { measure } = await load("study-preview/evidence.ts");
  const project = (data: unknown) => finishedStudiesForClient([{ ...study, output: data, status: "completed" }]);
  const preview = (data: unknown) => measure({ output: data, originals: roots, collected: 62, cut: "cut", questions: ["Why?"] }, "en-US");
  const old = JSON.parse(written);
  for (const key of ["features", "subjects", "topic_direction", "verbatims_by_country"]) delete old[key];
  for (const m of old.motives) {
    for (const key of ["by_subject", "dominant_direction", "layer_proofs"]) delete m[key];
    for (const v of m.verbatims) for (const key of Object.keys(v))
      if (!["quote", "url", "platform", "published_at"].includes(key)) delete v[key];
  }
  assert.equal(project(output).studies[0].output.motives.length, 4);
  assert.deepEqual(project(output), project(old));
  assert.deepEqual(preview(output), preview(old));
  assert.doesNotMatch(JSON.stringify([project(output), preview(output)]), /private person|root_ref|votes|spent_micro_usd|layer_record/);
});
