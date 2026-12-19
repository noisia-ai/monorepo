import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { SignalLabelingError } from "./signal-labeling-runs";
import { SignalWorkspaceEmbeddingsError } from "./signal-workspace-embeddings";
import { signalAutomaticCeilingMicroUsdV1 } from "./signal-spend-ceiling";
import { advanceSignalAutomaticProcessingV1, changeSignalAutomaticProcessingV1, readSignalAutomaticProcessingSwitchesV1, signalAutomaticProcessingEnabledV1, signalAutomaticRequestKeyV1,
  SIGNAL_AUTOMATIC_PROCESSING_CANDIDATES_SQL_V1 } from "./signal-automatic-processing";

const W = "11111111-1111-4111-8111-111111111111", SERVED = "22222222-2222-4222-8222-222222222222", PREP = "33333333-3333-4333-8333-333333333333",
  ANA = "44444444-4444-4444-8444-444444444444", VERA = "55555555-5555-4555-8555-555555555555", RUN = "66666666-6666-4666-8666-666666666666",
  OLD = "77777777-7777-4777-8777-777777777777", OLDER = "88888888-8888-4888-8888-888888888888";
const profile = { config_digest: "sha256:" + "a".repeat(64) } as never;
const load = { workspace_id: W, served_map_id: SERVED, input_revision: "7", load_waits: true, embedding_config_digest: "sha256:" + "a".repeat(64),
  preparation_run_id: PREP, vectors_outcome: null, vectors_run_id: null, vectors_actor_user_id: null, extension_actor_user_id: null };
const served = { ...load, load_waits: false, extension_actor_user_id: ANA };
const on = { vectors: true, classification: true, listening: true };

/** A database that answers each statement the turn makes by what it asks, and keeps what the turn writes, in order. */
function world(candidates: Record<string, unknown> | Array<Record<string, unknown>>, state: { listening_busy?: boolean; classification_busy?: boolean; vectors_busy?: boolean;
  vectors_actor?: string | null; classification_actor?: string | null; listening_actor?: string | null; vectors_run?: { status: string; error_code: string | null };
 } = {}) {
  const kept: unknown[][] = [], looked: unknown[][] = [];
  const query = async (sql: string, params: unknown[] = []) => {
    if (sql === SIGNAL_AUTOMATIC_PROCESSING_CANDIDATES_SQL_V1) return { rows: Array.isArray(candidates) ? candidates : [candidates] };
    if (sql.startsWith("INSERT INTO signal_automatic_processing_turns")) { looked.push(params); return { rows: [] }; }
    if (sql.startsWith("INSERT INTO signal_automatic_processing_steps") && sql.includes("'requested',$4")) { kept.push(["intend", ...params.slice(1)]); return { rows: [] }; }
    if (sql.startsWith("INSERT INTO signal_automatic_processing_steps")) { kept.push(["refused", ...params.slice(1)]); return { rows: [] }; }
    if (sql.startsWith("UPDATE signal_automatic_processing_steps SET outcome='requested'")) { kept.push(["requested", ...params.slice(1)]); return { rows: [] }; }
    if (sql.includes("signal_listening_cycles")) return { rows: state.listening_busy ? [{}] : [] };
    if (sql.includes("run.status IN('queued','running') LIMIT 1")) return { rows: state.classification_busy ? [{}] : [] };
    if (sql.startsWith("SELECT 1 FROM signal_workspace_embedding_runs")) return { rows: state.vectors_busy ? [{}] : [] };
    if (sql.startsWith("SELECT status,error_code FROM signal_workspace_embedding_runs")) return { rows: state.vectors_run ? [state.vectors_run] : [] };
    if (sql.startsWith("SELECT actor_user_id FROM signal_workspace_embedding_runs")) return { rows: state.vectors_actor ? [{ actor_user_id: state.vectors_actor }] : [] };
    if (sql.startsWith("SELECT COALESCE((SELECT run.actor_user_id")) return { rows: [{ actor_user_id: state.classification_actor === undefined ? ANA : state.classification_actor }] };
    if (sql.startsWith("SELECT requested_by_user_id")) return { rows: state.listening_actor ? [{ actor_user_id: state.listening_actor }] : [] };
    throw new Error("unexpected statement: " + sql.slice(0, 80));
  };
  return { database: { query, connect: async () => { throw new Error("a step opens its own connection"); } } as never, kept, looked };
}
const quoted = (missing: number, more: Record<string, unknown> = {}) => async () => ({ preparation_run_id: PREP, quote_digest: "sha256:" + "b".repeat(64),
  missing_asset_chunks: missing, estimated_upper_micro_usd: 40_000, resume_run_id: null, ...more }) as never;
