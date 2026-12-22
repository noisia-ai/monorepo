import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {safeRelativePath} from "./auth/redirects";

const read = (name: string) => readFile(new URL("../components/" + name + ".tsx", import.meta.url), "utf8");

test("login preserves a local return address and drops external destinations", () => {
  assert.equal(safeRelativePath("/brands", "/studio"), "/brands");
  for (const next of ["//example.invalid","https://example.invalid"]) assert.equal(safeRelativePath(next,"/studio"), "/studio");
});

test("shared brief gives priority to answers and separates errors, loading and editing", async () => {
  const source = await read("engagements/SharedBrief");
  assert.match(source, /<UiSkeleton/);
  assert.match(source, /<UiEmpty/);
  assert.match(source, /<UiDisclosure title=\{t\("add"\)\}/);
  assert.match(source, /!draft/);
  assert.ok(source.indexOf("<UiProperties>") < source.indexOf('<UiDisclosure title={t("add")}'));
});

test("review and composer use shared controls and explain a blocked approval", async () => {
  const source = await read("team-pages/StudyReview");
  const approval = await read("analysis/ApproveAnalysisButton");
  const composer = await read("analysis/SignalComposer");
  assert.doesNotMatch(source + approval + composer, /<(?:details|button|textarea|input|select)\b/);
  assert.match(source, /<UiPage/);
  assert.match(source, /<UiDisclosure/);
  assert.match(approval, /disabled \? t\("blocked"\)/);
  assert.match(composer, /<UiSwitch/);
  assert.match(composer, /<UiLabeledInput/);
});

test("the server review imports its UI directly without the client-only slide renderer", async () => {
  assert.doesNotMatch(await read("team-pages/StudyReview"), /from "@\/components\/ui"/);
});

test("review notices can render their icons in a React server component", async () => {
  assert.match(await read("ui/UiIcon"), /from "@phosphor-icons\/react\/ssr"/);
});

test("long select lists stay scrollable within the space provided by the popover", async () => {
  const fields = await read("ui/primitives/inputs");
  assert.match(fields, /<Select.List className="[^"]*available-height[^"]*overflow-y-auto/);
});

test("report sections use localized names, descriptions and states", async () => {
  const composer = await read("analysis/SignalComposer");
  assert.doesNotMatch(composer, /module\.(?:label|description)|<UiTag>\{module\.status\}/);
  assert.match(composer, /t\(`moduleState\./);
  const manifest = await readFile(new URL("./signal/manifest.ts", import.meta.url), "utf8");
  for(const locale of ["en-US","es-MX"]){
    const dict = JSON.parse(await readFile(new URL("../../messages/"+locale+".json", import.meta.url), "utf8")).AnalysisReview;
    const keys = [...manifest.matchAll(/key: "(\w+)",\s+label:/g)];
    assert.ok(keys.length >= 28);
    for (const [,key] of keys) {
      assert.ok(dict.sections[key!].label);
      assert.ok(dict.sections[key!].description);
    }
    for(const status of ["ready","partial","hold"])assert.ok(dict.moduleState[status]);
  }
});
