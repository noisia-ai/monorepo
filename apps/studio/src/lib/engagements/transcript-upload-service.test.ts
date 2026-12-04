import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

import { TRANSCRIPT_MAX_CHARS } from "./transcript-to-intake";
import {
  TRANSCRIPT_TEXT_MAX_BYTES, TRANSCRIPT_UPLOAD_MAX_BYTES, transcriptFileFromRequest, TranscriptUploadError, transcriptTextFromBytes, uploadTranscript,
  type TranscriptUploadDeps
} from "./transcript-upload-service";

// The invented call about an air fryer in Mexico. No company, brand or person in it is real.
const call = readFileSync(path.resolve(import.meta.dirname, "fixtures/air-fryer-call.es.txt"));
const ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const pdf = new TextEncoder().encode("%PDF-1.7\n1 0 obj\n<<>>\nendobj\n");

function harness(overrides: Partial<TranscriptUploadDeps> = {}) {
  const log: string[] = [], stored = new Map<string, { body: Uint8Array | string; contentType: string }>();
  const registered: Array<Parameters<TranscriptUploadDeps["register"]>[0]> = [];
  const row = (status: "uploaded" | "text_ready" | "no_text", text: { chars: number; storage_key: string } | null, page_count: number | null) => ({
    id: ID, uploaded_by_user_id: "actor", brand_id: null, file_name: "call.txt", storage_key: registered[0]!.storage_key,
    text_storage_key: text?.storage_key ?? null, sha256: registered[0]!.sha256, size_bytes: registered[0]!.size_bytes, page_count,
    text_chars: text?.chars ?? null, status, created_at: "2026-12-04T00:00:00.000Z"
  });
  const deps: TranscriptUploadDeps = {
    authorize: async () => { log.push("authorize"); },
    newId: () => ID,
    orphaned: (key) => { log.push(`orphaned:${key}`); },
    put: async ({ key, body, contentType }) => { log.push(`put:${key}`); stored.set(key, { body, contentType }); },
    register: async (args) => { log.push("register"); registered.push(args); return row("uploaded", null, null); },
    recordText: async ({ text, page_count }) => { log.push(text ? "text" : "no_text"); return row(text ? "text_ready" : "no_text", text, page_count); },
    ...overrides
  };
  return { deps, log, registered, stored };
}

const refuses = (work: Promise<unknown> | (() => unknown), code: string, status: number) => {
  const check = (error: unknown) => error instanceof TranscriptUploadError && error.code === code && error.status === status;
  return typeof work === "function" ? assert.throws(work, check, code) : assert.rejects(work, check, code);
};

test("a text file is kept once, under a key made from its id, and is ready to be read", async () => {
  const { deps, log, registered, stored } = harness();
  const result = await uploadTranscript({ actor_user_id: "actor", bytes: call, file_name: "../../llamada freidora.txt" }, deps);
  // Whoever may not upload is refused before anything is stored.
  assert.deepEqual(log, ["authorize", `put:transcripts/${ID}/call.txt`, "register", "text"]);
  assert.equal(stored.get(`transcripts/${ID}/call.txt`)!.contentType, "text/plain; charset=utf-8");
  assert.equal(registered[0]!.storage_key, `transcripts/${ID}/call.txt`);
  // The hash and the size are those of the file as it arrived; the name is passed on untouched for the database to clean.
  assert.equal(registered[0]!.sha256, `sha256:${createHash("sha256").update(call).digest("hex")}`);
  assert.equal(registered[0]!.size_bytes, call.byteLength);
  assert.equal(registered[0]!.file_name, "../../llamada freidora.txt");
  assert.equal(result.status, "text_ready");
  assert.equal(result.text_chars, (stored.get(`transcripts/${ID}/call.txt`)!.body as string).length);
  // Where the file is kept is never told to the screen.
  assert.deepEqual(Object.keys(result).sort(), ["file_name", "id", "page_count", "size_bytes", "status", "text_chars"]);
});

test("a refused person leaves nothing in storage", async () => {
  const { deps, log, stored } = harness({ authorize: async () => { throw new Error("transcript_forbidden"); } });
  await assert.rejects(uploadTranscript({ actor_user_id: "client", bytes: call, file_name: "call.txt" }, deps), /transcript_forbidden/u);
  assert.deepEqual([log, stored.size], [[], 0]);
});

test("a file that was stored and could not be recorded is said, by its key and nothing else", async () => {
  const { deps, log, stored } = harness({ register: async () => { throw new Error("database is away"); } });
  await assert.rejects(uploadTranscript({ actor_user_id: "actor", bytes: call, file_name: "call.txt" }, deps), /database is away/u);
  assert.deepEqual(log, ["authorize", `put:transcripts/${ID}/call.txt`, `orphaned:transcripts/${ID}/call.txt`]);
  assert.equal(stored.size, 1, "the object is still there: nothing here deletes");
  // A file that was recorded is never reported.
  const fine = harness();
  await uploadTranscript({ actor_user_id: "actor", bytes: call, file_name: "call.txt" }, fine.deps);
  assert.equal(fine.log.some((entry) => entry.startsWith("orphaned")), false);
  // The real wiring writes one line with the event and the key: no name, no person, no content.
  const wiring = readFileSync(path.resolve(import.meta.dirname, "transcript-intake-deps.ts"), "utf8");
  assert.match(wiring, /orphaned: \(storage_key\) => console\.warn\(JSON\.stringify\(\{ event: "transcript_object_orphaned", storage_key \}\)\),/u);
});

