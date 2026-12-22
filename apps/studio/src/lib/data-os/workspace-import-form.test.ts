import { ImportReceipt } from "../../components/admin/ImportReceipt";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import React, { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createTranslator, NextIntlClientProvider, useTranslations } from "next-intl";
import { ImportFailureNotice, ImportForm } from "../../components/admin/AcquisitionPlanManager";

Object.assign(globalThis, { React });
type Props = ComponentProps<typeof ImportForm>;

for (const locale of ["es-MX", "en-US"]) {
  const messages = JSON.parse(await readFile(new URL(`../../../messages/${locale}.json`, import.meta.url), "utf8"));
  test(`${locale}: file and record counts agree independently`, () => {
    const t = createTranslator({locale, messages});
    const summary = "AdminWorkspace.data.acquisition.history.uploadSummary";
    assert.equal(t(summary, {files:1,rows:2}),locale==="es-MX"?
      "1 archivo importado · 2 registros leídos":"1 file imported · 2 records read");
    assert.equal(t(summary, {files:2,rows:1}),locale==="es-MX"?
      "2 archivos importados · 1 registro leído":"2 files imported · 1 record read");
  });
  function Fixture({ result = null, busy = false, canRegisterQuery = true,allowContentRevisions=false }: { allowContentRevisions?:boolean;result?: Props["result"]; busy?: boolean; canRegisterQuery?: boolean }) {
    const t = useTranslations("AdminWorkspace.data.acquisition");
    return createElement(ImportForm, { locale, t, result, busy,allowContentRevisions, timezone: "Europe/Madrid", simple: true,
      readyForImport: true, queries: [], connectors: [], error: null, canCancelUpload: false,
      onCancelUpload() {}, onRefreshStatus() {}, onRegisterQuery: canRegisterQuery ? () => {} : undefined, onSubmit() {} });
  }
  const render = (props: ComponentProps<typeof Fixture> = {}) => renderToStaticMarkup(createElement(NextIntlClientProvider,
    { locale, messages, timeZone: "UTC" } as ComponentProps<typeof NextIntlClientProvider>, createElement(Fixture, props)));
  test(`${locale}: import-only client can supply a file and its scope without an internal query command`, () => {
    const html = render({ canRegisterQuery: false });
    assert.ok(html.includes(".csv.gz"));
    assert.ok(!html.includes(messages.AdminWorkspace.data.acquisition.queryEvidence.registerExecuted));
    for (const name of ["file", "source_key", "period_start", "period_end", "timezone", "query_evidence_class"])
      assert.ok(html.includes(`name="${name}"`), name);
    // Choosing how the file relates to its query is the statement: there is no box to tick on top of it.
    assert.ok(!html.includes('name="operator_confirmed"'));
    assert.ok(render().includes(messages.AdminWorkspace.data.acquisition.queryEvidence.registerExecuted),
      "internal query registration remains available when its callback is supplied");
  });
  test(`${locale}: content revisions are a server-enabled, unchecked explicit choice`,()=>{
    assert.doesNotMatch(render(),/name="content_revision_mode"/);
    const html=render({allowContentRevisions:true});
    const checkbox=html.match(/<input[^>]*name="content_revision_mode"[^>]*>/u)?.[0];
    assert.ok(checkbox);assert.match(checkbox,/type="checkbox"/);assert.doesNotMatch(checkbox,/checked/);
    assert.ok(html.includes(messages.AdminWorkspace.data.acquisition.contentRevisions.help));
  });
  test(`${locale}: the file zone uses the searchable IANA catalog and initializes from its workspace`, () => {
    const html = render();
    const input = html.match(/<input[^>]*name="timezone"[^>]*>/u)?.[0];
    assert.ok(input);
    assert.match(input, /type="hidden"/u);
    assert.match(input, /value="Europe\/Madrid"/u);
    assert.doesNotMatch(input, /disabled|readonly/iu);
    assert.match(html, /role="combobox"/u);
    assert.equal((html.match(/name="timezone"/gu) ?? []).length, 1);
    assert.doesNotMatch(html, /<input(?=[^>]*name="timezone")(?=[^>]*type="text")[^>]*>/u);
    assert.ok(html.includes(messages.AdminWorkspace.data.acquisition.fields.fileTimezone));
    assert.ok(html.includes(messages.AdminWorkspace.data.acquisition.fields.fileTimezoneHelp));
  });
  test(`${locale}: an already accepted file does not display a stale 99 percent progress`, () => {
    const result = { id: "local-receipt", status: "failed", phase: "failed", failure: { code: "content_already_accepted", recoverable: false },
      progress: { percent: 99, records_processed: 904 }, final_counts: null, observed: null } as Props["result"];
    const html = render({ result });
    assert.ok(html.includes(messages.AdminWorkspace.data.acquisition.history.alreadyImported));
    assert.doesNotMatch(html, /99|99%/u);
    assert.doesNotMatch(html, new RegExp(messages.AdminWorkspace.data.acquisition.actions.confirmUpload, "u"));
  });
  test(`${locale}: a replaced attempt is resolved instead of failed`,()=>{
    const item={status:"failed",phase:"failed",progress:{percent:null,records_processed:0},final_counts:null,
      failure:{code:"upload_failed"},resolved:true};
    const html=renderToStaticMarkup(createElement(NextIntlClientProvider,{messages,locale,timeZone:"UTC"} as ComponentProps<typeof NextIntlClientProvider>,
      createElement(ImportReceipt,{item})));
    assert.ok(html.includes(messages.ImportReceipts.resolved));
    assert.ok(!html.includes(messages.AdminWorkspace.data.acquisition.importStates.failed));
  });
  test(`${locale}: a transfer in progress still shows its reported percentage`, () => {
    const result = { id: "local-receipt", status: "queued", phase: "uploading", failure: null,
      progress: { percent: 42, records_processed: 0 }, final_counts: null, observed: null } as Props["result"];
    assert.match(render({ result, busy: true }), /42/u);
  });
  test(`${locale}: receipts distinguish transfer, reading and included mentions without raw country codes`,()=>{
    const result = { id:"local",status:"processing",phase:"processing",failure:null,
      progress:{percent:6,records_processed:500,total:1000},final_counts:null,observed:null } as unknown as NonNullable<Props["result"]>;
    const reading=render({result});
    assert.match(reading,/500 (de|of) 1,000/);
    const completed=render({result:{...result,status:"completed",phase:"completed",
      final_counts:{record_count:10346,included_count:7530,duplicate_count:2816,excluded_count:0},
      observed:{countries:["PRIVATE_COUNTRY"],period:null,languages:[],warnings:[],platforms:[]}}});
    assert.ok(completed.includes(messages.ImportReceipts.done));
    assert.ok(completed.includes(messages.ImportReceipts.why));
    assert.match(completed,locale==="es-MX" ? /7,530 menciones incluidas.*2,816/ : /7,530 mentions included.*2,816/);
    assert.doesNotMatch(completed,/PRIVATE_COUNTRY/);
  });
  test(`${locale}: one skipped mention stays distinct from a repeated upload`,()=>{
    const result={status:"completed",phase:"completed",failure:null,observed:null,
      progress:{percent:100,records_processed:2},
      final_counts:{record_count:2,included_count:1,duplicate_count:1,excluded_count:0}};
    const receipt=renderToStaticMarkup(createElement(NextIntlClientProvider,
      {locale,messages,timeZone:"UTC"} as ComponentProps<typeof NextIntlClientProvider>,
      createElement(ImportReceipt,{item:result})));
    assert.ok(receipt.includes(locale==="es-MX" ? "1 mención repetida que se omitió" : "1 repeated mention skipped"));
    assert.ok(receipt.includes(messages.ImportReceipts.why));
  });
  test(`${locale}: date failures explain the correction in the upload result and shared history notice`, () => {
    for (const code of ["source_timezone_required", "source_timezone_invalid", "source_timestamp_required",
      "source_timestamp_invalid", "source_timestamp_ambiguous", "source_timestamp_nonexistent"]) {
      const result = { id: "local-receipt", status: "failed", phase: "failed", failure: { code, recoverable: false },
        source_file_name: "local.csv", supersedes_import_batch_id: null, acquisition: null, created_at: "2026-09-08T00:00:00Z",
        recovery: { recoverable_from_storage: false }, progress: { percent: null, records_processed: 0, bytes_processed: 0, bytes_total: 10 },
        final_counts: null, observed: null, private_row: "DO_NOT_RENDER_SOURCE_CONTENT" } as Props["result"];
      const html = render({ result });
      const expected = messages.AdminWorkspace.data.acquisition.importFailures[code];
      assert.ok(html.includes(expected), `${code} has no actionable explanation`);
      assert.doesNotMatch(html, /DO_NOT_RENDER_SOURCE_CONTENT/u);
      assert.doesNotMatch(html, new RegExp(messages.AdminWorkspace.data.acquisition.actions.confirmUpload, "u"));
      function HistoryNotice() {
        const t = useTranslations("AdminWorkspace.data.acquisition");
        return createElement(ImportFailureNotice, { item: result!, t, compact: true });
      }
      const history = renderToStaticMarkup(createElement(NextIntlClientProvider,
        { locale, messages, timeZone: "UTC" } as ComponentProps<typeof NextIntlClientProvider>, createElement(HistoryNotice)));
      assert.equal(history, `<span>${expected}</span>`);
    }
  });
}

