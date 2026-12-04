import assert from "node:assert/strict";
import test from "node:test";

import {
  getTranscriptObject, inspectTranscriptPdf, putTranscriptObject, resolveTranscriptStorage, TRANSCRIPT_MAX_BYTES, TranscriptStorageError,
  transcriptObjectKeys
} from "./transcript-storage";

const env = { SUPABASE_URL: "https://project.example.invalid/", SUPABASE_SERVICE_ROLE_KEY: "service-key-for-tests", SUPABASE_STORAGE_BUCKET_TRANSCRIPTS: "call-transcripts" };
const code = (expected: string) => (error: unknown) => error instanceof TranscriptStorageError && error.code === expected;
const pdf = new TextEncoder().encode("%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF");

test("transcripts go to their own bucket, and to no other if it is not named", () => {
  assert.deepEqual(resolveTranscriptStorage(env), { baseUrl: "https://project.example.invalid", serviceRoleKey: "service-key-for-tests", bucket: "call-transcripts" });
  // The buckets of other things are never a fallback.
  assert.throws(() => resolveTranscriptStorage({ ...env, SUPABASE_STORAGE_BUCKET_TRANSCRIPTS: "", SUPABASE_STORAGE_BUCKET_CORPUS_FILES: "corpus-files" } as never),
    code("transcript_storage_unconfigured"));
  assert.throws(() => resolveTranscriptStorage({ ...env, SUPABASE_STORAGE_BUCKET_TRANSCRIPTS: "Bad Bucket/.." }), code("transcript_storage_unconfigured"));
  assert.throws(() => resolveTranscriptStorage({ ...env, SUPABASE_SERVICE_ROLE_KEY: undefined }), code("transcript_storage_unconfigured"));
});

test("the keys of a transcript come from its id alone", () => {
  assert.deepEqual(transcriptObjectKeys("00000000-0000-4000-8000-0000000000e1"),
    { pdf: "transcripts/00000000-0000-4000-8000-0000000000e1/call.pdf", text: "transcripts/00000000-0000-4000-8000-0000000000e1/call.txt" });
  for (const id of ["../../etc", "air fryer.pdf", ""]) assert.throws(() => transcriptObjectKeys(id), code("transcript_storage_failed"));
});

test("a file is accepted by what it is, not by what it is called", () => {
  const inspected = inspectTranscriptPdf(pdf);
  assert.equal(inspected.size_bytes, pdf.byteLength);
  assert.match(inspected.sha256, /^sha256:[0-9a-f]{64}$/u);
  assert.equal(inspectTranscriptPdf(pdf).sha256, inspected.sha256);
  assert.throws(() => inspectTranscriptPdf(new Uint8Array()), code("transcript_empty"));
  assert.throws(() => inspectTranscriptPdf(new TextEncoder().encode("<html>not a pdf</html>")), code("transcript_not_pdf"));
  assert.throws(() => inspectTranscriptPdf(new TextEncoder().encode("PK\u0003\u0004 a zip renamed to .pdf")), code("transcript_not_pdf"));
  assert.throws(() => inspectTranscriptPdf(new Uint8Array(TRANSCRIPT_MAX_BYTES + 1)), code("transcript_too_large"));
});

test("objects are written and read with the service key, privately, and never overwritten", async () => {
  const calls: Array<{ headers: Record<string, string>; method: string; url: string }> = [];
  const ok = (async (url: string, init: RequestInit = {}) => {
    calls.push({ url, method: init.method ?? "GET", headers: init.headers as Record<string, string> });
    return new Response(init.method === "POST" ? "{}" : pdf, { status: 200 });
  }) as unknown as typeof fetch;
  const key = transcriptObjectKeys("00000000-0000-4000-8000-0000000000e1").pdf;
  await putTranscriptObject({ key, body: pdf, contentType: "application/pdf" }, { env, fetch: ok });
  assert.deepEqual(await getTranscriptObject(key, { env, fetch: ok }), pdf);
  assert.equal(calls[0]!.url, "https://project.example.invalid/storage/v1/object/call-transcripts/transcripts/00000000-0000-4000-8000-0000000000e1/call.pdf");
  assert.deepEqual([calls[0]!.method, calls[0]!.headers["x-upsert"], calls[0]!.headers["Content-Type"]], ["POST", "false", "application/pdf"]);
  for (const call of calls) {
    assert.equal(call.headers.Authorization, "Bearer service-key-for-tests");
    // Always the authenticated object address: never a public one, never a signed link.
    assert.equal(/\/object\/(public|sign)\//u.test(call.url), false);
  }
  const refused = (async () => new Response("{}", { status: 409 })) as unknown as typeof fetch;
  await assert.rejects(putTranscriptObject({ key, body: pdf, contentType: "application/pdf" }, { env, fetch: refused }), code("transcript_storage_failed"));
  const down = (async () => { throw new Error("network"); }) as unknown as typeof fetch;
  await assert.rejects(getTranscriptObject(key, { env, fetch: down }), code("transcript_storage_failed"));
});
