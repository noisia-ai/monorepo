import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { compileSignalPositionListeningV1, compileSignalStudyAxesV1, signalListeningBaseConfigurationV1, SIGNAL_STUDY_TB_TEMPLATE_V3_13 } from "@noisia/query-engine";
import { createSignalPositionDirectionSourceV1, requestSignalPositionDirectionV1 } from "./signal-position-direction";

type Call = { sql: string; params: unknown[] };
const workspace = "00000000-0000-4000-8000-000000000002", actor = "00000000-0000-4000-8000-000000000009", map = "00000000-0000-4000-8000-0000000000a1", config = "00000000-0000-4000-8000-0000000000c0";
const root = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const may = { workspace_status: "active", brand_status: "active", organization_status: "active", brand_same_organization: true, actor_status: "active",
  user_type: "noisia_internal", primary_role: "noisia_admin", same_organization: true, brand_access_level: null };
const configuration = signalListeningBaseConfigurationV1({ category: "wind farms", lexicon_terms: ["wind farm"], candidate_language: "en", defined_topics: [] });
const asked = compileSignalPositionListeningV1(configuration.model, configuration.category);
const SUPPORT = 71, OPPOSITION = 72;
/** A database that answers by the shape of the statement and keeps every statement it was sent. */
function store(route: (sql: string, params: unknown[]) => unknown[] | undefined) {
  const calls: Call[] = [];
  const query = async (text: string, params: unknown[] = []) => {
    const sql = text.replace(/\s+/gu, " ").trim(); calls.push({ sql, params });
    const rows = route(sql, params) ?? (sql.includes("brand_same_organization") ? [may] : sql.startsWith("SELECT configuration FROM") ? [{ configuration }]
      : sql.startsWith("SELECT id::text,question_digest FROM signal_listening_questions")
        ? [{ id: String(SUPPORT), question_digest: asked.support.question_digest }, { id: String(OPPOSITION), question_digest: asked.opposition.question_digest }] : []);
    return { rows, rowCount: rows.length || 1 };
  };
  return { calls, database: { query, connect: async () => ({ query, release: () => undefined }) } as never };
}
const ofPosition = (sql: string) => sql.includes("FROM signal_study_stances")
  ? [{ stance_kind: "position", provenance: "human", set_by_user_id: actor, updated_at: "2026-12-12 00:00:00+00" }] : undefined;
const finishedLoop = (sql: string) => ofPosition(sql) ?? (sql.startsWith("SELECT base_map_id,configuration_id,lexicon_revision FROM signal_listening_cycles")
  ? [{ base_map_id: map, configuration_id: config, lexicon_revision: 3 }] : undefined);

test("the two questions of the screens are the ones a study of the brand's category asks, so a mention has one answer", () => {
  const study = compileSignalStudyAxesV1(SIGNAL_STUDY_TB_TEMPLATE_V3_13, { kind: "category", name: "wind farms", category: "wind farms", own_brand: "Brand One", competitors: ["Other"], alternatives: [] }, null, "position");
  assert.equal(asked.support.question_digest, study.direction.question_digest);
  assert.equal(asked.opposition.question_digest, study.opposition!.question_digest);
  assert.deepEqual([asked.support.kind, asked.opposition.kind, asked.support.label, asked.opposition.label], ["noul", "noul", "listening:position_support", "listening:position_opposition"]);
  // A study of another subject asks other questions: their answers are never taken for these.
  const other = compileSignalStudyAxesV1(SIGNAL_STUDY_TB_TEMPLATE_V3_13, { kind: "category", name: "The building of wind farms", category: "wind farms", own_brand: "x", competitors: [], alternatives: [] }, null, "position");
  assert.notEqual(asked.support.question_digest, other.direction.question_digest);
});