const never = (name: string) => async () => { throw new Error(name + " must not be asked"); };
const turn = (made: ReturnType<typeof world>, parts: Record<string, unknown>, available = on) =>
  advanceSignalAutomaticProcessingV1({ database: made.database, embedding_profile: profile, available, parts: parts as never });

test("a load whose vectors are complete is added to the map in the name of who last asked to classify it, once", async () => {
  const made = world(load), sent: Array<Record<string, unknown>> = [];
  const done = await turn(made, { quote: quoted(0), vectors: never("vectors"), carry: never("carry"), listening: never("listening"),
    extension: async (args: Record<string, unknown>) => { sent.push(args); return { request_id: RUN, status: "queued" }; } });
  assert.deepEqual(done, [{ workspace_id: W, step: "extension", target: "7", outcome: "requested", code: null }]);
  assert.equal(sent.length, 1);
  assert.equal(sent[0]!.actor_user_id, ANA);
  // The key is the engine's own for this brand and this revision: a second worker asking at the same time finds the first.
  assert.equal(sent[0]!.idempotency_key, signalAutomaticRequestKeyV1("extension", W, "7"));
  // No ceiling is passed: the server sets its own from the estimate, as for the button.
  assert.equal("cap_micro_usd" in sent[0]!, false);
  // Written before it is asked for, and what it left kept with it after: a worker that dies in between leaves the row
  // that says the engine began this load, and whoever finds it asks again.
  assert.deepEqual(made.kept, [["intend", "extension", "7", ANA], ["requested", "extension", "7", RUN]]);
  assert.deepEqual(made.looked, [[W, null, null]]);
});

test("vectors that are missing are asked first, under the ceiling the server sets, and the load waits for them", async () => {
  const made = world(load, { vectors_actor: VERA }), sent: Array<Record<string, unknown>> = [];
  const done = await turn(made, { quote: quoted(12), extension: never("extension"),
    vectors: async (args: Record<string, unknown>) => { sent.push(args); return { run_id: RUN, replayed: false }; } });
  assert.deepEqual(done, [{ workspace_id: W, step: "vectors", target: PREP, outcome: "requested", code: null }]);
  assert.equal(sent[0]!.actor_user_id, VERA, "in the name of who last had vectors made for the brand");
  assert.equal(sent[0]!.idempotency_key, `automatic-vectors-${PREP}`);
  assert.equal(sent[0]!.hard_cap_micro_usd, signalAutomaticCeilingMicroUsdV1(40_000));
  assert.equal(sent[0]!.preparation_run_id, PREP);
  assert.deepEqual(made.kept, [["intend", "vectors", PREP, VERA], ["requested", "vectors", PREP, RUN]]);
});

test("the person the vectors were first meant for is the one they are asked for again, whoever asked last since", async () => {
  // The row was written and the worker died before the run was asked for. Someone else had vectors made in between.
  const made = world({ ...load, vectors_outcome: "requested", vectors_actor_user_id: ANA }, { vectors_actor: VERA }), actors: unknown[] = [];
  await turn(made, { quote: async (args: { actor_user_id: string }) => { actors.push(args.actor_user_id); return quoted(12)(); },
    vectors: async (args: { actor_user_id: string }) => { actors.push(args.actor_user_id); return { run_id: RUN }; } });
  assert.deepEqual(actors, [ANA, ANA], "the same key with another person would not be the same request");
});

test("a policy with a lower ceiling gets the run under what the quote says it can cost at most", async () => {
  const made = world(load), caps: unknown[] = [];
  await turn(made, { quote: quoted(12), vectors: async (args: { hard_cap_micro_usd: number }) => {
    caps.push(args.hard_cap_micro_usd);
    if (caps.length === 1) throw new SignalWorkspaceEmbeddingsError("workspace_embedding_budget_exceeds_limit", 422);
    return { run_id: RUN, replayed: false };
  } });
  assert.deepEqual(caps, [signalAutomaticCeilingMicroUsdV1(40_000), 40_000]);
  assert.deepEqual(made.kept.at(-1), ["requested", "vectors", PREP, RUN]);
});

