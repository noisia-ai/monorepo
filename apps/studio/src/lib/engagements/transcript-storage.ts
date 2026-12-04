import { createHash } from "node:crypto";

/**
 * Where the PDF of a call and its extracted text are kept: a private bucket
 * of their own, written and read only by the server with the service key.
 * Nothing here makes a public link, and nothing touches the local disk.
 */

export const TRANSCRIPT_MAX_BYTES = 20 * 1024 * 1024;

export class TranscriptStorageError extends Error {
  constructor(readonly code: "transcript_storage_unconfigured" | "transcript_storage_failed" | "transcript_not_pdf" | "transcript_too_large" | "transcript_empty",
    readonly status = 502) {
    super(code);
    this.name = "TranscriptStorageError";
  }
}

export type TranscriptStorageDeps = { env?: Record<string, string | undefined>; fetch?: typeof fetch };

/** The bucket is named by its own variable. There is no fallback: transcripts never land in a bucket meant for something else. */
export function resolveTranscriptStorage(env: Record<string, string | undefined> = process.env) {
  const baseUrl = env.SUPABASE_URL?.trim().replace(/\/$/u, ""), serviceRoleKey = env.SUPABASE_SERVICE_ROLE_KEY?.trim(),
    bucket = env.SUPABASE_STORAGE_BUCKET_TRANSCRIPTS?.trim();
  if (!baseUrl || !serviceRoleKey || !bucket || !/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/u.test(bucket)) {
    throw new TranscriptStorageError("transcript_storage_unconfigured", 503);
  }
  return { baseUrl, serviceRoleKey, bucket };
}

/** The keys of a transcript's two objects. They are built from its id alone, never from the file name. */
export function transcriptObjectKeys(transcript_id: string) {
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u.test(transcript_id)) throw new TranscriptStorageError("transcript_storage_failed", 500);
  return { pdf: `transcripts/${transcript_id}/call.pdf`, text: `transcripts/${transcript_id}/call.txt` };
}

/** Whether these bytes are a PDF small enough to keep, and their hash. The check reads the file itself, not its name or declared type. */
export function inspectTranscriptPdf(bytes: Uint8Array) {
  if (bytes.byteLength === 0) throw new TranscriptStorageError("transcript_empty", 422);
  if (bytes.byteLength > TRANSCRIPT_MAX_BYTES) throw new TranscriptStorageError("transcript_too_large", 413);
  // A PDF starts with "%PDF-", allowing for a little leading junk as readers do.
  const head = Buffer.from(bytes.subarray(0, 1024)).toString("latin1");
  if (!head.includes("%PDF-")) throw new TranscriptStorageError("transcript_not_pdf", 422);
  return { size_bytes: bytes.byteLength, sha256: `sha256:${createHash("sha256").update(bytes).digest("hex")}` };
}

const path = (value: string) => value.split("/").map(encodeURIComponent).join("/");

export async function putTranscriptObject(args: { body: Uint8Array | string; contentType: "application/pdf" | "text/plain; charset=utf-8"; key: string },
  deps: TranscriptStorageDeps = {}) {
  const storage = resolveTranscriptStorage(deps.env);
  const response = await (deps.fetch ?? fetch)(`${storage.baseUrl}/storage/v1/object/${path(storage.bucket)}/${path(args.key)}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${storage.serviceRoleKey}`, apikey: storage.serviceRoleKey, "Content-Type": args.contentType, "x-upsert": "false" },
    body: typeof args.body === "string" ? args.body : Buffer.from(args.body)
  }).catch(() => null);
  if (!response?.ok) throw new TranscriptStorageError("transcript_storage_failed");
}

export async function getTranscriptObject(key: string, deps: TranscriptStorageDeps = {}) {
  const storage = resolveTranscriptStorage(deps.env);
  const response = await (deps.fetch ?? fetch)(`${storage.baseUrl}/storage/v1/object/${path(storage.bucket)}/${path(key)}`, {
    headers: { Authorization: `Bearer ${storage.serviceRoleKey}`, apikey: storage.serviceRoleKey }
  }).catch(() => null);
  if (!response?.ok) throw new TranscriptStorageError("transcript_storage_failed");
  return new Uint8Array(await response.arrayBuffer());
}
