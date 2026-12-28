import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { compileSignalStudyAxesV1, signalListeningBaseConfigurationV1, signalStudyDirectionLineV1, SIGNAL_STUDY_DEFAULT_TEMPLATE_V1, SIGNAL_STUDY_TB_TEMPLATE_V3_12,
  SIGNAL_STUDY_TB_TEMPLATE_V3_13 } from "@noisia/query-engine";
import { createSignalStudySourceV1, readSignalStudyAxesV1, readSignalStudyMembershipsV1, signalStudyRulesOfV1, type SignalStudyCutV1, type SignalStudyV1 } from "./signal-study";

/**
 * A study of a brand whose subject is a matter of public debate asks support and opposition in place of the question
 * of direction, and everything that reads the direction reads the two answers as one. A study of consumers runs the
 * statements it always ran.
 */
type Call = { sql: string; params: unknown[] };
const configuration = signalListeningBaseConfigurationV1({ category: "wind farms", lexicon_terms: ["wind farm"], candidate_language: "en", defined_topics: [] });
const cut: SignalStudyCutV1 = { voice: "individual", promotion_max: 0.7, exclude_hashtag_only: true, require_category_lexicon: true, start_at: null, end_at: null };
const study = (stance: boolean, methodology = SIGNAL_STUDY_TB_TEMPLATE_V3_13): SignalStudyV1 => ({
  id: "00000000-0000-4000-8000-000000000001", workspace_id: "00000000-0000-4000-8000-000000000002", base_map_id: "00000000-0000-4000-8000-000000000003",
  configuration_id: "00000000-0000-4000-8000-000000000004", lexicon_revision: 7, name: "x", methodology: methodology as never, cut: stance ? { ...cut, stance: "position" } : cut,
  subject: { kind: "category", name: "The building of wind farms", category: "wind farms", own_brand: "wind farms", competitors: [], alternatives: [] },
  status: "running", step: "created", cap_micro_usd: 1, spent_micro_usd: 0, state: {}, output: null, error_code: null, receipt: {}, lease_token: null,
  created_at: "", started_at: null, completed_at: null });
/** A database that gives each question the id of its place among the questions it is asked for, from 11 up. */
function fake(kept: SignalStudyV1) {
  const calls: Call[] = [];
  const query = async (sql: string, params: unknown[] = []) => {
    calls.push({ sql, params });
    if(sql.startsWith("SELECT EXISTS(") && sql.includes("eligible CROSS JOIN LATERAL"))return {rows:[{missing:true}]};
    if (sql.includes("FROM signal_studies WHERE id=$1")) return { rows: [kept] };
    if (sql.includes("FROM signal_listening_configurations")) return { rows: [{ configuration }] };
    if (sql.includes("FROM signal_listening_questions")) return { rows: (params[1] as string[]).map((digest, index) => ({ id: String(11 + index), question_digest: digest })) };
    if (sql.includes("max(ordinal)")) return { rows: [{ last: 9000 }] };
    return { rows: [], rowCount: 0 };
  };
  return { calls, database: { query, connect: async () => ({ query, release: () => undefined }) } as never };
}
// Keep the original snapshot byte-for-byte except for the names of the logical readers.
const digest = (call: Call) => createHash("sha256").update(JSON.stringify([call.sql, call.params]).replaceAll("signal_map_items_v1","signal_mass_labeling_items")
      .replaceAll("signal_map_segments_v1","signal_mass_labeling_root_segments")
      .replaceAll("signal_map_attributes_v1","signal_mass_labeling_root_attributes")
      .replaceAll("signal_map_results_v1","signal_mass_labeling_results")).digest("hex");
const statement = (calls: Call[], start: string) => calls.find(call => call.sql.startsWith(start))!;
async function statements(kept: SignalStudyV1) {
  const pool = fake(kept); await readSignalStudyAxesV1(pool.database, kept);
  const members = fake(kept); await readSignalStudyMembershipsV1(members.database, kept);
  const motives = fake(kept);
  await (await createSignalStudySourceV1(motives.database, { id: "00000000-0000-4000-8000-0000000000ff", workspace_id: kept.workspace_id,
    plan: { planner: "study_motives_v1", study_id: kept.id, input_usd_per_mtok: 0.05, pass: 1 } as never })).next(50);
  return { pool: statement(pool.calls, "SELECT item.root_id,direction.choice direction"), members: statement(members.calls, "SELECT item.root_id,motive.motive_key"),
    motives: statement(motives.calls, "SELECT item.root_id,item.input_digest,item.text") };
}

