import { createHash } from "node:crypto";

import type { BrandCallTranscriptV1 } from "@noisia/db";

import { inspectTranscriptPdf, TRANSCRIPT_MAX_BYTES, transcriptObjectKeys } from "@/lib/engagements/transcript-storage";
import { normalizeTranscript, TRANSCRIPT_MAX_CHARS } from "@/lib/engagements/transcript-to-intake";

/**
 * Receives the file of a call and keeps it privately: the file itself, and
 * the text that can be read from it. Two kinds of file are understood, told
 * apart by their bytes and never by their name: a PDF, and plain text.
 *
 * Nothing is sent to anyone here and nothing is spent. Reading a PDF needs a
 * reader; where none is given a PDF is refused before anything is kept.
 */

export const TRANSCRIPT_TEXT_MAX_BYTES = 2 * 1024 * 1024;
/** The most a request that carries a file may weigh: the largest file, and room for the form's own wrapping around it. */
export const TRANSCRIPT_UPLOAD_MAX_BYTES = TRANSCRIPT_MAX_BYTES + 64 * 1024;

export class TranscriptUploadError extends Error {
  constructor(readonly code: "transcript_empty" | "transcript_file_required" | "transcript_not_text" | "transcript_pdf_unsupported"
    | "transcript_too_large" | "transcript_too_long", readonly status = 422) {
    super(code);
    this.name = "TranscriptUploadError";
  }
}
const fail = (code: TranscriptUploadError["code"], status = 422): never => { throw new TranscriptUploadError(code, status); };

export type TranscriptPdfReading = { page_count: number; text: string };

export type TranscriptUploadDeps = {
  /** Refuses whoever may not upload. Called before anything is stored. */
  authorize(actor_user_id: string): Promise<void>;
  newId(): string;
  /** Told when a file was stored and could not be recorded: an object nothing points at. The key only, never the content. */
  orphaned(storage_key: string): void;
  put(args: { body: Uint8Array | string; contentType: "application/pdf" | "text/plain; charset=utf-8"; key: string }): Promise<void>;
  /** The text of a PDF and its number of pages. Absent where no reader is given. It must leave the bytes it is handed intact. */
  readPdf?: (bytes: Uint8Array) => Promise<TranscriptPdfReading>;
  recordText(args: { actor_user_id: string; page_count: number | null; text: { chars: number; storage_key: string } | null; transcript_id: string }): Promise<BrandCallTranscriptV1>;
  register(args: { actor_user_id: string; file_name: unknown; id: string; sha256: string; size_bytes: number; storage_key: string }): Promise<BrandCallTranscriptV1>;
};

/** What the screen is told about a transcript. Where it is stored is never part of it. */
export type TranscriptUploadResult = {
  file_name: string; id: string; page_count: number | null; size_bytes: number; status: BrandCallTranscriptV1["status"]; text_chars: number | null;
};
const shown = (row: BrandCallTranscriptV1): TranscriptUploadResult => ({
  id: row.id, file_name: row.file_name, status: row.status, size_bytes: row.size_bytes, page_count: row.page_count, text_chars: row.text_chars
});

/**
 * The file of an upload: the one field `file` of a form. The body is never
 * held beyond the limit: a declared size above it is refused unread, and a
 * body that declares none, or lies, is dropped at the byte that passes it.
 */
export async function transcriptFileFromRequest(request: Request, limit = TRANSCRIPT_UPLOAD_MAX_BYTES): Promise<File> {
  const declared = Number(request.headers.get("content-length") ?? Number.NaN);
  if (Number.isFinite(declared) && declared > limit) fail("transcript_too_large", 413);
  const reader = request.body?.getReader();
  if (!reader) return fail("transcript_file_required", 400);
  const chunks: Uint8Array[] = [];
  for (let size = 0; ;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel().catch(() => undefined);
      return fail("transcript_too_large", 413);
    }
    chunks.push(value);
  }
  const form = await new Request("http://upload.invalid/", {
    method: "POST", headers: { "content-type": request.headers.get("content-type") ?? "" }, body: Buffer.concat(chunks)
  }).formData().catch(() => null);
  const file = form?.get("file");
  return file instanceof File ? file : fail("transcript_file_required", 400);
}