test("the picker verifies gzip contents before creating an import",async()=>{
  const {gzipSync}=await import("node:zlib");
  const {inspectGzipCsv,csvMediaType}=await import("@noisia/query-engine/src/workspace-csv");
  assert.equal(csvMediaType("batch.csv.gz","application/gzip"),true);
  assert.equal(csvMediaType("batch.csv","application/gzip"),false);
  assert.equal(csvMediaType("batch.gz","application/gzip"),false);
  const compressed=new Blob([gzipSync("a,b")]);
  await inspectGzipCsv(compressed,()=>false);
  await assert.rejects(inspectGzipCsv(compressed,()=>true));
  await assert.rejects(inspectGzipCsv(new Blob(["a,b"]),()=>false));
});

test("source prefill is optional except for an access denial",async()=>{
  const {draftSourceName}=await import("./draft-source-name");
  const read=(request:typeof fetch)=>draftSourceName("demo", new AbortController().signal, request);
  for (const status of [401,403,404]) {
    assert.deepEqual(await read(async()=>new Response(null,{status})),{denied:true,name:null});
  }
  const source={source_contract_version:"signal-data-source-connector-v1",provider:"sentione",
    connection_method:"manual-csv",status:"active",name:" Demo "};
  for (const request of [
    async()=>new Response(null,{status:503}), async()=>{throw Error();}, async()=>new Response("invalid"),
    async()=>Response.json({workspace_id:"other",sources:[source]}),
    async()=>Response.json({workspace_id:"demo",sources:[source,source]})
  ]) assert.deepEqual(await read(request), {denied:false,name:null});
  assert.deepEqual(await read(async()=>Response.json({workspace_id:"demo",sources:[source]})),{denied:false,name:"Demo"});
});

