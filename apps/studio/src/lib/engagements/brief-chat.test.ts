import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
const load = createRequire(import.meta.url);
const id = "11111111-1111-4111-8111-111111111111";
const other = "22222222-2222-4222-8222-222222222222";
const admin = {
  id,
  primaryRole: "client_admin",
  userType: "client",
  status: "active",
  organizationId: id,
  email: "actor@example.invalid",
};
for (const scenario of ["missing grant", "other brand", "own brief"]) {
  test("brief chat scopes the stored messages before contacting a provider for " + scenario, async (t) => {
    Object.assign(process.env, {
      NODE_ENV: "test",
      RAILWAY_ENVIRONMENT: "test",
      VERCEL_ENV: "test",
      NOISIA_ENABLE_LOCAL_AUTH_OVERRIDE: "true",
      NOISIA_LOCAL_AUTH_EMAIL: admin.email,
      DATABASE_URL: "postgresql://localhost/unused",
    });
    const { db, pool } = load("../db");
    const chain = { from: () => chain, where: () => chain, limit: async () => [admin] };
    t.mock.method(db, "select", () => chain);
    let denied = false;
    const messages: { key: string; author: string; text: string }[] = [];
    t.mock.method(pool, "connect", async () => ({
      release() {},
      async query(sql: string, binds: unknown[]) {
        if (/^(BEGIN|COMMIT|ROLLBACK|SET LOCAL)/.test(sql)) return { rows: [] };
        if (sql.includes("FROM users u JOIN brands b")) {
          assert.deepEqual(binds, [id, id]);
          return { rows: [{ ...admin, organization: id }] };
        }
        if (sql.includes("FROM user_brand_access")) {
          if (scenario === "missing grant") denied = true;
          return { rows: denied ? [] : [{ ok: true }] };
        }
        if (sql.includes("SELECT id FROM brand_engagements") && scenario === "other brand") {
          assert.equal(binds[0], other);
          assert.equal(binds[1], id);
          denied = true;
          return { rows: [] };
        }
        if (sql.includes("SELECT id FROM brand_engagements")) return { rows: [{ id: other }] };
        if (sql.includes("LEFT JOIN brief_chat_sessions"))
          return {
            rows: [{ kind: "brand_study", title: "Draft", messages, journal: { private: "secret" } }],
          };
        throw Error("unexpected access");
      },
    }));
    t.mock.method(globalThis, "fetch", async () => {
      throw Error("offline");
    });
    const { GET } = load("../../app/api/brands/[id]/engagements/[engagementId]/chat/route");
    const response = await GET(new Request("https://studio.invalid/"), {
      params: Promise.resolve({ id, engagementId: other }),
    });
    if (scenario === "own brief") {
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), { data: { messages: [] } });
      // A repeated key must return the saved reply before authorizing any paid turn.
      messages.push(
        { key: id, author: "person", text: "Hola" },
        { key: id, author: "agent", text: "Hola… [Respuesta recortada]" },
      );
      const { runBriefChat } = load("./brief-chat");
      const retry = await runBriefChat(
        pool,
        { actor_user_id: id, brand_id: id, engagement_id: other },
        { key: id, message: "Hola", locale: "es-MX" },
      );
      assert.deepEqual(retry, { messages });
      return;
    }
    assert.equal(response.status, 404);
    assert.equal(denied, true);
    assert.deepEqual(await response.json(), { error: "not_found" });
  });
}
test("brief collection has safe defaults and requires two bounded comment limits", () => {
  const { briefCollection } = load("@noisia/db/brief-collection");
  const options = briefCollection({});
  assert.equal(options.history_months, 3);
  assert.equal(options.networks.length, 7);
  assert.equal(options.comments, false);
  for (const months of [1, 3, 12, 24])
    assert.equal(briefCollection({ history_months: ["m" + months] }).history_months, months);
  for (const bad of [
    { history_months: ["m5"] },
    { networks: ["private"] },
    { comments: ["yes"] },
    { comments: ["yes"], top_posts: "4", comments_per_post: "0" },
    { comments: ["yes"], top_posts: "51", comments_per_post: "20" },
    { comments: ["yes"], top_posts: "10", comments_per_post: "501" },
  ])
    assert.throws(() => briefCollection(bad));
  assert.deepEqual(
    briefCollection({ comments: ["yes"], top_posts: "8", comments_per_post: "32", keywords: "demo\n#demo" })
      .comments,
    { top_posts: 8, comments_per_post: 32 },
  );
  assert.deepEqual(briefCollection({ comments: ["yes"], top_posts: "50", comments_per_post: "500" }).comments,
    { top_posts: 50, comments_per_post: 500 });
});
test("only a team manager can approve a request for comments, and retries schedule Sources once", async (t) => {
  const { approveBrandEngagementBriefV1 } = load("@noisia/db");
  const { db, pool } = load("../db");
  const actor = { ...admin, userType: "client", primaryRole: "client_admin", organization: id };
  let approved = false;
  const row = {
    id: other,
    brand_id: id,
    status: "draft",
    title: "Draft",
    created_at: new Date(),
    updated_at: new Date(),
    revision: 3,
  };
  const scope = {
    brand_id: id,
    actor_user_id: id,
    engagement_id: other,
    chat: true,
    revision: 3,
    database: pool,
  };
  const chain = { from: () => chain, where: () => chain, limit: async () => [actor] };
  t.mock.method(db, "select", () => chain);
  t.mock.method(pool, "connect", async () => ({
    release() {},
    async query(sql: string) {
      if (/^(BEGIN|ROLLBACK|COMMIT|SET LOCAL)/.test(sql)) return { rows: [] };
      if (sql.includes("FROM users u JOIN brands b")) return { rows: [actor] };
      if (
        sql.includes("FROM user_brand_access") ||
        sql.includes("SELECT 1 FROM brand_engagements") ||
        sql.includes("SELECT id FROM brand_engagements")
      )
        return { rows: [{ id: other }] };
      if (sql.includes("FROM brand_engagements engagement"))
        return { rows: [{ ...row, approved_revision: approved ? 3 : null }] };
      if (sql.includes("SELECT revision, content_digest")) return { rows: [{ revision: 3 }] };
      if (sql.includes("SELECT r.answers,b.name FROM brand_engagement_brief_revisions"))
        return { rows: [{ name: "Nube", answers: { comments: ["yes"], top_posts: "20", comments_per_post: "100" } }] };
      if (sql.includes("FROM brand_onboarding_conversations")) return { rows: [{ id }] };
      if (sql.includes("onboarding_agent_sessions")) return { rows: [] };
      if (sql.startsWith("UPDATE brand_engagements SET status=")) {
        approved = true;
        return { rows: [] };
      }
      throw Error("unexpected query");
    },
  }));
  await assert.rejects(approveBrandEngagementBriefV1(scope), {
    status: 403,
    code: "comments_require_manager",
  });
  assert.equal(approved, false);
  actor.userType = "noisia_internal";
  actor.primaryRole = "insights_manager";
  const after = t.mock.method(load("next/server"), "after", () => {});
  const { POST } = load("../../app/api/brands/[id]/engagements/[engagementId]/approve/route");
  for (const expected of [true, false]) {
    const response = await POST(
      new Request("https://studio.invalid/", { method: "POST", body: JSON.stringify({ revision: 3 }) }),
      { params: Promise.resolve({ id, engagementId: other }) },
    );
    assert.equal(response.status, 200);
    assert.equal((await response.json()).data.newlyApproved, expected);
  }
  assert.equal(after.mock.callCount(), 1);
});

