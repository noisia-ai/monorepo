import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
import { extendMassLabelingMapV1 } from "./signal-mass-labeling-extension";

type Call = { sql: string; params: unknown[] };
const workspace = "00000000-0000-4000-8000-000000000002", actor = "00000000-0000-4000-8000-0000000000c1";
const first = "00000000-0000-4000-8000-000000000003", second = "00000000-0000-4000-8000-000000000033", preparation = "00000000-0000-4000-8000-0000000000d1";
const catalog = [{ topic_key: "taste", name: "Taste", definition: "How it tastes.", definition_digest: `sha256:${"1".repeat(64)}`, group_ids: ["g1"] }];
const row = (id: string, extra: Record<string, unknown> = {}) => ({ id, source_engine_execution_id: "00000000-0000-4000-8000-0000000000e1", input_revision: "10",
  embedding_config_digest: `sha256:${"e".repeat(64)}`, map_digest: `sha256:${id.slice(-2).repeat(32)}`, entity_context_digest: `sha256:${"7".repeat(64)}`, assignments_artifact_id: "00000000-0000-4000-8000-0000000000a1",
  assignments_digest: `sha256:${"a".repeat(64)}`, consolidation_artifact_id: "00000000-0000-4000-8000-0000000000a2", consolidation_digest: `sha256:${"c".repeat(64)}`,
  catalog, root_count: 12_000, extends_map_id: null, family_map_id: null, extension: null, ...extra });
type Options = { selected?: string | null; maps?: Record<string, ReturnType<typeof row>>; latest?: string; classifying?: boolean; revision?: string; busy?: boolean; prepared?: boolean;
  counts?: { copied: number; changed: number; retired: number; fresh: number }; chunks?: { expected: number; held: number; roots: number }; copies?: number[];
  written?: { items: number; last: number }; carry?: { results: number; interests: number }; results?: number[]; interests?: number[]; role?: string };
/** A database where an internal administrator asks, the brand listens on `selected`, and the corpus is at `revision`. */
function fake(options: Options = {}) {
  const calls: Call[] = [], copies = [...(options.copies ?? [5000, 5000, 1990])];
  // Ten of the mentions that are kept ended in an error on the map it extends: their result is not carried.
  const carry = options.carry ?? { results: 11_980, interests: 23_960 }, results = [...(options.results ?? [5000, 5000, 1980])], interests = [...(options.interests ?? [10_000, 10_000, 3960])];
  const maps = options.maps ?? { [first]: row(first) }, counts = options.counts ?? { copied: 11_990, changed: 6, retired: 4, fresh: 3000 };
  const query = async (sql: string, params: unknown[] = []) => {
    calls.push({ sql, params });
    if (sql.includes("grant_access.access_level brand_access_level")) return { rows: [{ workspace_status: "active", brand_status: "active", organization_status: "active",
      brand_same_organization: true, actor_status: "active", user_type: "noisia_internal", primary_role: options.role ?? "noisia_admin", same_organization: true, brand_access_level: "admin" }] };
    if (sql.includes("FROM signal_workspace_features")) return { rows: [{ enabled: true }] };
    if (sql.includes("FROM signal_mass_labeling_selections WHERE workspace_id=$1")) return { rows: options.selected === null ? [] : [{ map_id: options.selected ?? first }] };
    if (sql.includes("FROM signal_mass_labeling_maps WHERE workspace_id=$1 AND id=$2")) return { rows: maps[params[1] as string] ? [maps[params[1] as string]] : [] };
    // The last map of the family: the chosen one unless a test says a later one exists.
    if (sql.includes("FROM signal_mass_labeling_maps WHERE workspace_id=$1 AND (id=$2 OR family_map_id=$2)")) return { rows: [maps[options.latest ?? options.selected ?? first]] };
    if (sql.includes("FROM signal_mass_labeling_runs mass JOIN signal_labeling_runs run ON run.id=mass.run_id AND run.workspace_id=mass.workspace_id")) return { rows: options.classifying ? [{}] : [] };
    if (sql.includes("FROM signal_corpus_preparation_input_state")) return { rows: [{ input_revision: options.revision ?? "11" }] };
    if (sql.includes("FROM signal_listening_runs WHERE workspace_id=$1 AND status IN('queued','running')")) return { rows: options.busy ? [{}] : [] };
    if (sql.includes("FROM signal_corpus_preparation_runs")) return { rows: options.prepared === false ? [] : [{ id: preparation }] };
    if (sql.startsWith("WITH kept AS (")) return { rows: [carry] };
    if (sql.startsWith("WITH now AS (")) return { rows: [counts] };
    if (sql.includes("sum(jsonb_array_length(asset.chunks->'chunks'))")) return { rows: [{ chunks: options.chunks?.expected ?? 3300 }] };
    if (sql.includes("FROM mass_chunks")) return { rows: [{ chunks: options.chunks?.held ?? 3300, roots: options.chunks?.roots ?? counts.fresh + counts.changed }] };
    if (sql.startsWith("SELECT max(ordinal)::int last FROM signal_mass_labeling_items")) return { rows: [{ last: 12_000 }] };
    if (sql.startsWith("INSERT INTO signal_mass_labeling_items")) return { rows: [], rowCount: copies.shift() ?? 0 };
    if (sql.startsWith("SELECT count(*)::int items")) return { rows: [options.written ?? { items: counts.copied + counts.fresh + counts.changed, last: counts.copied + counts.fresh + counts.changed }] };
    if (sql.startsWith("INSERT INTO signal_mass_labeling_results")) return { rows: [], rowCount: results.shift() ?? 0 };
    if (sql.startsWith("INSERT INTO signal_mass_labeling_study_interest_results")) return { rows: [], rowCount: interests.shift() ?? 0 };
    return { rows: [], rowCount: 1 };
  };
  const scored: unknown[][] = [], written: unknown[] = [];
  const parts = { context: async () => ({ digest: `sha256:${"7".repeat(64)}` }), score: (async (_client: unknown, map_id: string) => { scored.push([map_id]); return {} as never; }) as never,
    write: (async (_client: unknown, args: unknown) => { written.push(args); return {} as never; }) as never };
  return { calls, scored, written, args: { database: { query, connect: async () => ({ query, release: () => undefined }) } as never, workspace_id: workspace, actor_user_id: actor, parts } };
}
const find = (calls: Call[], start: string) => calls.find(call => call.sql.startsWith(start));
const refused = async (options: Options, code: string) => {
  const made = fake(options);
  await assert.rejects(extendMassLabelingMapV1(made.args), (error: { code?: string }) => error.code === code);
  assert.equal(made.calls.some(call => call.sql.startsWith("INSERT INTO signal_mass_labeling_maps")), false, "no map is made");
  assert.equal(made.calls.some(call => call.sql.includes("signal_mass_labeling_selections SET")), false, "the brand keeps listening where it did");
};

