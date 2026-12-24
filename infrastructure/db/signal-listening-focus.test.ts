import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import type { SignalListeningConfigurationV1 } from "@noisia/query-engine";
import { validateSignalListeningPlanV1 } from "./signal-listening";
import { focusQuestions, listeningFocusSource } from "./signal-listening-focus";

test("old authorizations never acquire a new stage on retry", () => {
  const plan = { planner: "listening_v1", map_id: randomUUID(), configuration_id: randomUUID(), lexicon_revision: 1, input_usd_per_mtok: 0.042 };
  assert.deepEqual(validateSignalListeningPlanV1(plan), plan);
  assert.throws(() => validateSignalListeningPlanV1({ ...plan, category_focus: "other" }), /listening_plan_invalid/);
  const current = { ...plan, category_focus: "all_roots_v1" };
  assert.deepEqual(validateSignalListeningPlanV1(current), current);
});

test("focus reads late terms and replies, skips cached pages and reopens a changed thread", async () => {
  const configuration = { model: "jev-1.13.0", category: "Synthetic", lexicon_terms: ["synthetic"] } as SignalListeningConfigurationV1;
  const ctx = { configuration, workspace: randomUUID(), map: randomUUID(), revision: 4 };
  const [post, reply] = focusQuestions(configuration);
  const ids = new Map([[post.question_digest, 8], [reply.question_digest, 9]]);
  const rows = [
    { root_id: randomUUID(), ordinal: 1, text: "x ".repeat(1200) + "synthetic", parent: null, cached: "" },
    { root_id: randomUUID(), ordinal: 2, text: "When?", parent: "New synthetic product", cached: "" },
  ];
  const source = listeningFocusSource({ query: async (_: string, params: unknown[]) => {
    const cursor = Number(params[2]);
    assert.deepEqual(params, [ctx.workspace, ctx.map, cursor, 1, 4, 8, 9]);
    return { rows: rows.slice(cursor, cursor + 1) };
  } } as never, ctx, ids);
  for (const [i, question] of [post, reply].entries()) {
    const [item] = await source.next(1);
    assert.ok(item);
    assert.equal(item.questions[0]?.question_digest, question.question_digest);
    assert.match(String(item.request.state), /synthetic/);
    rows[i]!.cached = item.input_digest.slice(7);
  }
  source.rewind();
  assert.deepEqual(await source.next(1), []);
  rows[1]!.parent = "Another synthetic product";
  source.rewind();
  assert.deepEqual((await source.next(1)).map(item => item.root_id), [rows[1]!.root_id]);
});
