import ts from "typescript";
import { randomUUID } from "node:crypto";
import { openLimit, sealLimit } from "../api/operation-quote";
import { operationView } from "../api/operation-view";
import {pathToFileURL} from "node:url";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

import { readTranscriptPdf, TRANSCRIPT_PDF_MAX_PAGES } from "./transcript-pdf-text";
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

test("a PDF is refused, and nothing is kept, where no reader is given", async () => {
  const { deps, log, stored } = harness();
  await refuses(uploadTranscript({ actor_user_id: "actor", bytes: pdf, file_name: "call.pdf" }, deps), "transcript_pdf_unsupported", 415);
  assert.deepEqual([log, stored.size], [["authorize"], 0]);
  // The real wiring gives the reader, and the app leaves the reader's package unbundled on the server.
  const wiring = readFileSync(path.resolve(import.meta.dirname, "transcript-intake-deps.ts"), "utf8");
  const upload = wiring.slice(wiring.indexOf("export function transcriptUploadDeps"), wiring.indexOf("export async function transcriptIntakeDeps"));
  assert.match(upload, /readPdf: \(bytes\) => readTranscriptPdf\(bytes\),/u);
  const config = await import(pathToFileURL(path.resolve(import.meta.dirname, "../../../next.config.mjs")).href);
  assert.ok(config.default("phase-production-build").serverExternalPackages.includes("unpdf"));
  // The reader is one exact version, not a range.
  const manifest = JSON.parse(readFileSync(path.resolve(import.meta.dirname, "../../../package.json"), "utf8"));
  assert.equal(manifest.dependencies.unpdf, "1.7.0");
});