test("the run of vectors decides what comes next: being made, complete, or stopped until a person continues it", async () => {
  const withRun = { ...load, vectors_outcome: "requested", vectors_run_id: RUN, vectors_actor_user_id: ANA };
  const running = world(withRun, { vectors_run: { status: "running", error_code: null } });
  assert.deepEqual(await turn(running, { quote: never("quote"), extension: never("extension") }),
    [{ workspace_id: W, step: "vectors", target: PREP, outcome: "waiting", code: "workspace_embedding_already_running" }]);
  assert.deepEqual(running.kept, []);

  const completed = world(withRun, { vectors_run: { status: "completed", error_code: null } });
  assert.equal((await turn(completed, { quote: never("quote"), extension: async () => ({ request_id: RUN }) }))[0]!.step, "extension");

  // Paused at its ceiling: the run stops with that reason. It is not a refusal. The brand waits, is still looked at,
  // and nothing is written over the row that points at the run.
  const paused = world(withRun, { vectors_run: { status: "failed", error_code: "workspace_embedding_budget_violation" } });
  assert.deepEqual(await turn(paused, { quote: never("quote"), extension: never("extension") }),
    [{ workspace_id: W, step: "vectors", target: PREP, outcome: "waiting", code: "workspace_embedding_budget_violation" }]);
  assert.deepEqual(paused.kept, []);
  assert.deepEqual(paused.looked, [[W, "vectors", "workspace_embedding_budget_violation"]]);

  // After «Continue» the same run ends well, and the load goes on from there by itself.
  const continued = world(withRun, { vectors_run: { status: "completed", error_code: null } });
  assert.deepEqual(await turn(continued, { quote: never("quote"), extension: async () => ({ request_id: RUN }) }),
    [{ workspace_id: W, step: "extension", target: "7", outcome: "requested", code: null }]);
});

test("a run of vectors that had stopped before the engine looked is what the load waits for, and it goes on when that run ends", async () => {
  const before = world(load);
  assert.deepEqual(await turn(before, { quote: quoted(3, { resume_run_id: RUN }), vectors: never("vectors") }),
    [{ workspace_id: W, step: "vectors", target: PREP, outcome: "refused", code: "automatic_processing_vectors_stopped_before" }]);
  // Kept with the run it points at: the next turns follow that run.
  assert.deepEqual(before.kept, [["refused", "vectors", PREP, RUN, "automatic_processing_vectors_stopped_before", ANA]]);
  const followed = world({ ...load, vectors_outcome: "refused", vectors_run_id: RUN, vectors_actor_user_id: ANA }, { vectors_run: { status: "completed", error_code: null } });
  assert.equal((await turn(followed, { quote: never("quote"), extension: async () => ({ request_id: RUN }) }))[0]!.outcome, "requested");
  assert.deepEqual(followed.kept[0], ["requested", "vectors", PREP, RUN], "the refusal is replaced once its run is complete");
});

test("the load waits while something else is in flight or a provider is off, and what it waits for is left to read", async () => {
  const waits = async (state: Parameters<typeof world>[1], available = on, missing = 0) => {
    const made = world(load, state);
    const done = await turn(made, { quote: quoted(missing), vectors: never("vectors"), extension: never("extension") }, available);
    assert.deepEqual(made.kept, [], "nothing is kept as started or refused");
    assert.deepEqual(made.looked, [[W, done[0]!.step, done[0]!.code]]);
    return done.map(step => [step.step, step.outcome, step.code]);
  };
  assert.deepEqual(await waits({ listening_busy: true }), [["extension", "waiting", "listening_run_active"]]);
  assert.deepEqual(await waits({ classification_busy: true }), [["extension", "waiting", "mass_labeling_run_active"]]);
  assert.deepEqual(await waits({}, { ...on, classification: false }), [["extension", "waiting", "mass_labeling_provider_unavailable"]]);
  assert.deepEqual(await waits({ vectors_busy: true }, on, 5), [["vectors", "waiting", "workspace_embedding_already_running"]]);
  assert.deepEqual(await waits({}, { ...on, vectors: false }, 5), [["vectors", "waiting", "workspace_embedding_provider_unavailable"]]);
});

