import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
import { massLabelingConfigurationV2 } from "@noisia/query-engine";
import { previewMassLabelingExtensionV1 } from "./signal-mass-labeling-extension";
import { requestMassLabelingExtensionV2 } from "./signal-mass-labeling-extension-request";
import { massLabelingItemPageSqlV1 } from "./signal-mass-labeling";
import { publishMassLabelingProductResultV2 } from "./signal-mass-labeling-product";
import { countMassLabelingPendingV1, estimateMassLabelingProductV2, loadMassLabelingPendingInputV1, loadMassLabelingProductEstimateWithClientV2 } from "./signal-mass-labeling-product-estimate";
import { readFacetContextFullReachV1, SIGNAL_FACET_CONTEXT_FULL_COUNT_SQL_V1 } from "./signal-mention-facets";
import { SIGNAL_UNESTIMATED_CEILING_MICRO_USD_V1, signalAutomaticCeilingMicroUsdV1 } from "./signal-spend-ceiling";

const workspace = "00000000-0000-4000-8000-000000000002", actor = "00000000-0000-4000-8000-0000000000c1";
const first = "00000000-0000-4000-8000-000000000003", second = "00000000-0000-4000-8000-000000000033", run = "00000000-0000-4000-8000-0000000000f1";
const configuration = massLabelingConfigurationV2({ category: "bicycles", candidate_language: "original", interests: [] });
type Call = { sql: string; params: unknown[] };
const client = (answer: (sql: string, params: unknown[]) => unknown[] | undefined) => {
  const calls: Call[] = [];
  const query = async (sql: string, params: unknown[] = []) => { calls.push({ sql, params }); return { rows: answer(sql, params) ?? [], rowCount: 1 }; };
  return { calls, query, database: { query, connect: async () => ({ query, release: () => undefined }) } as never };
};

test("a pass asks only the mentions that have no result: on an extended map, the ones the load brought", () => {
  // Without a call of this pass, and without a result (which a copied mention brought from the map before).
  assert.match(massLabelingItemPageSqlV1, /NOT EXISTS\(SELECT 1 FROM signal_mass_labeling_call_roots call WHERE call\.run_id=\$1::uuid AND call\.root_id=item\.root_id\)\s+AND NOT EXISTS\(SELECT 1 FROM signal_mass_labeling_results result WHERE result\.map_id=item\.map_id AND result\.root_id=item\.root_id\)\s+ORDER BY item\.root_id LIMIT 200/u);
});

