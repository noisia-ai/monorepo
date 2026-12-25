import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
import { SignalLabelingError } from "./signal-labeling-runs";
import { loadMassLabelingLoadRequestV2 } from "./signal-mass-labeling-extension";
import { requestMassLabelingExtensionV2 } from "./signal-mass-labeling-extension-request";
import { enqueueMassLabelingExtensionV2, MASS_LABELING_EXTENSION_CLAIM_SQL_V2, MASS_LABELING_EXTENSION_MAX_ATTEMPTS_V2,
  MASS_LABELING_EXTENSION_NEEDED_SQL_V2, runMassLabelingExtensionRequestV2 } from "./signal-mass-labeling-extension-queue";

const workspace = "00000000-0000-4000-8000-000000000002", actor = "00000000-0000-4000-8000-0000000000c1", other = "00000000-0000-4000-8000-0000000000c2";
const first = "00000000-0000-4000-8000-000000000003", second = "00000000-0000-4000-8000-000000000033";
const request = "00000000-0000-4000-8000-0000000000a1", key = "00000000-0000-4000-8000-0000000000b1", again = "00000000-0000-4000-8000-0000000000b2";
type Call = { sql: string; params: unknown[] };
type Options = { role?: string; selected?: string | null; needed?: boolean; found?: { id: string; status: string } };
/** A database where an internal administrator asks, the brand is served from `first`, and its corpus is at revision 11. */
function fake(options: Options = {}) {
  const calls: Call[] = [];
  const query = async (sql: string, params: unknown[] = []) => {
    calls.push({ sql, params });
    if (sql.includes("grant_access.access_level brand_access_level")) return { rows: [{ workspace_status: "active", brand_status: "active", organization_status: "active",
      brand_same_organization: true, actor_status: "active", user_type: "noisia_internal", primary_role: options.role ?? "noisia_admin", same_organization: true, brand_access_level: "admin" }] };
    if (sql.includes("FROM signal_workspace_features")) return { rows: [{ enabled: true }] };
    if (sql.includes("FROM signal_mass_labeling_selections WHERE workspace_id=$1")) return { rows: options.selected === null ? [] : [{ map_id: options.selected ?? first }] };
    if (sql.includes("SELECT latest.id FROM signal_mass_labeling_maps chosen")) return { rows: [{ id: first }] };
    if (sql === MASS_LABELING_EXTENSION_NEEDED_SQL_V2) return { rows: [{ input_revision: "11", needed: options.needed ?? true }] };
    if (sql.startsWith("SELECT id,status FROM signal_mass_labeling_extension_requests")) return { rows: options.found ? [options.found] : [] };
    if (sql.startsWith("INSERT INTO signal_mass_labeling_extension_requests")) return { rows: [{ id: request }] };
    return { rows: [] };
  };
  return { calls, database: { query, connect: async () => ({ query, release: () => undefined }) } as never };
}
const wrote = (calls: Call[]) => calls.filter(call => /^(INSERT|UPDATE|DELETE)/u.test(call.sql));

test("asking to add a load leaves a request and extends nothing", async () => {
  const db = fake();
  assert.deepEqual(await enqueueMassLabelingExtensionV2({ database: db.database, workspace_id: workspace, actor_user_id: actor, idempotency_key: key }),
    { contract_version: "mass-labeling-extension-queue-v2", request_id: request, input_revision: "11", status: "queued", replayed: false });
  const written = wrote(db.calls);
  assert.equal(written.length, 1, "one row, and nothing else");
  assert.match(written[0]!.sql, /^INSERT INTO signal_mass_labeling_extension_requests\(workspace_id,input_revision,actor_user_id,idempotency_key,cap_micro_usd\)/u);
  assert.deepEqual(written[0]!.params, [workspace, "11", actor, key, null]);
  assert.equal(db.calls.some(call => call.sql.includes("signal_mass_labeling_items") && call.sql.startsWith("INSERT")), false, "no mention is written on any map");
  // It is one short transaction, and two clicks at once wait for each other.
  assert.equal(db.calls[0]!.sql, "BEGIN"); assert.equal(db.calls.at(-1)!.sql, "COMMIT");
  assert.ok(db.calls.some(call => call.sql.includes("pg_advisory_xact_lock(hashtextextended('mfp-labeling-extension-request:'||$1,0))")));
  // A ceiling of the caller's goes with the request, for the worker to ask under.
  const capped = fake();
  await enqueueMassLabelingExtensionV2({ database: capped.database, workspace_id: workspace, actor_user_id: actor, idempotency_key: key, cap_micro_usd: 5_000_000 });
  assert.equal(wrote(capped.calls)[0]!.params[4], 5_000_000);
});

