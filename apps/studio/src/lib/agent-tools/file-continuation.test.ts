import assert from "node:assert/strict";
import test from "node:test";
import { digest } from "./contract";
import { studyContinuation, questionContinuation } from "./file-continuation";

test("a continuation belongs to one paused session and is stable across double submissions", () => {
  const thread = digest(["team", "scope", "file"]);
  const pausedAt = digest("old");
  const token = digest([thread, pausedAt]);
  const request = { key: "fresh", resume: true, continuation: token };
  assert.equal(
    studyContinuation(thread, pausedAt, request),
    studyContinuation(thread, pausedAt, { ...request, key: "different" }),
  );
  for (const other of [digest(["team", "scope", "another"]), digest(["team", "another", "file"])]) {
    assert.throws(() => studyContinuation(other, pausedAt, request));
  }
  assert.throws(() => studyContinuation(thread, digest("newer"), request));
  assert.throws(() => studyContinuation(thread, undefined, request));
  assert.throws(() => studyContinuation(thread, pausedAt, { ...request, resume: false }));
  assert.throws(() => studyContinuation(thread, pausedAt, { ...request, continuation: undefined }));
});

test("an analyst cannot raise another question's limit or change the wording at resume", () => {
  const pausedAt = digest("question");
  const attempts = { [pausedAt]: { hash: digest("original") } };
  assert.throws(() => questionContinuation("question", "other", pausedAt, attempts));
  assert.throws(() => questionContinuation("different", "original", pausedAt, attempts));
  assert.throws(() => questionContinuation("question", "original", undefined, attempts));
  assert.doesNotThrow(() => questionContinuation("question", "original", pausedAt, attempts));
});

test("a lost HTTP response reuses only the previously reserved continuation", () => {
  const thread = digest("study");
  const original = digest("original-turn");
  const request = { key: "retry", resume: true, continuation: digest([thread, original]) };
  const key = studyContinuation(thread, original, request);
  const turn = digest(key);
  const history = { [original]: { final: { estado: "pausa" } } };
  for (const final of [undefined, { estado: "siguiente" }]) {
    const saved = { ...history, [turn]: { continuation: true, final } };
    assert.equal(studyContinuation(thread, undefined, request, saved, final ? undefined : turn), key);
    if (!final) assert.throws(() => studyContinuation(thread, undefined, request, saved, digest("another-turn")));
    assert.throws(() => studyContinuation(thread, digest("later"), request, saved));
    assert.throws(() => studyContinuation(digest("another"), undefined, request, saved));
    assert.throws(() => studyContinuation(thread, undefined, { ...request, continuation: digest("forged") }, saved));
  }
  assert.throws(() => studyContinuation(thread, undefined, request, history));
  assert.throws(() => studyContinuation(thread, undefined, request, { ...history, [turn]: { continuation: false } }));
});
