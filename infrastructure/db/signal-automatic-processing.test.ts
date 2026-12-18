import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { SignalLabelingError } from "./signal-labeling-runs";
import { SignalWorkspaceEmbeddingsError } from "./signal-workspace-embeddings";
import { signalAutomaticCeilingMicroUsdV1 } from "./signal-spend-ceiling";
import { advanceSignalAutomaticProcessingV1, changeSignalAutomaticProcessingV1, signalAutomaticProcessingEnabledV1, signalAutomaticRequestKeyV1,
  SIGNAL_AUTOMATIC_PROCESSING_CANDIDATES_SQL_V1 } from "./signal-automatic-processing";

const W = "11111111-1111-4111-8111-111111111111", SERVED = "22222222-2222-4222-8222-222222222222", PREP = "33333333-3333-4333-8333-333333333333",
  ANA = "44444444-4444-4444-8444-444444444444", VERA = "55555555-5555-4555-8555-555555555555", RUN = "66666666-6666-4666-8666-666666666666",
  OLD = "77777777-7777-4777-8777-777777777777", OLDER = "88888888-8888-4888-8888-888888888888";
const profile = { config_digest: "sha256:" + "a".repeat(64) } as never;
const load = { workspace_id: W, served_map_id: SERVED, input_revision: "7", load_waits: true, embedding_config_digest: "sha256:" + "a".repeat(64),
  preparation_run_id: PREP, vectors_run_id: null, extension_actor_user_id: null };
const served = { ...load, load_waits: false, extension_actor_user_id: ANA };
const on = { vectors: true, classification: true, listening: true };

/** A database that answers each statement the turn makes by what it asks, and keeps what the turn writes. */
function world(candidate: Record<string, unknown>, state: { listening_busy?: boolean; classification_busy?: boolean; vectors_busy?: boolean;
  vectors_actor?: string | null; classification_actor?: string | null; listening_actor?: string | null; vectors_run?: { status: string; error_code: string | null };
  ancestors?: string[] } = {}) {
  const kept: unknown[][] = [], asked: string[] = [];
  const query = async (sql: string, params: unknown[] = []) => {
    asked.push(sql);
    if (sql === SIGNAL_AUTOMATIC_PROCESSING_CANDIDATES_SQL_V1) return { rows: [candidate] };
    if (sql.startsWith("INSERT INTO signal_automatic_processing_steps")) { kept.push(params); return { rows: [] }; }
    if (sql.includes("signal_listening_cycles")) return { rows: state.listening_busy ? [{}] : [] };
    if (sql.includes("run.status IN('queued','running') LIMIT 1")) return { rows: state.classification_busy ? [{}] : [] };
    if (sql.startsWith("SELECT 1 FROM signal_workspace_embedding_runs")) return { rows: state.vectors_busy ? [{}] : [] };
    if (sql.startsWith("SELECT status,error_code FROM signal_workspace_embedding_runs")) return { rows: state.vectors_run ? [state.vectors_run] : [] };
    if (sql.startsWith("SELECT actor_user_id FROM signal_workspace_embedding_runs")) return { rows: state.vectors_actor ? [{ actor_user_id: state.vectors_actor }] : [] };
    if (sql.startsWith("SELECT COALESCE((SELECT run.actor_user_id")) return { rows: [{ actor_user_id: state.classification_actor === undefined ? ANA : state.classification_actor }] };
    if (sql.startsWith("SELECT requested_by_user_id")) return { rows: state.listening_actor ? [{ actor_user_id: state.listening_actor }] : [] };
    if (sql.startsWith("WITH RECURSIVE line")) return { rows: (state.ancestors ?? [OLD]).map(id => ({ id })) };
    throw new Error("unexpected statement: " + sql.slice(0, 80));
  };
  return { database: { query, connect: async () => { throw new Error("a step opens its own connection"); } } as never, kept, asked };
}
const quoted = (missing: number, more: Record<string, unknown> = {}) => async () => ({ preparation_run_id: PREP, quote_digest: "sha256:" + "b".repeat(64),
  missing_asset_chunks: missing, estimated_upper_micro_usd: 40_000, resume_run_id: null, ...more }) as never;
const never = (name: string) => async () => { throw new Error(name + " must not be asked"); };

