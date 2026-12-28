import {laterWriterXid} from "./signal-incremental-writer.fixture";
import assert from "node:assert/strict";
import test from "node:test";
import pg from "pg";
import { signalCategoryFocusStateV1, signalListeningBaseConfigurationV1 } from "@noisia/query-engine";
import { focusQuestions, listeningFocusSource } from "../signal-listening-focus";

const ci = process.env.NOISIA_MFP_PG_CI === "true";
const workspace = "00000000-0000-4000-8000-000000000001", map = "00000000-0000-4000-8000-000000000002";
const previous = "00000000-0000-4000-8000-000000000003";
const configuration = signalListeningBaseConfigurationV1({ category: "Synthetic", lexicon_terms: ["synthetic"], candidate_language: "en", defined_topics: [] });
const [post, reply] = focusQuestions(configuration);
const ids = new Map([[post.question_digest, 8], [reply.question_digest, 9]]);

test("A15 | a completed all_roots_v1 pass carries unchanged answers and reopens a changed input", { skip: !ci, timeout: 540_000 }, async () => {
  const url = new URL(process.env.DATABASE_URL!);
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.pathname, "/noisia_mfp_ci");
  const client = new pg.Client({connectionString:url.href});
  await client.connect();
  try {
    assert.match((await client.query("SHOW server_version")).rows[0].server_version,/^17\./);
    await client.query("SET search_path TO pg_temp,pg_catalog");
    const q = client.query.bind(client);
    const text = "synthetic observation";
    const sha = signalCategoryFocusStateV1({ text, lexicon_terms: configuration.lexicon_terms }).input_digest.slice(7);
    const seen: number[] = [];
    // The probe below deliberately replaces only the generated inputs. The
    // migrated trigger itself is exercised by the separate transaction test.
    for (const count of [100_000,1_000_000]) {
      await q("BEGIN");
      await q(`CREATE TEMP TABLE signal_mass_labeling_items AS SELECT '${workspace}'::uuid workspace_id,'${map}'::uuid map_id,
        n ordinal,md5(n::text)::uuid root_id,'${text}'::text AS text FROM generate_series(1,${count+100}) n;
      CREATE TEMP VIEW signal_map_items_v1 AS SELECT * FROM pg_temp.signal_mass_labeling_items;
        CREATE UNIQUE INDEX ON signal_mass_labeling_items(map_id,ordinal);
        CREATE UNIQUE INDEX ON signal_mass_labeling_items(map_id,root_id);
        CREATE TEMP TABLE mentions AS SELECT workspace_id,root_id id,text text_clean,null::text text_raw,
          'post'::text content_type,null::jsonb raw_metadata FROM signal_mass_labeling_items;
        CREATE UNIQUE INDEX ON mentions(id);
        CREATE TEMP TABLE signal_mass_labeling_category_matches(workspace_id uuid,root_id uuid,policy_revision int,matched boolean);
        CREATE TEMP TABLE signal_listening_answers AS SELECT workspace_id,root_id,8::bigint question_id,decode('${sha}','hex') input_sha
          FROM signal_mass_labeling_items WHERE ordinal>100;
        CREATE UNIQUE INDEX ON signal_listening_answers(question_id,root_id);
        CREATE TEMP TABLE signal_mass_labeling_maps AS SELECT '${workspace}'::uuid workspace_id,'${map}'::uuid id,
          '${previous}'::uuid extends_map_id, '${count+100}'::integer root_count,
          '{"new":100,"changed":0,"retired":0,"copied":${count}}'::jsonb extension;
        CREATE TEMP TABLE signal_listening_runs AS SELECT '${workspace}'::uuid workspace_id,'completed'::text status,'listening'::text kind,
          '{"map_id":"${previous}","lexicon_revision":4,"configuration_id":"${previous}","category_focus":"all_roots_v1"}'::jsonb plan,
          '{"stream":{"roots_failed":0},"category_focus":"all_roots_v1"}'::jsonb receipt,
          pg_current_snapshot() input_snapshot,clock_timestamp() completed_at;
        CREATE TEMP TABLE signal_listening_configurations(id uuid,workspace_id uuid,configuration jsonb);
        CREATE TEMP TABLE signal_root_changes(workspace_id uuid,root_id uuid,kind text,writing_xid xid8);
        ANALYZE signal_mass_labeling_items; ANALYZE mentions; ANALYZE signal_listening_answers;`);
      await q("INSERT INTO signal_listening_configurations VALUES($1,$2,$3)",[previous,workspace,configuration]);
      async function read(incremental: boolean) {
        const start = performance.now();
        let read = 0;
        const db = { query: async (sql: string, params: unknown[]) => {
          const result = await q(sql,params);
          if (result.fields.some(f=>f.name==="cached")) read += result.rows.length;
          return result;
        }};
        const ctx = {workspace, map, revision:4, configuration, incremental};
        const source = listeningFocusSource(db as never,ctx,ids);
        const requests = [];
        for (;;) {
          const items = await source.next(1024);
          if (!items.length) break;
          requests.push(...items);
        }
        console.log("A15 listening", JSON.stringify({count,incremental,read,asked:requests.length,ms:Math.round(performance.now()-start)}));
        return {requests,read};
      }
      const original = await read(false), next = await read(true);
      assert.equal(original.requests.length,100);
      assert.deepEqual(next.requests,original.requests);
      seen.push(next.read);
      await q(`UPDATE mentions SET content_type='comment',raw_metadata='{"row":{"context":"a synthetic post"}}' WHERE id=md5('101')::uuid;
        INSERT INTO signal_root_changes VALUES ('${workspace}',md5('101')::uuid,'input','${await laterWriterXid()}'::xid8);`);
      const updated = await read(true);
      assert.equal(updated.requests.length,101);
      assert.equal(updated.requests.at(-1)?.questions[0]?.question_digest,reply.question_digest);
      if (count===100_000) {
        await q("UPDATE signal_listening_runs SET receipt='{}'");
        assert.equal((await read(true)).read,count+100);
      }
      await q("ROLLBACK");
    }
    assert.deepEqual(seen,[100,100]);
  } finally { await client.end(); }
});