test("a new load extends the brand's map: same topics, old mentions as they are, new ones with their closest topics", async () => {
  const made = fake(), result = await extendMassLabelingMapV1(made.args);
  assert.deepEqual([result.extends_map_id, result.family_map_id, result.root_count, result.replayed], [first, first, 14_996, false]);
  // What it did is kept with the map: copied, new, changed, left; and the classification the copied ones brought.
  assert.deepEqual(result.extension, { contract_version: "mass-labeling-map-extension-v1", from_input_revision: "10", input_revision: "11",
    copied: 11_990, new: 3000, changed: 6, retired: 4,
    classification: { carried: 11_980, interests_carried: 23_960, pending: 3016 },
    family_map_digest: row(first).map_digest });
  const map = find(made.calls, "INSERT INTO signal_mass_labeling_maps")!;
  assert.deepEqual([map.params[0], map.params[3], map.params[4], map.params[11], map.params[15], map.params[16]], [result.map_id, preparation, "11", 14_996, first, first]);
  assert.deepEqual(JSON.parse(map.params[10] as string), catalog, "the same catalog, word for word");
  assert.deepEqual(JSON.parse(map.params[17] as string), result.extension);
  assert.notEqual(map.params[6], row(first).map_digest, "a map of its own, with its own digest");
  // The topics keep their key, their wording and their centre.
  const topics = find(made.calls, "INSERT INTO signal_mass_labeling_topics")!;
  assert.match(topics.sql, /SELECT workspace_id,\$3,topic_key,definition_digest,group_ids,centroid FROM signal_mass_labeling_topics WHERE workspace_id=\$1 AND map_id=\$2/u);
  assert.deepEqual(topics.params, [workspace, first, result.map_id]);
  // The new mentions, and those whose text changed, are the ones the map it extends does not hold with that text.
  const chunks = find(made.calls, "CREATE TEMP TABLE mass_chunks")!;
  assert.match(chunks.sql, /NOT EXISTS\(SELECT 1 FROM signal_mass_labeling_items old WHERE old\.workspace_id=\$1 AND old\.map_id=\$4\s+AND old\.root_id=item\.root_id AND old\.root_fingerprint=item\.fingerprint\)/u);
  assert.deepEqual(chunks.params, [workspace, preparation, row(first).embedding_config_digest, first]);
  // They are scored against the topics of the new map, which are the family's, and their digest carries the family's.
  assert.deepEqual(made.scored, [[result.map_id]]);
  assert.deepEqual(made.written, [{ workspace_id: workspace, map_id: result.map_id, catalog, map_digest: row(first).map_digest, expected_roots: 3006 }]);
});