test("a load whose vectors are complete is added to the map in the name of who last asked to classify it, once", async () => {
  const made = world(load), sent: Array<Record<string, unknown>> = [];
  const done = await advanceSignalAutomaticProcessingV1({ database: made.database, embedding_profile: profile, available: on,
    parts: { quote: quoted(0), vectors: never("vectors") as never, carry: never("carry") as never, listening: never("listening") as never,
      extension: (async (args: Record<string, unknown>) => { sent.push(args); return { request_id: RUN, status: "queued" }; }) as never } });
  assert.deepEqual(done, [{ workspace_id: W, step: "extension", target: "7", outcome: "requested", code: null }]);
  assert.equal(sent.length, 1);
  assert.equal(sent[0]!.actor_user_id, ANA);
  // The key is the engine's own for this brand and this revision: a second worker asking at the same time finds the first.
  assert.equal(sent[0]!.idempotency_key, signalAutomaticRequestKeyV1("extension", W, "7"));
  // No ceiling is passed: the server sets its own from the estimate, as for the button.
  assert.equal("cap_micro_usd" in sent[0]!, false);
  assert.deepEqual(made.kept, [[W, "extension", "7", "requested", RUN, null, ANA]]);
});

test("vectors that are missing are asked first, under the ceiling the server sets, and the load waits for them", async () => {
  const made = world(load, { vectors_actor: VERA }), sent: Array<Record<string, unknown>> = [];
  const done = await advanceSignalAutomaticProcessingV1({ database: made.database, embedding_profile: profile, available: on,
    parts: { quote: quoted(12), extension: never("extension") as never,
      vectors: (async (args: Record<string, unknown>) => { sent.push(args); return { run_id: RUN, replayed: false }; }) as never } });
  assert.deepEqual(done, [{ workspace_id: W, step: "vectors", target: PREP, outcome: "requested", code: null }]);
  assert.equal(sent[0]!.actor_user_id, VERA, "in the name of who last had vectors made for the brand");
  assert.equal(sent[0]!.idempotency_key, `automatic-vectors-${PREP}`);
  assert.equal(sent[0]!.hard_cap_micro_usd, signalAutomaticCeilingMicroUsdV1(40_000));
  assert.equal(sent[0]!.preparation_run_id, PREP);
  assert.deepEqual(made.kept, [[W, "vectors", PREP, "requested", RUN, null, VERA]]);
});

test("a policy with a lower ceiling gets the run under what the quote says it can cost at most", async () => {
  const made = world(load), caps: unknown[] = [];
  await advanceSignalAutomaticProcessingV1({ database: made.database, embedding_profile: profile, available: on,
    parts: { quote: quoted(12), vectors: (async (args: { hard_cap_micro_usd: number }) => {
      caps.push(args.hard_cap_micro_usd);
      if (caps.length === 1) throw new SignalWorkspaceEmbeddingsError("workspace_embedding_budget_exceeds_limit", 422);
      return { run_id: RUN, replayed: false };
    }) as never } });
  assert.deepEqual(caps, [signalAutomaticCeilingMicroUsdV1(40_000), 40_000]);
  assert.equal(made.kept[0]![3], "requested");
});

test("the vectors the engine asked for decide what comes next: still being made, made, or stopped", async () => {
  const withRun = { ...load, vectors_run_id: RUN };
  const running = world(withRun, { vectors_run: { status: "running", error_code: null } });
  assert.deepEqual(await advanceSignalAutomaticProcessingV1({ database: running.database, embedding_profile: profile, available: on,
    parts: { quote: never("quote") as never, extension: never("extension") as never } }),
    [{ workspace_id: W, step: "vectors", target: PREP, outcome: "waiting", code: "workspace_embedding_already_running" }]);
  assert.deepEqual(running.kept, []);

  const completed = world(withRun, { vectors_run: { status: "completed", error_code: null } });
  const done = await advanceSignalAutomaticProcessingV1({ database: completed.database, embedding_profile: profile, available: on,
    parts: { quote: never("quote") as never, extension: (async () => ({ request_id: RUN })) as never } });
  assert.equal(done[0]!.step, "extension");

  const failed = world(withRun, { vectors_run: { status: "failed", error_code: "workspace_embedding_cap_exhausted" } });
  assert.deepEqual(await advanceSignalAutomaticProcessingV1({ database: failed.database, embedding_profile: profile, available: on,
    parts: { quote: never("quote") as never, extension: never("extension") as never } }),
    [{ workspace_id: W, step: "vectors", target: PREP, outcome: "refused", code: "workspace_embedding_cap_exhausted" }]);
  // Kept as a refusal: the brand stops being looked at every minute, and going on is a person's «Continue».
  assert.deepEqual(failed.kept, [[W, "vectors", PREP, "refused", null, "workspace_embedding_cap_exhausted", null]]);
});

