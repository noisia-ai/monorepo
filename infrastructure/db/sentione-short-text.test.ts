import assert from "node:assert/strict";
import crypto from "node:crypto";
import test from "node:test";
import { createSignalSentioneCsvIngester, SENTIONE_CSV_47_HEADERS_V1 } from "./sentione-csv-ingest";
import { loadSentioneShortTextTermsV1, sentioneShortTextAdmittedV1, SENTIONE_SHORT_TEXT_RULE_V1 } from "./sentione-short-text";

const terms = ["seltzer", "sparkling water"];

test("a short text is kept when it is long enough and names a term of the category outside a link", () => {
  assert.deepEqual([SENTIONE_SHORT_TEXT_RULE_V1.short_min_chars, SENTIONE_SHORT_TEXT_RULE_V1.min_chars], [15, 30]);
  // The edge: fourteen characters are not enough, fifteen are.
  assert.equal("seltzer is bad".length, 14);
  assert.equal(sentioneShortTextAdmittedV1("seltzer is bad", terms), false);
  assert.equal("seltzer is bad!".length, 15);
  assert.equal(sentioneShortTextAdmittedV1("seltzer is bad!", terms), true);
  // The rule is only for texts under the minimum: from thirty characters on a text was never excluded for its length.
  assert.equal(sentioneShortTextAdmittedV1("seltzer is overrated, honestly", terms), false);
  assert.equal("seltzer is overrated, honestly".length, 30);
  // Long enough without a term, or with a word that only contains one, is still excluded.
  assert.equal(sentioneShortTextAdmittedV1("that is so bad, lol", terms), false);
  assert.equal(sentioneShortTextAdmittedV1("seltzers are bad lol", terms), false);
  // A term of several words, and a term written with other accents or case.
  assert.equal(sentioneShortTextAdmittedV1("Sparkling-Water, no", terms), true);
  assert.equal(sentioneShortTextAdmittedV1("SÉLTZER otra vez no", terms), true);
});

test("a term that only appears in a link does not keep a short text", () => {
  assert.equal(sentioneShortTextAdmittedV1("https://shop.example/seltzer", terms), false);
  assert.equal(sentioneShortTextAdmittedV1("look www.seltzer.example/x", terms), false);
  assert.equal(sentioneShortTextAdmittedV1("mira https://t.co/seltzer ya", terms), false);
  // In the text and in a link: the text names it.
  assert.equal(sentioneShortTextAdmittedV1("seltzer https://t.co/abc12", terms), true);
});

test("a term and emojis are a text: the length is that of the text as it came", () => {
  const text = "seltzer 😍😍😍😍";
  assert.ok(text.length >= 15 && text.length < 30);
  assert.equal(sentioneShortTextAdmittedV1(text, terms), true);
  // Fewer emojis and it is under fifteen.
  assert.equal(sentioneShortTextAdmittedV1("seltzer 😍😍", terms), false);
});

test("a hashtag or a handle that is the term names it; a longer tag that contains it does not", () => {
  assert.equal(sentioneShortTextAdmittedV1("#seltzer all day long", terms), true);
  assert.equal(sentioneShortTextAdmittedV1("ok #sparkling_water ok", terms), true);
  assert.equal(sentioneShortTextAdmittedV1("@seltzer thanks a lot", terms), true);
  assert.equal(sentioneShortTextAdmittedV1("#seltzerlovers unite!", terms), false);
});

test("without terms nothing short is kept", () => {
  for (const none of [[], null, undefined, ["", "  "]]) assert.equal(sentioneShortTextAdmittedV1("seltzer is bad!", none as never), false);
});