test("asking again finds the request that waits or is being done, and writes nothing", async () => {
  for (const status of ["queued", "running"] as const) {
    const db = fake({ found: { id: request, status } });
    assert.deepEqual(await enqueueMassLabelingExtensionV2({ database: db.database, workspace_id: workspace, actor_user_id: other, idempotency_key: again }),
      { contract_version: "mass-labeling-extension-queue-v2", request_id: request, input_revision: "11", status, replayed: true });
    assert.equal(wrote(db.calls).length, 0);
  }
});

test("a request that failed, or ended without sending what is new to classify, is asked again on its own row", async () => {
  for (const status of ["failed", "completed"] as const) {
    const db = fake({ found: { id: request, status }, needed: true });
    assert.deepEqual(await enqueueMassLabelingExtensionV2({ database: db.database, workspace_id: workspace, actor_user_id: other, idempotency_key: again }),
      { contract_version: "mass-labeling-extension-queue-v2", request_id: request, input_revision: "11", status: "queued", replayed: false });
    const written = wrote(db.calls);
    assert.equal(written.length, 1);
    assert.match(written[0]!.sql, /^UPDATE signal_mass_labeling_extension_requests SET status='queued',error_code=NULL,actor_user_id=\$2,idempotency_key=\$3,\s+cap_micro_usd=\$4,attempts=0,lease_token=NULL/u);
    assert.deepEqual(written[0]!.params, [request, other, again, null], "with the person and the key of the new attempt");
  }
});

test("with nothing to add, a request done before is the answer, and without one it is refused", async () => {
  const done = fake({ found: { id: request, status: "completed" }, needed: false });
  assert.deepEqual(await enqueueMassLabelingExtensionV2({ database: done.database, workspace_id: workspace, actor_user_id: actor, idempotency_key: key }),
    { contract_version: "mass-labeling-extension-queue-v2", request_id: request, input_revision: "11", status: "completed", replayed: true });
  assert.equal(wrote(done.calls).length, 0);
  const none = fake({ needed: false });
  await assert.rejects(enqueueMassLabelingExtensionV2({ database: none.database, workspace_id: workspace, actor_user_id: actor, idempotency_key: key }),
    (error: unknown) => error instanceof SignalLabelingError && error.code === "mass_labeling_extension_not_needed" && error.status === 409);
  assert.equal(wrote(none.calls).length, 0); assert.equal(none.calls.at(-1)!.sql, "ROLLBACK");
});

test("who may not ask, a brand with no map chosen and a malformed request are refused before anything is written", async () => {
  const viewer = fake({ role: "client_viewer" });
  await assert.rejects(enqueueMassLabelingExtensionV2({ database: viewer.database, workspace_id: workspace, actor_user_id: actor, idempotency_key: key }), /mass_labeling_forbidden/u);
  assert.equal(wrote(viewer.calls).length, 0);
  const unchosen = fake({ selected: null });
  await assert.rejects(enqueueMassLabelingExtensionV2({ database: unchosen.database, workspace_id: workspace, actor_user_id: actor, idempotency_key: key }), /mass_labeling_extension_selection_required/u);
  assert.equal(wrote(unchosen.calls).length, 0);
  for (const bad of [{ workspace_id: "x" }, { idempotency_key: "x" }, { cap_micro_usd: 0 }, { cap_micro_usd: 1.5 }]) {
    const db = fake();
    await assert.rejects(enqueueMassLabelingExtensionV2({ database: db.database, workspace_id: workspace, actor_user_id: actor, idempotency_key: key, ...bad }),
      (error: unknown) => error instanceof SignalLabelingError && error.code === "mass_labeling_extension_invalid" && error.status === 422);
    assert.equal(db.calls.length, 0);
  }
});