/** A PDF of one page per list of lines, written by hand: text only, no font file, every offset counted. */
function writtenPdf(pages: string[][]) {
  const objects: string[] = ["<< /Type /Catalog /Pages 2 0 R >>", "", "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"];
  const kids: string[] = [];
  for (const lines of pages) {
    const stream = `BT /F1 12 Tf 72 720 Td 14 TL ${lines.map((line) => `(${line.replace(/[\\()]/gu, "\\$&")}) Tj T*`).join(" ")} ET`;
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${objects.length + 2} 0 R /Resources << /Font << /F1 3 0 R >> >> >>`);
    kids.push(`${objects.length} 0 R`);
    objects.push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
  }
  objects[1] = `<< /Type /Pages /Kids [${kids.join(" ")}] /Count ${pages.length} >>`;
  let body = "%PDF-1.4\n";
  const offsets = objects.map((object, index) => { const at = body.length; body += `${index + 1} 0 obj\n${object}\nendobj\n`; return at; });
  const xref = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("")}`;
  return new TextEncoder().encode(`${body}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
}

test("the real reader gets the text of a PDF page by page and leaves the file it was handed whole", async () => {
  // Two pages of the invented call. No company, brand or person in it is real.
  const file = writtenPdf([["Cliente: Freidora Uno es nuestra freidora de aire.", "Noisia: Entendido, la marca es Freidora Uno."], ["Cliente: Competimos con Kitchen Co y Fry House."]]);
  const before = file.slice();
  const reading = await readTranscriptPdf(file);
  assert.equal(reading.page_count, 2);
  assert.equal(reading.text, "Cliente: Freidora Uno es nuestra freidora de aire.\nNoisia: Entendido, la marca es Freidora Uno.\n\nCliente: Competimos con Kitchen Co y Fry House.");
  // The reader takes the bytes it is given for itself. The upload still has to store and hash the file afterwards.
  assert.deepEqual(file, before);

  // The whole upload with the real reader: read first, then the file, its record, its text.
  const { deps, log, registered, stored } = harness({ readPdf: readTranscriptPdf });
  const result = await uploadTranscript({ actor_user_id: "actor", bytes: file, file_name: "llamada.pdf" }, deps);
  assert.deepEqual(log, ["authorize", `put:transcripts/${ID}/call.pdf`, "register", `put:transcripts/${ID}/call.txt`, "text"]);
  assert.deepEqual(stored.get(`transcripts/${ID}/call.pdf`)!.body, before);
  assert.equal(registered[0]!.sha256, `sha256:${createHash("sha256").update(before).digest("hex")}`);
  assert.deepEqual([result.status, result.page_count, result.text_chars], ["text_ready", 2, reading.text.length]);
});

test("a PDF with no text, or one that is not really a PDF, is kept as having none; one too long is refused whole", async () => {
  // A page with nothing written on it, as a scan is to the reader.
  assert.equal((await readTranscriptPdf(writtenPdf([[]]))).text.trim(), "");
  const scan = harness({ readPdf: readTranscriptPdf });
  const kept = await uploadTranscript({ actor_user_id: "actor", bytes: writtenPdf([[]]), file_name: "escaneo.pdf" }, scan.deps);
  assert.deepEqual(scan.log, ["authorize", `put:transcripts/${ID}/call.pdf`, "register", "no_text"]);
  assert.deepEqual([kept.status, kept.page_count, kept.text_chars], ["no_text", 1, null]);
  // Bytes that start like a PDF and are not one.
  await assert.rejects(readTranscriptPdf(pdf));
  const broken = harness({ readPdf: readTranscriptPdf });
  assert.equal((await uploadTranscript({ actor_user_id: "actor", bytes: pdf, file_name: "roto.pdf" }, broken.deps)).status, "no_text");

  // More pages than any call has: refused before a page is read, and nothing is stored.
  const thick = writtenPdf(Array.from({ length: TRANSCRIPT_PDF_MAX_PAGES + 1 }, () => ["x"]));
  await refuses(readTranscriptPdf(thick), "transcript_too_long", 422);
  const long = harness({ readPdf: readTranscriptPdf });
  await refuses(uploadTranscript({ actor_user_id: "actor", bytes: thick, file_name: "libro.pdf" }, long.deps), "transcript_too_long", 422);
  assert.deepEqual([long.log, long.stored.size], [["authorize"], 0]);
  // More text than the agent can be shown, in few pages: the same.
  const dense = harness({ readPdf: async () => ({ page_count: 3, text: "palabra ".repeat(TRANSCRIPT_MAX_CHARS / 8 + 1) }) });
  await refuses(uploadTranscript({ actor_user_id: "actor", bytes: pdf, file_name: "denso.pdf" }, dense.deps), "transcript_too_long", 422);
  assert.deepEqual([dense.log, dense.stored.size], [["authorize"], 0]);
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
  assert.equal(files.length, 4);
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

test("a paid reading requires an actor-bound preview, transcript, kind and key", async () => {
  process.env.KINDE_CLIENT_SECRET = randomUUID();
  let runs = 0;
  const bindings = {
    openLimit, sealLimit, operationView, transcriptIntakeDeps: async () => ({}),
    transcriptActor: async () => ({ actor: { actor_user_id: "member" }, transcriptId: "call" }),
    jsonBody: (request: Request) => request.json(), engagementResponse: async (work: () => Promise<unknown>) => Response.json(await work()),
    estimateTranscriptIntake: async () => ({ allowed: true, cap_micro_usd: 18123 }),
    runTranscriptIntake: async (args: { accepted_cap_micro_usd: number }) => {
      runs++;
      assert.equal(args.accepted_cap_micro_usd, 18123);
      return { cost_micro_usd: 17821, replayed: false };
    }
  };
  function route(name: string) {
    const source = readFileSync(path.join(ROUTES, "[transcriptId]/intake", name, "route.ts"), "utf8");
    const exports: Record<string, unknown> = {};
    new Function("require", "exports", ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
    }).outputText)(() => bindings, exports);
    return exports.POST as (request: Request, context: object) => Promise<Response>;
  }
  const send = (path: string, body: object, key = "original-key") => route(path)(new Request("https://studio.invalid",
    { method: "POST", headers: { "Idempotency-Key": key }, body: JSON.stringify(body) }), {});
  const preview = await (await send("estimate", { kind: "one" })).json();
  assert.ok(preview.reference);
  assert.equal(preview.cap_micro_usd, undefined);
  assert.equal((await send("", { kind: "one", reference: preview.reference }, "")).status, 400);
  assert.equal((await send("", { kind: "one", cap_micro_usd: 10000 })).status, 422);
  assert.equal((await send("", { kind: "two", reference: preview.reference })).status, 422);
  assert.equal(runs, 0);
  assert.deepEqual(await (await send("", { kind: "one", reference: preview.reference })).json(), { replayed: false });
  assert.equal(runs, 1);
});