test("the terms are the stored lexicon of the brand's category with its revision, and a brand without one has neither", async () => {
  const asked: Array<{ sql: string; params: unknown[] }> = [];
  const store = (rows: unknown[]) => ({ query: async (sql: string, params: unknown[]) => { asked.push({ sql, params }); return { rows }; } }) as never;
  const created = new Date("2026-12-05T10:00:00.000Z");
  assert.deepEqual(await loadSentioneShortTextTermsV1(store([{ revision: 4, lexicon_terms: [" seltzer ", "", "sparkling water"] }]), "w-1", created),
    { terms: ["seltzer", "sparkling water"], policy_revision: 4 });
  // The lexicon is the one stored when the import was created: an import taken up again after an edit of the lexicon
  // reads the same revision as its first attempt, so one import never keeps short texts under two lexicons.
  assert.match(asked[0]!.sql, /^SELECT revision,lexicon_terms FROM signal_mass_labeling_study_policies WHERE workspace_id=\$1 AND created_at<=\$2::timestamptz ORDER BY revision DESC LIMIT 1$/u);
  assert.deepEqual(asked[0]!.params, ["w-1", "2026-12-05T10:00:00.000Z"]);
  await loadSentioneShortTextTermsV1(store([]), "w-1", "2026-12-05 10:00:00+00");
  assert.deepEqual(asked[1]!.params, ["w-1", "2026-12-05 10:00:00+00"]);
  assert.deepEqual(await loadSentioneShortTextTermsV1(store([]), "w-1", created), { terms: [], policy_revision: null });
  // A stored lexicon with no terms is still a revision: the import says which lexicon kept nothing.
  assert.deepEqual(await loadSentioneShortTextTermsV1(store([{ revision: "2", lexicon_terms: [] }]), "w-1", created), { terms: [], policy_revision: 2 });
});

type SavedRow = Record<string, unknown>;
/** An import into a local sink: no database and no provider. */
async function importRows(texts: string[], shortText?: { terms: string[]; policy_revision: number | null }) {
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
    tuning: { chunkSize: 50, insertConcurrency: 1 }, ...(shortText ? { shortText } : {}),
    stream: new ReadableStream<Uint8Array>({ pull(controller) { if (sent) controller.close(); else { sent = true; controller.enqueue(bytes); } } }),
  });
  return { ...result, saved: saved.map(row => ({ text: row.text_clean as string, status: row.inclusion_status as string, reason: row.exclusion_reason as string | null,
    flags: JSON.parse(row.quality_flags as string) as Record<string, boolean>, quality: row.quality_score as number })) };
}
const texts = [
  "seltzer is bad",                       // 14 characters, with the term: too short for anything
  "seltzer is bad!",                      // 15, with the term
  "that is so bad, lol",                  // short, no term
  "https://shop.example/seltzer",         // the term only in a link
  "#seltzer all day long",                // the term as a hashtag
  "A long enough text that never names the category at all.",
];

test("an import with the terms of the category keeps the short texts that name it, and its receipt says how many", async () => {
  const result = await importRows(texts, { terms, policy_revision: 3 });
  assert.deepEqual(result.saved.map(row => row.status), ["excluded", "included", "excluded", "excluded", "included", "included"]);
  assert.deepEqual(result.saved.map(row => row.reason), ["text_under_30_chars", null, "text_under_30_chars", "text_under_30_chars", null, null]);
  // A kept short text says why it is there; every other row is flagged as it always was.
  assert.deepEqual(result.saved.map(row => row.flags.short_admitted ?? false), [false, true, false, false, true, false]);
  assert.deepEqual(result.saved.map(row => row.flags.text_under_30_chars), [true, false, true, true, false, false]);
  assert.deepEqual(result.saved.map(row => row.quality), [2, 7, 2, 2, 7, 7]);
  assert.deepEqual(result.stats, { record_count: 6, included_count: 3, excluded_count: 3, duplicate_count: 0 });
  // The receipt says how many, and which revision of the lexicon decided it.
  assert.deepEqual([result.metrics.short_admitted, result.metrics.short_text_policy_revision], [2, 3]);
  // With terms and nothing short to keep, the receipt says zero rather than nothing.
  const none = (await importRows([texts[5]!, texts[2]!], { terms, policy_revision: 3 })).metrics;
  assert.deepEqual([none.short_admitted, none.short_text_policy_revision], [0, 3]);
});

test("an import of a brand without a stored lexicon keeps nothing short and says there was no lexicon", async () => {
  const result = await importRows(texts, { terms: [], policy_revision: null });
  assert.deepEqual(result.saved.map(row => row.status), ["excluded", "excluded", "excluded", "excluded", "excluded", "included"]);
  assert.deepEqual([result.metrics.short_admitted, result.metrics.short_text_policy_revision], [0, null]);
});

test("an import that does not look the lexicon up excludes every text under thirty characters and reports nothing, as before", async () => {
  const result = await importRows(texts);
  assert.deepEqual(result.saved.map(row => row.status), ["excluded", "excluded", "excluded", "excluded", "excluded", "included"]);
  assert.deepEqual(result.stats, { record_count: 6, included_count: 1, excluded_count: 5, duplicate_count: 0 });
  assert.equal("short_admitted" in result.metrics, false);
  assert.equal("short_text_policy_revision" in result.metrics, false);
  assert.ok(result.saved.every(row => !("short_admitted" in row.flags)));
});