test("what is not text is not kept as text", async () => {
  refuses(() => transcriptTextFromBytes(new Uint8Array()), "transcript_empty", 422);
  refuses(() => transcriptTextFromBytes(new TextEncoder().encode("  \n\n \t ")), "transcript_empty", 422);
  // Bytes that are not UTF-8, and a file with control characters nobody types: a Word file, an image, a zip.
  refuses(() => transcriptTextFromBytes(new Uint8Array([0xff, 0xfe, 0x48, 0x00])), "transcript_not_text", 422);
  refuses(() => transcriptTextFromBytes(new TextEncoder().encode("PK\u0003\u0004 not a call")), "transcript_not_text", 422);
  refuses(() => transcriptTextFromBytes(new Uint8Array(TRANSCRIPT_TEXT_MAX_BYTES + 1).fill(0x61)), "transcript_too_large", 413);
  // Longer than the agent can be shown: refused whole, never cut.
  refuses(() => transcriptTextFromBytes(new TextEncoder().encode("palabra ".repeat(TRANSCRIPT_MAX_CHARS / 8 + 1))), "transcript_too_long", 422);
  assert.equal(transcriptTextFromBytes(new TextEncoder().encode("﻿Hola.\r\nSegunda línea.   \r\n\r\n\r\n\r\nFin.")), "Hola.\nSegunda línea.\n\nFin.");
  const { deps, log, stored } = harness();
  await refuses(uploadTranscript({ actor_user_id: "actor", bytes: new Uint8Array([0xff, 0xfe]), file_name: "call.txt" }, deps), "transcript_not_text", 422);
  assert.deepEqual([log, stored.size], [["authorize"], 0]);
});

test("a PDF is refused, and nothing is kept, where no reader is installed", async () => {
  const { deps, log, stored } = harness();
  await refuses(uploadTranscript({ actor_user_id: "actor", bytes: pdf, file_name: "call.pdf" }, deps), "transcript_pdf_unsupported", 415);
  assert.deepEqual([log, stored.size], [["authorize"], 0]);
  // The real wiring has no reader yet. Installing one is the only change that lets a PDF in.
  const wiring = readFileSync(path.resolve(import.meta.dirname, "transcript-intake-deps.ts"), "utf8");
  const upload = wiring.slice(wiring.indexOf("export function transcriptUploadDeps"), wiring.indexOf("export async function transcriptIntakeDeps"));
  assert.equal(upload.includes("readPdf"), false);
});

test("with a reader, a PDF is kept with its text beside it, and a scan is recorded as having none", async () => {
  const read = harness({ readPdf: async () => ({ page_count: 3, text: "Cliente: Freidora Uno es nuestra freidora de aire.\r\n\r\n\r\n\r\nNoisia: Entendido." }) });
  const result = await uploadTranscript({ actor_user_id: "actor", bytes: pdf, file_name: "call.pdf" }, read.deps);
  assert.deepEqual(read.log, ["authorize", `put:transcripts/${ID}/call.pdf`, "register", `put:transcripts/${ID}/call.txt`, "text"]);
  assert.equal(read.registered[0]!.storage_key, `transcripts/${ID}/call.pdf`);
  assert.equal(read.stored.get(`transcripts/${ID}/call.txt`)!.body, "Cliente: Freidora Uno es nuestra freidora de aire.\n\nNoisia: Entendido.");
  assert.deepEqual([result.status, result.page_count], ["text_ready", 3]);

  for (const readPdf of [async () => ({ page_count: 12, text: "  \n " }), async () => { throw new Error("damaged"); }]) {
    const scan = harness({ readPdf });
    const none = await uploadTranscript({ actor_user_id: "actor", bytes: pdf, file_name: "scan.pdf" }, scan.deps);
    assert.deepEqual(scan.log, ["authorize", `put:transcripts/${ID}/call.pdf`, "register", "no_text"]);
    assert.deepEqual([none.status, none.text_chars], ["no_text", null]);
  }
});

const ROUTES = path.resolve(import.meta.dirname, "../../app/api/brands/call-transcripts");
function routeFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(directory, entry.name);
    return entry.isDirectory() ? routeFiles(file) : entry.name === "route.ts" ? [file] : [];
  });
}

