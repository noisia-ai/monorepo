import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
import { signalMentionAttributeParamsV1, signalMentionAttributesSqlV1, type SignalMentionAttributeSourcesV1 } from "./signal-mention-attributes";
import { findSignalMentionAttributesBehindV1, loadSignalMentionAttributeStateV1, refreshSignalMentionAttributesV1, SIGNAL_MENTION_ATTRIBUTES_BEHIND_SQL_V1,
  SIGNAL_MENTION_ATTRIBUTES_CHANGED_AT_SQL_V1, SIGNAL_MENTION_ATTRIBUTES_CHANGED_COLUMN_SQL_V1, SIGNAL_MENTION_ATTRIBUTES_CHANGED_SQL_V1, SIGNAL_MENTION_ATTRIBUTES_WRITE_SQL_V1, SIGNAL_MENTION_FOCUS_BASE_WRITE_SQL_V1, SIGNAL_MENTION_CATEGORY_FOCUS_SHOWN_V1, signalMentionAttributesBehindSqlV1, signalMentionAttributeSourcesDigestV1,
  signalMentionKeptFilterJoinSqlV1 } from "./signal-mention-attributes-store";

const workspace = "00000000-0000-4000-8000-000000000002", map = "00000000-0000-4000-8000-000000000003", study = "00000000-0000-4000-8000-000000000009";
const sources: SignalMentionAttributeSourcesV1 = { workspace_id: workspace, map_id: map, market: { key: "market", question_id: 41, countries: { mexico: "MX" } },
  pages: { "x.com/somebody": "MX" }, pages_study_id: study, focus_question_id: 52, focus_leaving: [], focus_lines: null };
type Call = { sql: string; params: unknown[] };
function fake(options: { map?: boolean; before?: { sources_digest: string; refreshed_at: string }; written?: number; column?: boolean } = {}) {
  const calls: Call[] = [];
  const query = async (sql: string, params: unknown[] = []) => {
    calls.push({ sql, params });
    if (sql.startsWith("SELECT 1 FROM signal_mass_labeling_maps")) return { rows: options.map === false ? [] : [{}] };
    if (sql === SIGNAL_MENTION_ATTRIBUTES_WRITE_SQL_V1) return { rows: [{ mentions: 100, written: options.written ?? 12 }] };
    if (sql.startsWith("SELECT country,country_source,category_focus,count(*)::int mentions FROM signal_mass_labeling_root_attributes")) return { rows: [
      { country: "MX", country_source: "brand", category_focus: "about", mentions: 60 }, { country: null, country_source: null, category_focus: "undetermined", mentions: 40 }] };
    if (sql.startsWith("INSERT INTO signal_mass_labeling_attribute_states")) return { rows: [{ refreshed_at: "2026-12-11 05:00:00+00" }] };
    if (sql.startsWith("SELECT sources_digest,refreshed_at::text refreshed_at FROM signal_mass_labeling_attribute_states")) return { rows: options.before ? [options.before] : [] };
    if (sql === SIGNAL_MENTION_ATTRIBUTES_CHANGED_COLUMN_SQL_V1) return { rows: [{ there: options.column !== false }] };
    return { rows: [] };
  };
  return { calls, database: { query, connect: async () => ({ query, release: () => undefined }) } as never };
}

