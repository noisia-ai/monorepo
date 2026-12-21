import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
require("tsx/cjs");
const { syntheticDocument, syntheticRefs, syntheticResolvedPage, syntheticResolvedStories,
  studyDocumentSchema, resolvedPageSchema, resolvedStoriesSchema, assertClientSafe } =
  require("../../apps/studio/src/lib/study-spec/index.ts");

test("the published study survives the JSON boundary without private evidence", () => {
  const roundTrip = value => JSON.parse(JSON.stringify(value));
  assert.deepEqual(studyDocumentSchema.parse(roundTrip(syntheticDocument)), syntheticDocument);
  assert.throws(() => assertClientSafe(roundTrip(syntheticRefs)));
  for (const [schema, expected] of [[resolvedPageSchema, syntheticResolvedPage], [resolvedStoriesSchema, syntheticResolvedStories]]) {
    const payload = roundTrip(expected);
    assertClientSafe(payload);
    assert.deepEqual(schema.parse(payload), expected);
  }
});

test("a verified quote becomes an offline, anonymous PNG for the study asset store", async () => {
  const { anonymousExcerpt } = require("../../infrastructure/db/study-book/data-capture.ts");
  const { cardDocument, paintQuote } = require("../../apps/studio/src/lib/study-data/capture.ts");
  const { validArtworkPng } = require("../../apps/studio/src/lib/study-page/embed.ts");
  const { mkdir, writeFile } = await import("node:fs/promises");
  const { join } = await import("node:path");
  const root = join(process.env.RUNNER_TEMP || ".data", "studio-ui");
  await mkdir(root, { recursive: true });
  const text = anonymousExcerpt(
    "El pedido llegó a tiempo. Ana Ejemplo @ana_cuenta ana+tag@example.invalid +52 55 1234 5678 https://example.invalid/avatar",
    "Ana Ejemplo",
  );
  assert.doesNotMatch(text, /ana|ejemplo|@|1234|https:|example/i);
  const card = { text, date: "2026-09-01", network: "Foro" };
  const html = cardDocument({ ...card, text: text + " <script>alert(1)</script>" }, "es-MX");
  assert.match(html, /script-src 'none'/);
  assert.match(html, /&lt;script&gt;/);
  assert.doesNotMatch(html, /<script|<img|<a |example\.invalid/i);
  for (const locale of ["en-US", "es-MX"]) {
    const png = await paintQuote(card, locale);
    assert.ok(validArtworkPng(png));
    assert.equal(png.readUInt32BE(16), 1080);
    assert.ok(png.readUInt32BE(20) > 200);
    await writeFile(join(root, "quote-card-" + locale + ".png"), png);
  }
});