test("a refusal with a name is kept; an error without one is reported for that brand and the turn goes on with the rest", async () => {
  const refused = world(load);
  const done = await turn(refused, { quote: quoted(0), extension: async () => { throw new SignalLabelingError("mass_labeling_forbidden", 403); } });
  assert.deepEqual(done, [{ workspace_id: W, step: "extension", target: "7", outcome: "refused", code: "mass_labeling_forbidden" }]);
  assert.deepEqual(refused.kept, [["intend", "extension", "7", ANA], ["refused", "extension", "7", null, "mass_labeling_forbidden", ANA]]);

  // Two brands. What is asked for the first breaks; the second is looked at all the same, and the first goes to the
  // end of the line with what happened to it.
  const other = "99999999-9999-4999-8999-999999999999";
  const broken = world([load, { ...load, workspace_id: other }]);
  const both = await turn(broken, { quote: quoted(0), extension: async (args: { workspace_id: string }) => {
    if (args.workspace_id === W) throw new Error("connection lost");
    return { request_id: RUN };
  } });
  assert.deepEqual(both.map(step => [step.workspace_id, step.outcome, step.code]), [[W, "failed", "automatic_processing_turn_failed"], [other, "requested", null]]);
  assert.deepEqual(broken.looked, [[W, "extension", "automatic_processing_turn_failed"], [other, null, null]]);
  // Not kept as a refusal: the row written before asking stays as it was, and the turn after asks again with the same key.
  assert.deepEqual(broken.kept.filter(row => row[0] === "refused"), []);

  // Nobody ever asked for the step for this brand: there is no one to ask in the name of.
  const nobody = world(load, { classification_actor: null });
  await turn(nobody, { quote: never("quote") });
  assert.deepEqual(nobody.kept, [["refused", "extension", "7", null, "automatic_processing_actor_required", null]]);

  // A map made with another profile of vectors is not extended by the engine.
  const profiled = world({ ...load, embedding_config_digest: "sha256:" + "c".repeat(64) });
  await turn(profiled, { quote: never("quote") });
  assert.deepEqual(profiled.kept, [["refused", "vectors", PREP, null, "automatic_processing_embedding_profile_changed", null]]);

  // Two workers asked for the same vectors at once and one lost: it waits, and is not kept as refused.
  const twice = world(load);
  assert.deepEqual((await turn(twice, { quote: quoted(4), vectors: async () => { throw new SignalWorkspaceEmbeddingsError("workspace_embedding_idempotency_conflict"); } }))
    .map(step => [step.outcome, step.code]), [["waiting", "workspace_embedding_idempotency_conflict"]]);
  assert.deepEqual(twice.kept.filter(row => row[0] === "refused"), []);
});

test("on the extension the engine asked for, the answers are handed over first and only what is left is asked", async () => {
  const made = world(served, { listening_actor: VERA }), order: string[] = [], sent: Array<Record<string, unknown>> = [];
  const done = await turn(made, { quote: never("quote"), extension: never("extension"),
    carry: async (args: Record<string, unknown>) => { order.push("carry:" + args.map_id); assert.equal("actor_user_id" in args, false); return { status: "done_before", answers_carried: 0 }; },
    listening: async (args: Record<string, unknown>) => { order.push("ask"); sent.push(args); return { run_id: RUN, replayed: false }; } });
  // The hand-over to the map the brand is served from, and the pass after it: asked before, it would pay again for
  // every mention the brand already had answers for.
  assert.deepEqual(order, ["carry:" + SERVED, "ask"]);
  assert.equal(sent[0]!.actor_user_id, VERA);
  assert.equal(sent[0]!.idempotency_key, signalAutomaticRequestKeyV1("listening", W, SERVED));
  assert.equal("cap_micro_usd" in sent[0]!, false);
  assert.deepEqual(done, [{ workspace_id: W, step: "listening", target: SERVED, outcome: "requested", code: null }]);
  assert.deepEqual(made.kept, [["intend", "listening", SERVED, VERA], ["requested", "listening", SERVED, RUN]]);

  // The hand-over could not be made yet: nothing is asked, and the next turn looks again.
  for (const [status, reason] of [["busy", "listening_run_active"], ["moved", "listening_population_changed"], ["not_ready", "listening_carry_unavailable"]] as const) {
    const waits = world(served);
    assert.deepEqual(await turn(waits, { carry: async () => ({ status, answers_carried: 0 }), listening: never("listening") }),
      [{ workspace_id: W, step: "listening", target: SERVED, outcome: "waiting", code: reason }]);
    assert.deepEqual(waits.kept.filter(row => row[0] !== "intend"), []);
  }
});

