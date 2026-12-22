import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import type { Pool, PoolClient } from "pg";
import { approveBrandEngagementBriefV1, archiveBrandEngagementV1, createBrandEngagementV1 } from "../brand-engagements";
import * as chat from "../brief-chat";
import { createProcessingPolicyIdentitiesV1 } from "./signal-processing-policy.fixture";

async function fixture(db: PoolClient, pool: Pool) {
  const ids = await createProcessingPolicyIdentitiesV1({ database: pool, scoped: db });
  const database = {
    connect: (async () => ({
      release() {},
      query(sql: string, params?: unknown[]) {
        if (sql === "BEGIN") return db.query("SAVEPOINT app");
        if (sql === "COMMIT") return db.query("RELEASE SAVEPOINT app");
        if (sql === "ROLLBACK") return db.query("ROLLBACK TO SAVEPOINT app");
        return db.query(sql, params);
      },
    })) as unknown as Pool["connect"],
  };
  const team = { database, brand_id: ids.first.brand_id, actor_user_id: ids.actors.internal };
  const create = async () => {
    const draft = await createBrandEngagementV1({
      ...team,
      kind: "brand_study",
      title: "Synthetic",
      template_key: "brand_study",
      template_version: 1,
    });
    const scope = { ...team, engagement_id: draft.id };
    const store = chat.briefChat(database, scope);
    const remote = randomUUID();
    await store.append({ key: randomUUID(), author: "person", text: "Hola" });
    const revision = await store.save("0", { remote }, remote);
    return { scope, store, remote, revision };
  };
  return { create, db };
}

function scenario(name: string, work: (f: Awaited<ReturnType<typeof fixture>>) => Promise<void>) {
  test(name, { skip: process.env.NOISIA_MFP_PG_CI !== "true" }, async () => {
    const { openDatabase } = await import(new URL("../../../scripts/dev-corpus/guard.mjs", import.meta.url).href);
    const pool: Pool = await openDatabase(),
      db = await pool.connect();
    try {
      await db.query("BEGIN");
      await work(await fixture(db, pool));
    } finally {
      await db.query("ROLLBACK");
      db.release();
      await pool.end();
    }
  });
}

scenario("approval and archive queue remote deletion and prevent stale saves", async ({ create, db }) => {
  for (const close of ["approve", "archive"]) {
    const { scope, store, remote, revision } = await create();
    if (close === "approve") await approveBrandEngagementBriefV1({ ...scope, revision: 1 });
    else await archiveBrandEngagementV1(scope);
    assert.equal((await db.query("SELECT FROM onboarding_agent_deletions WHERE remote_id=$1", [remote])).rowCount, 1);
    await assert.rejects(store.save(revision, { remote }, remote));
    if (close === "approve") {
      assert.equal((await store.read()).data, undefined);
      assert.equal((await store.read()).messages.length, 1);
      await assert.rejects(store.append({ key: randomUUID(), author: "person", text: "late" }));
    }
  }
});

scenario("30 days of inactivity expire only old sessions and reject stale journals", async ({ create, db }) => {
  const old = await create(),
    fresh = await create();
  await db.query("UPDATE brief_chat_sessions SET updated_at=now()-interval '31 days' WHERE remote_id=$1", [old.remote]);
  await chat.expireBriefSessions(db);
  await chat.expireBriefSessions(db);
  const expired = await old.store.read();
  assert.equal(expired.data, undefined);
  assert.deepEqual(expired.messages, []);
  await assert.rejects(old.store.save(old.revision, { remote: old.remote }, old.remote));
  assert.deepEqual((await fresh.store.read()).data, { remote: fresh.remote });
  assert.deepEqual(
    (
      await db.query("SELECT remote_id FROM onboarding_agent_deletions WHERE remote_id=ANY($1)", [
        [old.remote, fresh.remote],
      ])
    ).rows,
    [{ remote_id: old.remote }],
  );
});