test("the pass is queued for a brand of position on the population of its last finished loop, once, with its cap fixed", async () => {
  const db = store(sql => finishedLoop(sql) ?? (sql.startsWith("INSERT INTO signal_listening_runs") ? [{ id: "run-1" }] : undefined));
  assert.deepEqual(await requestSignalPositionDirectionV1({ database: db.database, workspace_id: workspace, actor_user_id: actor, cap_micro_usd: 2_000_000, idempotency_key: "position-1" }),
    { run_id: "run-1", replayed: false });
  const insert = db.calls.find(call => call.sql.startsWith("INSERT INTO signal_listening_runs"))!, plan = JSON.parse(insert.params[2] as string);
  assert.match(insert.sql, /VALUES\(\$1,\$2,'listening',\$3::jsonb,\$4,\$5,jsonb_build_object\('idempotency_key',\$6::text\)\)/u);
  assert.deepEqual(plan, { planner: "position_direction_v1", configuration_id: config, map_id: map, lexicon_revision: 3, input_usd_per_mtok: plan.input_usd_per_mtok,
    contract_version: "signal-position-direction-v1" });
  assert.deepEqual(insert.params.slice(3), [2_000_000, actor, "position-1"]);
  const pilot = store(sql => finishedLoop(sql) ?? (sql.startsWith("INSERT INTO signal_listening_runs") ? [{ id: "run-2" }] : undefined));
  await requestSignalPositionDirectionV1({ database: pilot.database, workspace_id: workspace, actor_user_id: actor, cap_micro_usd: 50_000, idempotency_key: "position-pilot", roots: [root(2), root(1), root(2)] });
  assert.deepEqual(JSON.parse(pilot.calls.find(call => call.sql.startsWith("INSERT INTO signal_listening_runs"))!.params[2] as string).roots, [root(1), root(2)]);
  const again = store(sql => sql.includes("plan->>'planner'='position_direction_v1' AND receipt->>'idempotency_key'=$2") ? [{ id: "run-1" }] : undefined);
  assert.deepEqual(await requestSignalPositionDirectionV1({ database: again.database, workspace_id: workspace, actor_user_id: actor, cap_micro_usd: 2_000_000, idempotency_key: "position-1" }),
    { run_id: "run-1", replayed: true });
  assert.equal(again.calls.some(call => call.sql.startsWith("INSERT")), false);
});

test("the pass is not queued for a brand of consumers, without a finished loop, over another run, without permission or with a cap out of range", async () => {
  const request = (database: never, change: Record<string, unknown> = {}) => requestSignalPositionDirectionV1({ database, workspace_id: workspace, actor_user_id: actor,
    cap_micro_usd: 2_000_000, idempotency_key: "position-1", ...change });
  // Nobody marked the brand: it is a brand of consumers, and nothing is asked or paid for.
  const consumers = store(sql => sql.startsWith("SELECT base_map_id") ? [{ base_map_id: map, configuration_id: config, lexicon_revision: 3 }] : undefined);
  await assert.rejects(request(consumers.database), (error: Error & { code?: string; status?: number }) => error.code === "position_direction_brand_is_not_of_position" && error.status === 409);
  assert.equal(consumers.calls.some(call => call.sql.startsWith("INSERT")), false);
  await assert.rejects(request(store(ofPosition).database), /position_direction_map_required/u);
  const busy = store(sql => finishedLoop(sql) ?? (sql.includes("status IN('queued','running')") ? [{ ok: 1 }] : undefined));
  await assert.rejects(request(busy.database), /listening_run_active/u);
  assert.equal(busy.calls.some(call => call.sql.startsWith("INSERT")), false);
  const viewer = store(sql => sql.includes("brand_same_organization") ? [{ ...may, user_type: "client", primary_role: "client_viewer", brand_access_level: "viewer" }] : finishedLoop(sql));
  await assert.rejects(request(viewer.database), /listening_forbidden/u);
  for (const change of [{ cap_micro_usd: 9_999 }, { cap_micro_usd: 0.5 }, { idempotency_key: "short" }, { roots: [] }, { roots: ["not-an-id"] }]) {
    await assert.rejects(request(store(finishedLoop).database, change), /position_direction_(cap|request)_invalid/u);
  }
});

