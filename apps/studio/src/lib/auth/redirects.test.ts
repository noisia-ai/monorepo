import assert from "node:assert/strict";
import test from "node:test";

import { postLoginPath } from "./redirects";
import { defaultAuthenticatedPath } from "./roles";

test("a signed-in person lands in the single app", () => {
  assert.equal(defaultAuthenticatedPath("noisia_admin"), "/clients");
  assert.equal(defaultAuthenticatedPath("analyst"), "/clients");
  assert.equal(defaultAuthenticatedPath("client_admin"), "/brands");
  assert.equal(defaultAuthenticatedPath("client_viewer"), "/brands");
  assert.equal(defaultAuthenticatedPath("unknown"), "/brands");
});

test("after signing in with nowhere to return to, each role goes to its home", () => {
  assert.equal(postLoginPath("analyst", null), "/clients");
  assert.equal(postLoginPath("client_viewer", undefined), "/brands");
  assert.equal(postLoginPath("analyst", "/"), "/clients");
  assert.equal(postLoginPath("client_admin", "/"), "/brands");
});

test("after signing in, a safe address the person asked for is kept", () => {
  assert.equal(postLoginPath("client_admin", "/brands/air-fryer/knowledge?start=2026-01-01"), "/brands/air-fryer/knowledge?start=2026-01-01");
  assert.equal(postLoginPath("analyst", "/studio/corpora"), "/studio/corpora");
  assert.equal(postLoginPath("analyst", "/signal/air-fryer"), "/signal/air-fryer");
});

test("an unsafe or forbidden return address never wins", () => {
  assert.equal(postLoginPath("analyst", "https://evil.example"), "/clients");
  assert.equal(postLoginPath("analyst", "//evil.example"), "/clients");
  assert.equal(postLoginPath("analyst", "/api/private"), "/clients");
  assert.equal(postLoginPath("client_viewer", "/studio/brands"), "/unauthorized?next=%2Fstudio%2Fbrands");
});
