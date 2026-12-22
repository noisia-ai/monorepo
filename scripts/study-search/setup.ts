import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { scoped } from "../../infrastructure/db/study-book/data-scope";
import {
  nextTopicRefresh,
  refreshQueuedTopicFacts,
  seedTopicRefresh,
} from "../../infrastructure/db/signal-topic-refresh";
import { populate } from "../dev-corpus/studio-classified-fixture";
import { openDatabase } from "../dev-corpus/guard.mjs";

test("prepare an empty local database for synthetic mention search", { timeout: 180000 }, async () => {
  assert.equal(process.env.NOISIA_MFP_PG_CI, "true");
  assert.equal(process.env.GITHUB_ACTIONS, "true");
  assert.equal(new URL(process.env.DATABASE_URL!).search, "");
  const pool = await openDatabase(),
    client = await pool.connect();
  try {
    assert.equal((await client.query("SELECT EXISTS(SELECT FROM signal_studio_roots) AS used")).rows[0].used, false);
    const f = await populate(client, 0.002);
    const s = {
      brand: f.brand,
      organization: f.organization,
      actor: f.actor,
      workspace: f.workspace,
      study: randomUUID(),
      team: true,
    };
    const words = { name: "Esperar", definition: "Tiempo de espera" };
    const output = {
      contract_version: "signal-study-output-v1",
      cut: { corpus_mentions: 204, answered: 30 },
      receipt: { cost: 100 },
      motives: [
        {
          motive_key: "time",
          wording: { original: words, es: words, en: words, original_language: "es" },
          layer: "personal",
          permission: "movable",
          mentions: 12,
          share_of_directed: 0.6,
          mentions_with_trigger_signal: 7,
          mentions_with_barrier_signal: 5,
          mentions_with_tension: 0,
          layer_record: { proofs: [], notes: "privado" },
          by_month: [{ key: "2026-09", mentions: 12 }],
          by_channel: [{ key: "Web", mentions: 12 }],
          listening_topics: [{ key: "topic1", mentions: 12 }],
          verbatims: [
            {
              quote: "Dato sintético",
              platform: "Web",
              published_at: "2026-09-15",
              url: "https://example.invalid/synthetic",
            },
          ],
        },
      ],
    };
    await client.query(
      `INSERT INTO signal_studies(id,workspace_id,base_map_id,configuration_id,lexicon_revision,
      name,methodology,subject,cut,status,step,cap_micro_usd,output,completed_at)
      SELECT $1,w,mp,cfg,1,'Synthetic study','{}','{}','{"start_at":"2026-01-01T06:00:00Z","end_at":"2027-01-01T06:00:00Z"}','completed','published',1,$2,now() FROM cuts WHERE slot=1`,
      [s.study, output],
    );
    await client.query(
      `WITH voice AS (
      INSERT INTO signal_listening_questions(workspace_id,question_digest,model,kind,wire,label)
        SELECT w,'sha256:'||repeat('f',64),'synthetic','choice','{}','voice' FROM cuts WHERE slot=1 RETURNING id
    ) INSERT INTO signal_listening_answers(workspace_id,question_id,root_id,input_sha,probability,choice,run_id)
      SELECT w,voice.id,root,decode(substr(asset,8),'hex'),1,'individual',listen FROM labeled CROSS JOIN voice WHERE w=$1`,
      [s.workspace],
    );
    await client.query("UPDATE signal_workspaces SET timezone='America/Mexico_City' WHERE id=$1", [s.workspace]);
    const limits = await scoped(
      pool,
      s,
      async (db) =>
        (
          await db.query(`SELECT current_setting('statement_timeout') AS statement,
      current_setting('idle_in_transaction_session_timeout') AS idle`)
        ).rows[0],
    );
    assert.deepEqual(limits, { statement: "15s", idle: "15s" });
    await client.query(
      `INSERT INTO signal_mass_labeling_attribute_states
      (workspace_id,map_id,sources_digest,mentions,countries,country_sources,category_focus,focus_asked,refreshed_at)
      SELECT workspace_id,map_id,'synthetic',count(*),'["MX","US"]',jsonb_build_object('provider',count(*)),
        jsonb_build_object('about',count(*)),true,clock_timestamp()
      FROM signal_mass_labeling_root_attributes WHERE workspace_id=$1 GROUP BY workspace_id,map_id`,
      [s.workspace],
    );
    await seedTopicRefresh(pool);
    const exclude = (await client.query("SELECT id FROM signal_workspaces WHERE id<>$1", [s.workspace])).rows.map(
      (r) => ({ workspace_id: r.id, step: "queue" as const, cooling: true }),
    );
    for (let n = 0; n < 6; n++) {
      const task = await nextTopicRefresh(pool, exclude);
      if (!task) break;
      assert.equal(task.workspace_id, s.workspace);
      await refreshQueuedTopicFacts(pool, s.workspace, undefined, task.step);
    }

    await client.query(
      `CREATE TABLE study_search_fixture AS SELECT w,brand,actor,src,batch,mp,$1::uuid AS study,$2::uuid AS org FROM cuts WHERE slot=1`,
      [s.study, s.organization],
    );
  } finally {
    client.release();
    await pool.end();
  }
});
