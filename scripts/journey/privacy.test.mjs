import assert from "node:assert/strict";
import test from "node:test";
import { inspectPayload } from "./privacy.mjs";

test("reject private fields in JSON, SSR and React flight chunks", () => {
  for (const key of [
    "sample_size",
    "samples",
    "funnel",
    "κ",
    "kappa",
    "processedTotal",
    "estimatedMicroUsd",
    "source_engine_execution_id",
    "runId",
    "internal_coverage",
    "assigned_unique",
    "analyzed_count",
    "prompt",
    "cost",
    "cap",
    "billing",
  ]) {
    const body = JSON.stringify({ items: [{ [key]: 0 }] });
    const script = (chunk) => "<script>self.__next_f.push(" + JSON.stringify([1, chunk]) + ")</script>";
    for (const payload of [
      body,
      script(body.slice(0, 15)) + script(body.slice(15)),
      JSON.stringify({ error: body }),
    ])
      assert.throws(() => inspectPayload(payload), /private client field/, key);
  }
  assert.throws(() => inspectPayload('{"coverage":{"analyzed":3}}'), /private client field/);
  assert.throws(() => inspectPayload('{"note":"secret-run"}', ["secret-run"]), /identifier/);
});

test("allow only public metric counts, redacted fields and date ranges", () => {
  inspectPayload(
    '{"coverage":{"mentions":20,"date_from":"2026-12-01"},"assigned_unique":null,"generation_id":"safe"}',
  );
  inspectPayload('{"key":"network","value":10,"denominator":20,"sample_size":10,"state":"available"}');
  assert.throws(() =>
    inspectPayload('{"key":"network","value":10,"denominator":20,"sample_size":3,"state":"available"}'),
  );
});

test("study privacy includes the publication, hydrated values and PDF text",async()=>{
  const {inspectStudy}=await import("./privacy.mjs");
  for(const value of ["sample","embudo","κ","USD","coverage","cost","muestra","run_id","Claude","modelo","processed"]){
    assert.throws(()=>inspectStudy("Title "+value));
  }
  assert.throws(()=>inspectPayload('{"kind":"reader","model":"private"}'));
  assert.throws(()=>inspectPayload('{"error":"claude-opus-5-5"}'));
  inspectStudy("Delivery · 40 collected mentions");
});