test("accepting identical text survives a client reload and a later agent edit", async (t) => {
  const { db, pool } = load("../db");
  const chain = { from: () => chain, where: () => chain, limit: async () => [admin] };
  t.mock.method(db, "select", () => chain);
  const row = {
    id: other,
    brand_id: id,
    kind: "brand_study",
    status: "draft",
    title: "Draft",
    created_at: new Date(),
    updated_at: new Date(),
    revision: 1,
  };
  const saved = {
    answers: { decision: "Original", keywords: "Fresh" },
    field_sources: { decision: { by: "agent" }, keywords: { by: "agent" } },
  };
  t.mock.method(pool, "connect", async () => ({
    release() {},
    async query(sql: string, binds: string[]) {
      if (/^(BEGIN|ROLLBACK|COMMIT|SET LOCAL)/.test(sql) || sql.includes("FROM brand_engagement_studies"))
        return { rows: [] };
      if (sql.includes("FROM users u JOIN brands b")) return { rows: [{ ...admin, organization: id }] };
      if (
        sql.includes("FROM user_brand_access") ||
        sql.includes("SELECT 1 FROM brand_engagements") ||
        sql.includes("SELECT id FROM brand_engagements") ||
        sql.includes("FROM brand_engagements engagement")
      )
        return { rows: [row] };
      if (sql.includes("SELECT revision, content_digest")) return { rows: [{ revision: row.revision }] };
      if (sql.includes("SELECT revision.revision") || sql.includes("SELECT answers,field_sources"))
        return { rows: [{ ...saved, revision: row.revision, created_at: new Date() }] };
      if (sql.includes("INSERT INTO brand_engagement_brief_revisions")) {
        saved.answers = JSON.parse(binds[4]!);
        saved.field_sources = JSON.parse(binds[5]!);
        row.revision++;
        return { rows: [] };
      }
      if (sql.startsWith("UPDATE brand_engagements SET updated_at")) return { rows: [] };
      throw Error("unexpected query");
    },
  }));
  const { GET, PUT } = load("../../app/api/brands/[id]/engagements/[engagementId]/route");
  const params = Promise.resolve({ id, engagementId: other });
  const response = await PUT(
    new Request("https://studio.invalid/", {
      method: "PUT",
      body: JSON.stringify({
        expected_revision: 1,
        expected_title: "Draft",
        answers: saved.answers,
        field_sources: {
          decision: { by: "human" },
          keywords: { by: "agent", verified: true, quote: "untrusted" },
        },
      }),
    }),
    { params },
  );
  assert.equal(response.status, 200);
  const doc = await (await GET(new Request("https://studio.invalid/"), { params })).json();
  assert.equal(doc.data.revisions[0].field_sources.decision.by, "human");
  assert.deepEqual(saved.field_sources.keywords, { by: "agent" });
  await load("@noisia/db").saveBrandEngagementBriefV1({
    database: pool,
    brand_id: id,
    actor_user_id: id,
    engagement_id: other,
    chat: true,
    expected_revision: 2,
    expected_title: "Draft",
    template_key: row.kind,
    template_version: 2,
    publicFields: ["decision", "keywords"],
    provenance: "agent",
    answers: { decision: "Replace", keywords: "New" },
  });
  assert.deepEqual(saved.answers, { decision: "Original", keywords: "New" });
});

test("a bounded brief prepares keyword queries and cannot start an unrestricted legacy connector", async () => {
  const { briefCollection } = load("@noisia/db/brief-collection");
  const { planBriefCapture } = load("./brief-capture");
  const collection = briefCollection({
    history_months: ["m12"],
    networks: ["news"],
    comments: ["yes"],
    top_posts: "10",
    comments_per_post: "20",
    keywords: '#Winter,Some "term"',
  });
  const slots = [{ slot_key: "primary", scope: "primary_brand", label: "Main", desired_state: "active" }];
  const identity = { name: "Demo", aliases: [], competitors: [], categories: [] };
  const calls: string[] = [];
  const start = async (slot: string) => {
    calls.push(slot);
    return true;
  };
  const files = await planBriefCapture(identity, slots, collection, true, start);
  assert.deepEqual(calls, []);
  assert.equal(files[0].query, '"Demo" OR "Winter" OR "Some term"');
  assert.deepEqual(files[0].collection, collection);
  assert.deepEqual(await planBriefCapture(identity, slots, null, true, start), []);
  assert.deepEqual(calls, ["primary"]);
});
