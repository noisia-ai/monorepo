import assert from "node:assert/strict";
import test from "node:test";
import { SESSION_USER_WRITE_INTERVAL_MS, sessionUserNeedsWriteV1 } from "./session-user-write";

const now = Date.parse("2026-01-10T12:00:00Z");
const row = (change: Partial<{ fullName: string | null; status: string; lastLoginAt: Date | null }> = {}) => ({
  fullName: "Ana Torres", status: "active", lastLoginAt: new Date(now - 60_000), ...change });

test("a visit right after another one writes nothing: it does not wait behind a step that holds the person's row", () => {
  assert.equal(sessionUserNeedsWriteV1(row(), "Ana Torres", now), false);
  assert.equal(sessionUserNeedsWriteV1(row({ lastLoginAt: new Date(now - SESSION_USER_WRITE_INTERVAL_MS + 1) }), "Ana Torres", now), false);
  // A suspended person stays suspended whether the row is written or not.
  assert.equal(sessionUserNeedsWriteV1(row({ status: "suspended" }), "Ana Torres", now), false);
  assert.equal(sessionUserNeedsWriteV1(row({ fullName: null }), null, now), false);
});

test("the row is written when the write changes something", () => {
  assert.equal(sessionUserNeedsWriteV1(undefined, "Ana Torres", now), true, "a first sign-in creates the row");
  assert.equal(sessionUserNeedsWriteV1(null, "Ana Torres", now), true);
  assert.equal(sessionUserNeedsWriteV1(row(), "Ana Torres Ruiz", now), true, "the name changed");
  assert.equal(sessionUserNeedsWriteV1(row({ fullName: null }), "Ana Torres", now), true);
  assert.equal(sessionUserNeedsWriteV1(row({ status: "invited" }), "Ana Torres", now), true, "a sign-in moves any state but suspended to active");
  assert.equal(sessionUserNeedsWriteV1(row({ lastLoginAt: null }), "Ana Torres", now), true);
  assert.equal(sessionUserNeedsWriteV1(row({ lastLoginAt: new Date(now - SESSION_USER_WRITE_INTERVAL_MS) }), "Ana Torres", now), true, "the last sign-in is no longer recent");
  assert.equal(sessionUserNeedsWriteV1(row({ lastLoginAt: new Date(now + 60_000) }), "Ana Torres", now), true, "a time in the future is not trusted");
  assert.equal(sessionUserNeedsWriteV1(row({ lastLoginAt: new Date(Number.NaN) }), "Ana Torres", now), true);
});
