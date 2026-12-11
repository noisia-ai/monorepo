import { readFile } from "node:fs/promises";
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

test("Deliverables stays the study page after it loads, and is never read as Monitoring", async () => {
  // The address of Deliverables is not one of the three modules: read by the module rule alone it is «monitoring».
  for (const path of ["/brands/acme/deliverables", "/signal/acme/reports/triggers-barriers"]) {
    assert.equal(isSignalWorkspaceStudyPathname(path), true, path);
    assert.equal(signalWorkspaceModuleFromPathname(path), "monitoring", path);
  }
  const shell = await readFile(new URL("../../components/signal-v2/SignalV2BrandMonitoring.tsx", import.meta.url), "utf8");
  // So the page that mounts as the study page keeps it when it settles on its address.
  assert.match(shell, /setCurrentModule\(activeStudy \|\| activeModule === "study" && isSignalWorkspaceStudyPathname\(window\.location\.pathname\)\s+\? "study" : signalWorkspaceModuleFromPathname\(window\.location\.pathname\)\);/);
  assert.doesNotMatch(shell, /setCurrentModule\(activeStudy \? "study" : signalWorkspaceModuleFromPathname/);
});

test("the mention table reads a provider's entities before it cuts the text", async () => {
  const table = await readFile(new URL("../../components/mentions/MentionResourcePrimitives.tsx", import.meta.url), "utf8");
  assert.match(table, /truncate\(signalDisplayTextV1\(record\.text_snippet\), 92\)/);
  assert.match(table, /truncate\(signalDisplayTextV1\(record\.text_snippet\), 116\)/);
  assert.doesNotMatch(table, /\{record\.title \|\| truncate\(record\.text_snippet/);
});
