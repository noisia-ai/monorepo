import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import React, { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider, useTranslations } from "next-intl";
import { ImportFailureNotice, ImportForm } from "../../components/admin/AcquisitionPlanManager";

Object.assign(globalThis, { React });
type Props = ComponentProps<typeof ImportForm>;

for (const locale of ["es-MX", "en-US"]) {
  const messages = JSON.parse(await readFile(new URL(`../../../messages/${locale}.json`, import.meta.url), "utf8"));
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
  test(`${locale}: a transfer in progress still shows its reported percentage`, () => {
    const result = { id: "local-receipt", status: "queued", phase: "uploading", failure: null,
      progress: { percent: 42, records_processed: 0 }, final_counts: null, observed: null } as Props["result"];
    assert.match(render({ result, busy: true }), /42/u);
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