test("the attributes of a map are kept by reading them as the reader would, all of them or none, one refresh at a time", async () => {
  const db = fake();
  const done = await refreshSignalMentionAttributesV1({ database: db.database, workspace_id: workspace, map_id: map, parts: { sources: async () => sources } });
  assert.deepEqual(done, { map_id: map, mentions: 100, written: 12, sources_digest: signalMentionAttributeSourcesDigestV1(sources), refreshed_at: "2026-12-11 05:00:00+00", changed: true });
  const steps = ["BEGIN", "SET LOCAL search_path=", "SET LOCAL statement_timeout='5min'", "SELECT pg_advisory_xact_lock(hashtextextended('mfp-mention-attributes:'||$1,0))",
    "SELECT 1 FROM signal_mass_labeling_maps WHERE workspace_id=$1 AND id=$2", "SELECT pg_current_snapshot()", "WITH fresh AS MATERIALIZED (", "SELECT country,country_source,category_focus,count(*)::int mentions FROM signal_mass_labeling_root_attributes",
    "SELECT sources_digest,refreshed_at::text refreshed_at FROM signal_mass_labeling_attribute_states WHERE map_id=$1",
    "INSERT INTO signal_mass_labeling_attribute_states", "SELECT EXISTS(SELECT 1 FROM information_schema.columns", "UPDATE signal_mass_labeling_attribute_states", "COMMIT"];
  assert.equal(db.calls.length, steps.length);
  steps.forEach((step, index) => assert.ok(db.calls[index]!.sql.startsWith(step), `step ${index}: ${step}`));
  assert.deepEqual(db.calls[3]!.params, [map], "one refresh at a time per map");
  // What is written is what the reader says: the same statement, with the same parameters.
  const write = db.calls.find(call => call.sql === SIGNAL_MENTION_ATTRIBUTES_WRITE_SQL_V1)!;
  assert.deepEqual(write.params, signalMentionAttributeParamsV1(sources));
  // What the controls offer is counted once, here, from what was kept, and kept with it.
  const state = db.calls.find(call => call.sql.startsWith("INSERT INTO signal_mass_labeling_attribute_states"))!;
  assert.deepEqual(state.params, [map, workspace, signalMentionAttributeSourcesDigestV1(sources), study, 100, JSON.stringify([{ country: "MX", mentions: 60 }, { country: null, mentions: 40 }]),
    JSON.stringify({ brand: 60, provider: 0, page: 0, none: 40 }), JSON.stringify({ about: 60, passing: 0, other_sense: 0, undetermined: 40 }), true]);
  // Written at the moment the read began: whatever changes after it leaves them behind again.
  assert.match(state.sql, /VALUES\(\$1,\$2,\$3,\$4,\$5,\$6::jsonb,\$7::jsonb,\$8::jsonb,\$9,now\(\)\)/u);
  assert.match(state.sql, /ON CONFLICT \(map_id\) DO UPDATE SET sources_digest=EXCLUDED\.sources_digest/u);
});

test("a read that writes no row is no change, and the state says when what is kept last changed", async () => {
  const digest = signalMentionAttributeSourcesDigestV1(sources), earlier = { sources_digest: digest, refreshed_at: "2026-12-10 09:00:00+00" };
  const moved = (db: ReturnType<typeof fake>) => db.calls.find(call => call.sql === SIGNAL_MENTION_ATTRIBUTES_CHANGED_SQL_V1)?.params;
  const refresh = (db: ReturnType<typeof fake>) => refreshSignalMentionAttributesV1({ database: db.database, workspace_id: workspace, map_id: map, parts: { sources: async () => sources } });
  // Read again from the same sources, and no row said anything else: nothing changed, and what was said before stands
  // (or, the first time the table can say it, the moment of the read before this one).
  const same = fake({ before: earlier, written: 0 });
  assert.equal((await refresh(same)).changed, false);
  assert.deepEqual(moved(same), [map, false, "2026-12-10 09:00:00+00"]);
  // A row was written, or the sources are others, or nothing was kept before: it changed, at the moment of this read.
  const wrote = fake({ before: earlier, written: 3 });
  assert.equal((await refresh(wrote)).changed, true);
  assert.deepEqual(moved(wrote), [map, true, "2026-12-10 09:00:00+00"]);
  const others = fake({ before: { ...earlier, sources_digest: "sha256:other" }, written: 0 });
  assert.equal((await refresh(others)).changed, true);
  const first = fake({ written: 0 });
  assert.equal((await refresh(first)).changed, true);
  assert.deepEqual(moved(first), [map, true, null]);
  assert.equal(SIGNAL_MENTION_ATTRIBUTES_CHANGED_SQL_V1.replace(/\s+/gu, " "), "UPDATE signal_mass_labeling_attribute_states "
    + "SET changed_at=CASE WHEN $2::boolean THEN refreshed_at ELSE COALESCE(changed_at,$3::timestamptz,refreshed_at) END WHERE map_id=$1");
  // Before the table can say it (the migration is not applied yet), the read does what it did and writes no such thing.
  const before = fake({ before: earlier, written: 0, column: false });
  assert.equal((await refresh(before)).changed, false);
  assert.equal(moved(before), undefined);
  // Whoever reads it reads the same whether or not the column is there: what the table says, else when it was last read.
  assert.equal(SIGNAL_MENTION_ATTRIBUTES_CHANGED_AT_SQL_V1, "COALESCE((to_jsonb(state)->>'changed_at')::timestamptz,state.refreshed_at)");
  const migration = readFileSync(new URL("./migrations/0310_signal_mass_labeling_attribute_states_changed.sql", import.meta.url), "utf8").replace(/--.*$/gmu, "");
  assert.match(migration, /ALTER TABLE signal_mass_labeling_attribute_states ADD COLUMN IF NOT EXISTS changed_at timestamptz;/u);
  assert.match(migration, /ALTER TABLE signal_mass_labeling_attribute_states ADD COLUMN IF NOT EXISTS focus_base jsonb;/u);
  assert.equal(/CREATE TABLE|DROP |NOT NULL/u.test(migration), false, "additive: two columns that may be null, and nothing else");
});

