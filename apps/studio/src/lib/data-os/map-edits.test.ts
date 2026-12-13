import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";

const load = createRequire(import.meta.url);
const workspaceId = "11111111-1111-4111-8111-111111111111";
const actor = "22222222-2222-4222-8222-222222222222";
const context = { params: Promise.resolve({ workspaceId }) };
const root = "../../app/api/data-os/signal/[workspaceId]/";
const change = { category: "Outdoor", lexicon_terms: [], expected_revision: 4 };
const selection = { idempotency_key: "select-one", selection: {
  concept_key: "shade", selected: true, expected_selection_revision: 0 } };
const override = { root_id: actor, concept_key: "shade", verdict: "belongs", decided_via: "human_ui" };
const request = (body: unknown) => new Request("https://example.invalid", { method: "PUT", body: JSON.stringify(body) });

test("actual map handlers use locked DB grants, preserve private settings and never start work", async t => {
  process.env.DATABASE_URL = "postgresql://localhost/unused";
  process.env.NOISIA_CONCEPT_MEMBERSHIP_ENABLED = "true";
  const { pool } = load("../db");
  const topics = load(root + "topics/_lib");
  const entry = load.cache[load.resolve(root + "topics/_lib")]!;
  const appUser = { id: actor, primaryRole: "client_admin", userType: "client", status: "active" };
  entry.exports = { ...topics, loadSignalWorkspaceContextForTopics: async () => ({
    session: { appUser }, workspace: { id: workspaceId } }) };
  t.after(() => { entry.exports = topics; });
  const settings = load(root + "labeling/settings/route");
  const memberships = load(root + "memberships/route");
  const authority = { workspace_status: "active", brand_status: "active", organization_status: "active",
    brand_same_organization: true, same_organization: true, actor_status: "active", user_type: "client",
    primary_role: "client_admin", brand_access_level: "comment" };
  const writes: unknown[][] = [];
  const unexpected: string[] = [];
  let locks = 0;
  t.mock.method(globalThis, "fetch", () => { unexpected.push("fetch"); throw Error(); });
  t.mock.method(pool, "connect", async () => ({ release() {}, async query(sql: string, args: unknown[]) {
    const result = (...rows: unknown[]) => ({ rows, rowCount: rows.length });
    if (/^(BEGIN|COMMIT|ROLLBACK|SET LOCAL)|pg_advisory_xact_lock/u.test(sql)) return result();
    if (sql.includes("FOR SHARE")) { locks++; return result(); }
    if (sql.includes("workspace.status workspace_status")) {
      assert.deepEqual(args, [workspaceId, actor]);
      return result(authority);
    }
    if (sql.includes("signal_workspace_features")) return result({ enabled: true });
    if (sql.includes("FROM signal_mass_labeling_study_policies")) return result({
      category: "Outdoor", lexicon_terms: ["sun"], revision: 4, interests: [], display_names: {},
      lexicon_provenance: "brand_os", candidate_language: "original", interest_threshold: 0.72, source_digest: "private" });
    if (sql.includes("SELECT DISTINCT topic.topic_key")) return result();
    if (sql.includes("membership-override-targets")) return result(override);
    if (sql.includes("FROM signal_membership_concepts_v1")) return result({ taxonomy_term_id: actor, topic: { definition_revision: 1 } });
    if (sql.includes("FROM signal_defined_interest_")) return result();
    if (/^\s*(?:INSERT INTO|UPDATE) signal_(?:mass_labeling_study_policies|concept_membership_overrides|defined_interest_selection_operations|defined_interest_selections)\b/u.test(sql)) {
      writes.push(args);
      return result({});
    }
    unexpected.push(sql);
    throw Error("unexpected query");
  }}));
  assert.deepEqual(await (await settings.GET(new Request("https://example.invalid"), context)).json(),
    { category: "Outdoor", lexicon_terms: ["sun"], revision: 4, can_edit: true });
  assert.equal((await settings.PUT(request({ ...change, interest_threshold: 1 }), context)).status, 422);
  assert.equal((await settings.PUT(request({ ...change, expected_revision: 0 }), context)).status, 409);
  assert.deepEqual(await (await settings.PUT(request(change), context)).json(),
    { category: "Outdoor", lexicon_terms: [], revision: 5, can_edit: true });
  assert.deepEqual(writes[0], [workspaceId, 5, "Outdoor", [], "original", 0.72, "[]", "analyst", null, "{}", actor]);
  assert.deepEqual(await (await memberships.PATCH(request(selection), context)).json(), { selected: true, selection_revision: 1 });
  assert.deepEqual(await (await memberships.PATCH(request({ overrides: [override] }), context)).json(), { updated: 1 });
  assert.ok(locks >= 6);
  assert.equal(writes.length, 5);
  assert.equal((await memberships.PATCH(request({ overrides: [{ ...override, decided_via: "agent_assisted" }] }), context)).status, 400);
  assert.equal((await memberships.POST(request({ idempotency_key: "paid-test" }), context)).status, 403);
  assert.equal((await memberships.GET(request({}), context)).status, 403);
  for (const patch of [{ brand_access_level: "read" }, { same_organization: false }, { actor_status: "suspended" },
    { organization_status: "suspended" }, { primary_role: "client_viewer" }]) {
    const saved = { ...authority };
    Object.assign(authority, patch);
    assert.equal((await settings.PUT(request(change), context)).status, 403);
    assert.equal((await memberships.PATCH(request(selection), context)).status, 403);
    Object.assign(authority, saved);
  }
  appUser.primaryRole = "client_viewer";
  assert.equal((await settings.GET(request({}), context)).status, 403);
  assert.equal((await memberships.PATCH(request(selection), context)).status, 403);
  assert.equal(writes.length, 5);
  assert.deepEqual(unexpected, []);
});
