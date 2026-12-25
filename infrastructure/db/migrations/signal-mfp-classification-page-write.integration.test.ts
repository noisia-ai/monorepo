// What writing one page of classification answers costs, and how it reads the stored tables.
// The schema is private to this test and synthetic: it copies the columns, the indexes and the triggers of the
// tables a page touches, never their rows. Foreign keys are not copied, so their checks are not in these times.
import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { entityContextDigestV1, labelerDigestV1, massLabelingJevIdentityV2 } from "@noisia/query-engine";
import { writeMassLabelingResultsV1 } from "../signal-mass-labeling";
import type { LabelingRunV1 } from "../signal-labeling-runs";

const RESULTS = "signal_mass_labeling_results", INTERESTS = "signal_mass_labeling_study_interest_results";
const TABLES = ["signal_labeling_calls", "signal_labeling_runs", "signal_labeler_versions", "signal_mass_labeling_items", "signal_mass_labeling_maps",
  "signal_mass_labeling_runs", RESULTS, INTERESTS, "signal_mass_labeling_root_segments", "signal_mass_labeling_topic_probabilities",
  "signal_studio_pending", "signal_monitoring_insight_input_state", "signal_workspace_features",
  // The copied segment triggers journal changed roots and wake the topic
  // publisher. Both must use this fixture's schema and identities.
  "signal_root_changes", "signal_map_refresh_queue", "signal_listening_cycles", "signal_topic_fact_states"];
// The triggers of these three are copied: a page is inserted into the first, and its trigger updates the other two.
const TRIGGERED = [RESULTS, "signal_mass_labeling_root_segments", "signal_mass_labeling_topic_probabilities"];
const PAGE = 1000, OTHER_ROOTS = 100_000, MAP_ROOTS = 6000, PAGES_BEFORE = 4;

function database(schema: string) {
  const target = new URL(process.env.DATABASE_URL!);
  assert.equal(process.env.GITHUB_ACTIONS, "true");
  assert.equal(process.env.NOISIA_MFP_PG_CI, "true");
  assert.ok(!target.search && !target.hash && ["postgresql:", "postgres:"].includes(target.protocol));
  assert.equal(target.host, "127.0.0.1:5432");
  assert.equal(target.pathname, "/noisia_mfp_ci");
  assert.match(schema, /^page_[a-f0-9]{32}$/u);
  return new pg.Pool({ connectionString: target.href, options: "-c search_path=" + schema, max: 2 });
}
const report = (name: string, value: unknown) => console.log("R19_PAGE_WRITE", JSON.stringify({ name, value }));

type Plan = { "Node Type": string; "Relation Name"?: string; "Index Name"?: string; "Index Cond"?: string; Plans?: Plan[] };
const nodes = (plan: Plan): Plan[] => [plan, ...(plan.Plans ?? []).flatMap(nodes)];
const reads = (plan: Plan, table: string) => nodes(plan).filter(node => node["Relation Name"] === table && node["Node Type"] !== "ModifyTable");
/** Fails when a plan reads a stored table by anything but an index lookup on every column of its primary key. */
function assertReadByWholeKey(plan: Plan, table: string, key: string[]) {
  for (const node of reads(plan, table)) {
    assert.ok(["Index Scan", "Index Only Scan"].includes(node["Node Type"]), `${table} is read by a ${node["Node Type"]}`);
    for (const column of key) assert.match(node["Index Cond"] ?? "", new RegExp(`\\b${column} = `, "u"),
      `${table} is read without ${column} of its key: ${node["Index Cond"]}`);
  }
}
const shape = (plan: Plan, table: string) => reads(plan, table).map(node => `${node["Node Type"]} ${node["Index Name"] ?? ""} ${node["Index Cond"] ?? ""}`.trim());