test("a base of the category that was resolved in the read is kept with the state; one that was taken is left as it is", async () => {
  const lines = { exclusion: { tweet: 0.9 }, exclusion_skipped: {}, activation_digest: "sha256:a", leaving_digest: "sha256:l" };
  const refresh = (db: ReturnType<typeof fake>, focus_base: { inputs_digest: string; reused: boolean } | undefined) => refreshSignalMentionAttributesV1({ database: db.database,
    workspace_id: workspace, map_id: map, parts: { sources: async () => ({ ...sources, focus_lines: lines, ...(focus_base ? { focus_base } : {}) }) } });
  const kept = (db: ReturnType<typeof fake>) => db.calls.find(call => call.sql === SIGNAL_MENTION_FOCUS_BASE_WRITE_SQL_V1)?.params;
  const resolved = fake();
  await refresh(resolved, { inputs_digest: "sha256:i", reused: false });
  assert.deepEqual(kept(resolved), [map, JSON.stringify({ contract_version: "signal-mention-focus-base-v1", inputs_digest: "sha256:i", lines })]);
  // It says when it was resolved: the moment this read began.
  assert.equal(SIGNAL_MENTION_FOCUS_BASE_WRITE_SQL_V1.replace(/\s+/gu, " "),
    "UPDATE signal_mass_labeling_attribute_states SET focus_base=jsonb_set($2::jsonb,'{resolved_at}',to_jsonb(refreshed_at)) WHERE map_id=$1");
  const taken = fake();
  await refresh(taken, { inputs_digest: "sha256:i", reused: true });
  assert.equal(kept(taken), undefined, "a kept base that was taken keeps the moment it was really resolved");
  const none = fake();
  await refresh(none, undefined);
  assert.equal(kept(none), undefined);
  // Before the table can keep it, nothing of it is written.
  const before = fake({ column: false });
  await refresh(before, { inputs_digest: "sha256:i", reused: false });
  assert.equal(kept(before), undefined);
  // Whether it was resolved or taken is no part of what the attributes are read from: the lines are the same.
  assert.equal(signalMentionAttributeSourcesDigestV1({ ...sources, focus_lines: lines, focus_base: { inputs_digest: "sha256:i", reused: true } }),
    signalMentionAttributeSourcesDigestV1({ ...sources, focus_lines: lines }));
});

test("a map that is not the workspace's is not written, and nothing is left half done", async () => {
  const db = fake({ map: false });
  await assert.rejects(refreshSignalMentionAttributesV1({ database: db.database, workspace_id: workspace, map_id: map, parts: { sources: async () => sources } }), /mention_attributes_map_unavailable/u);
  assert.equal(db.calls.at(-1)!.sql, "ROLLBACK");
  assert.equal(db.calls.some(call => call.sql.startsWith("INSERT")), false);
});

