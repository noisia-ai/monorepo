import { TranscriptUploadError, type TranscriptPdfReading } from "@/lib/engagements/transcript-upload-service";

/**
 * Reads the text of a PDF on the server, with `unpdf`. Nothing leaves the
 * server and no image is drawn: only the text layer is read, so a scan comes
 * back with no text.
 *
 * The reader is loaded when the first PDF arrives, not when the app starts.
 */

/**
 * A call of an hour is some twenty pages, so this is about ten hours of talk.
 * Past it a file is not a call transcript, and reading it would hold the
 * server for seconds: the reader works on the same thread as everything else.
 */
export const TRANSCRIPT_PDF_MAX_PAGES = 200;

export async function readTranscriptPdf(bytes: Uint8Array): Promise<TranscriptPdfReading> {
  const { extractText, getDocumentProxy } = await import("unpdf");
  // The reader takes for itself the bytes it is given. It gets a copy; the file that is stored stays whole.
  const document = await getDocumentProxy(bytes.slice());
  try {
    if (document.numPages > TRANSCRIPT_PDF_MAX_PAGES) throw new TranscriptUploadError("transcript_too_long");
    const { totalPages, text } = await extractText(document, { mergePages: false });
    return { page_count: totalPages, text: text.join("\n\n") };
  } finally {
    await document.destroy().catch(() => undefined);
  }
}
