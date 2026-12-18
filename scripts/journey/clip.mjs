// Offline. Build a real XL revision, project the private clip, inspect the encoded stream.
import assert from "node:assert/strict";
import { resolve, join } from "node:path";
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { require as tsRequire } from "tsx/cjs/api";
const studio = resolve("apps/studio");
const load = (name) => tsRequire(join(studio, "src/lib/study-preview", name + ".ts"), import.meta.url);
const { measure } = load("evidence");
const { renderStudy } = load("render");
const { freezeStudy, present } = load("publication");
const { compileClip } = load("clip");
const { renderClip } = load("clip-render");
const at = "2026-11-15T00:00:00Z";
const motives = ["El horario", "La distancia"].map((name, i) => {
  const verbatims = (
    i
      ? ["La tienda queda cerca de casa y puedo ir a pie.", "Prefiero una tienda que me quede de camino."]
      : [
          "Si cierran antes de que salga del trabajo, ¿cuándo voy a comprar?",
          "Me gusta pasar por la tienda después de cenar.",
        ]
  ).map((quote, j) => ({
    quote,
    url: "https://example.invalid/" + i + j,
    platform: i ? "Instagram" : "YouTube",
    published_at: at,
  }));
  return {
    motive_key: "choice" + i,
    wording: { en: { name }, es: { name } },
    layer: "personal",
    layer_record: {},
    mentions: i ? 6700 : 8400,
    mentions_with_trigger_signal: i ? 5100 : 2800,
    mentions_with_barrier_signal: i ? 1600 : 5600,
    mentions_with_tension: 0,
    by_month: [{ key: "2026-11", mentions: i ? 6700 : 8400 }],
    verbatims,
  };
});
const title = "¿Qué te hace volver a la tienda?";
const facts = measure(
  {
    output: {
      contract_version: "signal-study-output-v1",
      generated_at: at,
      subject: { name: "La tienda" },
      cut: { start_at: "2026-11-01", end_at: "2026-12-01", corpus_mentions: 24850 },
      directed: { about_the_subject: 20000 },
      motives,
    },
    questions: [title],
    collected: 24850,
    cut: "secret-cut",
    originals: motives.flatMap((m) => m.verbatims.map((v) => ({ ...v, text: v.quote }))),
  },
  "es-MX",
);
const story = {
  title,
  summary: "Prueba abrir hasta más tarde cuando la gente vuelve del trabajo.",
  chapters: motives.map(({ wording, motive_key: motive }, i) => {
    const { name } = wording.es;
    return {
      motive,
      question: 0,
      balance: i ? "trigger" : "barrier",
      finding: name + " influye en el regreso",
      interpretation: name + " cambia la rutina",
      contrast: name + " cambia el trayecto",
      limit: name + " depende del barrio",
      actions: ["Probar", "Medir", "Cambiar"].map((v) => ({ test: v + " · " + name, how: "Comparar por zonas" })),
    };
  }),
};
const edition = freezeStudy(
  renderStudy(facts, { revision: 1, accent: "teal", story, facts: facts.digest }, studio),
);
const reader = present({ kind: "reader", edition });
const clip = compileClip(reader, edition.manifest);
assert.equal(clip.piece.base.mentions, 24850);
assert.deepEqual(
  clip.piece.scenes[2].items.map((i) => i.value),
  [42, 34],
);
assert.ok(
  clip.piece.scenes[2].items.every((i) =>
    reader.pages.some((p) => p.text.some((text) => text.startsWith(i.value + "% "))),
  ),
);
assert.equal(clip.piece.scenes[3].text, motives[0].verbatims[0].quote);
assert.doesNotMatch(
  JSON.stringify(clip),
  /secret-cut|20000|8400|6700|κ|cost|sample|analizada|procesada|prompt|https:/iu,
);
const dir = process.argv[2];
const bytes = await renderClip(clip, undefined, studio);
const file = join(dir, "estudio.mp4");
writeFileSync(file, bytes);
const stream = spawnSync("ffmpeg", ["-nostdin", "-hide_banner", "-i", file, "-c", "copy", "-f", "null", "-"], {
  stdio: ["ignore", "ignore", "pipe"],
  encoding: "utf8",
}).stderr;
assert.match(stream, /Duration: 00:00:30\.00,/);
assert.match(stream, /Video: h264.*1080x1920.*30 fps/);
assert.doesNotMatch(stream, /Audio:/);
console.log("Study clip checked, bytes", bytes.length);