const isPdf = (bytes: Uint8Array) => Buffer.from(bytes.subarray(0, 1024)).toString("latin1").includes("%PDF-");

/** The bytes as text, if that is what they are: valid UTF-8 with no control characters a person would not type. */
export function transcriptTextFromBytes(bytes: Uint8Array) {
  if (bytes.byteLength === 0) fail("transcript_empty");
  if (bytes.byteLength > TRANSCRIPT_TEXT_MAX_BYTES) fail("transcript_too_large", 413);
  let decoded: string;
  try {
    decoded = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return fail("transcript_not_text");
  }
  if (/[\u0000-\u0008\u000B\u000E-\u001F\u007F]/u.test(decoded)) fail("transcript_not_text");
  const text = normalizeTranscript(decoded.replace(/\f/gu, "\n"));
  if (!text) fail("transcript_empty");
  // A call longer than the agent can be shown is refused here, whole, rather than kept and never read.
  if (text.length > TRANSCRIPT_MAX_CHARS) fail("transcript_too_long");
  return text;
}

/** Records a stored file. If that fails the file stays in storage with nothing pointing at it, and that is said before the failure goes on. */
async function recorded<T>(storage_key: string, deps: TranscriptUploadDeps, register: () => Promise<T>) {
  try {
    return await register();
  } catch (error) {
    deps.orphaned(storage_key);
    throw error;
  }
}

export async function uploadTranscript(args: { actor_user_id: string; bytes: Uint8Array; file_name: unknown }, deps: TranscriptUploadDeps): Promise<TranscriptUploadResult> {
  await deps.authorize(args.actor_user_id);
  const id = deps.newId(), keys = transcriptObjectKeys(id);

  if (!isPdf(args.bytes)) {
    const text = transcriptTextFromBytes(args.bytes);
    // A text file is its own text: one object, kept as it was read.
    await deps.put({ key: keys.text, body: text, contentType: "text/plain; charset=utf-8" });
    await recorded(keys.text, deps, () => deps.register({
      actor_user_id: args.actor_user_id, id, file_name: args.file_name, storage_key: keys.text, size_bytes: args.bytes.byteLength,
      sha256: `sha256:${createHash("sha256").update(args.bytes).digest("hex")}`
    }));
    return shown(await deps.recordText({ actor_user_id: args.actor_user_id, transcript_id: id, page_count: null, text: { chars: text.length, storage_key: keys.text } }));
  }

  const file = inspectTranscriptPdf(args.bytes);
  if (!deps.readPdf) return fail("transcript_pdf_unsupported", 415);
  // The file is read before it is kept. One that cannot be read at all, or has no text, is a scan or a damaged
  // file: it is kept and recorded as having no text. One that is too long is refused whole, like a text file.
  const reading = await deps.readPdf(args.bytes).catch((error: unknown) => {
    if (error instanceof TranscriptUploadError) throw error;
    return null;
  });
  const text = reading ? normalizeTranscript(reading.text) : "";
  if (text.length > TRANSCRIPT_MAX_CHARS) fail("transcript_too_long");
  const page_count = reading && Number.isInteger(reading.page_count) && reading.page_count > 0 ? reading.page_count : null;
  await deps.put({ key: keys.pdf, body: args.bytes, contentType: "application/pdf" });
  await recorded(keys.pdf, deps, () => deps.register({ actor_user_id: args.actor_user_id, id, file_name: args.file_name, storage_key: keys.pdf, ...file }));
  if (!text) return shown(await deps.recordText({ actor_user_id: args.actor_user_id, transcript_id: id, page_count, text: null }));
  await deps.put({ key: keys.text, body: text, contentType: "text/plain; charset=utf-8" });
  return shown(await deps.recordText({ actor_user_id: args.actor_user_id, transcript_id: id, page_count, text: { chars: text.length, storage_key: keys.text } }));
}