test("only the mentions whose kept row says something else are written again", () => {
  const sql = SIGNAL_MENTION_ATTRIBUTES_WRITE_SQL_V1;
  assert.ok(sql.includes(`WITH fresh AS MATERIALIZED (${signalMentionAttributesSqlV1()})`), "what is kept is read with the statement of the reader");
  assert.match(sql, /ON CONFLICT \(map_id,root_id\) DO UPDATE SET country=EXCLUDED\.country,country_source=EXCLUDED\.country_source,/u);
  assert.match(sql, /WHERE \(stored\.country,stored\.country_source,stored\.category_focus,stored\.category_focus_probability\)\s+IS DISTINCT FROM \(EXCLUDED\.country,EXCLUDED\.country_source,EXCLUDED\.category_focus,EXCLUDED\.category_focus_probability\)/u);
  assert.match(sql, /SELECT \(SELECT count\(\*\)::int FROM fresh\) mentions,\(SELECT count\(\*\)::int FROM written\) written$/u);
});

test("what the attributes are read from is one value, which changes when any of it does", () => {
  const base = signalMentionAttributeSourcesDigestV1(sources);
  assert.match(base, /^sha256:[0-9a-f]{64}$/u);
  assert.equal(signalMentionAttributeSourcesDigestV1({ ...sources, pages: {} }), base, "the pages are named by the study that kept them");
  for (const other of [{ ...sources, market: null }, { ...sources, market: { ...sources.market!, countries: { mexico: "CL" } } }, { ...sources, market: { ...sources.market!, question_id: 42 } },
    { ...sources, pages_study_id: null }, { ...sources, focus_question_id: null }, { ...sources, focus_thread_question_id: 53 }]) assert.notEqual(signalMentionAttributeSourcesDigestV1(other), base);
  // A brand whose comments were never asked keeps the value it had before that question existed.
  assert.equal(signalMentionAttributeSourcesDigestV1({ ...sources, focus_thread_question_id: null }), base);
  // The lines of the label about the category are part of it: turned on, applied to another kind, or leaving other mentions.
  const lines = { exclusion: { tweet: 0.9 }, exclusion_skipped: {}, activation_digest: "sha256:a", leaving_digest: "sha256:l" };
  const on = signalMentionAttributeSourcesDigestV1({ ...sources, focus_lines: lines });
  assert.notEqual(on, base);
  for (const other of [{ ...lines, exclusion: {} }, { ...lines, activation_digest: "sha256:b" }, { ...lines, leaving_digest: "sha256:m" }]) {
    assert.notEqual(signalMentionAttributeSourcesDigestV1({ ...sources, focus_lines: other }), on);
  }
});

test("kept attributes are behind when the map has none, a pass of the listening ended since, the listening was saved since, or another study placed the pages", () => {
  const behind = signalMentionAttributesBehindSqlV1("served.workspace_id");
  assert.match(behind, /^\(state\.map_id IS NULL/u);
  assert.match(behind, /OR state\.refreshed_at<COALESCE\(\(SELECT max\(run\.completed_at\) FROM signal_listening_runs run WHERE run\.workspace_id=served\.workspace_id AND run\.kind='listening'\),'-infinity'\)/u,
    "only the passes that can change a country or a label: not the rounds of a loop, nor the passes of a study");
  assert.match(behind, /OR state\.refreshed_at<COALESCE\(\(SELECT max\(configuration\.created_at\) FROM signal_listening_configurations configuration WHERE configuration\.workspace_id=served\.workspace_id\),'-infinity'\)/u);
  assert.match(behind, /OR state\.pages_study_id IS DISTINCT FROM \(SELECT study\.id FROM signal_studies study WHERE study\.workspace_id=served\.workspace_id\s+AND jsonb_typeof\(study\.state->'market_pages'\)='object' ORDER BY study\.created_at DESC,study\.id DESC LIMIT 1\)\s+OR /u);
  // A line of the label about the category is turned on or off in the brand's workspace: written after them, they are behind.
  assert.match(behind, /OR state\.refreshed_at<COALESCE\(\(SELECT brand\.updated_at FROM signal_workspaces brand WHERE brand\.id=served\.workspace_id\),'-infinity'\)\)$/u);
  // The worker looks at the maps a brand is served from, and at the extension of one that is still being classified.
  const sql = SIGNAL_MENTION_ATTRIBUTES_BEHIND_SQL_V1;
  assert.match(sql, /SELECT selection\.workspace_id,selection\.map_id FROM signal_mass_labeling_selections selection\s+UNION/u);
  assert.match(sql, /later\.extends_map_id IS NOT NULL\s+AND later\.family_map_id=COALESCE\(chosen\.family_map_id,chosen\.id\) AND later\.input_revision>chosen\.input_revision\)/u);
  assert.ok(sql.includes(behind));
  assert.match(sql, /AND NOT served\.map_id=ANY\(\$1::uuid\[\]\)\s+ORDER BY state\.refreshed_at NULLS FIRST,served\.map_id LIMIT 1$/u);
});

