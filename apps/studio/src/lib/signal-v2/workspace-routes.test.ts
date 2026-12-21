import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import test from "node:test";

import {
  appBrandWorkspaceRoutes,
  isSignalWorkspaceStudyPathname,
  signalEmptyWorkspaceModule,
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
  assert.equal(signalWorkspaceModuleHref(routes, "monitoring", empty), "/brands/air-fryer/listening");
  assert.equal(signalWorkspaceModuleHref(routes, "mentions", empty), "/brands/air-fryer/listening/mentions");
  assert.equal(signalWorkspaceModuleHref(routes, "topics", empty), "/brands/air-fryer/listening/topics");
  assert.equal(signalWorkspaceModuleHref(routes, "study", empty), "/brands/air-fryer/studies");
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
  for (const path of ["/brands/acme/studies", "/signal/acme/reports/triggers-barriers"]) {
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

test("an empty workspace on the app's Studies page is drawn under Studies, on every path that ends empty", async () => {
  assert.equal(signalEmptyWorkspaceModule(true, "monitoring"), "study");
  assert.equal(signalEmptyWorkspaceModule(false, "monitoring"), "monitoring");
  assert.equal(signalEmptyWorkspaceModule(false, "mentions"), "mentions");
  const page = await readFile(new URL("../../components/signal-v2/SignalV2WorkspacePage.tsx", import.meta.url), "utf8");
  // The page has two ways to end with nothing to serve: the reader that is not available, and the home without a period.
  const empties = page.split("emptyWorkspace\n").length - 1;
  assert.equal(empties, 2);
  assert.equal(page.split("activeModule={signalEmptyWorkspaceModule(studiesPage, activeModule)}").length - 1, empties);
  for (const block of page.split("<SignalV2BrandMonitoring").slice(1).filter(part => part.split("/>")[0]!.includes("emptyWorkspace\n")))
    assert.doesNotMatch(block.split("/>")[0]!, /activeModule=\{activeModule\}/u);
  assert.match(page, /const studiesPage = Boolean\(app && activeReportKey\);/u);
});