test("the pass waits for one in flight, and is in the name of who asked for the load when nobody asked the listening before", async () => {
  const busy = world(served, { listening_busy: true });
  assert.deepEqual(await turn(busy, { carry: never("carry"), listening: never("listening") }),
    [{ workspace_id: W, step: "listening", target: SERVED, outcome: "waiting", code: "listening_run_active" }]);

  const between = world(served);
  assert.equal((await turn(between, { carry: async () => ({ status: "carried", answers_carried: 3 }),
    listening: async () => { throw new SignalLabelingError("listening_run_active"); } }))[0]!.outcome, "waiting");
  assert.deepEqual(between.kept.filter(row => row[0] === "refused"), []);

  const first = world(served), actors: unknown[] = [];
  await turn(first, { carry: async () => ({ status: "not_needed", answers_carried: 0 }), listening: async (args: { actor_user_id: string }) => { actors.push(args.actor_user_id); return { run_id: RUN }; } });
  assert.deepEqual(actors, [ANA]);

  const off = world(served);
  assert.equal((await turn(off, { carry: never("carry"), listening: never("listening") }, { ...on, listening: false }))[0]!.code, "listening_provider_unavailable");
});

test("the engine's key is the same for the same thing and another for anything else, in the shape a request key has", () => {
  const key = signalAutomaticRequestKeyV1("extension", W, "7");
  assert.match(key, /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u);
  assert.equal(key, signalAutomaticRequestKeyV1("extension", W, "7"));
  assert.notEqual(key, signalAutomaticRequestKeyV1("extension", W, "8"));
  assert.notEqual(key, signalAutomaticRequestKeyV1("listening", W, "7"));
  assert.notEqual(key, signalAutomaticRequestKeyV1("extension", SERVED, "7"));
});

test("which brands the engine looks at, and in what order", () => {
  const sql = SIGNAL_AUTOMATIC_PROCESSING_CANDIDATES_SQL_V1;
  // On unless a row says otherwise, and only brands whose product is the map.
  assert.match(sql, /WHERE COALESCE\(switch\.enabled,true\)/u);
  assert.match(sql, /feature\.feature='mass_labeling'/u);
  // A load: the corpus is ahead of every map of the family, its text is prepared, and nobody asked to add it.
  assert.match(sql, /state\.input_revision>latest\.input_revision AND prepared\.id IS NOT NULL AND NOT \(vectors\.outcome IS NOT DISTINCT FROM 'refused' AND vectors\.reference_id IS NULL\)/u);
  assert.match(sql, /NOT EXISTS\(SELECT 1 FROM signal_mass_labeling_extension_requests request WHERE request\.workspace_id=selection\.workspace_id AND request\.input_revision=state\.input_revision\)/u);
  // Only a refusal ends it. A row written and never followed by its request (a worker that died) is asked again.
  assert.match(sql, /step\.step='extension'\s+AND step\.target=state\.input_revision::text AND step\.outcome='refused'/u);
  assert.match(sql, /step\.step='listening'\s+AND step\.target=selection\.map_id::text AND step\.outcome='refused'/u);
  // The listening: only on the extension the engine itself asked for, once it is the map the brand is served from.
  assert.match(sql, /started\.step='extension'\s+AND started\.target=chosen\.input_revision::text AND started\.outcome='requested'/u);
  assert.match(sql, /state\.input_revision=latest\.input_revision AND latest\.id=selection\.map_id AND chosen\.extends_map_id IS NOT NULL AND started\.workspace_id IS NOT NULL/u);
  assert.match(sql, /run\.kind='listening' AND run\.plan->>'map_id'=selection\.map_id::text/u);
  // The brand looked at longest ago first, and one never looked at before any: brands that wait do not hold the line.
  assert.match(sql, /ORDER BY turn\.looked_at NULLS FIRST,state\.updated_at,selection\.workspace_id LIMIT \$1$/u);
});