test("the worker is told the next map that is behind, leaving out the ones it was asked to", async () => {
  const calls: Call[] = [];
  const database = { query: async (sql: string, params: unknown[] = []) => { calls.push({ sql, params }); return { rows: [{ workspace_id: workspace, map_id: map }] }; } };
  assert.deepEqual(await findSignalMentionAttributesBehindV1(database as never, [study]), { workspace_id: workspace, map_id: map });
  assert.deepEqual(calls[0], { sql: SIGNAL_MENTION_ATTRIBUTES_BEHIND_SQL_V1, params: [[study]] });
  assert.equal(await findSignalMentionAttributesBehindV1({ query: async () => ({ rows: [] }) } as never), null);
});

test("a screen reads what is kept for a map in one row, with when it was written and whether it is up to date", async () => {
  const calls: Call[] = [];
  const row = { map_id: map, mentions: 100, countries: [{ country: "MX", mentions: 60 }], country_sources: { brand: 60, provider: 0, page: 0, none: 40 },
    category_focus: { about: 60, passing: 0, other_sense: 0, undetermined: 40 }, focus_asked: true, refreshed_at: "2026-12-11 05:00:00+00", current: true };
  const database = { query: async (sql: string, params: unknown[] = []) => { calls.push({ sql, params }); return { rows: [row] }; } };
  assert.deepEqual(await loadSignalMentionAttributeStateV1(database as never, { workspace_id: workspace, map_id: map }), row);
  assert.ok(calls[0]!.sql.includes(`NOT ${signalMentionAttributesBehindSqlV1("state.workspace_id")} current`), "up to date by the same definition the worker refreshes by");
  assert.match(calls[0]!.sql, /FROM signal_mass_labeling_attribute_states state WHERE state\.workspace_id=\$1 AND state\.map_id=\$2$/u);
  assert.equal(calls[0]!.sql.includes("signal_mass_labeling_root_attributes"), false, "nothing is counted");
  assert.equal(await loadSignalMentionAttributeStateV1({ query: async () => ({ rows: [] }) } as never, { workspace_id: workspace, map_id: map }), null);
});

test("the two tables are new and alone, closed to the public roles", () => {
  const sql = readFileSync(new URL("./migrations/0307_signal_mass_labeling_root_attributes.sql", import.meta.url), "utf8");
  for (const table of ["signal_mass_labeling_root_attributes", "signal_mass_labeling_attribute_states"]) {
    assert.match(sql, new RegExp(`CREATE TABLE IF NOT EXISTS ${table} \\(`, "u"));
    assert.match(sql, new RegExp(`ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY`, "u"));
    assert.match(sql, new RegExp(`REVOKE ALL ON TABLE ${table} FROM PUBLIC`, "u"));
  }
  assert.match(sql, /PRIMARY KEY\(map_id,root_id\)/u);
  assert.match(sql, /^SET lock_timeout='5s';$/mu); assert.match(sql, /^RESET lock_timeout;$/mu);
  assert.equal(/^\s*(ALTER TABLE (?!signal_mass_labeling_(root_attributes|attribute_states))|DROP |UPDATE |DELETE |CREATE OR REPLACE |CREATE (UNIQUE )?INDEX )/mu.test(sql), false, "nothing that exists is touched");
});