test("a study of consumers reads its direction with the statements and parameters it always ran with, byte for byte", async () => {
  // Digests taken on develop before studies of position existed, with template r16b-v3.12. The template new studies are
  // made with gives the same ones: nothing of a study of consumers moved.
  const before = { pool: "37a09bba362f6d8434fb0a880f90461d993bc7578db51bc043b86449f0c8e73e", members: "4f9c44c2afe85c13ed174bd7ef3cc3ef4c3984a96ca3482f069c1976a7a28ebe", motives: "233f5bb7e870478cc0462b3e09dee0e262c16640bf1e5d5f3c9311a932f63420" };
  for (const template of [SIGNAL_STUDY_TB_TEMPLATE_V3_12, SIGNAL_STUDY_TB_TEMPLATE_V3_13, SIGNAL_STUDY_DEFAULT_TEMPLATE_V1]) {
    const now = await statements(study(false, template));
    // Check each workspace predicate separately; preserve the original consumer SQL fingerprint.
    let sql = now.pool.sql;
    for (const alias of ["direction", "target", "use_"]) {
      const scope = ` AND ${alias}.workspace_id=item.workspace_id`;
      assert.ok(sql.includes(scope));
      sql = sql.replace(scope, "");
    }
    assert.deepEqual({ pool: digest({ ...now.pool, sql }), members: digest(now.members), motives: digest(now.motives) }, before, template.version);
    for (const call of Object.values(now)) assert.match(call.sql, /JOIN signal_listening_answers direction ON direction\.question_id=/u);
  }
  assert.equal(SIGNAL_STUDY_DEFAULT_TEMPLATE_V1.named_targets, true);
  assert.deepEqual(signalStudyRulesOfV1(study(false)), SIGNAL_STUDY_TB_TEMPLATE_V3_13.rules);
});

test("a study of position reads support and opposition as one direction, wherever the direction is read", async () => {
  const kept = study(true), now = await statements(kept);
  // Questions in the order they are registered: support (as `direction`), target, use, opposition → ids 11, 12, 13, 14.
  const asked = compileSignalStudyAxesV1(kept.methodology, kept.subject, null, "position");
  assert.deepEqual(Object.keys(asked), ["direction", "target", "use", "opposition"]);
  const derived = "LATERAL (SELECT support.question_id,support.workspace_id,support.root_id,support.input_sha,"
    + "CASE WHEN support.probability>=0.6::real AND opposition.probability>=0.6::real THEN 'mixed' WHEN support.probability>=0.6::real THEN 'trigger' WHEN opposition.probability>=0.6::real THEN 'barrier' ELSE 'none' END choice,"
    + "CASE WHEN support.probability>=0.6::real AND opposition.probability>=0.6::real THEN LEAST(support.probability,opposition.probability) WHEN support.probability>=0.6::real THEN support.probability WHEN opposition.probability>=0.6::real THEN opposition.probability END probability "
    + "FROM signal_listening_answers support JOIN signal_listening_answers opposition ON opposition.question_id=14 AND opposition.root_id=support.root_id "
    + "AND opposition.workspace_id=support.workspace_id AND opposition.input_sha=support.input_sha "
    // Post by post, after the post: the planner may not start from the answers and work the cut out for each of them.
    + "WHERE support.question_id=11 AND support.root_id=item.root_id AND support.workspace_id=item.workspace_id OFFSET 0) direction ON direction.question_id=";
  for (const [name, call] of Object.entries(now)) {
    const sql = call.sql.replace(/\s+/gu, " ");
    assert.ok(sql.includes(`JOIN ${derived}`), `${name} reads the two answers`);
    assert.ok(sql.indexOf("JOIN signal_map_items_v1 item ") < sql.indexOf("JOIN LATERAL"), `${name} has the post before its two answers`);
    assert.equal(call.sql.includes("JOIN signal_listening_answers direction"), false, `${name} reads no question of direction`);
    assert.equal(call.sql.includes("direction.probabilities"), false, `${name} reads the probability of the side taken`);
    assert.ok(call.params.includes(11), `${name} joins on the question of support`);
  }
  // The line of the two questions is the line of every direction, and nothing below it is kept for discovery.
  const rules = signalStudyRulesOfV1(kept);
  assert.deepEqual(["trigger", "barrier", "mixed"].map(direction => signalStudyDirectionLineV1(rules, direction)), [0.6, 0.6, 0.6]);
  assert.equal(rules.direction_discovery_min_probability, undefined);
  assert.equal(rules.direction_probability_of, undefined);
  assert.deepEqual(now.members.params.slice(-2), [0.6, "{}"]);
  assert.deepEqual(now.motives.params.slice(-2), [0.6, "{}"]);
  // The rest of the rules are the template's.
  const { direction_min_probability: _line, ...rest } = rules, { direction_min_probability: _was, direction_min_probability_by: _by, direction_probability_of: _of,
    direction_discovery_min_probability: _discovery, ...template } = SIGNAL_STUDY_TB_TEMPLATE_V3_13.rules;
  assert.deepEqual(rest, template);
});