test("every transcript route identifies a team member before it reads the body or reaches storage, the database or the agent", () => {
  const files = routeFiles(ROUTES);
  assert.equal(files.length, 3);
  for (const file of files) {
    const source = readFileSync(file, "utf8");
    assert.match(source, /export const dynamic = "force-dynamic";/u, file);
    assert.match(source, /export const runtime = "nodejs";/u, file);
    const handlers = source.split(/export async function (?:GET|POST|PUT|PATCH|DELETE)\b/u).slice(1);
    assert.equal(handlers.length, 1, file);
    const handler = handlers[0]!;
    const guard = handler.indexOf("await transcriptActor("), refusal = handler.indexOf('if ("response" in access) return access.response;');
    assert.ok(guard >= 0 && refusal > guard, `${file}: no guard`);
    for (const reach of ["transcriptFileFromRequest(request)", "jsonBody(request)", "transcriptUploadDeps()", "transcriptIntakeDeps()"]) {
      const at = handler.indexOf(reach);
      assert.ok(at < 0 || at > refusal, `${file}: ${reach} before the guard`);
    }
    // The actor comes from the session and the transcript from the address, never from the body.
    assert.ok(handler.includes("...access.actor"), file);
    assert.equal(/body\.(actor_user_id|transcript_id|brand_id)/u.test(handler), false, file);
  }
  const guard = readFileSync(path.resolve(import.meta.dirname, "engagement-api.ts"), "utf8");
  const actor = guard.slice(guard.indexOf("export async function transcriptActor"), guard.indexOf("export function notFound"));
  assert.match(actor, /if \(!session\) return \{ response: unauthorized\(/u);
  assert.match(actor, /if \(appSessionAudience\(session\.appUser\) !== "team"\) return \{ response: forbidden\(\) \}/u);
});

test("an upload is never held beyond the size a call may have, whatever it declares", async () => {
  const form = (bytes: Uint8Array, field = "file") => {
    const body = new FormData();
    body.append(field, new File([bytes as unknown as BlobPart], "llamada.txt", { type: "text/plain" }));
    return body;
  };
  const sent = await transcriptFileFromRequest(new Request("http://studio.test/upload", { method: "POST", body: form(call) }));
  assert.deepEqual([sent.name, sent.size], ["llamada.txt", call.byteLength]);
  assert.deepEqual(new Uint8Array(await sent.arrayBuffer()), new Uint8Array(call));

  // A declared size above the limit is refused without reading the body.
  let offered = 0;
  const declared = new Request("http://studio.test/upload", {
    method: "POST", headers: { "content-length": String(TRANSCRIPT_UPLOAD_MAX_BYTES + 1), "content-type": "multipart/form-data; boundary=x" },
    body: new ReadableStream({ pull(controller) { offered += 1; controller.enqueue(new Uint8Array(8)); } }), duplex: "half"
  } as RequestInit);
  // A stream offers its first piece by itself; anything after that would be this code asking for more.
  await new Promise((resolve) => setTimeout(resolve, 0));
  const before = offered;
  await refuses(transcriptFileFromRequest(declared), "transcript_too_large", 413);
  assert.equal(offered, before);

  // A body that declares nothing is dropped at the byte that passes the limit, not after it has all arrived.
  let pulled = 0;
  const endless = new Request("http://studio.test/upload", {
    method: "POST", headers: { "content-type": "multipart/form-data; boundary=x" },
    body: new ReadableStream({ pull(controller) { pulled += 1; controller.enqueue(new Uint8Array(1024)); } }), duplex: "half"
  } as RequestInit);
  await refuses(transcriptFileFromRequest(endless, 4096), "transcript_too_large", 413);
  assert.ok(pulled >= 5 && pulled < 32, String(pulled));

  // No file, a file under another name, or something that is not a form.
  await refuses(transcriptFileFromRequest(new Request("http://studio.test/upload", { method: "POST" })), "transcript_file_required", 400);
  await refuses(transcriptFileFromRequest(new Request("http://studio.test/upload", { method: "POST", body: form(call, "other") })), "transcript_file_required", 400);
  await refuses(transcriptFileFromRequest(new Request("http://studio.test/upload", { method: "POST", body: "{}" })), "transcript_file_required", 400);
});

test("a paid reading needs its key and the cost that was shown", () => {
  const run = readFileSync(path.join(ROUTES, "[transcriptId]/intake/route.ts"), "utf8");
  assert.match(run, /if \(idempotency_key\.length < 8 \|\| idempotency_key\.length > 200\) return Response\.json\(\{ error: "idempotency_key_required" \}, \{ status: 400 \}\);/u);
  assert.match(run, /if \(!Number\.isInteger\(body\.cap_micro_usd\)\) return Response\.json\(\{ error: "agent_estimate_required" \}, \{ status: 422 \}\);/u);
  assert.match(run, /accepted_cap_micro_usd: body\.cap_micro_usd as number/u);
  // The estimate spends nothing: it never reaches the function that makes the paid call.
  const estimate = readFileSync(path.join(ROUTES, "[transcriptId]/intake/estimate/route.ts"), "utf8");
  assert.equal(estimate.includes("runTranscriptIntake"), false);
});