test("by default a page leaves out what names the category in passing or in another sense, and shows what has no label yet", () => {
  assert.deepEqual([...SIGNAL_MENTION_CATEGORY_FOCUS_SHOWN_V1], ["about", "undetermined"]);
  const at = { map: "$2", root: "member.root_id" };
  const byDefault = signalMentionKeptFilterJoinSqlV1(at);
  // What is about the category, and what nobody judged yet when it names the category: a mention that does not name it
  // is never asked, so it would stay «not judged yet» and on the page for ever.
  assert.match(byDefault, /^JOIN LATERAL \(SELECT 1 FROM \(SELECT 1\) one LEFT JOIN signal_mass_labeling_root_attributes kept ON kept\.map_id=\$2 AND kept\.root_id=member\.root_id\s+WHERE \(COALESCE\(kept\.category_focus,'undetermined'\) IN \('about'\) OR \(COALESCE\(kept\.category_focus,'undetermined'\)='undetermined' AND \(EXISTS\(SELECT 1 FROM signal_mass_labeling_category_matches named /u);
  assert.match(byDefault, /named\.workspace_id=\(SELECT named_map\.workspace_id FROM signal_mass_labeling_maps named_map WHERE named_map\.id=\$2\) AND named\.root_id=member\.root_id AND named\.matched/u);
  assert.match(byDefault, /OR NOT EXISTS\(SELECT 1 FROM signal_mass_labeling_category_matches any_named /u);
  assert.match(byDefault, /\)\)\)\)\) kept_filter ON true$/u);
  assert.equal(signalMentionKeptFilterJoinSqlV1(at, {}), byDefault);
  // A mention with nothing kept (a map not refreshed yet) is one without a label and without a country: it is shown.
  assert.match(byDefault, /LEFT JOIN signal_mass_labeling_root_attributes kept/u);
  // Every label asked for: nothing is left out, and nothing is joined.
  assert.equal(signalMentionKeptFilterJoinSqlV1(at, { category_focus: ["about", "passing", "other_sense", "undetermined"] }), "");
  // Countries, with the empty string for «no country», beside the labels asked for.
  assert.match(signalMentionKeptFilterJoinSqlV1(at, { countries: ["MX", "", "CL", "MX"], category_focus: ["passing"] }),
    /WHERE COALESCE\(kept\.country,''\) IN \('','CL','MX'\) AND COALESCE\(kept\.category_focus,'undetermined'\) IN \('passing'\)\) kept_filter ON true$/u);
  assert.match(signalMentionKeptFilterJoinSqlV1(at, { countries: ["MX"], category_focus: ["about", "passing", "other_sense", "undetermined"] }),
    /WHERE COALESCE\(kept\.country,''\) IN \('MX'\)\) kept_filter ON true$/u);
  // The values are written into the statement, so only codes and labels of the closed set get there.
  for (const bad of [{ countries: ["mx"] }, { countries: ["M'X"] }, { countries: ["MEXICO"] }, { countries: Array.from({ length: 61 }, () => "MX") },
    { category_focus: [] }, { category_focus: ["maybe"] }, { category_focus: ["about'; --"] }]) {
    assert.throws(() => signalMentionKeptFilterJoinSqlV1(at, bad as never), /mention_attribute_filter_invalid/u);
  }
  assert.equal(/\$[13-9]/u.test(byDefault), false, "it takes no parameter of the statement it joins");
});

test("the map of themes and the mentions of its topics are read through that filter, and an audit's export through none", () => {
  const edits = readFileSync(new URL("./signal-listening-edits.ts", import.meta.url), "utf8");
  assert.match(edits, /kept = signalMentionKeptFilterJoinSqlV1\(\{ map: "\$2", root: "member\.root_id" \}, attributes\);/u);
  assert.equal((edits.match(/periodFilter\(access\.period, \d, access\.segment, access\.attributes\)/gu) ?? []).length, 3, "the confirmed count, the probable count and the list of a topic");
  const script = readFileSync(new URL("../../services/workers/scripts/signal-listening-run.ts", import.meta.url), "utf8");
  assert.match(script, /readSignalListeningMapV1\(\{ \.\.\.access, attributes: \{ category_focus: \[\.\.\.SIGNAL_MENTION_CATEGORY_FOCUS_V1\] \} \}\)/u);
});

