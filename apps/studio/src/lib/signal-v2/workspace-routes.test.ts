import assert from "node:assert/strict";
import test from "node:test";

import {
  appBrandWorkspaceRoutes,
  isSignalWorkspaceStudyPathname,
  signalWorkspaceModuleFromPathname,
  signalWorkspaceModuleHref,
  signalWorkspaceRoutes
} from "./workspace-routes";

test("the old Signal addresses are unchanged", () => {
  const routes = signalWorkspaceRoutes("air-fryer");
  const empty = new URLSearchParams();
  assert.equal(signalWorkspaceModuleHref(routes, "monitoring", empty), "/signal/air-fryer");
  assert.equal(signalWorkspaceModuleHref(routes, "mentions", empty), "/signal/air-fryer/mentions");
  assert.equal(signalWorkspaceModuleHref(routes, "topics", empty), "/signal/air-fryer/topics-narratives");
  assert.equal(signalWorkspaceModuleHref(routes, "study", empty), "/signal/air-fryer/reports/triggers-barriers");
  assert.equal(signalWorkspaceModuleHref(routes, "settings", empty), "/signal/air-fryer/settings");
  assert.equal(
    signalWorkspaceModuleHref(routes, "mentions", new URLSearchParams({ start: "2026-01-01" })),
    "/signal/air-fryer/mentions?start=2026-01-01"
  );
});

test("inside the app each module lives under its section of the brand", () => {
  const routes = appBrandWorkspaceRoutes("air-fryer");
  const empty = new URLSearchParams();
  assert.equal(signalWorkspaceModuleHref(routes, "monitoring", empty), "/brands/air-fryer/knowledge");
  assert.equal(signalWorkspaceModuleHref(routes, "mentions", empty), "/brands/air-fryer/knowledge/mentions");
  assert.equal(signalWorkspaceModuleHref(routes, "topics", empty), "/brands/air-fryer/knowledge/topics");
  assert.equal(signalWorkspaceModuleHref(routes, "study", empty), "/brands/air-fryer/deliverables");
  assert.equal(routes.settings, null);
});

test("a module is read back from either address", () => {
  for (const routes of [signalWorkspaceRoutes("air-fryer"), appBrandWorkspaceRoutes("air-fryer")]) {
    assert.equal(signalWorkspaceModuleFromPathname(routes.monitoring), "monitoring");
    assert.equal(signalWorkspaceModuleFromPathname(routes.mentions), "mentions");
    assert.equal(signalWorkspaceModuleFromPathname(routes.topics), "topics");
    assert.equal(isSignalWorkspaceStudyPathname(routes.study), true);
    assert.equal(isSignalWorkspaceStudyPathname(routes.monitoring), false);
  }
  assert.equal(signalWorkspaceModuleFromPathname("/signal/air-fryer/settings"), "settings");
  assert.equal(signalWorkspaceModuleFromPathname("/brands/air-fryer/settings"), "monitoring");
});
