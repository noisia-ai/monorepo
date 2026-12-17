import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";

test("legacy monthly insights expose only publication state to both client roles", async t => {
  process.env.DATABASE_URL = "postgresql://localhost/unused";
  const load = createRequire(import.meta.url);
  const { pool } = load("../db");
  const actor = { primaryRole: "client_viewer", userType: "client", status: "active" };
  const workspace = "11111111-1111-4111-8111-111111111111";
  const params = Promise.resolve({ outputId: "sample" });
  let allowed = true;
  for (const [path, patch] of Object.entries({
    "../auth/session": { getAuthenticatedAppUser: async () => ({ appUser: actor }) },
    "../data/signal": { getSignalOutputForUser: async () => allowed ? {} : null },
    "./signal-workspace": { resolveLegacyOutputSignalWorkspaceForUser: async () => ({ id: workspace }) },
  })) {
    const original = load(path);
    const entry = load.cache[load.resolve(path)]!;
    entry.exports = { ...original, ...patch };
    t.after(() => { entry.exports = original; });
  }
  let reads = 0;
  t.mock.method(pool, "query", async (_sql: string, args: unknown[]) => {
    reads++;
    assert.equal(args[0], workspace);
    return { rows: [{ status: "completed", id: "internal", input_tokens: 13, output_tokens: 14,
      budget_cap_usd: 1, estimated_cost_usd: 2, actual_cost_usd: 3, error_summary: { message: "internal" },
      completed_at: "2026-12-13T00:00:00.000Z" }] };
  });
  const { GET, POST } = load("../../app/api/signal-v2/[outputId]/monthly-insights/route");
  const request = new Request("https://example.invalid");
  for (actor.primaryRole of ["client_admin", "client_viewer"]) {
    const response = await GET(request, { params });
    assert.deepEqual(await response.json(), { ok: true, run: { status: "completed" } });
    assert.match(response.headers.get("cache-control"), /no-store/);
    assert.equal((await POST(request, { params })).status, 403);
  }
  allowed = false;
  assert.equal((await GET(request, { params })).status, 404);
  assert.equal(reads, 2);
  actor.primaryRole = "noisia_admin";
  actor.userType = "noisia_internal";
  allowed = true;
  const result = await (await GET(request, { params })).json();
  assert.equal(result.run.completed_at, "2026-12-13T00:00:00.000Z");
  assert.doesNotMatch(JSON.stringify(result), /internal|usd|tokens/);
});