test("the load waits, and nothing is kept, while something else is in flight or a provider is off", async () => {
  const turn = async (state: Parameters<typeof world>[1], available = on, missing = 0) => {
    const made = world(load, state);
    const done = await advanceSignalAutomaticProcessingV1({ database: made.database, embedding_profile: profile, available,
      parts: { quote: quoted(missing), vectors: never("vectors") as never, extension: never("extension") as never } });
    assert.deepEqual(made.kept, []);
    return done.map(step => [step.step, step.outcome, step.code]);
  };
  assert.deepEqual(await turn({ listening_busy: true }), [["extension", "waiting", "listening_run_active"]]);
  assert.deepEqual(await turn({ classification_busy: true }), [["extension", "waiting", "mass_labeling_run_active"]]);
  assert.deepEqual(await turn({}, { ...on, classification: false }), [["extension", "waiting", "mass_labeling_provider_unavailable"]]);
  assert.deepEqual(await turn({ vectors_busy: true }, on, 5), [["vectors", "waiting", "workspace_embedding_already_running"]]);
  assert.deepEqual(await turn({}, { ...on, vectors: false }, 5), [["vectors", "waiting", "workspace_embedding_provider_unavailable"]]);
});

test("a refusal with a name is kept; an error without one is thrown and tried again", async () => {
  const refused = world(load);
  const done = await advanceSignalAutomaticProcessingV1({ database: refused.database, embedding_profile: profile, available: on,
    parts: { quote: quoted(0), extension: (async () => { throw new SignalLabelingError("mass_labeling_forbidden", 403); }) as never } });
  assert.deepEqual(done, [{ workspace_id: W, step: "extension", target: "7", outcome: "refused", code: "mass_labeling_forbidden" }]);
  assert.deepEqual(refused.kept, [[W, "extension", "7", "refused", null, "mass_labeling_forbidden", ANA]]);

  const broken = world(load);
  await assert.rejects(advanceSignalAutomaticProcessingV1({ database: broken.database, embedding_profile: profile, available: on,
    parts: { quote: quoted(0), extension: (async () => { throw new Error("connection lost"); }) as never } }), /connection lost/u);
  assert.deepEqual(broken.kept, []);

  // Nobody ever asked for the step for this brand: there is no one to ask in the name of.
  const nobody = world(load, { classification_actor: null });
  await advanceSignalAutomaticProcessingV1({ database: nobody.database, embedding_profile: profile, available: on, parts: { quote: never("quote") as never } });
  assert.deepEqual(nobody.kept, [[W, "extension", "7", "refused", null, "automatic_processing_actor_required", null]]);

  // A map made with another profile of vectors is not extended by the engine.
  const other = world({ ...load, embedding_config_digest: "sha256:" + "c".repeat(64) });
  await advanceSignalAutomaticProcessingV1({ database: other.database, embedding_profile: profile, available: on, parts: { quote: never("quote") as never } });
  assert.equal(other.kept[0]![5], "automatic_processing_embedding_profile_changed");

  // A run of vectors for this same text failed before: going on with it is a person's.
  const before = world(load);
  await advanceSignalAutomaticProcessingV1({ database: before.database, embedding_profile: profile, available: on,
    parts: { quote: quoted(3, { resume_run_id: RUN }), vectors: never("vectors") as never } });
  assert.deepEqual(before.kept, [[W, "vectors", PREP, "refused", RUN, "automatic_processing_vectors_failed_before", ANA]]);
});

test("on the extension the engine asked for, the answers follow their mentions and only what is left is asked", async () => {
  const made = world(served, { ancestors: [OLD, OLDER], listening_actor: VERA }), order: string[] = [], sent: Array<Record<string, unknown>> = [];
  const done = await advanceSignalAutomaticProcessingV1({ database: made.database, embedding_profile: profile, available: on,
    parts: { quote: never("quote") as never, extension: never("extension") as never,
      carry: (async (args: { from_map_id: string; actor_user_id: string }) => { order.push("carry:" + args.from_map_id); assert.equal(args.actor_user_id, VERA); }) as never,
      listening: (async (args: Record<string, unknown>) => { order.push("ask"); sent.push(args); return { run_id: RUN, replayed: false }; }) as never } });
  // Every map the brand's map was extended from, nearest first, and the pass after them: asked before, it would pay
  // again for every mention the brand already had answers for.
  assert.deepEqual(order, ["carry:" + OLD, "carry:" + OLDER, "ask"]);
  assert.equal(sent[0]!.idempotency_key, signalAutomaticRequestKeyV1("listening", W, SERVED));
  assert.equal("cap_micro_usd" in sent[0]!, false);
  assert.deepEqual(done, [{ workspace_id: W, step: "listening", target: SERVED, outcome: "requested", code: null }]);
  assert.deepEqual(made.kept, [[W, "listening", SERVED, "requested", RUN, null, VERA]]);
});

