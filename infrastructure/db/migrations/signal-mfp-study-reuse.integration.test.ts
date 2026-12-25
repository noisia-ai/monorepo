import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import type { Pool } from "pg";
import {
  compileSignalListeningConfigurationV1, SIGNAL_LISTENING_CONSUMER_CUT_V1,
  signalListeningBaseConfigurationV1, SIGNAL_STUDY_TB_TEMPLATE_V3_9,
} from "@noisia/query-engine";
import { ensureSignalListeningQuestionsV1 } from "../signal-listening";
import { claimSignalStudyV1, ensureSignalStudyAxesV1, getSignalStudyV1, quoteSignalStudyAxesV1, releaseSignalStudyV1 } from "../signal-study";

test("100k classified roots finish from listening answers without a second run", {
  skip: process.env.NOISIA_MFP_PG_CI !== "true", timeout: 780_000,
}, async () => {
  const { openDatabase } = await import(new URL("../../../scripts/dev-corpus/guard.mjs", import.meta.url).href);
  const { stepSignalStudyV1 } = await import(new URL("../../../services/workers/src/workers/signal-study-job.ts", import.meta.url).href);
  const pool: Pool = await openDatabase();
  const raw = await pool.connect();
  const query = raw.query.bind(raw);
  // Like the map-detail fixture, keep the synthetic tables first even inside
  // the helper's transaction. Lease checks, locks, writes and commits run as-is.
  const scoped = (sql: string, params?: unknown[]) => query(
    sql === "SET LOCAL search_path=public,extensions,pg_temp"
      ? "SET LOCAL search_path=pg_temp,public,extensions"
      : sql, params);
  const database = { query, connect: async () => ({ query: scoped, release() {} }) } as unknown as Pool;
  try {
    await query("SET search_path=pg_temp,public,extensions; SET jit=off");
    for (const table of ["signal_studies", "signal_study_motives", "signal_listening_configurations",
      "signal_listening_answers", "signal_listening_runs", "signal_mass_labeling_items", "mentions",
      "signal_mass_labeling_root_segments", "signal_mass_labeling_category_matches", "signal_mass_labeling_maps",
      "signal_mass_labeling_memberships_v1"]) {
      await query(`CREATE TEMP TABLE ${table} AS SELECT * FROM public.${table} WITH NO DATA`);
    }
    // A single original map owns all of its rows. Shadow the two reader
    // views too, or the worker will see the empty public relations instead.
    await query(`CREATE TEMP VIEW signal_map_items_v1 AS SELECT * FROM pg_temp.signal_mass_labeling_items;
      CREATE TEMP VIEW signal_map_segments_v1 AS SELECT * FROM pg_temp.signal_mass_labeling_root_segments`);
    await query("CREATE TEMP TABLE signal_listening_questions (LIKE public.signal_listening_questions INCLUDING ALL)");
    const workspace = randomUUID(), map = randomUUID(), configuration = randomUUID(), id = randomUUID();
    const config = signalListeningBaseConfigurationV1({ category: "water", lexicon_terms: ["water"], candidate_language: "en", defined_topics: [] });
    const { base } = compileSignalListeningConfigurationV1(config);
    const template = SIGNAL_STUDY_TB_TEMPLATE_V3_9;
    const subject = { kind: "category", name: "water", category: "water", own_brand: "Test", competitors: [], alternatives: [] };
    await query("INSERT INTO signal_listening_configurations(id,workspace_id,configuration) VALUES ($1,$2,$3)", [configuration, workspace, config]);
    await query(`INSERT INTO signal_studies(id,workspace_id,base_map_id,configuration_id,lexicon_revision,name,methodology,subject,cut,
        status,step,cap_micro_usd,spent_micro_usd,state,receipt,updated_at)
      VALUES ($1,$2,$3,$4,1,'synthetic',$5,$6,$7,'queued','created',1,0,'{}','{}',now())`,
      [id, workspace, map, configuration, template, subject, { voice: "individual", exclude_hashtag_only: true, require_category_lexicon: true, start_at: null, end_at: null, promotion_max: 0.5 }]);
    const study = (await claimSignalStudyV1(database, id))!;
    const questions = await ensureSignalListeningQuestionsV1(database, workspace, template.model, [base.voice, base.promotion]);
    const { ids } = await ensureSignalStudyAxesV1(database, study);
    await query(`INSERT INTO signal_mass_labeling_items(workspace_id,map_id,root_id,ordinal,input_digest,text)
      SELECT $1,$2,md5(n::text)::uuid,n,'sha256:'||repeat('ab',32),'synthetic' FROM generate_series(1,100000) n`, [workspace, map]);
    await query("INSERT INTO signal_mass_labeling_maps(id,workspace_id) VALUES ($1,$2)", [map, workspace]);
    await query(`INSERT INTO mentions(id,workspace_id,published_at) SELECT root_id,workspace_id,now() FROM signal_mass_labeling_items;
      INSERT INTO signal_mass_labeling_root_segments(workspace_id,map_id,root_id,hashtag_only) SELECT workspace_id,map_id,root_id,false FROM signal_mass_labeling_items;
      INSERT INTO signal_mass_labeling_category_matches(workspace_id,root_id,policy_revision,matched) SELECT workspace_id,root_id,1,true FROM signal_mass_labeling_items`);
    // v3.9 reads the probability of the selected direction, not the binary score.
    await query(`INSERT INTO signal_listening_answers(question_id,root_id,workspace_id,input_sha,choice,probability,probabilities)
      SELECT q.id,root_id,workspace_id,decode(substr(input_digest,8),'hex'),
        CASE WHEN q.id=$1 THEN $6 WHEN q.id=$3 THEN (CASE WHEN ordinal<=10000 THEN 'trigger' ELSE 'none' END)
          WHEN q.id=$4 THEN 'category' WHEN q.id=$5 THEN (CASE WHEN ordinal<=2 THEN 'literal' ELSE 'figurative_or_ironic' END) END,
        CASE WHEN q.id=$2 THEN 0 ELSE 1 END,
        CASE WHEN q.id=$3 THEN jsonb_build_object('trigger', (ordinal<=10000)::int, 'none', (ordinal>10000)::int) END
      FROM signal_mass_labeling_items CROSS JOIN unnest(ARRAY[$1,$2,$3,$4,$5]::bigint[]) q(id)`,
      [questions.get(base.voice.question_digest), questions.get(base.promotion.question_digest), ids.direction, ids.target, ids.use, SIGNAL_LISTENING_CONSUMER_CUT_V1.voice]);
    await query(`CREATE UNIQUE INDEX ON signal_listening_answers(question_id,root_id);
      CREATE INDEX ON signal_listening_answers(workspace_id,root_id);
      CREATE INDEX ON mentions(id);
      CREATE INDEX ON signal_mass_labeling_items(root_id);
      ANALYZE signal_listening_answers; ANALYZE signal_mass_labeling_items; ANALYZE mentions;
      ANALYZE signal_mass_labeling_root_segments; ANALYZE signal_mass_labeling_category_matches`);
    const root = (await query("SELECT root_id FROM signal_mass_labeling_items WHERE ordinal=1")).rows[0].root_id;
    assert.equal((await query(`SELECT count(*)::int n FROM signal_map_items_v1
      JOIN signal_map_segments_v1 USING(workspace_id,map_id,root_id) WHERE workspace_id=$1 AND map_id=$2`,
      [workspace,map])).rows[0].n,100000);
    const patch = (owner: string, byte: string) => query("UPDATE signal_listening_answers SET workspace_id=$3,input_sha=decode(repeat($4,32),'hex') WHERE question_id=$1 AND root_id=$2", [ids.target, root, owner, byte]);
    await patch(randomUUID(), "ab");
    assert.equal((await quoteSignalStudyAxesV1(database, study)).questions_to_ask, 1);
    await patch(workspace, "ac");
    assert.equal((await quoteSignalStudyAxesV1(database, study)).questions_to_ask, 1);
    await patch(workspace, "ab");
    const start = performance.now();
    for (let i = 0; i < 10; i++) {
      const outcome = await stepSignalStudyV1({ database, study, agent: async () => assert.fail("unexpected paid step") });
      if (outcome === "done") break;
      assert.equal(outcome, "continue");
    }
    const elapsed = Math.round(performance.now() - start);
    const result = (await getSignalStudyV1(database, id))!;
    assert.equal(result.status, "completed");
    assert.equal((result.output?.cut as { answered: number }).answered, 100000);
    assert.equal((result.output?.directed as { mentions: number }).mentions, 10000);
    assert.equal((result.output?.directed as { about_the_subject: number }).about_the_subject, 2);
    assert.deepEqual(result.output?.passes, {});
    assert.equal(result.spent_micro_usd, 0);
    assert.equal((await query("SELECT 1 FROM signal_listening_runs")).rowCount, 0);
    console.log(`STUDY_REUSE roots=100000 elapsed_ms=${elapsed} jev_runs=0`);
    assert.ok(elapsed <= 720_000);

    const other = randomUUID();
    await query(`INSERT INTO signal_studies(id,workspace_id,status,step,methodology,updated_at)
      VALUES (gen_random_uuid(),$1,'queued','created','{}',now()-interval '2 minutes'),
             (gen_random_uuid(),$2,'queued','created','{}',now())`, [workspace, other]);
    const next = (await claimSignalStudyV1(database, undefined, workspace))!;
    assert.equal(next.workspace_id, other);
    await releaseSignalStudyV1(database, next);
    assert.equal((await claimSignalStudyV1(database, undefined, other))?.workspace_id, workspace);
  } finally {
    raw.release(true);
    await pool.end();
  }
});
