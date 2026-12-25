import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { signalListeningBaseConfigurationV1 } from "@noisia/query-engine";
import { fixSignalStudyBaseV1, signalStudyBaseReceiptV1, type SignalStudyV1 } from "@noisia/db";

test("a fresh study freezes Studio focus on its own map, including the default for undecided roots", {
  skip: process.env.NOISIA_NATIONAL_IMPORT_TEST_APPROVED !== "true"
}, async () => {
  const url = new URL(process.env.DATABASE_URL!);
  assert.ok(["localhost", "127.0.0.1"].includes(url.hostname));
  assert.ok(url.pathname.startsWith("/noisia_national_import_test_"));
  const db = new pg.Pool({ connectionString: url.href, max: 1 });
  const study = { id: randomUUID(), workspace_id: randomUUID(), base_map_id: randomUUID(),
    lease_token: randomUUID(), configuration_id: randomUUID(), lexicon_revision: 1,
    cut: { base: "category_not_passing", studio_focus: "undetermined-names-category-v1" }, state: {} } as unknown as SignalStudyV1;
  const ids = Array.from({ length: 5 }, () => randomUUID());
  try {
    await db.query(`
      SET search_path = pg_temp, pg_catalog;
      CREATE TEMP TABLE signal_workspaces(id uuid, metadata jsonb);
      CREATE TEMP TABLE signal_listening_configurations(id uuid, workspace_id uuid, configuration jsonb);
      CREATE TEMP TABLE signal_listening_questions(id bigint, workspace_id uuid, question_digest text);
      CREATE TEMP TABLE signal_listening_runs(workspace_id uuid, kind text, status text, plan jsonb);
      CREATE TEMP TABLE signal_listening_answers(workspace_id uuid, question_id bigint, root_id uuid, choice text, probabilities jsonb, input_sha bytea);
      CREATE TEMP TABLE mentions(workspace_id uuid, id uuid, content_type text);
      CREATE TEMP TABLE signal_studies(id uuid, lease_token uuid, status text, state jsonb, lease_until timestamptz, updated_at timestamptz);
      CREATE TEMP TABLE signal_studio_maps(workspace_id uuid, map_id uuid);
      CREATE TEMP TABLE signal_mass_labeling_items(workspace_id uuid, map_id uuid, root_id uuid);
      CREATE TEMP TABLE signal_studio_roots(workspace_id uuid, root_id uuid, category_focus text, names_category boolean);
      CREATE TEMP TABLE signal_mass_labeling_root_attributes(workspace_id uuid, map_id uuid, root_id uuid, category_focus text);
      CREATE TEMP TABLE signal_mass_labeling_category_matches(workspace_id uuid, root_id uuid, policy_revision int, matched boolean);
      CREATE TEMP TABLE signal_mass_labeling_study_policies(workspace_id uuid, revision int);
    `);
    await db.query("INSERT INTO signal_workspaces VALUES ($1,'{}')", [study.workspace_id]);
    await db.query("INSERT INTO signal_listening_configurations VALUES ($1,$2,$3)", [study.configuration_id, study.workspace_id,
      signalListeningBaseConfigurationV1({ category: "sparkling water", lexicon_terms: ["seltzer"], candidate_language: "en", defined_topics: [] })]);
    await db.query("INSERT INTO signal_mass_labeling_category_matches SELECT $1,unnest($2::uuid[]),1,true", [study.workspace_id,ids]);
    await db.query("INSERT INTO signal_studies VALUES ($1,$2,'running','{}')", [study.id, study.lease_token]);
    await db.query("INSERT INTO signal_studio_maps VALUES ($1,$2)", [study.workspace_id, study.base_map_id]);
    await db.query("INSERT INTO signal_mass_labeling_items SELECT $1,$2,unnest($3::uuid[])", [study.workspace_id,study.base_map_id,ids]);
    await db.query(`INSERT INTO signal_studio_roots SELECT $1,unnest($2::uuid[]),
      unnest(ARRAY['about','passing','other_sense','undetermined',NULL]),unnest(ARRAY[false,true,true,true,false])`, [study.workspace_id,ids]);
    await db.query("INSERT INTO signal_studio_roots SELECT $1,unnest($2::uuid[]),'passing',true", [randomUUID(),ids]);
    await db.query("INSERT INTO signal_mass_labeling_items VALUES ($1,$2,$3)", [study.workspace_id,randomUUID(),randomUUID()]);
    const stale = structuredClone(study);
    const result = await fixSignalStudyBaseV1(db, study);
    assert.deepEqual([result?.category_roots,result?.base_roots,result?.passing_roots,result?.other_sense_roots], [5,2,1,1]);
    const fixed = study.state.category_base as { leaving_roots: string[] };
    assert.deepEqual(fixed.leaving_roots.sort(), [ids[1],ids[2],ids[4]].sort());
    assert.match(JSON.stringify(signalStudyBaseReceiptV1(study)), /undetermined-names-category-v1/);
    await db.query("UPDATE signal_studio_roots SET category_focus='about'");
    assert.deepEqual(await fixSignalStudyBaseV1(db, stale), result);
    assert.deepEqual(await fixSignalStudyBaseV1(db, study), result);
  } finally { await db.end(); }
});

