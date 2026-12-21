import assert from "node:assert/strict";
import test from "node:test";
import { parseSignalWorkspaceEngineFailureCauseV1 as parse, isSignalWorkspaceEngineRetryableErrorV1 } from "./signal-workspace-engine";

// What a run's summary keeps about why it stopped: a code from a short list and counts, in one exact shape.

const cause = { contract_version: "workspace-engine-failure-cause-v1", code: "mass_consolidation_contract_invalid",
  counts: { topics: 99, excluded_groups: 16, source_groups: 178, topic_keys_rewritten: 2, groups_in_more_than_one_place: 1 } };

test("a failure cause is kept only in its exact shape, with a known code and whole counts that are named", () => {
  assert.deepEqual(parse(cause), cause);
  assert.deepEqual(parse({ ...cause, counts: {} }), { ...cause, counts: {} });
  for (const other of [null, undefined, "mass_consolidation_contract_invalid", [], [cause],
    { ...cause, contract_version: "workspace-engine-failure-cause-v2" }, { ...cause, code: "workspace_engine_worker_failed" },
    { ...cause, code: "Synthetic words of an answer" }, { ...cause, note: "synthetic" }, { code: cause.code, counts: {} },
    { ...cause, counts: null }, { ...cause, counts: [] }, { ...cause, counts: { topics: "99" } }, { ...cause, counts: { topics: -1 } },
    { ...cause, counts: { topics: 1.5 } }, { ...cause, counts: { name_of_a_topic: 1 } }, { ...cause, counts: { topics: 1, words: "synthetic" } },
  ]) assert.equal(parse(other), null);
});

test("the run's own code is not changed by the cause, and stays one that can be resumed", () => {
  // The cause sits beside `workspace_engine_worker_failed`: the code the operator's recovery of a stored answer is
  // bound to in the database, and one Resume is offered for.
  assert.equal(isSignalWorkspaceEngineRetryableErrorV1("workspace_engine_worker_failed"), true);
});