test("the switch is on without a row, only an administrator of Noisia turns it, and turning it on forgets the refusals", async () => {
  assert.equal(await signalAutomaticProcessingEnabledV1({ query: async () => ({ rows: [] }) } as never, W), true);
  assert.equal(await signalAutomaticProcessingEnabledV1({ query: async () => ({ rows: [{ enabled: false }] }) } as never, W), false);
  const session = (admin: boolean) => {
    const sent: string[] = [];
    const query = async (sql: string) => { sent.push(sql); return { rows: sql.includes("FROM users") ? (admin ? [{}] : []) : sql.includes("FROM signal_workspaces") ? [{}] : [] }; };
    return { sent, database: { connect: async () => ({ query, release: () => undefined }) } as never };
  };
  const refused = session(false);
  await assert.rejects(changeSignalAutomaticProcessingV1(refused.database, { actor_user_id: ANA, workspace_id: W, enabled: false }),
    (error: { code?: string; status?: number }) => error.code === "automatic_processing_forbidden" && error.status === 403);
  assert.equal(refused.sent.some(sql => sql.startsWith("INSERT")), false);
  assert.equal(refused.sent.at(-1), "ROLLBACK");
  const turnedOn = session(true);
  assert.deepEqual(await changeSignalAutomaticProcessingV1(turnedOn.database, { actor_user_id: ANA, workspace_id: W, enabled: true }), { workspace_id: W, enabled: true });
  assert.match(turnedOn.sent.find(sql => sql.includes("FROM users"))!, /user_type='noisia_internal' AND primary_role='noisia_admin' FOR SHARE/u);
  assert.ok(turnedOn.sent.some(sql => sql.startsWith("DELETE FROM signal_automatic_processing_steps WHERE workspace_id=$1 AND outcome='refused'")));
  const turnedOff = session(true);
  await changeSignalAutomaticProcessingV1(turnedOff.database, { actor_user_id: ANA, workspace_id: W, enabled: false });
  assert.equal(turnedOff.sent.some(sql => sql.startsWith("DELETE")), false, "turning it off keeps what was kept");
});

test("the migration keeps one switch per brand and one row per step and what it was started for", () => {
  const sql = readFileSync(new URL("./migrations/0347_signal_automatic_processing.sql", import.meta.url), "utf8");
  assert.match(sql, /signal_automatic_processing_switches \(\s+workspace_id uuid PRIMARY KEY REFERENCES public\.signal_workspaces\(id\),\s+enabled boolean NOT NULL/u);
  assert.match(sql, /step text NOT NULL CHECK \(step IN \('vectors', 'extension', 'listening'\)\)/u);
  assert.match(sql, /PRIMARY KEY \(workspace_id, step, target\)/u);
  assert.match(sql, /CHECK \(\(outcome = 'refused'\) = \(error_code IS NOT NULL\)\)/u);
  assert.match(sql, /signal_automatic_processing_turns \(\s+workspace_id uuid PRIMARY KEY REFERENCES public\.signal_workspaces\(id\),\s+looked_at timestamptz NOT NULL/u);
  // What already waited when this is deployed is not started by the deployment.
  assert.match(sql, /'extension', state\.input_revision::text, 'refused', 'automatic_processing_load_before_the_switch'/u);
  assert.match(sql, /WHERE state\.input_revision > \(\s+SELECT max\(family\.input_revision\)/u);
});

test("the settings read every brand with its switch, and nothing before the switches exist", async () => {
  const rows = [{ workspace_id: W, organization_id: OLD, name: "Brand", enabled: true }];
  let sent = "";
  assert.deepEqual(await readSignalAutomaticProcessingSwitchesV1({ query: async (sql: string) => { sent = sql; return { rows }; } } as never), rows);
  assert.match(sent, /COALESCE\(switch\.enabled,true\) enabled/u);
  assert.match(sent, /JOIN brands brand ON brand\.id=workspace\.brand_id/u);
  assert.deepEqual(await readSignalAutomaticProcessingSwitchesV1({ query: async () => { throw Object.assign(new Error("relation does not exist"), { code: "42P01" }); } } as never), []);
  await assert.rejects(readSignalAutomaticProcessingSwitchesV1({ query: async () => { throw new Error("connection lost"); } } as never), /connection lost/u);
});