test("A15 | the real change journal distinguishes a country edit from a new reading", {skip:!ci}, async () => {
  const { openDatabase } = await import(new URL("../../../scripts/dev-corpus/guard.mjs",import.meta.url).href);
  const { createProcessingPolicyIdentitiesV1 } = await import("./signal-processing-policy.fixture");
  const pool: pg.Pool = await openDatabase();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const {first} = await createProcessingPolicyIdentitiesV1({database:pool,scoped:client});
    await client.query(`CREATE TEMP TABLE mentions(id uuid,workspace_id uuid,canonical_mention_id uuid,country text,
      text_clean text,text_raw text,content_type text,raw_metadata jsonb);
      CREATE TRIGGER edits AFTER UPDATE ON pg_temp.mentions REFERENCING OLD TABLE AS previous NEW TABLE AS affected
        FOR EACH STATEMENT EXECUTE FUNCTION public.signal_record_root_changes_v1('mention')`);
    await client.query("INSERT INTO pg_temp.mentions VALUES ($1,$2,$1,'ES','synthetic')",[map,first.workspace_id]);
    const kinds = async () => (await client.query(`SELECT kind FROM public.signal_root_changes
      WHERE workspace_id=$1 AND root_id=$2 ORDER BY kind`,[first.workspace_id,map])).rows.map(r=>r.kind);
    await client.query("UPDATE pg_temp.mentions SET country='CA'");
    assert.deepEqual(await kinds(),["mention"]);
    await client.query("UPDATE pg_temp.mentions SET text_clean='new synthetic'");
    assert.deepEqual(await kinds(),["input","mention"]);
  } finally {
    await client.query("ROLLBACK");
    client.release();
    await pool.end();
  }
});
