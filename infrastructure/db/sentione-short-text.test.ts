import assert from "node:assert/strict";
import crypto from "node:crypto";
import test from "node:test";
import { createSignalSentioneCsvIngester, SENTIONE_CSV_47_HEADERS_V1 } from "./sentione-csv-ingest";

type SavedRow = Record<string, unknown>;
/** An import into a local sink: no database and no provider. */
async function importRows(texts: string[]) {
  const saved: SavedRow[] = [];
  const pool = { async query(sql: string, params: unknown[] = []) {
    if (sql.includes("INSERT INTO mentions (")) {
      const columns = sql.match(/INSERT INTO mentions \(([^)]+)\)/u)![1]!.split(",").map(s => s.trim()), rows: SavedRow[] = [];
      for (let offset = 0; offset < params.length; offset += columns.length) {
        const row = Object.fromEntries(columns.map((name, index) => [name, params[offset + index]]));
        saved.push(row); rows.push(row);
      }
      return { rows };
    }
    if (sql.includes("FROM mentions mention")) {
      const hashes = new Set(params[2] as string[]), ids = new Set(params[3] as string[]);
      return { rows: saved.filter(row => hashes.has(row.text_hash as string) || ids.has(row.provider_record_id as string)) };
    }
    return { rows: [] };
  } };
  const headers = [...SENTIONE_CSV_47_HEADERS_V1], quote = (value: string) => `"${value.replace(/"/gu, '""')}"`;
  const bytes = new TextEncoder().encode(`${headers.join(";")}\r\n${texts.map((text, n) => headers.map(header =>
    quote(header === "Created" ? "2026-08-01T12:00:00Z" : header === "id" ? `short-${n}` : header === "Content of posts" ? text : "")).join(";")).join("\r\n")}\r\n`);
  let sent = false;
  const result = await createSignalSentioneCsvIngester(pool as never).ingestSentioneCsvStream({
    workspaceId: crypto.randomUUID(), dataSourceId: crypto.randomUUID(), importBatchId: crypto.randomUUID(), sourceFileName: "short.csv",
    tuning: { chunkSize: 50, insertConcurrency: 1 },
    stream: new ReadableStream<Uint8Array>({ pull(controller) { if (sent) controller.close(); else { sent = true; controller.enqueue(bytes); } } }),
  });
  return { ...result, saved: saved.map(row => ({ text: row.text_clean as string, status: row.inclusion_status as string, reason: row.exclusion_reason as string | null,
    flags: JSON.parse(row.quality_flags as string) as Record<string, boolean>, quality: row.quality_score as number })) };
}

test("every nonempty short reply is included, independent of vocabulary and script", async () => {
  const texts = ["a", "😊", "sí", "#sol", "東京", "x".repeat(14), "q".repeat(15), "🙂".repeat(20),
    "https://example.invalid", "y".repeat(29), "z".repeat(30)];
  const result = await importRows(texts);
  assert.deepEqual(result.stats, { record_count: 11, included_count: 11, excluded_count: 0, duplicate_count: 0 });
  for (const row of result.saved) {
    assert.equal(row.status, "included");
    assert.equal(row.reason, null);
    assert.equal(row.quality, 7);
    assert.equal(row.flags.short_text, Array.from(row.text).length < 30);
    assert.equal("text_under_30_chars" in row.flags, false);
  }
  assert.equal(result.metrics.short_admitted, 10);
});

test("no content is distinct from short content, and deduplication still applies", async () => {
  const result = await importRows(["   ", "sí", "  SÍ "]);
  assert.deepEqual(result.stats, { record_count: 3, included_count: 1, excluded_count: 1, duplicate_count: 1 });
  assert.equal(result.saved.find(row => !row.text)?.reason, "missing_text");
  assert.equal(result.metrics.short_admitted, 1);
});