test("the mentions the family held are copied with the digest they had, after the new ones, in pages", async () => {
  const made = fake(), result = await extendMassLabelingMapV1(made.args);
  const copies = made.calls.filter(call => call.sql.startsWith("INSERT INTO signal_mass_labeling_items"));
  assert.equal(copies.length, 3);
  for (const copy of copies) {
    // Digest, fingerprint, chunk, text and candidates are the old row's: every answer the mention has still answers it.
    assert.match(copy.sql, /old\.input_digest,old\.root_fingerprint,old\.chunk_index,old\.chunk_sha256,old\.text,old\.candidates/u);
    // Only a mention the corpus still holds with the same text.
    assert.match(copy.sql, /now\.run_id=\$4 AND now\.root_id=old\.root_id\s+AND now\.disposition='eligible' AND now\.fingerprint=old\.root_fingerprint/u);
    assert.deepEqual(copy.params.slice(0, 4), [workspace, first, result.map_id, preparation]);
  }
  // Pages of the old map, and places that go on after the 3,006 new ones and after what each page before copied.
  assert.deepEqual(copies.map(copy => [copy.params[4], copy.params[5], copy.params[6], copy.params[7]]), [[0, 3006, 0, 5000], [5000, 3006, 5000, 5000], [10_000, 3006, 10_000, 5000]]);
  // The scoring of the new ones comes first: they take the first places.
  assert.ok(made.calls.findIndex(call => call.sql.startsWith("CREATE TEMP TABLE mass_chunks")) < made.calls.indexOf(copies[0]!));
});

test("the classification of a copied mention goes with it: its result under the same call, and its answers about each interest", async () => {
  const made = fake(), result = await extendMassLabelingMapV1(made.args);
  // What is to be carried is counted before the map is made, over the mentions the corpus still holds with the same text.
  const counted = find(made.calls, "WITH kept AS (")!;
  assert.match(counted.sql, /now\.run_id=\$2 AND now\.root_id=old\.root_id\s+AND now\.disposition='eligible' AND now\.fingerprint=old\.root_fingerprint/u);
  assert.match(counted.sql, /result\.map_id=\$3 AND result\.root_id=kept\.root_id\s+AND result\.status<>'error'/u);
  assert.deepEqual(counted.params, [workspace, preparation, first]);
  assert.ok(made.calls.indexOf(counted) < made.calls.findIndex(call => call.sql.startsWith("INSERT INTO signal_mass_labeling_maps")));
  const results = made.calls.filter(call => call.sql.startsWith("INSERT INTO signal_mass_labeling_results"));
  const interests = made.calls.filter(call => call.sql.startsWith("INSERT INTO signal_mass_labeling_study_interest_results"));
  assert.deepEqual([results.length, interests.length], [3, 3]);
  for (const copy of results) {
    // The same call and the same pass back it; the status, the answers and the day it was classified are the ones it had.
    assert.match(copy.sql, /SELECT result\.workspace_id,\$3,result\.root_id,result\.run_id,result\.call_id,result\.status,result\.probabilities,result\.error_code,result\.created_at/u);
    // Only for a mention the new map holds with the digest it had, and never a result that ended in an error.
    assert.match(copy.sql, /kept\.map_id=\$3 AND kept\.root_id=old\.root_id AND kept\.input_digest=old\.input_digest/u);
    assert.match(copy.sql, /result\.map_id=old\.map_id AND result\.root_id=old\.root_id AND result\.status<>'error'/u);
  }
  for (const copy of interests) {
    assert.match(copy.sql, /kept\.map_id=\$3 AND kept\.root_id=old\.root_id AND kept\.input_digest=old\.input_digest/u);
    assert.match(copy.sql, /stored\.interest_key,stored\.definition_digest,stored\.root_id,stored\.input_digest,stored\.probability/u);
  }
  // In pages of the map it extends, after its mentions are in the new one.
  assert.deepEqual(results.map(copy => copy.params), [0, 5000, 10_000].map(at => [workspace, first, result.map_id, at, 5000]));
  assert.deepEqual(interests.map(copy => copy.params), results.map(copy => copy.params));
  assert.ok(made.calls.map(call => call.sql.startsWith("INSERT INTO signal_mass_labeling_items")).lastIndexOf(true) < made.calls.indexOf(results[0]!));
  assert.deepEqual(result.extension.classification, { carried: 11_980, interests_carried: 23_960, pending: 3016 });
});

