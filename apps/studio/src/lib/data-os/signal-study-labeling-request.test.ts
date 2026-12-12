import assert from "node:assert/strict";
import test from "node:test";
import { studyLabelingProviderAvailableV2, studyLabelingRequestSchemaV2 } from "./signal-study-labeling-request";

test("Studio supports a separate worker and monolithic provider configuration while honoring explicit disable", () => {
  assert.equal(studyLabelingProviderAvailableV2({ NOISIA_JEV_PROVIDER_ENABLED: "true" }), true);
  assert.equal(studyLabelingProviderAvailableV2({ TYPESAFE_API_KEY: "synthetic-existing-local-credential" }), true);
  assert.equal(studyLabelingProviderAvailableV2({}), false);
  assert.equal(studyLabelingProviderAvailableV2({ TYPESAFE_API_KEY: "   " }), false);
  for (const NOISIA_JEV_PROVIDER_ENABLED of ["false", "TRUE", "1", ""]) {
    assert.equal(studyLabelingProviderAvailableV2({ NOISIA_JEV_PROVIDER_ENABLED, TYPESAFE_API_KEY: "synthetic-existing-local-credential" }), false);
  }
});

test("classification requests preserve one request identity and reject client-supplied authority", () => {
  const id = "00000000-0000-4000-8000-000000000001";
  const input = { action: "start", map_id: id, idempotency_key: id, cap_micro_usd: 1000 };
  assert.equal(studyLabelingRequestSchemaV2.safeParse(input).success, true);
  for (const key of ["workspace_id", "actor_user_id", "provider_available", "identity", "configuration", "questions", "skip_smoke"]) {
    assert.equal(studyLabelingRequestSchemaV2.safeParse({ ...input, [key]: "injected" }).success, false);
  }
  for (const cap_micro_usd of [0, -1, NaN, Infinity, 0.1]) {
    assert.equal(studyLabelingRequestSchemaV2.safeParse({ ...input, cap_micro_usd }).success, false);
  }
  // Nobody types a ceiling: the screen sends the start without one and the server sets it.
  assert.equal(studyLabelingRequestSchemaV2.safeParse({ action: "start", map_id: id, idempotency_key: id }).success, true);
});

test("adding a load to the map names no map and no ceiling: only the key of the click", () => {
  const id = "00000000-0000-4000-8000-000000000001";
  assert.equal(studyLabelingRequestSchemaV2.safeParse({ action: "add_load", idempotency_key: id }).success, true);
  for (const refused of [{ action: "add_load" }, { action: "add_load", idempotency_key: id, map_id: id }, { action: "add_load", idempotency_key: id, cap_micro_usd: 5_000_000 },
    { action: "add_load", idempotency_key: id, workspace_id: "injected" }]) {
    assert.equal(studyLabelingRequestSchemaV2.safeParse(refused).success, false, JSON.stringify(refused));
  }
});

test("the screen knows whether a load is being prepared, can be added, is being classified, or brought nothing new", async () => {
  const { studyLabelingLoadStateV2 } = await import("../../components/brands/StudyLabelingControls");
  const map = { id: "map-1", root_count: 10, topic_count: 3, extends_map_id: null }, run = { id: "run-1" } as never;
  const fresh = { input_revision: "11", prepared: true, copied: 8, new: 5, changed: 1, retired: 0, pending: 6, pending_characters: 900, estimated_micro_usd: 120_000 };
  assert.equal(studyLabelingLoadStateV2({ map, selected_map_id: "map-1", new_data: null, run }), "none");
  assert.equal(studyLabelingLoadStateV2({ map, selected_map_id: "map-1", new_data: { ...fresh, prepared: false, copied: null, new: null, changed: null, retired: null,
    pending: null, pending_characters: null, estimated_micro_usd: null }, run }), "preparing");
  assert.equal(studyLabelingLoadStateV2({ map, selected_map_id: "map-1", new_data: fresh, run }), "offer");
  // After the click the newest map is the extended one, and the brand is still served from the one it extends.
  const extended = { id: "map-2", root_count: 15, topic_count: 3, extends_map_id: "map-1" };
  assert.equal(studyLabelingLoadStateV2({ map: extended, selected_map_id: "map-1", new_data: null, run }), "adding");
  assert.equal(studyLabelingLoadStateV2({ map: extended, selected_map_id: "map-1", new_data: null, run: null }), "nothing_new");
  assert.equal(studyLabelingLoadStateV2({ map: { ...extended, extension: { classification: { pending: 0 } } }, selected_map_id: "map-1", new_data: null, run: null }), "nothing_new");
  // The request that added the load was cut before it asked for the classification: there is still something to send.
  assert.equal(studyLabelingLoadStateV2({ map: { ...extended, extension: { classification: { pending: 5 } } }, selected_map_id: "map-1", new_data: null, run: null }), "unclassified");
  assert.equal(studyLabelingLoadStateV2({ map: { ...extended, extension: { classification: { pending: 5 } } }, selected_map_id: "map-1", new_data: null, run }), "adding");
  // Once its classification ends the extended map is the brand's own, and there is nothing left to say.
  assert.equal(studyLabelingLoadStateV2({ map: extended, selected_map_id: "map-2", new_data: null, run }), "none");
  // Somebody asked to add the load and a worker is at it: the button is not offered again, whatever else is true.
  const asked = { error_code: null, requested_at: "2026-12-11T00:00:00Z", started_at: null };
  assert.equal(studyLabelingLoadStateV2({ map, selected_map_id: "map-1", new_data: fresh, run, load_request: { ...asked, status: "queued" } }), "queued");
  assert.equal(studyLabelingLoadStateV2({ map, selected_map_id: "map-1", new_data: fresh, run, load_request: { ...asked, status: "running", started_at: "2026-12-11T00:00:05Z" } }), "queued");
  // It failed: the load is where it was and can be asked for again.
  assert.equal(studyLabelingLoadStateV2({ map, selected_map_id: "map-1", new_data: fresh, run, load_request: { ...asked, status: "failed", error_code: "listening_run_active" } }), "offer");
  assert.equal(studyLabelingLoadStateV2({ map: { ...extended, extension: { classification: { pending: 5 } } }, selected_map_id: "map-1", new_data: null, run: null,
    load_request: { ...asked, status: "failed", error_code: "mass_labeling_extension_failed" } }), "unclassified");
  // A status from before these fields existed reads as nothing to add.
  assert.equal(studyLabelingLoadStateV2({ map: { id: "map-1", root_count: 10, topic_count: 3 }, run }), "none");
});


test("team operations reject client audiences before reading the body or calling the store", async () => {
  const { readFile } = await import("node:fs/promises");
  const routes = {"labeling": ["GET", "POST"], "labeling/settings": ["PUT"], "labeling/settings/suggestions": ["GET", "POST"]};
  for (const [path, verbs] of Object.entries(routes)) {
    const source = await readFile(new URL(`../../app/api/data-os/signal/[workspaceId]/${path}/route.ts`, import.meta.url), "utf8");
    for (const verb of verbs) {
      const handler = source.split(`export async function ${verb}(`)[1]!.split("export async function")[0]!;
      const guard = handler.search(/if \(!(?:readsWholeListeningSetup\(loaded.session.appUser\)|resolved.whole)\) return topicResponse\(.*403/u);
      assert.ok(guard >= 0 && guard < handler.indexOf("try {"), `${verb} ${path}`);
    }
  }
});