test("quote readers prioritize the brief before limiting and identify foreign or unknown languages", {
  skip: process.env.NOISIA_NATIONAL_IMPORT_TEST_APPROVED !== "true"
}, async () => {
  const { quotePreferenceSql } = await import("@noisia/db/study-book/data-quotes");
  const url = new URL(process.env.DATABASE_URL!);
  assert.ok(["localhost", "127.0.0.1"].includes(url.hostname));
  assert.ok(url.pathname.startsWith("/noisia_national_import_test_"));
  const db = new pg.Pool({ connectionString: url.href, max: 1 });
  try {
    const params: unknown[] = [];
    const preference = quotePreferenceSql({ countries: ["MX"], language: "es" }, params);
    const result = await db.query(`
      SELECT original.id ${preference.column}
      FROM (VALUES (1,'en'),(2,'es'),(3,'es-MX'),(4,NULL),(5,'es')) original(id,language)
      JOIN (VALUES (1,'MX'),(2,'CO'),(3,'MX'),(4,'MX'),(5,'MX')) attr(id,country) USING(id)
      ORDER BY ${preference.order} original.id`,params);
    assert.deepEqual(result.rows.map(row=>[row.id,row.language_fallback]), [[3,false],[5,false],[2,false],[1,true],[4,true]]);
    assert.deepEqual(quotePreferenceSql(undefined, []), { column: "", order: "" });
  } finally { await db.end(); }
});

test("the assistant resumes a study with editorial preferences only on the same measurement rule", {
  skip: process.env.NOISIA_NATIONAL_IMPORT_TEST_APPROVED !== "true"
}, async () => {
  const url = new URL(process.env.DATABASE_URL!);
  assert.ok(["localhost", "127.0.0.1"].includes(url.hostname));
  assert.ok(url.pathname.startsWith("/noisia_national_import_test_"));
  const db = new pg.Pool({ connectionString: url.href, max: 1 });
  try {
    const { studyPopulationCut, studyPopulationSql } = await import("@noisia/db/signal-study-focus");
    const { SIGNAL_STUDY_AGENT_TEMPLATE_V1: recipe } = await import("@noisia/query-engine");
    const cut = studyPopulationCut(recipe.rules.cut, false);
    assert.equal(cut.studio_focus, "undetermined-names-category-v1");
    const current = { ...cut, language: "es-MX", quote_countries: ["MX"] };
    const other = { ...current, studio_focus: "obsolete" };
    const result = await db.query(`SELECT id FROM (VALUES (1,$1::jsonb),(2,$2::jsonb),(3,$3::jsonb)) s(id,cut)
      WHERE ${studyPopulationSql}=$4::jsonb`,[current,other,{...current,start_at:"2026-01-01"},cut]);
    assert.deepEqual(result.rows, [{id:1}]);
  } finally { await db.end(); }
});