test("the pass waits for one in flight, and is in the name of who asked for the load when nobody asked the listening before", async () => {
  const busy = world(served, { listening_busy: true });
  assert.deepEqual(await advanceSignalAutomaticProcessingV1({ database: busy.database, embedding_profile: profile, available: on,
    parts: { carry: never("carry") as never, listening: never("listening") as never } }),
    [{ workspace_id: W, step: "listening", target: SERVED, outcome: "waiting", code: "listening_run_active" }]);

  const between = world(served);
  assert.deepEqual((await advanceSignalAutomaticProcessingV1({ database: between.database, embedding_profile: profile, available: on,
    parts: { carry: (async () => { throw new SignalLabelingError("listening_run_active"); }) as never, listening: never("listening") as never } }))[0]!.outcome, "waiting");
  assert.deepEqual(between.kept, []);

  const first = world(served), actors: unknown[] = [];
  await advanceSignalAutomaticProcessingV1({ database: first.database, embedding_profile: profile, available: on,
    parts: { carry: (async () => undefined) as never, listening: (async (args: { actor_user_id: string }) => { actors.push(args.actor_user_id); return { run_id: RUN }; }) as never } });
  assert.deepEqual(actors, [ANA]);

  const off = world(served);
  assert.equal((await advanceSignalAutomaticProcessingV1({ database: off.database, embedding_profile: profile, available: { ...on, listening: false },
    parts: { carry: never("carry") as never, listening: never("listening") as never } }))[0]!.code, "listening_provider_unavailable");
});

test("the engine's key is the same for the same thing and another for anything else, in the shape a request key has", () => {
  const key = signalAutomaticRequestKeyV1("extension", W, "7");
  assert.match(key, /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u);
  assert.equal(key, signalAutomaticRequestKeyV1("extension", W, "7"));
  assert.notEqual(key, signalAutomaticRequestKeyV1("extension", W, "8"));
  assert.notEqual(key, signalAutomaticRequestKeyV1("listening", W, "7"));
  assert.notEqual(key, signalAutomaticRequestKeyV1("extension", SERVED, "7"));
});

test("which brands the engine looks at", () => {
  const sql = SIGNAL_AUTOMATIC_PROCESSING_CANDIDATES_SQL_V1;
  // On unless a row says otherwise, and only brands whose product is the map.
  assert.match(sql, /WHERE COALESCE\(switch\.enabled,true\)/u);
  assert.match(sql, /feature\.feature='mass_labeling'/u);
  // A load: the corpus is ahead of every map of the family, its text is prepared, and nobody asked to add it.
  assert.match(sql, /state\.input_revision>latest\.input_revision AND prepared\.id IS NOT NULL AND vectors\.outcome IS DISTINCT FROM 'refused'/u);
  assert.match(sql, /NOT EXISTS\(SELECT 1 FROM signal_mass_labeling_extension_requests request WHERE request\.workspace_id=selection\.workspace_id AND request\.input_revision=state\.input_revision\)/u);
  assert.match(sql, /step\.step='extension'\s+AND step\.target=state\.input_revision::text/u);
  // The listening: only on the extension the engine itself asked for, once it is the map the brand is served from.
  assert.match(sql, /started\.step='extension'\s+AND started\.target=chosen\.input_revision::text AND started\.outcome='requested'/u);
  assert.match(sql, /state\.input_revision=latest\.input_revision AND latest\.id=selection\.map_id AND chosen\.extends_map_id IS NOT NULL AND started\.workspace_id IS NOT NULL/u);
  assert.match(sql, /run\.kind='listening' AND run\.plan->>'map_id'=selection\.map_id::text/u);
  assert.match(sql, /LIMIT \$1$/u);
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
  // What already waited when this is deployed is not started by the deployment.
  assert.match(sql, /'extension', state\.input_revision::text, 'refused', 'automatic_processing_load_before_the_switch'/u);
  assert.match(sql, /WHERE state\.input_revision > \(\s+SELECT max\(family\.input_revision\)/u);
});
