import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { firstBuildDispatch } from "../signal-first-build-dispatch";
import { claimSignalListeningRunV1 } from "../signal-listening";
import { estimateSignalListeningV1 } from "../signal-listening-configuration";
import { refreshSignalMentionAttributesV1, signalMentionKeptConditionSqlV1, SIGNAL_MENTION_CATEGORY_FOCUS_SHOWN_V1 } from "../signal-mention-attributes-store";
import { nextTopicRefresh, refreshQueuedTopicFacts, seedTopicRefresh } from "../signal-topic-refresh";

test("classification → automatic listening → category labels on every Studio root", {
  skip: process.env.NOISIA_MFP_PG_CI !== "true" || process.env.GITHUB_ACTIONS !== "true", timeout: 180000,
}, async t => {
  const url = new URL(process.env.DATABASE_URL ?? "postgresql://unset");
  assert.ok(["127.0.0.1", "localhost"].includes(url.hostname));
  assert.equal(url.pathname, "/noisia_mfp_ci");
  const dev = new URL("../../../scripts/dev-corpus/", import.meta.url);
  const { openDatabase } = await import(new URL("guard.mjs", dev).href);
  const { populate } = await import(new URL("studio-classified-fixture.ts", dev).href);
  const pool: Pool = await openDatabase(), client = await pool.connect();
  try {
    const f = await populate(client, 0.002, false, true, false);
    const { mp: map_id, run: run_id, batch: batch_id } = (await client.query("SELECT mp,run,batch FROM cuts WHERE slot=1")).rows[0];
    const access = { database: pool, workspace_id: f.workspace, actor_user_id: f.actor };
    await client.query(`UPDATE mentions SET content_type='comment',raw_metadata='{"row":{"context":"Synthetic product"}}'
      WHERE id IN (SELECT root FROM labeled WHERE w=$1 AND n=7)`, [f.workspace]);
    const refresh = async () => {
      await refreshSignalMentionAttributesV1({ ...access, map_id });
      const exclude = (await client.query("SELECT id FROM signal_workspaces WHERE id<>$1", [f.workspace])).rows
        .map(row => ({ workspace_id: row.id, step: "queue" as const, cooling: true }));
      for (let i = 0; i < 8; ++i) {
        const task = await nextTopicRefresh(pool, exclude);
        if (!task) break;
        assert.equal(task.workspace_id, f.workspace);
        await refreshQueuedTopicFacts(pool, f.workspace, undefined, task.step);
      }
      return (await client.query(`SELECT category_focus,relevance,count(*)::int n FROM signal_studio_roots
        WHERE workspace_id=$1 GROUP BY 1,2 ORDER BY 1,2`, [f.workspace])).rows;
    };
    await seedTopicRefresh(pool);
    assert.deepEqual(await refresh(), [{ category_focus: "undetermined", relevance: "unknown", n: 204 }]);
    const quote = () => estimateSignalListeningV1(access);
    const before = await quote();
    assert.equal(before.questions.find(q => q.label === "category_focus")?.pending, 204, "missing automatic category question");
    const dispatch = firstBuildDispatch(pool, { vectors: false, map: false, classification: false, listening: true });
    const start = (key: string) => dispatch({ ...access, map_id, run_id, batch_id, lease: randomUUID(),
      stage: "classification", next: "listening", idempotency_key: key });
    const key = randomUUID(), policy = randomUUID();
    await assert.rejects(start(key), /automatic_action_not_allowed/);
    await client.query(`INSERT INTO signal_processing_policy_versions(id,organization_id,version,valid_from,valid_until,
      budget_timezone,daily_cap_micro_usd,created_by_user_id) VALUES($1,$2,1,now(),now()+interval '1 day','UTC',10000000,$3)`,
    [policy, f.organization, f.actor]);
    await client.query(`INSERT INTO signal_processing_policy_actions(policy_version_id,action,kind,provider,model,
      configuration,configuration_digest,max_execution_micro_usd,automatic_allowed)
      VALUES($1,'listening_jev','provider','typesafe','jev-1.13.0','{}',signal_semantic_context_digest_json_v2('{}'::jsonb),9000000,true)`, [policy]);
    await client.query("UPDATE signal_processing_policy_versions SET status='active' WHERE id=$1", [policy]);
    const queued = await start(key);
    assert.ok(queued !== "materializing");
    assert.equal((await start(key) as {run_id: string}).run_id, queued.run_id);
    const run = await claimSignalListeningRunV1(pool, queued.run_id);
    assert.ok(run);
    const { processSignalListeningRunV1 } = await import(new URL("../../../services/workers/src/workers/signal-listening-job.ts", import.meta.url).href);
    let focus = 0, threads = 0;
    const result = await processSignalListeningRunV1({ database: pool, run, max_in_flight: 5, page_size: 31,
      store_raw: async () => "synthetic", client: {
        async evaluate(request: { model: string; state: string; questions: Record<string, { type: string; criteria: Record<string, unknown> }> },
          options: { beforeSend: () => Promise<void> }) {
          await options.beforeSend();
          const answers = Object.fromEntries(Object.entries(request.questions).map(([id, q]) => {
            if (q.type === "noul") return [id, { type: "noul", noul: 0.1 }];
            const isFocus = "about" in q.criteria && "passing" in q.criteria;
            if (isFocus && request.state.includes("Publication the comment replies to:")) threads++;
            const choice = isFocus ? ["about", "passing", "other_sense"][focus++ % 3] : Object.keys(q.criteria)[0];
            const probabilities = Object.fromEntries(Object.keys(q.criteria).map(k => [k, k === choice ? 1 : 0]));
            return [id, { type: "choice", choice, confidence: 1, probabilities }];
          }));
          return { ok: true, raw_body: "{}", latency_ms: 1, attempts: 1, throttled: 0,
            response: { model: request.model, answers, usage: { input_tokens: 100, output_tokens: 0 } } };
        },
      } });
    assert.equal(result.status, "completed");
    assert.ok(result.spent_micro_usd > 0 && result.spent_micro_usd <= run.cap_micro_usd);
    assert.equal(focus, 204);
    assert.equal(threads, 1);
    assert.equal((await quote()).questions.find(q => q.label === "category_focus")?.pending, 0);
    const after = await refresh();
    t.diagnostic(JSON.stringify(after));
    assert.deepEqual(after, [{ category_focus: "about", relevance: "relevant", n: 68 },
      { category_focus: "other_sense", relevance: "unrelated", n: 68 },
      { category_focus: "passing", relevance: "unrelated", n: 68 }]);
    for (const category_focus of [[...SIGNAL_MENTION_CATEGORY_FOCUS_SHOWN_V1], ["passing" as const]]) {
      const filter = signalMentionKeptConditionSqlV1({ country: "attribute_country", category_focus: "category_focus",
        names_category: "names_category" }, { category_focus });
      const visible = await client.query(`SELECT DISTINCT category_focus FROM signal_studio_roots WHERE workspace_id=$1 AND ${filter}`, [f.workspace]);
      assert.deepEqual(visible.rows, [{ category_focus: category_focus[0] }]);
    }
    const replay = await start(randomUUID());
    assert.ok(replay !== "materializing");
    const cached = await claimSignalListeningRunV1(pool, replay.run_id);
    assert.ok(cached);
    const second = await processSignalListeningRunV1({ database: pool, run: cached, max_in_flight: 5, page_size: 31,
      store_raw: async () => assert.fail("no new page expected"), client: { evaluate: async () => assert.fail("cached answer sent twice") } });
    assert.equal(second.status, "completed");
    assert.equal(second.spent_micro_usd, 0);
  } finally { client.release(); await pool.end(); }
});