test("optional gzip preview tolerates older browsers but still enforces both 2 GB boundaries",async()=>{
  const {inspectGzipCsv,CSV_BYTES}=await import("@noisia/query-engine/src/workspace-csv");
  assert.equal(CSV_BYTES,2_000_000_000);
  const saved=Object.getOwnPropertyDescriptor(globalThis,"DecompressionStream")!;
  try {
    Reflect.deleteProperty(globalThis,"DecompressionStream");
    await inspectGzipCsv(new Blob(["compressed"]),()=>false);
    await assert.rejects(inspectGzipCsv({size:CSV_BYTES+1} as Blob,()=>false),/too large/);
    // Model expanded chunks at the actual production limit without allocating 2 GB.
    let overflow=false;
    const part=new Uint8Array(8_000_000);
    Object.defineProperty(globalThis,"DecompressionStream",{configurable:true,value:class extends TransformStream {
      constructor(){super({transform(_,controller){
        for(let i=0;i<250;i++)controller.enqueue(part);
        if(overflow)controller.enqueue(part.subarray(0,1));
      }});}
    }});
    await inspectGzipCsv(new Blob(["compressed"]),()=>false);
    overflow=true;
    await assert.rejects(inspectGzipCsv(new Blob(["compressed"]),()=>false), /expansion limit/);
  } finally { Object.defineProperty(globalThis,"DecompressionStream",saved); }
});
test("coverage uses unsorted rows, civil dates and the declared zone, including gzip",async()=>{
  const {previewImport}=await import("./workspace-import-preview");
  const {gzipSync}=await import("node:zlib");
  const text='\ufeff"Created";"Text"\r\n2026-11-30;"a""b\nc"\r\n2025-12-02T00:10:00Z;d\r\n';
  for(const file of [new File([text],"a.csv"),new File([gzipSync(text)],"a.csv.gz")]){
    assert.deepEqual(await previewImport(file,"America/Mexico_City",new AbortController().signal),
      {from:"2025-12-01",to:"2026-11-30",records:2});
    assert.equal((await previewImport(file,"UTC",new AbortController().signal)).from,"2025-12-02");
  }
});
test("coverage selects the first non-empty normalized date alias on each populated row",async()=>{
  const {previewImport}=await import("./workspace-import-preview");
  const csv = 'id,Date,Públished   at,created-at\n1,,,2026-02-02\n,,,\n""," ","",""\n2,,2026-03-02,2025-01-01\n3,2026-04-02,,2027-01-01\n';
  assert.deepEqual(await previewImport(new File([csv],"dates.csv"),"UTC",new AbortController().signal),
    {from:"2026-02-02",to:"2026-04-02",records:3});
  await assert.rejects(previewImport(new File(['id,created_at\n"present",\n'],"missing.csv"),"UTC",new AbortController().signal));
});

test("never substitutes today's date when a file changes or cannot be read",async()=>{
  const {previewImport}=await import("./workspace-import-preview");
  for(const text of ["date\n2026-02-30","body\nx","created\n2026-01-01\ninvalid"]){
    await assert.rejects(previewImport(new File([text],"a.csv"),"UTC",new AbortController().signal));
  }
  await assert.rejects(previewImport(new File(["date\n2026-01-01"],"a.csv"),"UTC",AbortSignal.abort()));
});

test("unsupported gzip previews require an explicit period and never guess today's date",async()=>{
  const {previewImport}=await import("./workspace-import-preview");
  const saved=Object.getOwnPropertyDescriptor(globalThis,"DecompressionStream")!;
  try {
    Reflect.deleteProperty(globalThis,"DecompressionStream");
    assert.deepEqual(await previewImport(new File(["compressed"],"a.csv.gz"),"UTC",new AbortController().signal),
      {from:"",to:"",records:0});
  } finally { Object.defineProperty(globalThis,"DecompressionStream",saved); }
});