scenario("brief message count and UTF-8 bytes are bounded independently", async ({ create, db }) => {
  const { remote } = await create();
  for (const value of [Array(201).fill({}), ["é".repeat(1048576)]]) {
    await db.query("SAVEPOINT limit_check");
    await assert.rejects(
      db.query("UPDATE brief_chat_sessions SET messages=$1::jsonb WHERE remote_id=$2", [JSON.stringify(value), remote]),
      { code: "23514" },
    );
    await db.query("ROLLBACK TO SAVEPOINT limit_check");
  }
  await db.query("UPDATE brief_chat_sessions SET messages=$1::jsonb WHERE remote_id=$2", [
    JSON.stringify(Array(200).fill({})),
    remote,
  ]);
});

scenario("approval creates a missing source conversation in the person's language", async ({ create, db }) => {
  const { scope } = await create();
  await db.query("UPDATE users SET preferences=$1 WHERE id=$2", [{ locale: "es-MX" }, scope.actor_user_id]);
  await approveBrandEngagementBriefV1({ ...scope, chat: true, revision: 1 });
  const result = await db.query("SELECT locale FROM brand_onboarding_conversations WHERE engagement_id=$1", [
    scope.engagement_id,
  ]);
  assert.equal(result.rows[0]?.locale, "es-MX");
});

scenario("opening a stale chat before the worker ticks starts a fresh journal", async ({ create, db }) => {
  const { store, remote } = await create();
  await db.query("UPDATE brief_chat_sessions SET updated_at=now()-interval '31 days' WHERE remote_id=$1", [remote]);
  const start = await store.read();
  assert.deepEqual(start.messages, []);
  assert.equal(start.data, undefined);
  await store.append({ key: randomUUID(), author: "person", text: "New" });
  const next = randomUUID();
  await store.save(start.revision, { remote: next }, next);
  assert.deepEqual((await store.read()).data, { remote: next });
  assert.equal((await db.query("SELECT FROM onboarding_agent_deletions WHERE remote_id=$1", [remote])).rowCount, 1);
});

scenario("a paid response is trimmed once, preserving its key, Unicode and journal", async ({ create, db }) => {
  for (const locale of ["es-MX", "en-US"]) {
    const { store, scope, remote } = await create();
    await db.query("UPDATE users SET preferences=$1 WHERE id=$2", [{ locale }, scope.actor_user_id]);
    const key = (await store.read()).messages[0]!.key;
    const text = '🌎"é'.repeat(400000);
    await store.append({ author: "agent", key, text });
    const { messages, data } = await store.read();
    assert.equal(messages.length, 2);
    const reply = messages[1]!;
    assert.equal(reply.key, key);
    assert.ok(reply.text.startsWith('🌎"é'));
    assert.ok(!reply.text.includes("�"));
    assert.match(reply.text, locale === "es-MX" ? /respuesta recortada/i : /response truncated/i);
    assert.deepEqual(data, { remote, truncatedReply: key });
    await assert.rejects(store.append({ author: "agent", key, text: "duplicate" }));
  }
});

scenario("locale falls back to the brand's onboarding, then organization country", async ({ create, db }) => {
  const { scope, store } = await create();
  await db.query("UPDATE users SET preferences='{}' WHERE id=$1", [scope.actor_user_id]);
  await db.query("UPDATE organizations SET hq_country='MX' WHERE id=(SELECT organization_id FROM brands WHERE id=$1)", [
    scope.brand_id,
  ]);
  assert.equal((await store.read()).actor.locale, "es-MX");
  await db.query(
    "INSERT INTO brand_onboarding_conversations(brand_id,opened_by_user_id,locale,status,linked_at,closed_at) VALUES($1,$2,'en-US','completed',now(),now())",
    [scope.brand_id, scope.actor_user_id],
  );
  assert.equal((await store.read()).actor.locale, "en-US");
  await db.query("UPDATE users SET preferences=$1 WHERE id=$2", [{ locale: "es-MX" }, scope.actor_user_id]);
  assert.equal((await store.read()).actor.locale, "es-MX");
});