test("the estimate of an extended map is of what is left to classify, and of a first map, of all of it", async () => {
  const COUNT = "SELECT count(*)::int roots FROM signal_mass_labeling_items item", KEPT = "FROM signal_mass_labeling_product_estimates WHERE workspace_id=$1 AND map_id=$2",
    MEASURE = "sum(length(item.text)+length(item.candidates::text))";
  // The size of what a load brought is kept when its mentions are written. While they are the ones without a result,
  // that is their size: nothing is measured again.
  const extended = client(sql => sql.includes("(map.extends_map_id IS NOT NULL) extended") ? [{ extended: true, roots: 3000, characters: "4500000" }]
    : sql.startsWith(COUNT) ? [{ roots: 3000 }] : sql.includes(KEPT) ? [{ roots: 3000, characters: "4500000" }] : undefined);
  assert.deepEqual(await loadMassLabelingPendingInputV1(extended as never, { workspace_id: workspace, map_id: second }), { roots: 3000, characters: 4_500_000 });
  assert.equal(await loadMassLabelingProductEstimateWithClientV2(extended as never, { workspace_id: workspace, map_id: second, configuration }),
    estimateMassLabelingProductV2({ roots: 3000, characters: 4_500_000 }, configuration));
  assert.equal(extended.calls.some(call => call.sql.includes(MEASURE)), false, "the candidates of every pending mention are not read for an estimate");
  assert.match(extended.calls.find(call => call.sql.startsWith(COUNT))!.sql, /NOT EXISTS\(SELECT 1 FROM signal_mass_labeling_results result WHERE result\.map_id=item\.map_id AND result\.root_id=item\.root_id\)/u);
  assert.equal(await countMassLabelingPendingV1(extended as never, { workspace_id: workspace, map_id: second }), 3000);
  // Part of the load is classified already (a pass that paused): what is left is fewer than what was kept, and is measured.
  const partial = client(sql => sql.startsWith(COUNT) ? [{ roots: 1200 }] : sql.includes(KEPT) ? [{ roots: 3000, characters: "4500000" }]
    : sql.includes(MEASURE) ? [{ characters: "1800000" }] : undefined);
  assert.deepEqual(await loadMassLabelingPendingInputV1(partial as never, { workspace_id: workspace, map_id: second }), { roots: 1200, characters: 1_800_000 });
  // Nothing pending: nothing to measure.
  const done = client(sql => sql.startsWith(COUNT) ? [{ roots: 0 }] : sql.includes(KEPT) ? [{ roots: 3000, characters: "4500000" }] : undefined);
  assert.deepEqual(await loadMassLabelingPendingInputV1(done as never, { workspace_id: workspace, map_id: second }), { roots: 0, characters: 0 });
  assert.equal(done.calls.some(call => call.sql.includes(MEASURE)), false);
  const whole = client(sql => sql.includes("(map.extends_map_id IS NOT NULL) extended") ? [{ extended: false, roots: 12_000, characters: "18000000" }] : undefined);
  assert.equal(await loadMassLabelingProductEstimateWithClientV2(whole as never, { workspace_id: workspace, map_id: first, configuration }),
    estimateMassLabelingProductV2({ roots: 12_000, characters: 18_000_000 }, configuration));
  assert.equal(whole.calls.length, 1, "a first map whose size is kept is quoted with one statement");
  assert.equal(whole.calls.some(call => call.sql.includes("length(item.candidates::text)")), false, "and without reading its mentions again");
  // A first map nobody measured yet: its size is worked out once, kept, and read back.
  let measured = false;
  const fresh = client(sql => sql.includes("(map.extends_map_id IS NOT NULL) extended") ? [measured ? { extended: false, roots: 5, characters: "700" } : { extended: false, roots: null, characters: null }]
    : sql.startsWith("INSERT INTO signal_mass_labeling_product_estimates") ? (measured = true, []) : undefined);
  assert.equal(await loadMassLabelingProductEstimateWithClientV2(fresh as never, { workspace_id: workspace, map_id: first, configuration }), estimateMassLabelingProductV2({ roots: 5, characters: 700 }, configuration));
  assert.equal(fresh.calls.length, 3);
  // A map that does not exist is not quoted.
  await assert.rejects(loadMassLabelingProductEstimateWithClientV2(client(() => undefined) as never, { workspace_id: workspace, map_id: first, configuration }), (error: { code?: string }) => error.code === "mass_labeling_map_unavailable");
  // Both requests of a pass count what is pending, and refuse when nothing is.
  for (const [file, read] of [["./signal-mass-labeling.ts", "loadMassLabelingPendingInputV1(client,"], ["./signal-mass-labeling-product.ts", "countMassLabelingPendingV1(client,"]] as const) {
    const source = readFileSync(new URL(file, import.meta.url), "utf8");
    assert.ok(source.includes(read) && source.includes('fail("mass_labeling_nothing_pending")'), file);
  }
});

test("the first thousand of a pass on an extended map are measured over what the pass asked, not over what came classified", () => {
  const source = readFileSync(new URL("./signal-mass-labeling.ts", import.meta.url), "utf8");
  // Ten new mentions that all fail, beside 990 carried ones that are fine, are a pass that failed: 10 of 10, not 10 of 1000.
  assert.ok(source.includes("const rows = map.extends_map_id ? window.filter(row => row.status === null || row.run_id === args.run_id) : window;"));
  assert.ok(source.includes("const expected = map.extends_map_id ? rows.length : Math.min(1000, map.root_count);"));
  assert.ok(source.includes("technical_failure:errors/over>0.02 || intermediate/over>0.4 || nearHalf>=0.95"));
  assert.match(source, /SELECT item\.root_id,item\.candidates,result\.status,result\.run_id,result\.probabilities FROM signal_mass_labeling_items item/u);
});