test("there is a load to add when the corpus is ahead of the family's last map, or that map is an extension nobody sent to classify", () => {
  const sql = MASS_LABELING_EXTENSION_NEEDED_SQL_V2;
  assert.match(sql, /state\.input_revision>map\.input_revision OR \(map\.extends_map_id IS NOT NULL AND map\.id<>\$3::uuid AND state\.input_revision=map\.input_revision/u);
  assert.match(sql, /AND NOT EXISTS\(SELECT 1 FROM signal_mass_labeling_runs mass WHERE mass\.workspace_id=map\.workspace_id AND mass\.map_id=map\.id\)/u);
  assert.match(sql, /NOT EXISTS\(SELECT 1 FROM signal_mass_labeling_results result WHERE result\.map_id=item\.map_id AND result\.root_id=item\.root_id\)/u);
});

/** The worker's side: what the claim returns, and what the step that extends and asks does. */
function worker(claimed: Record<string, unknown> | null) {
  const calls: Call[] = [];
  const query = async (sql: string, params: unknown[] = []) => { calls.push({ sql, params }); return { rows: sql === MASS_LABELING_EXTENSION_CLAIM_SQL_V2 && claimed ? [claimed] : [] }; };
  return { calls, database: { query } as never, ends: () => calls.filter(call => call.sql.includes("completed_at=clock_timestamp()")) };
}
const taken = { id: request, input_revision: "11", workspace_id: workspace, actor_user_id: actor, idempotency_key: key, cap_micro_usd: null, attempts: 1, lease_token: again };
const made = { contract_version: "mass-labeling-extension-request-v2" as const, map_id: second, extends_map_id: first, family_map_id: first, root_count: 15,
  extension: {} as never, classification: "requested" as const, estimated_micro_usd: 100, cap_micro_usd: 300 };

test("the worker takes one request, extends and asks as the person who left it, and writes what it left", async () => {
  const idle = worker(null);
  assert.deepEqual(await runMassLabelingExtensionRequestV2({ database: idle.database, provider_available: true, parts: { request: async () => assert.fail("nothing to do") } }), { status: "idle" });
  const db = worker(taken); const asked: unknown[] = [];
  assert.deepEqual(await runMassLabelingExtensionRequestV2({ database: db.database, provider_available: true,
    parts: { request: async args => { asked.push(args); return made; } } }), { status: "completed", request_id: request, error_code: null });
  assert.deepEqual(asked.map(args => { const { database: _database, ...rest } = args as Record<string, unknown>; return rest; }),
    [{ workspace_id: workspace, actor_user_id: actor, idempotency_key: key, target_revision: "11", provider_available: true }], "no ceiling of its own: the server sets it from the estimate");
  assert.deepEqual(db.ends().map(call => call.params), [[request, again, "completed", null, second, "requested"]]);
  assert.match(db.ends()[0]!.sql, /WHERE id=\$1 AND lease_token=\$2::uuid AND status='running'/u, "only the worker that holds it ends it");
  // A ceiling of the caller's is the one the classification is asked under.
  const capped = worker({ ...taken, cap_micro_usd: "5000000" }); let cap: unknown;
  await runMassLabelingExtensionRequestV2({ database: capped.database, provider_available: false, parts: { request: async args => { cap = [args.cap_micro_usd, args.provider_available]; return made; } } });
  assert.deepEqual(cap, [5_000_000, false]);
});

test("what refuses a load is kept on the request with its code, and anything else as a general failure", async () => {
  const refused = worker(taken);
  assert.deepEqual(await runMassLabelingExtensionRequestV2({ database: refused.database, provider_available: true,
    parts: { request: async () => { throw new SignalLabelingError("listening_run_active", 409); } } }), { status: "failed", request_id: request, error_code: "listening_run_active" });
  assert.deepEqual(refused.ends().map(call => call.params), [[request, again, "failed", "listening_run_active", null, null]]);
  const broken = worker(taken);
  assert.deepEqual(await runMassLabelingExtensionRequestV2({ database: broken.database, provider_available: true,
    parts: { request: async () => { throw new Error("connection terminated"); } } }), { status: "failed", request_id: request, error_code: "mass_labeling_extension_failed" });
});

test("a request taken again after its worker died finds the map extended and its pass asked for, and does neither twice", async () => {
  const db = worker({ ...taken, attempts: 2 });
  const never = (async () => assert.fail("nothing is asked for twice")) as never;
  assert.deepEqual(await runMassLabelingExtensionRequestV2({ database: db.database, provider_available: true, parts: { request: step => requestMassLabelingExtensionV2({ ...step, parts: {
    // The extension is there: asking for it again answers with it, replayed.
    extend: (async () => ({ map_id: second, extends_map_id: first, family_map_id: first, root_count: 15, replayed: true, extension: { classification: { pending: 5 } } })) as never,
    // And a pass was asked for on it before the worker died.
    status: (async () => ({ map: { id: second }, run: { id: request }, estimated_micro_usd: null })) as never, enable: never, request: never } }) } }),
    { status: "completed", request_id: request, error_code: null });
  assert.deepEqual(db.ends().map(call => call.params), [[request, again, "completed", null, second, "already_requested"]]);
});

test("a request whose worker dies on it every time is given up, without trying once more", async () => {
  const db = worker({ ...taken, attempts: MASS_LABELING_EXTENSION_MAX_ATTEMPTS_V2 + 1 });
  assert.deepEqual(await runMassLabelingExtensionRequestV2({ database: db.database, provider_available: true, parts: { request: async () => assert.fail("not tried again") } }),
    { status: "failed", request_id: request, error_code: "mass_labeling_extension_interrupted" });
  const last = worker({ ...taken, attempts: MASS_LABELING_EXTENSION_MAX_ATTEMPTS_V2 }); let tried = false;
  await runMassLabelingExtensionRequestV2({ database: last.database, provider_available: true, parts: { request: async () => { tried = true; return made; } } });
  assert.equal(tried, true, "the last attempt allowed is made");
});

test("one worker holds a request at a time, and one whose worker stopped answering is taken by another", () => {
  const sql = MASS_LABELING_EXTENSION_CLAIM_SQL_V2;
  assert.match(sql, /WHERE status='queued' OR status='running' AND lease_until<now\(\)\s+ORDER BY created_at,id LIMIT 1 FOR UPDATE SKIP LOCKED/u);
  assert.match(sql, /SET status='running',lease_token=\$1::uuid,\s+lease_until=now\(\)\+interval '5 minutes',attempts=attempts\+1/u);
});

test("the screen reads a load being added only for the corpus of today, and not one that is done", async () => {
  const calls: Call[] = [];
  const row = { status: "running", error_code: null, requested_at: "2026-12-11T00:00:00Z", started_at: "2026-12-11T00:00:04Z" };
  const client = { query: async (sql: string, params: unknown[] = []) => { calls.push({ sql, params }); return { rows: [row] }; } };
  assert.deepEqual(await loadMassLabelingLoadRequestV2(client as never, { workspace_id: workspace }), row);
  assert.match(calls[0]!.sql, /JOIN signal_corpus_preparation_input_state state ON state\.workspace_id=request\.workspace_id AND state\.input_revision=request\.input_revision/u);
  assert.match(calls[0]!.sql, /request\.status IN\('queued','running','failed'\)/u);
  assert.equal(await loadMassLabelingLoadRequestV2({ query: async () => ({ rows: [] }) } as never, { workspace_id: workspace }), null);
});

test("the table of requests is new and alone: one per brand and revision, closed to the public roles", () => {
  const sql = readFileSync(new URL("./migrations/0306_signal_mass_labeling_extension_requests.sql", import.meta.url), "utf8");
  assert.match(sql, /CREATE TABLE IF NOT EXISTS signal_mass_labeling_extension_requests/u);
  assert.match(sql, /CREATE UNIQUE INDEX IF NOT EXISTS signal_mass_labeling_extension_requests_once\s+ON signal_mass_labeling_extension_requests \(workspace_id, input_revision\)/u);
  assert.match(sql, /ENABLE ROW LEVEL SECURITY/u); assert.match(sql, /REVOKE ALL ON TABLE signal_mass_labeling_extension_requests FROM PUBLIC/u);
  assert.equal(/^\s*(ALTER TABLE (?!signal_mass_labeling_extension_requests)|DROP |UPDATE |DELETE |CREATE OR REPLACE )/mu.test(sql), false, "nothing that exists is touched");
});
