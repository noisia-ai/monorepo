import test from "node:test";
import assert from "node:assert/strict";
import { compileClip } from "./clip";
import { narration, recordVoice, type VoiceReceipt } from "./clip-voice";
import { command, type Reader } from "./publication";
import { socialSchema } from "./social-schema";

const manifest = {
  version: 2,
  recipe: ["cover-study", "brand-cards", "closing-light"],
  language: "en-US",
  theme: { logo: "noisia", accent: "ink", icons: "delivery" },
};
const quote = "I was running late and the door was still open.";
const reader: Reader = {
  kind: "reader",
  html: "",
  period: "2026-01-01 – 2026-01-31",
  pages: [
    {
      title: "When should a shop open?",
      text: ["12345 collected mentions"],
      links: [{ network: "Web", text: quote, date: "2026-01-23", url: "https://example.invalid/story" }],
    },
    {
      title: "Two reasons",
      text: [
        "Time",
        "First",
        "42% of directional conversation about shopping",
        "Distance",
        "Second",
        "28% of directional conversation about shopping",
      ],
    },
    { title: "Try staying open later", text: [] },
  ],
};
test("only the frozen comparison and the literal source are in the social script", () => {
  const { piece, theme, durations } = compileClip(reader, manifest);
  assert.equal(theme.accent, "ink");
  assert.equal(
    durations.reduce((a, b) => a + b),
    30,
  );
  assert.equal(piece.scenes.length, 6);
  assert.equal(piece.base.mentions, 12345);
  const comparison = piece.scenes[2];
  assert.ok(comparison?.type === "compare");
  assert.deepEqual(
    comparison.items.map((i) => i.value),
    [42, 28],
  );
  assert.equal(comparison.note?.period, reader.period);
  assert.doesNotMatch(JSON.stringify(piece), /https|html|manifest/);
  assert.throws(() =>
    socialSchema.parse({ ...piece, scenes: piece.scenes.map((s) => ({ ...s, note: undefined })) }),
  );
  assert.throws(() => compileClip({ ...reader, pages: reader.pages.slice(1) }, manifest));
  assert.throws(() =>
    compileClip(
      {
        ...reader,
        pages: reader.pages.map((p) => ({ ...p, text: p.text.map((x) => x.replace("collected", "processed")) })),
      },
      manifest,
    ),
  );
  assert.equal(command.safeParse({ op: "clip", source: "a".repeat(64), voice: true, team: true }).success, false);
});
test("narration reserves once, never reads a literal post, pads each slot and receipts every call", async () => {
  const clip = compileClip(reader, manifest);
  assert.throws(() => narration(clip, 3, 10), /voice_limit/);
  const plan = narration(clip, 3, 10000);
  const log: VoiceReceipt[] = [];
  const audio = await recordVoice(
    clip,
    plan,
    async (text) => {
      assert.equal(log[0]?.status, "dispatched");
      assert.notEqual(text, quote);
      return { pcm: Buffer.alloc(48000, 1), request: "test-" + log.length };
    },
    async (receipt) => {
      log.push(structuredClone(receipt));
    },
  );
  assert.equal(log.at(-1)?.status, "complete");
  assert.equal(log.at(-1)?.requests.length, 5);
  assert.equal(audio.length, 30 * 48000);
  assert.equal(audio[17 * 48000], 0);
  await assert.rejects(
    () =>
      recordVoice(
        clip,
        plan,
        async () => {
          throw Error("ambiguous");
        },
        async (receipt) => {
          log.push(receipt);
        },
      ),
    /voice_incomplete/,
  );
  assert.equal(log.at(-1)?.status, "unknown");
});

test("the sealed consumer quote and promotion survive the clip",()=>{
  const text="El 2x1 entra en mi presupuesto y baja el costo.";
  const pages=structuredClone(reader.pages);
  pages[0]!.links![0]!.text=text;
  pages[1]!.text[0]="Costo del 2x1 en Voyage";
  const clip=compileClip({...reader,pages},manifest);
  assert.ok(clip.piece.scenes.some(scene=>scene.type==="quote"&&scene.text===text));
});
