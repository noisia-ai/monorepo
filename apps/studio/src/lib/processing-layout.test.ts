import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";

const read = (name: string) => readFile(new URL("../components/" + name + ".tsx", import.meta.url), "utf8");

test("a single processing timeline covers all stages and settings includes details", async () => {
  const steps = await read("brands/BrandProcessingSteps");
  assert.match(steps,/\["overview","prepare","map","listen","configure"\]/);
  assert.doesNotMatch(steps,/panel==="classify"/);
  assert.match(steps,/panel==="configure"\?details/);
  assert.match(steps,/clock.sections/);
  const data = await read("admin/WorkspaceCorpusReadinessPanel");
  assert.match(data,/<UiMetrics columns=\{4\}/);
});

test("the settings editor accepts custom terms and preserves custom thresholds", async () => {
  const settings = await read("brands/LabelingStudySettings");
  assert.match(settings,/<UiSelectMany/);
  for(const label of ["strict","normal","broad","customThreshold"]) assert.ok(settings.includes('t("'+label+'"'));
});

test("duplicate guidance is shared across slots, while pending uploads and processing keep polling", async () => {
  const manager = await read("admin/AcquisitionPlanManager");
  assert.doesNotMatch(manager, /<ImportNumbers explain included=\{slotImports/);
  assert.match(manager,/receiptsText\("why"\)/);
  assert.match(manager,/processing_count \+ \(payload.summary.totals.uploading_count/);
  assert.match(manager,/setTimeout\(\(\) => void load\(\), 2_500\)/);
});
