import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";

const read = (name: string) => readFile(new URL("../components/" + name + ".tsx", import.meta.url), "utf8");

test("gallery documents the production theme and readable chart summaries only", async () => {
  const gallery = await read("ui/UiGallery");
  assert.doesNotMatch(gallery,/choices\.recommended|ui-doc__choice|--ui-radius-/);
  const frame = await read("ui/UiChartFrame");
  assert.match(frame, /ui-section__description">\{summary\}/);
});

test("operations presents a city and an explicit empty property when the revision is missing", async () => {
  const operations = await read("team-pages/BrandSettings");
  assert.match(operations,/empty=\{!summary.populationVersion\}/);
  assert.doesNotMatch(operations,/\{summary.timezone \?\? "—"\}/);
});

test("brand sections offer the team the same server preview, including Studies", async () => {
  const shell = await read("workspace/AppShell");
  const monitor = await read("signal-v2/SignalV2BrandMonitoring");
  assert.match(shell, /<UiTopbar preview=\{preview\}/);
  assert.match(monitor, /<UiTopbar preview=/);
  assert.match(await read("ui/UiNavigation"), /brand && preview/);
  assert.doesNotMatch(monitor, /clientPreview !== undefined && currentModule !== "study"/);
  assert.match(monitor,/currentModule === "study" && appShell\.navigation\.audience === "team"/);
  const layout = await readFile(new URL("../app/(app-brand)/brands/[slug]/layout.tsx", import.meta.url), "utf8");
  assert.match(layout, /navigation.audience === "team" && brand.workspace/);
});

test("empty listening sections share one action and no onboarding steps", async () => {
  const monitor = await read("signal-v2/SignalV2BrandMonitoring");
  assert.doesNotMatch(monitor,/signal-v2-empty-workspace__steps/);
  assert.match(monitor,/<UiEmpty icon=/);
  const studies = await read("signal-v2/SignalFinishedStudies");
  assert.match(studies,/!failed && studies\?\.length === 0 && <Books/);
  assert.match(studies,/!studies.length \? <UiEmpty>/);
  assert.match(await read("signal-v2/TopicDashboardPage"), /<UiEmpty icon=/);
});

test("an empty listening page uses the Topics period and keeps its workspace calendar", async () => {
  const monitor = await read("signal-v2/SignalV2BrandMonitoring");
  assert.match(monitor,/readSelection\(params, today\).period/);
  assert.doesNotMatch(monitor,/const emptyPeriod = \{from:data.filter/);
  const source = await read("signal-v2/SignalV2WorkspacePage");
  assert.equal(source.match(/emptyWorkspace\s+calendar=\{calendar\}/g)?.length,2);
  assert.match(await read("ui/UiNavigation"),/tw:whitespace-nowrap">\{preview\}/);
});

test("empty brand history restores the period without requesting a populated module", async () => {
  const monitor = await read("signal-v2/SignalV2BrandMonitoring");
  const restore = monitor.slice(monitor.indexOf("const initialNavigationRef"), monitor.indexOf("const navigateToStudy"));
  const history = monitor.slice(monitor.indexOf("const onPopState"), monitor.indexOf("const goToCorpus"));
  assert.match(restore, /if \(emptyWorkspace && routes.kind === "app"\) return;[\s\S]*initialNavigationRef.current\(target/);
  assert.match(history, /if \(routes.kind === "app"\) \{\s*if \(emptyWorkspace\) return;[\s\S]*navigateToModule\(target/);
});
