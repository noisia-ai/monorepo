import assert from "node:assert/strict";
import test from "node:test";
import { isSignalWorkspaceEngineRetryableErrorV1 } from "@noisia/db";
import { signalWorkspaceEngineFailureCodeV1 as code, signalWorkspaceEngineFailureCauseV1 as cause } from "./signal-workspace-engine";
import { massConsolidationFailureV1 as consolidation } from "./signal-mass-labeling-consolidation";
import { WorkspaceInterpretationTransportErrorV1 } from "../providers/workspace-interpretation";

// From the error a stage throws to what the run is stopped under, what the log keeps and whether Resume is offered.

test("a map's answer the contract refuses reaches the run under its own code, and that code can be resumed", () => {
  // The contract's own error has no engine prefix. The stage gives it one, and the job keeps it.
  const refused = consolidation(new Error("mass_consolidation_contract_invalid"));
  assert.deepEqual(refused, { refusal: true, cause: "mass_consolidation_contract_invalid", code: "workspace_engine_mass_consolidation_contract_invalid" });
  assert.equal(code(new Error(refused.code)), "workspace_engine_mass_consolidation_contract_invalid");
  assert.equal(isSignalWorkspaceEngineRetryableErrorV1(code(new Error(refused.code))), true);
  // Left as it was thrown, the same error would have been "the worker failed", which says nothing.
  assert.equal(code(new Error("mass_consolidation_contract_invalid")), "workspace_engine_worker_failed");
  // The follow-up's own refusals are told apart too.
  for (const [thrown, stopped] of [
    ["mass_consolidation_placement_repair_invalid", "workspace_engine_mass_consolidation_placement_repair_invalid"],
    ["mass_consolidation_response_capacity_exceeded", "workspace_engine_mass_consolidation_response_capacity_exceeded"],
    ["workspace_engine_mass_consolidation_repair_invalid", "workspace_engine_mass_consolidation_repair_invalid"],
    ["workspace_engine_mass_consolidation_repair_unavailable", "workspace_engine_mass_consolidation_repair_unavailable"],
  ] as const) {
    assert.deepEqual(consolidation(new Error(thrown)), { refusal: true, cause: thrown, code: stopped });
    assert.equal(code(new Error(stopped)), stopped);
  }
});

test("a failed send, storage that did not answer and a budget with no room are not written down as a refused answer", () => {
  for (const error of [
    new WorkspaceInterpretationTransportErrorV1("workspace_engine_mass_consolidation_transport_failed", "outcome_unknown"),
    new WorkspaceInterpretationTransportErrorV1("workspace_engine_mass_consolidation_send_not_authorized", "outcome_unknown"),
    new Error("workspace_engine_storage_unavailable"), new Error("workspace_engine_storage_transport_failed"),
    new Error("workspace_engine_interpretation_daily_cap_exceeded"), new Error("workspace_engine_lease_conflict"),
    new Error("stopped_before_repair"), new TypeError("Cannot read properties of undefined"), "a string",
  ]) assert.equal(consolidation(error).refusal, false);
  // They keep the code they came with.
  assert.equal(code(new Error("workspace_engine_storage_unavailable")), "workspace_engine_storage_unavailable");
  assert.equal(isSignalWorkspaceEngineRetryableErrorV1("workspace_engine_storage_unavailable"), true);
});

test("what the log keeps of a failed worker is a name, a plain code and call sites, and never the message", () => {
  const plain = cause(new Error("mass_consolidation_contract_invalid"));
  assert.equal(plain.name, "Error"); assert.equal(plain.code, "mass_consolidation_contract_invalid");
  assert.ok(plain.frames!.length > 0 && plain.frames!.length <= 6);
  assert.ok(plain.frames!.every(frame => /^at .+:\d+:\d+\)?$/u.test(frame)));
  // A message can hold anything, also lines made to look like a stack.
  const told = "Synthetic words of a mention\n    at the corner shop, yesterday\n    at secretFunction (/synthetic/place.ts:1:2)";
  const kept = cause(new Error(told)), written = JSON.stringify(kept);
  assert.equal(kept.code, "unrecognized");
  for (const word of ["Synthetic", "mention", "corner", "secretFunction", "synthetic/place"]) assert.equal(written.includes(word), false, word);
  assert.ok(kept.frames!.length > 0);
  // An error with a name that is not a name, one without a stack, and something that is not an error.
  const odd = new Error("x y"); odd.name = "Synthetic words"; odd.stack = undefined;
  assert.deepEqual(cause(odd), { name: "Error", code: "unrecognized", frames: [] });
  assert.deepEqual(cause("words"), { name: "string" });
  assert.deepEqual(cause(undefined), { name: "undefined" });
});