test("each mention of the category is asked what it lacks, a comment with its publication in front, as a study asks it", async () => {
  const plan = { planner: "position_direction_v1", configuration_id: config, map_id: map, lexicon_revision: 3, input_usd_per_mtok: 0.05, contract_version: "signal-position-direction-v1" };
  const sha = (n: number) => String(n).repeat(64).slice(0, 64), digest = (n: number) => `sha256:${sha(n)}`;
  const page = [
    { ordinal: 1, root_id: root(1), input_digest: digest(1), text: "a post", parent: null },
    { ordinal: 2, root_id: root(2), input_digest: digest(2), text: "a comment", parent: "  The   publication it replies to  " },
    { ordinal: 3, root_id: root(3), input_digest: digest(3), text: "answered for what it reads now", parent: null },
    { ordinal: 4, root_id: root(4), input_digest: digest(4), text: "a study asked its support", parent: null },
    { ordinal: 5, root_id: root(5), input_digest: digest(5), text: "answered for another reading", parent: null },
  ];
  const answers = [
    { root_id: root(3), question_id: String(SUPPORT), input_sha: sha(3) }, { root_id: root(3), question_id: String(OPPOSITION), input_sha: sha(3) },
    { root_id: root(4), question_id: String(SUPPORT), input_sha: sha(4) },
    { root_id: root(5), question_id: String(SUPPORT), input_sha: sha(9) }, { root_id: root(5), question_id: String(OPPOSITION), input_sha: sha(9) },
  ];
  const db = store((sql, params) => sql.startsWith("SELECT item.ordinal,item.root_id::text root_id,item.input_digest,item.text") ? (params[2] === 0 ? page : [])
    : sql.startsWith("SELECT root_id::text root_id,question_id::text") ? answers : undefined);
  const source = await createSignalPositionDirectionSourceV1(db.database, { id: "run-1", workspace_id: workspace, plan: plan as never });
  const items = await source.next(100);
  assert.deepEqual(items.map(item => [item.root_id, item.input_digest, item.questions.map(question => question.label.split(":").at(-1))]), [
    [root(1), digest(1), ["position_support", "position_opposition"]], [root(2), digest(2), ["position_support", "position_opposition"]],
    [root(4), digest(4), ["position_opposition"]], [root(5), digest(5), ["position_support", "position_opposition"]]]);
  assert.equal(items[0]!.request.state, "a post");
  assert.equal(items[1]!.request.state, "Publication the comment replies to:\nThe publication it replies to\n\nComment:\na comment");
  assert.deepEqual(Object.keys(items[0]!.request.questions), ["q0", "q1"]);
  assert.deepEqual(items[0]!.request.questions.q0, asked.support.wire);
  assert.deepEqual(items[2]!.request.questions, { q0: asked.opposition.wire });
  // The population: what the lexicon put in the category on the map of the loop, in the order of the map.
  const read = db.calls.find(call => call.sql.startsWith("SELECT item.ordinal"))!;
  assert.match(read.sql, /JOIN signal_mass_labeling_category_matches lexical ON lexical\.workspace_id=item\.workspace_id AND lexical\.policy_revision=\$5::int AND lexical\.root_id=item\.root_id AND lexical\.matched/u);
  assert.match(read.sql, /CASE WHEN mention\.content_type IN\('comment','comments','comentario','comentarios'\) THEN NULLIF\(btrim\(mention\.raw_metadata#>>'\{row,context\}'\),''\) END parent/u);
  assert.deepEqual(read.params, [workspace, map, 0, 100, 3, null]);
  assert.deepEqual(await source.next(100), []);
  await assert.rejects(createSignalPositionDirectionSourceV1(db.database, { id: "run-1", workspace_id: workspace, plan: { ...plan, contract_version: "another" } as never }), /listening_plan_invalid/u);
});

test("the worker knows the pass by its name, and it is not the brand's listening", () => {
  const job = readFileSync(new URL("../../services/workers/src/workers/signal-listening-job.ts", import.meta.url), "utf8");
  assert.match(job, /planner === "position_direction_v1" \? await createSignalPositionDirectionSourceV1\(database, run\)/u);
  // The date of the brand's last listening is that of a run of its own planner: this pass does not move it.
  const listening = readFileSync(new URL("./signal-listening-configuration.ts", import.meta.url), "utf8");
  assert.match(listening, /COALESCE\(plan->>'planner','listening_v1'\)='listening_v1'/u);
});