test("the brand keeps listening where it did, and nothing of the map it extends is touched", async () => {
  const made = fake(), result = await extendMassLabelingMapV1(made.args);
  // What people corrected on a copied mention goes with it, and so do the names of the topics in other languages.
  const corrections = find(made.calls, "INSERT INTO signal_mass_labeling_overrides")!;
  assert.deepEqual(corrections.params, [workspace, first, result.map_id, 3006]);
  assert.deepEqual(find(made.calls, "INSERT INTO signal_mass_labeling_localizations")!.params, [workspace, first, result.map_id]);
  // Rows are only added, and all of them to the new map: the old map, its mentions, its answers and its results stay,
  // and the selection is not moved. The extension becomes the brand's map when its own classification finishes.
  const writes = made.calls.filter(call => /^(UPDATE|DELETE|INSERT)\b/u.test(call.sql)).map(call => /^(UPDATE|DELETE FROM|INSERT INTO) (\w+)/u.exec(call.sql)!.slice(1, 3).join(" "));
  assert.deepEqual([...new Set(writes)], ["INSERT INTO signal_mass_labeling_maps", "INSERT INTO signal_mass_labeling_topics", "INSERT INTO signal_mass_labeling_items",
    "INSERT INTO signal_mass_labeling_overrides", "INSERT INTO signal_mass_labeling_localizations", "INSERT INTO signal_mass_labeling_results",
    "INSERT INTO signal_mass_labeling_study_interest_results"]);
  // No pass of the classifier is asked for, and none of the listening.
  assert.equal(made.calls.some(call => /signal_labeling_runs\(|signal_listening_runs\(|signal_labeling_calls\(/u.test(call.sql)), false);
});

test("who asks is checked in a transaction that ends before the map is built, under the locks of the map and of the listening", async () => {
  const made = fake();
  await extendMassLabelingMapV1(made.args);
  const at = (text: string) => made.calls.findIndex(call => call.sql.includes(text));
  const commits = made.calls.flatMap((call, index) => call.sql === "COMMIT" ? [index] : []);
  assert.equal(commits.length, 2);
  assert.ok(at("grant_access.access_level brand_access_level") < commits[0]! && commits[0]! < at("mfp-labeling:"));
  assert.ok(at("mfp-labeling:") < at("signal-listening:") && at("signal-listening:") < at("FROM signal_mass_labeling_selections WHERE workspace_id=$1"));
  assert.ok(at("INSERT INTO signal_mass_labeling_maps") < commits[1]! && at("INSERT INTO signal_mass_labeling_study_interest_results") < commits[1]!,
    "the map, its mentions and what they bring are one transaction: all or nothing");
});

test("a family goes on: the next load extends the extension, and the new mentions keep carrying the digest of the map that began it", async () => {
  const extended = row(second, { input_revision: "11", extends_map_id: first, family_map_id: first, extension: {} });
  const made = fake({ selected: second, maps: { [first]: row(first), [second]: extended }, revision: "12" });
  const result = await extendMassLabelingMapV1(made.args);
  assert.deepEqual([result.extends_map_id, result.family_map_id], [second, first]);
  assert.deepEqual([result.extension.from_input_revision, result.extension.input_revision, result.extension.family_map_digest], ["11", "12", row(first).map_digest]);
  assert.equal((made.written[0] as { map_digest: string }).map_digest, row(first).map_digest);
  // What is carried is read from the map it extends, which may hold it carried too.
  assert.deepEqual(made.calls.filter(call => call.sql.startsWith("INSERT INTO signal_mass_labeling_results")).map(call => call.params[1]), [second, second, second]);
});

test("asking again for the same revision finds the extension already made and changes nothing", async () => {
  // The brand is still served from the first map; its extension for today's corpus exists and is being classified.
  const done = row(second, { input_revision: "11", extends_map_id: first, family_map_id: first, root_count: 14_996, extension: { copied: 11_990 } });
  const made = fake({ maps: { [first]: row(first), [second]: done }, latest: second }), result = await extendMassLabelingMapV1(made.args);
  assert.deepEqual([result.map_id, result.extends_map_id, result.family_map_id, result.replayed, result.root_count, result.extension], [second, first, first, true, 14_996, { copied: 11_990 }]);
  assert.equal(made.calls.some(call => /^(INSERT|UPDATE|DELETE|CREATE)/u.test(call.sql)), false);
});

test("a load that arrives while the extension of the load before is still being classified extends that extension", async () => {
  // Served from the first map (revision 10); its extension holds the load of revision 11; the corpus is at 12.
  const pending = row(second, { input_revision: "11", extends_map_id: first, family_map_id: first, root_count: 14_996, extension: {} });
  const made = fake({ maps: { [first]: row(first), [second]: pending }, latest: second, revision: "12" }), result = await extendMassLabelingMapV1(made.args);
  // So what the earlier load brought, and whatever of it was classified, is copied instead of being paid for again.
  assert.deepEqual([result.extends_map_id, result.family_map_id, result.replayed, result.extension.from_input_revision, result.extension.input_revision], [second, first, false, "11", "12"]);
  assert.deepEqual(made.calls.find(call => call.sql.includes("(id=$2 OR family_map_id=$2)"))!.params, [workspace, first]);
  assert.match(made.calls.find(call => call.sql.includes("(id=$2 OR family_map_id=$2)"))!.sql, /ORDER BY input_revision DESC,created_at DESC,id DESC LIMIT 1/u);
  assert.equal(find(made.calls, "CREATE TEMP TABLE mass_chunks")!.params[3], second, "new against the extension, not against the map the brand is served from");
  assert.deepEqual(made.calls.filter(call => call.sql.startsWith("INSERT INTO signal_mass_labeling_results")).map(call => call.params[1]), [second, second, second]);
  // While a pass is still writing on that extension the load waits: its results would be left behind.
  await refused({ maps: { [first]: row(first), [second]: pending }, latest: second, revision: "12", classifying: true }, "mass_labeling_run_active");
});

test("a load with nothing new still gives the corpus of today its map: every mention is copied and none is scored", async () => {
  const made = fake({ counts: { copied: 11_990, changed: 0, retired: 10, fresh: 0 }, copies: [5000, 5000, 1990] });
  const result = await extendMassLabelingMapV1(made.args);
  assert.deepEqual([result.root_count, result.extension.new, result.extension.retired], [11_990, 0, 10]);
  assert.equal(made.calls.some(call => call.sql.startsWith("CREATE TEMP TABLE mass_chunks")), false);
  assert.deepEqual([made.scored.length, made.written.length], [0, 0]);
});

test("the map is not extended without a map the brand listens on, a corpus that moved, its text prepared, or every vector", async () => {
  await refused({ selected: null }, "mass_labeling_extension_selection_required");
  await refused({ revision: "10" }, "mass_labeling_extension_not_needed");
  await refused({ prepared: false }, "mass_labeling_extension_preparation_required");
  await refused({ busy: true }, "listening_run_active");
  await refused({ role: "client_viewer" }, "mass_labeling_forbidden");
});

test("a map made under another context of the brand is not extended: its classification is not carried as if it were today's", async () => {
  // The brand's names, aliases or the way it is told apart changed since the map was made.
  await refused({ maps: { [first]: row(first, { entity_context_digest: `sha256:${"8".repeat(64)}` }) } }, "mass_labeling_context_changed");
});

test("a new mention without all its vectors, or a count that does not close (of mentions or of what they bring), undoes the whole extension", async () => {
  for (const options of [{ chunks: { expected: 3300, held: 3299, roots: 3006 } }, { chunks: { expected: 3300, held: 3300, roots: 3005 } }, { copies: [5000, 5000, 1989] },
    { written: { items: 14_995, last: 14_996 } }, { results: [5000, 5000, 1979] }, { interests: [10_000, 10_000, 3959] }] as Options[]) {
    const made = fake(options);
    await assert.rejects(extendMassLabelingMapV1(made.args), (error: { code?: string }) =>
      ["mass_labeling_vectors_incomplete", "mass_labeling_extension_incomplete"].includes(error.code ?? ""));
    assert.equal(made.calls.at(-1)!.sql, "ROLLBACK");
  }
});

test("an extended map counts as the map of today's corpus although its topics came from an earlier analysis", () => {
  const source = readFileSync(new URL("./signal-mass-labeling.ts", import.meta.url), "utf8");
  assert.ok(source.includes(`MASS_LABELING_MAP_ANALYSIS_STANDS_SQL_V1 = "engine.status='ready' AND (engine.preparation_run_id=map.preparation_run_id OR map.extends_map_id IS NOT NULL)"`));
  // Said once, and read by every place that asks whether a map can still be used.
  // `mapCurrent`, and the read that tells a map that is only behind the corpus from one that is out of date.
  assert.equal(source.split("${MASS_LABELING_MAP_ANALYSIS_STANDS_SQL_V1}").length, 3);
});