// The two checks as they were before, each run after its insert: the page joined to the stored table.
const RESULTS_CHECK_BEFORE = `SELECT 1 FROM jsonb_to_recordset($3::jsonb)
    value(map_id uuid,root_id uuid,call_id uuid,status text,probabilities jsonb,error_code text)
    LEFT JOIN signal_mass_labeling_results result ON result.map_id=value.map_id AND result.root_id=value.root_id
    WHERE result.workspace_id IS DISTINCT FROM $1::uuid OR result.run_id IS DISTINCT FROM $2::uuid
      OR ROW(result.call_id,result.status,result.probabilities,result.error_code)
         IS DISTINCT FROM ROW(value.call_id,value.status,value.probabilities,value.error_code) LIMIT 1`;
const INTERESTS_CHECK_BEFORE = `SELECT 1 FROM jsonb_to_recordset($2::jsonb) r(map_id uuid,interest_key text,
    definition_digest text,root_id uuid,input_digest text,probability double precision,call_id uuid)
    JOIN signal_labeling_calls receipt ON receipt.id=r.call_id AND receipt.workspace_id=$1 AND receipt.run_id=$3
    LEFT JOIN signal_mass_labeling_study_interest_results stored ON stored.workspace_id=$1 AND stored.map_id=r.map_id
      AND stored.interest_key=r.interest_key AND stored.definition_digest=r.definition_digest AND stored.root_id=r.root_id
    WHERE ROW(stored.input_digest,stored.probability,stored.request_digest,stored.response_digest,stored.usage)
      IS DISTINCT FROM ROW(r.input_digest,r.probability,receipt.request_digest,receipt.raw_sha256,receipt.usage) LIMIT 1`;

