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

test("client chat rejects private details in answers, errors and compressed hydration",async()=>{
  const {gzipSync}=await import("node:zlib");
  for(const token of ["muestra","embudo","κ","cobertura interna","total analizado","procesadas",
      "prompts","costs","estimación","estimada","estimaciones","presupuesto","ceiling","límite de gasto","token count","run_ids","tope","id de corrida","runId","sample_size","internalCoverage",
      "totalProcessed","funnel","analysisRunId","estimated_micro_usd","cap","kappa","budget"]){
    for(const field of ["text","error","prose"]){
      const body=JSON.stringify({[field]:"Result · "+token+" 72"});
      const encoded=gzipSync(body).toString("base64");
      const record="b:T"+encoded.length.toString(16)+","+encoded;
      const flight=value=>"<script>self.__next_f.push("+JSON.stringify([1,value])+")</script>";
      for(const content of [body,flight(record.slice(0,17))+flight(record.slice(17))])
        assert.throws(()=>inspectPayload(content),/private/,token);
    }
  }
  inspectPayload(JSON.stringify({text:"The delivery improved",steps:[]}));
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

test("inspect presentation metadata, notes, encoded names and text split over runs", async () => {
  const { createRequire } = await import("node:module");
  const { DOMParser } = createRequire(new URL("../../apps/studio/package.json", import.meta.url))("@xmldom/xmldom");
  const { inspectPresentationPart } = await import("./privacy.mjs");
  const xml = s => new DOMParser().parseFromString("<doc>"+s+"</doc>", "application/xml");
  inspectPresentationPart("docProps/core.xml", xml("<creator>Noisia</creator>"));
  for (const [path, text] of [
    ["docProps/core.xml", "<creator>Op&#117;s</creator>"],
    ["ppt/notesSlides/notesSlide1.xml", "<t>pro</t><t>mpt</t>"],
    ["ppt/notesSlides/notesSlide2.xml", "<t>private-token</t>"],
    ["docProps/custom.xml", '<property name="analyzedCount"/>'],
    ["ppt/media/internal%5Fcoverage.png", null],
    ["ppt/slides/slide1.xml", '<shape descr="estimatedCost"/>'],
    ["ppt/slides/slide1.xml", "<t>&#x3ba;</t>"],
    ["ppt/slides/_rels/slide1.xml.rels", '<link Target="https://example.invalid/run_id"/>'],
  ]) assert.throws(() => inspectPresentationPart(path, text && xml(text), ["private-token"]), /private/);
});

test("billing checks inspect compressed Flight dictionaries and adjacent text", async () => {
  const { inspectBilling } = await import("./privacy.mjs");
  const { gzipSync } = await import("node:zlib");
  const flight = text => "self.__next_f.push(" + JSON.stringify([1,text]) + ")";
  const frame = data => "e:T" + data.length.toString(16) + "," + data;
  // Gzip of {"title":"Summary 45657"} happens to contain USD7 in base64.
  const safe = frame("H4sIAAAAAAAAE6tWKsksyUlVslIKLs3NTSyqVDAxNTM1V6oFAOUSD78ZAAAA");
  inspectBilling([flight(safe.slice(0,19)),flight(safe.slice(19))]);
  for (const text of ['{"budgetCents":123}', "USD 10", '{"estimated_micro_usd":99}']) {
    const packed = frame(gzipSync(text).toString("base64"));
    assert.throws(() => inspectBilling([flight(packed.slice(0,20)),flight(packed.slice(20))]), /billing in hydration/);
    assert.throws(() => inspectBilling([flight(safe + text)]), /billing in hydration/);
    assert.throws(() => inspectBilling([text]), /billing in hydration/);
  }
  assert.throws(() => inspectBilling([flight("e:T6,H4sI==USD7")]));
});