test("asking for a pass of the mass labeling does not read every mention of the workspace: the ones its context reaches are counted", async () => {
  // With its own population (the mentions of a map): one count on the index of the preparation, and no list.
  const counted = client(sql => sql === SIGNAL_FACET_CONTEXT_FULL_COUNT_SQL_V1 ? [{ roots: 91_399 }] : undefined);
  assert.deepEqual(await readFacetContextFullReachV1(counted as never, workspace, true), { affected: [], count: 91_399 });
  assert.deepEqual(counted.calls.map(call => call.params), [[workspace]]);
  assert.equal(counted.calls.some(call => call.sql.includes("signal_workspace_mention_facets_read_v1")), false, "the reader that opens every text is not called");
  assert.match(SIGNAL_FACET_CONTEXT_FULL_COUNT_SQL_V1, /item\.disposition='eligible' AND item\.run_id=\(\s+SELECT run\.id FROM signal_corpus_preparation_input_state state JOIN signal_corpus_preparation_runs run\s+ON run\.workspace_id=state\.workspace_id AND run\.input_revision=state\.input_revision AND run\.status='completed'/u);
  // Any other pass still gets the list, as before.
  const listed = client(sql => sql.includes("signal_workspace_mention_facets_read_v1") ? [{ root_id: "r1" }, { root_id: "r2" }] : undefined);
  assert.deepEqual(await readFacetContextFullReachV1(listed as never, workspace, false), { affected: ["r1", "r2"], count: 2 });
  // The version of the context is recorded with how many it reaches, listed or counted.
  const facets = readFileSync(new URL("./signal-mention-facets.ts", import.meta.url), "utf8");
  assert.ok(facets.includes("const reach = await readFacetContextFullReachV1(client, workspaceId, options.count_only === true);"));
  assert.ok(facets.includes("counted ?? change.affected.length,"));
  // Only the two requests of the mass labeling say they bring their own population.
  const runs = readFileSync(new URL("./signal-labeling-runs.ts", import.meta.url), "utf8");
  assert.ok(runs.includes("{ count_only: args.adapter?.own_population === true }"));
  for (const file of ["./signal-mass-labeling.ts", "./signal-mass-labeling-product.ts"]) assert.ok(readFileSync(new URL(file, import.meta.url), "utf8").includes("own_population: true"), file);
});

const published = async (row: Record<string, unknown> | null, stale = false) => {
  const made = client(sql => sql.includes("LEFT JOIN signal_mass_labeling_selections selection") ? (row ? [row] : [])
    : sql.includes("grant_access.access_level brand_access_level") ? [{ workspace_status: "active", brand_status: "active", organization_status: "active", brand_same_organization: true,
      actor_status: "active", user_type: "noisia_internal", primary_role: "noisia_admin", same_organization: true, brand_access_level: "admin" }]
    : sql.includes("FROM signal_workspace_features") ? [{ enabled: true }]
    : sql.startsWith("SELECT map.* FROM signal_mass_labeling_maps map") ? stale ? [] : [{ id: second, catalog: [{ topic_key: "taste" }, { topic_key: "price" }], root_count: 10, entity_context_digest: "same" }]
    : sql.includes("FROM signal_entity_context_versions") ? [{ context: { version: "entity-context-v1", brand: null, entities: [] }, digest: "same", version_no: 1 }]
    : sql.includes("FROM signal_mass_labeling_runs mass JOIN signal_labeling_runs run ON run.id=mass.run_id") ? [{}]
    : sql.includes("FROM signal_mass_labeling_selections WHERE workspace_id=$1 FOR UPDATE") ? [{ revision: row?.selected_revision ?? 0 }] : undefined);
  const result = await publishMassLabelingProductResultV2({ database: made.database, run_id: run }).catch((error: { code?: string }) => ({ error: error.code }));
  return { result, write: made.calls.find(call => call.sql.startsWith("INSERT INTO signal_mass_labeling_selections")) };
};
const finished = { workspace_id: workspace, actor_user_id: actor, map_id: second, takes_over: true, topic_keys: ["price", "taste"],
  selected_map_id: first, selected_revision: 4, selected_topic_keys: ["taste"] };

test("a classified map that extends the brand's map takes its place, with the topics the brand had chosen", async () => {
  const source = readFileSync(new URL("./signal-mass-labeling-product.ts", import.meta.url), "utf8");
  // It takes over when the map the brand is served from is an earlier map of its family: the one it extends, or one before.
  assert.match(source, /\(map\.extends_map_id IS NOT NULL AND chosen\.id IS NOT NULL AND COALESCE\(chosen\.family_map_id,chosen\.id\)=COALESCE\(map\.family_map_id,map\.id\)\s+AND chosen\.input_revision<map\.input_revision\) takes_over/u);
  assert.ok(source.includes("if (publication.takes_over) {"));
  assert.ok(source.includes("topic_keys: publication.selected_topic_keys ?? [], expected_revision: publication.selected_revision ?? 0"));
  // Nothing is published for a pass that is not complete, or for a map that neither is the first nor extends the brand's.
  assert.deepEqual((await published(null)).result, { published: false });
  const stranger = await published({ ...finished, takes_over: false });
  assert.deepEqual([stranger.result, stranger.write], [{ published: false }, undefined]);
  // An extension that another load left behind is not published, and is not an error to try again.
  const behind = await published(finished, true);
  assert.deepEqual([behind.result, behind.write], [{ published: false, behind: true }, undefined]);
  // And the worker that closes finished passes looks for it.
  const drain = readFileSync(new URL("./signal-mass-labeling-product-finalization.ts", import.meta.url), "utf8");
  assert.match(drain, /OR mass\.smoke_root_limit IS NULL AND EXISTS\(SELECT 1 FROM signal_mass_labeling_maps map\s+JOIN signal_mass_labeling_selections selection ON selection\.workspace_id=map\.workspace_id\s+JOIN signal_mass_labeling_maps chosen ON chosen\.workspace_id=selection\.workspace_id AND chosen\.id=selection\.map_id\s+WHERE map\.workspace_id=run\.workspace_id AND map\.id=mass\.map_id AND map\.extends_map_id IS NOT NULL\s+AND COALESCE\(chosen\.family_map_id,chosen\.id\)=COALESCE\(map\.family_map_id,map\.id\) AND chosen\.input_revision<map\.input_revision\)/u);
  // A newer revision supersedes the extension only outside a proven interval of additions.
  assert.match(drain, /AND NOT EXISTS\(SELECT 1 FROM signal_mass_labeling_maps behind\s+JOIN signal_corpus_preparation_input_state state ON state\.workspace_id=behind\.workspace_id\s+WHERE behind\.workspace_id=run\.workspace_id AND behind\.id=mass\.map_id AND behind\.extends_map_id IS NOT NULL\s+AND state\.input_revision>behind\.input_revision AND NOT \$\{liveExtension\("state","behind"\)\}\)/u);
});

const extension = (pending: number) => ({ map_id: second, extends_map_id: first, family_map_id: first, root_count: 15_000, replayed: false,
  extension: { contract_version: "mass-labeling-map-extension-v1" as const, from_input_revision: "10", input_revision: "11", copied: 12_000, new: 3000, changed: 0, retired: 0,
    classification: { carried: 15_000 - pending, interests_carried: 0, pending }, family_map_digest: "sha256:x" } });
function chain(options: { pending?: number; run?: boolean; estimated?: number | null; cap?: number } = {}) {
  const steps: Array<[string, unknown]> = [];
  const parts = { extend: (async (args: unknown) => { steps.push(["extend", args]); return extension(options.pending ?? 3000); }) as never,
    status: (async () => { steps.push(["status", null]); return { map: { id: second }, run: options.run ? { id: run } : null, estimated_micro_usd: options.estimated === undefined ? 2_000_000 : options.estimated }; }) as never,
    enable: (async (args: unknown) => { steps.push(["enable", args]); return {}; }) as never, request: (async (args: unknown) => { steps.push(["request", args]); return {}; }) as never };
  return { steps, args: { database: {} as never, workspace_id: workspace, actor_user_id: actor, idempotency_key: "one-click-0001", provider_available: true,
    ...(options.cap === undefined ? {} : { cap_micro_usd: options.cap }), parts } };
}

test("adding a load to the map is one step: the map is extended and its new mentions are sent to be classified", async () => {
  const made = chain(), result = await requestMassLabelingExtensionV2(made.args);
  assert.deepEqual(made.steps.map(step => step[0]), ["extend", "status", "enable", "request"]);
  const cap = signalAutomaticCeilingMicroUsdV1(2_000_000);
  assert.deepEqual([result.classification, result.map_id, result.extends_map_id, result.estimated_micro_usd, result.cap_micro_usd], ["requested", second, first, 2_000_000, cap]);
  assert.deepEqual(result.extension.classification, { carried: 12_000, interests_carried: 0, pending: 3000 });
  // The pass is asked on the extension, under the ceiling the server set from the estimate of what is new.
  assert.deepEqual(made.steps[3]![1], { database: made.args.database, workspace_id: workspace, actor_user_id: actor, map_id: second, idempotency_key: "one-click-0001",
    cap_micro_usd: cap, provider_available: true });
  assert.deepEqual((made.steps[2]![1] as { cap_micro_usd: number }).cap_micro_usd, cap);
});

test("without an estimate the ceiling is the fixed one with room; a ceiling of the caller is kept", async () => {
  assert.equal((await requestMassLabelingExtensionV2(chain({ estimated: null }).args)).cap_micro_usd, SIGNAL_UNESTIMATED_CEILING_MICRO_USD_V1);
  assert.equal((await requestMassLabelingExtensionV2(chain({ cap: 7_000_000 }).args)).cap_micro_usd, 7_000_000);
});

test("a second click finds the extension made and its classification asked for; an extension with nothing new asks for none", async () => {
  const again = chain({ run: true }), repeated = await requestMassLabelingExtensionV2(again.args);
  assert.deepEqual([repeated.classification, again.steps.map(step => step[0])], ["already_requested", ["extend", "status"]]);
  const empty = chain({ pending: 0 }), nothing = await requestMassLabelingExtensionV2(empty.args);
  assert.deepEqual([nothing.classification, nothing.estimated_micro_usd, empty.steps.map(step => step[0])], ["nothing_to_classify", null, ["extend"]]);
});

test("before anybody asks, the screen can say what a load would add to the map", async () => {
  const at = (state: string, preparation: string | null) => client(sql => sql.includes("FROM signal_corpus_preparation_input_state state JOIN signal_mass_labeling_maps map")
    ? [{ input_revision: state, map_revision: "10", preparation_id: preparation }]
    : sql.startsWith("WITH now AS (") ? [{ copied: 11_990, changed: 6, retired: 4, fresh: 3000 }]
    : sql.startsWith("WITH kept AS (") ? [{ results: 11_980, interests: 0 }]
    : sql.includes("avg(length(text)+length(candidates::text))") ? [{ average: 1500 }] : undefined);
  assert.equal(await previewMassLabelingExtensionV1(at("10", null) as never, { workspace_id: workspace, map_id: first }), null, "the map is the one of today's corpus");
  assert.deepEqual(await previewMassLabelingExtensionV1(at("11", null) as never, { workspace_id: workspace, map_id: first }),
    { input_revision: "11", prepared: false, copied: null, new: null, changed: null, retired: null, pending: null, pending_characters: null });
  const ready = at("11", "00000000-0000-4000-8000-0000000000d1");
  // Pending: the new ones, the changed ones, and ten kept ones whose classification had ended in an error.
  assert.deepEqual(await previewMassLabelingExtensionV1(ready as never, { workspace_id: workspace, map_id: first }),
    { input_revision: "11", prepared: true, copied: 11_990, new: 3000, changed: 6, retired: 4, pending: 3016, pending_characters: 3016 * 1500 });
  assert.equal(ready.calls.some(call => /^(INSERT|UPDATE|DELETE|CREATE)/u.test(call.sql)), false, "nothing is written");
});