test("a page of classification answers reads the stored tables by their key, whatever the statistics say", {
  skip: process.env.NOISIA_MFP_PG_CI !== "true", timeout: 900_000,
}, async () => {
  const schema = "page_" + randomUUID().replaceAll("-", "");
  const interests = Array.from({ length: 7 }, (_, index) => ({ key: `i${index + 1}`, name: `Interest ${index + 1}`, definition: `Synthetic interest ${index + 1}.` }));
  const identity = massLabelingJevIdentityV2({ category: "tea", candidate_language: "original", interests });
  assert.equal((identity.params as { request_version?: string }).request_version, "mass-labeling-jev-v2");
  const context = { entities: [{ entity_id: "category", kind: "category" as const, name: "Tea", aliases: [], disambiguation: null }] };
  const run: LabelingRunV1 = { id: randomUUID(), workspace_id: randomUUID(), actor_user_id: randomUUID(), kind: "mass_labeling", identity,
    labeler_digest: labelerDigestV1(identity), entity_context_digest: entityContextDigestV1(context), entity_context_version_no: 1, context,
    lease_token: randomUUID(), cursor_root_id: null, cap_micro_usd: "1000000000", processing_admission_id: randomUUID(), status: "running", error_code: null };
  const map = randomUUID(), other = { workspace: randomUUID(), map: randomUUID(), run: randomUUID() };
  const noul = (value: number) => ({ type: "noul", noul: value });
  const probabilities: Record<string, unknown> = { promotion: noul(0.1),
    voice: { type: "choice", choice: "consumer", confidence: 1, probabilities: { consumer: 1 } },
    trigger_barrier: { type: "choice", choice: "none", confidence: 1, probabilities: { none: 1 } },
    ...Object.fromEntries([0, 1, 2, 3].map(ordinal => [`topic_${ordinal}`, noul(0.9)])),
    ...Object.fromEntries(interests.map(interest => [`interest_${interest.key}`, noul(0.6)])) };
  const candidates = Array.from({ length: 8 }, (_, index) => ({ topic_key: `t${index}`, name: `Tea ${index}`, definition: `Synthetic topic ${index}. `.repeat(8), similarity: 0.9 - index / 10 }));

  const db = database(schema);
  const client = await db.connect();
  try {
    assert.equal(Math.floor(Number((await client.query("SHOW server_version_num")).rows[0].server_version_num) / 10000), 17);
    await client.query("CREATE SCHEMA " + schema);
    for (const table of TABLES) await client.query(`CREATE TABLE ${table} (LIKE public.${table} INCLUDING DEFAULTS INCLUDING GENERATED INCLUDING IDENTITY INCLUDING INDEXES)`);
    // Only the columns a page and its triggers read are filled in.
    await client.query(`DO $$ DECLARE c record; BEGIN
      FOR c IN SELECT k.relname,a.attname FROM pg_attribute a JOIN pg_class k ON k.oid=a.attrelid JOIN pg_namespace n ON n.oid=k.relnamespace
        WHERE n.nspname='${schema}' AND k.relkind='r' AND a.attnum>0 AND NOT a.attisdropped AND a.attnotnull AND a.attgenerated='' AND a.attidentity=''
          AND NOT EXISTS(SELECT 1 FROM pg_index i WHERE i.indrelid=a.attrelid AND i.indisprimary AND a.attnum=ANY(i.indkey))
      LOOP EXECUTE format('ALTER TABLE ${schema}.%I ALTER COLUMN %I DROP NOT NULL',c.relname,c.attname); END LOOP; END $$`);

    // Another workspace already fills the stored tables, and the statistics describe only that.
    await client.query(`INSERT INTO ${RESULTS}(workspace_id,map_id,root_id,run_id,call_id,status,probabilities)
      SELECT $1,$2,gen_random_uuid(),$3,gen_random_uuid(),'labeled','{}'::jsonb FROM generate_series(1,$4::int)`, [other.workspace, other.map, other.run, OTHER_ROOTS]);
    await client.query(`INSERT INTO signal_mass_labeling_root_segments(workspace_id,map_id,root_id,hashtag_only,promotion_probability)
      SELECT workspace_id,map_id,root_id,false,0.1 FROM ${RESULTS}`);
    await client.query(`INSERT INTO signal_mass_labeling_topic_probabilities(workspace_id,map_id,root_id,concept_key,candidate_ordinal,probability)
      SELECT workspace_id,map_id,root_id,'t'||ordinal,ordinal,0.5 FROM ${RESULTS} CROSS JOIN generate_series(0,7) ordinal`);
    await client.query(`INSERT INTO ${INTERESTS}(workspace_id,map_id,interest_key,definition_digest,root_id,input_digest,probability,request_digest,response_digest,usage,created_by_user_id)
      SELECT workspace_id,map_id,'i'||ordinal,'synthetic',root_id,'input',0.5,'request','response','{}'::jsonb,$1
      FROM ${RESULTS} CROSS JOIN generate_series(1,7) ordinal`, [randomUUID()]);
    for (const table of TABLES) await client.query("ANALYZE " + table);

    // The map being classified arrives after that. Nothing is analyzed again.
    await client.query("INSERT INTO signal_labeler_versions(id,identity) VALUES($1,$2)", [run.id, identity]);
    await client.query("INSERT INTO signal_labeling_runs(id,workspace_id,labeler_version_id,status,lease_token,lease_until) VALUES($1,$2,$1,'running',$3,now()+interval '3 hours')",
      [run.id, run.workspace_id, run.lease_token]);
    await client.query("INSERT INTO signal_mass_labeling_maps(id,workspace_id,map_digest) VALUES($1,$2,'synthetic')", [map, run.workspace_id]);
    await client.query("INSERT INTO signal_mass_labeling_runs(run_id,map_id,workspace_id) VALUES($1,$2,$3)", [run.id, map, run.workspace_id]);
    await client.query("INSERT INTO signal_workspace_features(workspace_id,feature) VALUES($1,'monitoring_insights')", [run.workspace_id]);
    await client.query(`INSERT INTO signal_mass_labeling_items(workspace_id,map_id,root_id,input_digest,text,chunk_index,candidates,ordinal)
      SELECT $1,$2,gen_random_uuid(),'input-'||i,'Tea '||i||repeat(' sample',300),1,$3,i FROM generate_series(1,$4::int) i`,
      [run.workspace_id, map, JSON.stringify(candidates), MAP_ROOTS]);
    await client.query(`INSERT INTO signal_mass_labeling_root_segments(workspace_id,map_id,root_id,hashtag_only)
      SELECT workspace_id,map_id,root_id,false FROM signal_mass_labeling_items WHERE map_id=$1`, [map]);
    await client.query(`INSERT INTO signal_mass_labeling_topic_probabilities(workspace_id,map_id,root_id,concept_key,candidate_ordinal)
      SELECT item.workspace_id,item.map_id,item.root_id,'t'||candidate,candidate FROM signal_mass_labeling_items item CROSS JOIN generate_series(0,7) candidate WHERE item.map_id=$1`, [map]);
    await client.query(`INSERT INTO signal_labeling_calls(id,run_id,workspace_id,custom_id,request_digest,request,inputs,results,status,results_applied,
        raw_sha256,settled_micro_usd,reserved_micro_usd,usage)
      SELECT gen_random_uuid(),$1,$2,'call-'||item.ordinal,'request-'||item.ordinal,jsonb_build_object('state',item.text),
        jsonb_build_array(jsonb_build_object('map_id',item.map_id,'root_id',item.root_id,'input_digest',item.input_digest,'candidates',$3::jsonb)),
        jsonb_build_array(jsonb_build_object('root_id',item.root_id,'input_digest',item.input_digest,'status','labeled','probabilities',$4::jsonb)),
        'settled',true,'response-'||item.ordinal,1,1,'{"input_tokens":2900}'::jsonb
      FROM signal_mass_labeling_items item WHERE item.map_id=$5`,
      [run.id, run.workspace_id, JSON.stringify(candidates.slice(0, 4)), JSON.stringify(probabilities), map]);

    // The triggers of the real tables, on the copies.
    const copied = (await client.query<{ relname: string; tgname: string; def: string; proname: string; body: string }>(
      `SELECT c.relname,t.tgname,pg_get_triggerdef(t.oid) def,p.proname,pg_get_functiondef(t.tgfoid) body
       FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace JOIN pg_proc p ON p.oid=t.tgfoid
       WHERE n.nspname='public' AND NOT t.tgisinternal AND c.relname=ANY($1::text[]) ORDER BY c.relname,t.tgname`, [TRIGGERED])).rows;
    for (const fn of new Map(copied.map(row => [row.proname, row.body]))) {
      let body = fn[1].replace(`FUNCTION public.${fn[0]}(`, `FUNCTION ${schema}.${fn[0]}(`)
        .replace(/SET search_path TO [^\n]+/u, `SET search_path TO ${schema}, public, extensions, pg_temp`);
      for (const table of TABLES) body = body.replaceAll(`public.${table}`, `${schema}.${table}`);
      await client.query(body);
    }
    for (const trigger of copied) await client.query(trigger.def.replaceAll("public.", schema + "."));
    const onInsert = (await client.query<{ tgname: string }>(
      `SELECT tgname FROM pg_trigger WHERE tgrelid=$1::regclass AND NOT tgisinternal AND (tgtype & 4)<>0 ORDER BY tgname`, [`${schema}.${RESULTS}`])).rows.map(row => row.tgname);
    for (const name of ["mass_labeling_result_lineage", "mass_labeling_serving_results", "studio_projection_insert", "zz_monitoring_epoch_insert"]) {
      assert.ok(onInsert.includes(name), `${name} fires when a page is written`);
    }
    report("triggers_on_insert", onInsert);

    const roots = (await client.query<{ root_id: string; input_digest: string; call_id: string }>(
      `SELECT item.root_id,item.input_digest,call.id call_id FROM signal_mass_labeling_items item
       JOIN signal_labeling_calls call ON call.custom_id='call-'||item.ordinal WHERE item.map_id=$1 ORDER BY item.ordinal`, [map])).rows;
    assert.equal(roots.length, MAP_ROOTS);
    const answers = (root: typeof roots[number], call_id = root.call_id, answered = probabilities) => ({
      call: { id: call_id, inputs: [{ map_id: map, root_id: root.root_id, input_digest: root.input_digest }] },
      results: [{ root_id: root.root_id, input_digest: root.input_digest, entity_context_digest: run.entity_context_digest, status: "labeled", probabilities: answered }] });
    const page = (index: number) => roots.slice(index * PAGE, (index + 1) * PAGE).map(root => answers(root));
    type Statement = { sql: string; values: unknown[]; ms: number };
    const write = async (pages: unknown[]) => {
      const statements: Statement[] = [];
      const recorder = Object.assign(Object.create(client), { query: async (sql: string, values: unknown[] = []) => {
        const start = performance.now(), result = await client.query(sql, values);
        statements.push({ sql, values, ms: Math.round(performance.now() - start) });
        return result;
      } });
      await writeMassLabelingResultsV1(recorder as never, run, pages as never);
      return statements;
    };
    const within = async <T>(work: () => Promise<T>): Promise<T> => {
      await client.query("BEGIN");
      try { return await work(); } finally { await client.query("ROLLBACK"); }
    };
    const refused = (code: string) => (error: unknown) => (error as { code?: string }).code === code || String((error as Error).message).includes(code);

    // Pages already written, as in a classification under way.
    const before: number[][] = [];
    for (let index = 0; index < PAGES_BEFORE; index++) {
      await client.query("BEGIN");
      before.push((await write(page(index))).map(statement => statement.ms));
      await client.query("COMMIT");
    }
    report("pages_written_ms_results_then_interests", before);
    assert.equal((await client.query(`SELECT count(*)::int n FROM ${RESULTS} WHERE map_id=$1`, [map])).rows[0].n, PAGES_BEFORE * PAGE);
    assert.equal((await client.query(`SELECT count(*)::int n FROM ${INTERESTS} WHERE map_id=$1`, [map])).rows[0].n, PAGES_BEFORE * PAGE * interests.length);
    assert.equal((await client.query(`SELECT count(*)::int n FROM signal_mass_labeling_topic_probabilities WHERE map_id=$1 AND probability=0.9`, [map])).rows[0].n,
      PAGES_BEFORE * PAGE * 4, "the page's trigger filled in the probability of the four topics asked");
    assert.deepEqual((await client.query(`SELECT candidate_ordinal::int position,count(*)::int pairs,count(probability)::int answered
      FROM signal_mass_labeling_topic_probabilities WHERE map_id=$1 AND root_id=ANY($2::uuid[]) GROUP BY 1 ORDER BY 1`,
      [map, roots.slice(0, PAGES_BEFORE * PAGE).map(root => root.root_id)])).rows,
      [...[0, 1, 2, 3].map(position => ({ position, pairs: PAGES_BEFORE * PAGE, answered: PAGES_BEFORE * PAGE })),
        { position: null, pairs: PAGES_BEFORE * PAGE * 4, answered: 0 }], "a topic that was not asked about keeps no position and no probability");
    assert.equal((await client.query(`SELECT count(*)::int n FROM signal_mass_labeling_root_segments WHERE map_id=$1 AND promotion_probability=0.1`, [map])).rows[0].n, PAGES_BEFORE * PAGE);

    assert.equal((await client.query(`SELECT count(*)::int n FROM signal_root_changes
      WHERE workspace_id=$1 AND kind='fact'`, [run.workspace_id])).rows[0].n, PAGES_BEFORE * PAGE);
    assert.equal((await client.query("SELECT FROM public.signal_root_changes WHERE workspace_id=$1 LIMIT 1",
      [run.workspace_id])).rowCount, 0, "the synthetic pages never write the shared journal");

    // The next page: the two statements a page is written with.
    const next = await within(() => write(page(PAGES_BEFORE)));
    assert.equal(next.length, 2);
    const [results, answered] = next as [Statement, Statement];
    assert.match(results.sql, /INSERT INTO signal_mass_labeling_results/u);
    assert.match(answered.sql, /INSERT INTO signal_mass_labeling_study_interest_results/u);
    const plan = async (sql: string, values: unknown[]) => (await client.query("EXPLAIN (FORMAT JSON) " + sql, values)).rows[0]["QUERY PLAN"][0].Plan as Plan;

    // 1. Neither statement reads a stored table by anything but its whole key.
    const resultsPlan = await plan(results.sql, results.values), answeredPlan = await plan(answered.sql, answered.values);
    report("plan_results", shape(resultsPlan, RESULTS));
    report("plan_interests", shape(answeredPlan, INTERESTS));
    assert.ok(reads(resultsPlan, RESULTS).length && reads(answeredPlan, INTERESTS).length, "the rows not written are read again");
    assertReadByWholeKey(resultsPlan, RESULTS, ["map_id", "root_id"]);
    assertReadByWholeKey(answeredPlan, INTERESTS, ["map_id", "interest_key", "definition_digest", "root_id"]);
    // The receipts too: by their key, not by the run or the workspace.
    report("plan_receipts", shape(answeredPlan, "signal_labeling_calls"));
    assert.ok(reads(answeredPlan, "signal_labeling_calls").length);
    assertReadByWholeKey(answeredPlan, "signal_labeling_calls", ["id"]);
    assert.ok(reads(answeredPlan, "signal_labeling_calls").every(node => !/workspace_id|run_id/u.test(node["Index Cond"] ?? "")));
    // The same check refuses a read of the workspace.
    assert.throws(() => assertReadByWholeKey({ "Node Type": "Index Scan", "Relation Name": INTERESTS, "Index Cond": "(stored.workspace_id = $1)" }, INTERESTS, ["map_id", "root_id"]));
    assert.throws(() => assertReadByWholeKey({ "Node Type": "Seq Scan", "Relation Name": RESULTS }, RESULTS, ["map_id", "root_id"]));
    // What the checks of before are planned as in this very state, and what they cost. Reported, not asserted.
    await within(async () => {
      await write(page(PAGES_BEFORE));
      for (const [name, table, sql, values] of [
        ["results_check_before", RESULTS, RESULTS_CHECK_BEFORE, results.values],
        ["interests_check_before", INTERESTS, INTERESTS_CHECK_BEFORE, [answered.values[0], answered.values[1], answered.values[3]]]] as const) {
        const planned = await plan(sql, [...values]);
        let ms: number | string = "over 45 s";
        await client.query("SAVEPOINT slow");
        try {
          await client.query("SET LOCAL statement_timeout='45s'");
          const start = performance.now(); await client.query(sql, [...values]); ms = Math.round(performance.now() - start);
        } catch { /* reported as over the limit */ }
        await client.query("ROLLBACK TO SAVEPOINT slow");
        report(name, { reads: shape(planned, table), ms });
      }
    });

    // 2. Where the time of the insert of a page goes: each trigger, as PostgreSQL itself times it.
    type Analyzed = { "Execution Time": number; Triggers?: Array<{ "Trigger Name": string; Relation?: string; Time: number; Calls: number }> };
    for (const [name, statement] of [["results", results], ["interests", answered]] as const) {
      let analyzed: Analyzed | null = null;
      for (let pass = 0; pass < 2; pass++) analyzed = await within(async () =>
        (await client.query("EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) " + statement.sql, statement.values)).rows[0]["QUERY PLAN"][0] as Analyzed);
      report(`analyze_${name}`, { execution_ms: Math.round(analyzed!["Execution Time"]),
        triggers: (analyzed!.Triggers ?? []).map(trigger => ({ name: trigger["Trigger Name"], relation: trigger.Relation, ms: Math.round(trigger.Time), calls: trigger.Calls })) });
    }
    // The same insert with one trigger off at a time, and with none.
    const timed = async (off: string) => within(async () => {
      await client.query(`ALTER TABLE ${RESULTS} DISABLE TRIGGER ${off}`);
      const start = performance.now(); await client.query(results.sql, results.values);
      return Math.round(performance.now() - start);
    });
    const without: Record<string, number> = {};
    for (const name of onInsert) without[name] = Math.min(await timed(name), await timed(name));
    without.USER = Math.min(await timed("USER"), await timed("USER"));
    report("results_insert_ms_with_all_triggers", Math.min((await within(() => write(page(PAGES_BEFORE))))[0]!.ms, results.ms));
    report("results_insert_ms_without", without);
    // The statements the triggers run, with their plans, when the server lets a session ask for them.
    await within(async () => {
      const notices: string[] = [], listen = (notice: { message?: string }) => { notices.push(String(notice.message)); };
      try {
        await client.query("LOAD 'auto_explain'");
        for (const setting of ["log_min_duration='5ms'", "log_nested_statements=on", "log_analyze=on", "log_level='notice'"]) await client.query("SET LOCAL auto_explain." + setting);
        client.on("notice", listen);
        await client.query(results.sql, results.values);
        report("nested_statements", notices.slice(0, 8).map(text => text.slice(0, 2200)));
      } catch (error) { report("nested_statements_unavailable", String((error as Error).message)); }
      finally { client.off("notice", listen); }
    });

    // 3. The conflicts are still refused, by the database and by the statements themselves.
    const first = roots[0]!;
    assert.equal((await within(() => write(page(0)))).length, 2, "the same page again is no conflict");
    // Another settled call answers the same mention with another content.
    await within(async () => {
      const again = randomUUID(), changed = { ...probabilities, promotion: noul(0.2) };
      await client.query(`INSERT INTO signal_labeling_calls(id,run_id,workspace_id,custom_id,request_digest,request,inputs,results,status,results_applied,
          raw_sha256,settled_micro_usd,reserved_micro_usd,usage)
        SELECT $2,run_id,workspace_id,custom_id||'-again',request_digest,request,inputs,jsonb_set(results,'{0,probabilities}',$3::jsonb),status,results_applied,
          raw_sha256,settled_micro_usd,reserved_micro_usd,usage FROM signal_labeling_calls WHERE id=$1`, [first.call_id, again, JSON.stringify(changed)]);
      await assert.rejects(write([answers(first, again, changed)]), refused("mass_labeling_result_conflict"));
    });
    // A stored interest answer has another content.
    await within(async () => {
      await client.query(`UPDATE ${INTERESTS} SET probability=0.01 WHERE map_id=$1 AND root_id=$2 AND interest_key='i3'`, [map, first.root_id]);
      await assert.rejects(write(page(0)), refused("mass_labeling_interest_result_conflict"));
    });
    // A receipt that is not settled writes no interest answer. The lineage trigger refuses it first; without it, the statement does.
    await within(async () => {
      await client.query("UPDATE signal_labeling_calls SET status='submitted' WHERE id=$1", [first.call_id]);
      await client.query("SAVEPOINT guarded");
      await assert.rejects(write(page(0)));
      await client.query("ROLLBACK TO SAVEPOINT guarded");
      await client.query(`ALTER TABLE ${RESULTS} DISABLE TRIGGER mass_labeling_result_lineage`);
      await assert.rejects(write(page(0)), refused("mass_labeling_interest_result_conflict"));
    });
  } finally {
    await client.query("ROLLBACK").catch(() => undefined);
    await client.query("DROP SCHEMA IF EXISTS " + schema + " CASCADE").catch(() => undefined);
    client.release();
    await db.end();
  }
});