test("a study of position asks four questions of each post in one request, and one made with an older template cannot be of position", async () => {
  const kept = study(true), pool = fake(kept);
  const source = await createSignalStudySourceV1(pool.database, { id: "00000000-0000-4000-8000-0000000000ff", workspace_id: kept.workspace_id,
    plan: { planner: "study_axes_v1", study_id: kept.id, input_usd_per_mtok: 0.05, pass: 1 } as never });
  assert.equal(source.model, "jev-1.13.0");
  const registered = JSON.parse(statement(pool.calls, "INSERT INTO signal_listening_questions").params[2] as string) as Array<{ label: string; kind: string }>;
  assert.deepEqual(registered.map(question => [question.label.split(":").at(-1), question.kind]),
    [["position_support", "noul"], ["study_target", "choice"], ["study_use", "choice"], ["position_opposition", "noul"]]);
  await assert.rejects(readSignalStudyAxesV1(fake(study(true, SIGNAL_STUDY_TB_TEMPLATE_V3_12)).database, study(true, SIGNAL_STUDY_TB_TEMPLATE_V3_12)), /study_template_has_no_position/u);
});

test("the stance of the brand is frozen in the study when it is made, and only a template that knows how asks for position", () => {
  const source = readFileSync(new URL("./signal-study.ts", import.meta.url), "utf8");
  assert.match(source, /const position = Boolean\(template\.position_direction\) && \(await readSignalStudyStanceV1\(client, args\.workspace_id\)\)\.stance_kind === "position";/u);
  assert.match(source, /\.\.\.\(position \? \{ stance: "position" as const \} : \{\}\)/u);
  // A study counted again keeps the stance it was made with: its questions are compiled with the stance of its source.
  assert.match(source, /compileSignalStudyAxesV1\(template, source\.subject, source\.cut\.market, source\.cut\.stance\)/u);
  assert.match(source, /\["direction", "opposition", "target", "use", "market"\] as const/u);
});

test("pending probes keep their cut and question filters in a single unsorted EXISTS",async()=>{
  for(const position of [true,false]){
    const kept=study(position);
    for(const planner of ["study_axes_v1","study_motives_v1"]){
      const pool=fake(kept);
      const source=await createSignalStudySourceV1(pool.database,{id:kept.id,workspace_id:kept.workspace_id,
        plan:{planner,study_id:kept.id,input_usd_per_mtok:0.05,pass:1} as never});
      const n=pool.calls.length;
      assert.equal(await source.needsAnswers(),true);
      assert.equal(pool.calls.length,n+1);
      const call=pool.calls[n]!;
      assert.match(call.sql,/a.workspace_id=\$1 AND a.root_id=eligible.root_id/u);
      assert.match(call.sql,/a.input_sha=decode/u);
      assert.ok(!call.sql.includes("ORDER BY item.root_id LIMIT"));
      assert.equal(call.params[0],kept.workspace_id);
    }
  }
});
