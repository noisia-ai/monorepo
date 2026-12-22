// Offline only. Never open a provider connection, even when credentials exist.
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const source = new URL("../../docs/product/PROMPT_LOOPING/EVALUACION_AGENTES_CONVERSAN.md", import.meta.url);
export const profiles = ["alta", "fuentes", "analista", "estudio", "redactor", "cliente"];

export function cases(text = readFileSync(source, "utf8")) {
  const rows = text.split("\n").filter(line => /^\| [a-z]+-\d+ /u.test(line)).map(line => {
    const [, id, messages, criterion, end] = line.split("|").map(part => part.trim());
    const [profile] = id.split("-");
    if (!criterion || end !== "" || line.split("|").length !== 5) throw Error("Invalid row " + id);
    const turns = messages.split(" → ").map(part => {
      const [, setup, send] = /^(?:\[([^\]]+)\] )?(.+)$/u.exec(part) ?? [];
      if (!send || send.includes("[") || send.includes("]")) throw Error("Invalid turn " + id);
      return { setup: setup ?? null, send };
    });
    if (turns.length < 2) throw Error("Missing follow-up " + id);
    return { id, profile, turns, criterion };
  });
  const expected = profiles.flatMap(profile =>
    Array.from({ length: Math.max(10,rows.filter(row=>row.profile===profile).length) }, (_, i) => profile + "-" + String(i + 1).padStart(2, "0")));
  if (rows.length !== expected.length || rows.some((row, i) => row.id !== expected[i]))
    throw Error("Expected at least ten consecutive cases per profile");
  return rows;
}

export function evaluationModel(profile) {
  if (!profiles.includes(profile)) throw Error("Unknown evaluation profile");
  return profile === "redactor" || profile === "estudio" ? "claude-opus-5-5" : "claude-sonnet-5-5";
}

export function budget(rows) {
  const opus = rows.filter(row => evaluationModel(row.profile) === "claude-opus-5-5").length;
  const reviews = rows.filter(row => ["estudio", "analista"].includes(row.profile)).length * 2;
  // Arithmetic in microdollars. Editable scenario assumptions, not live pricing.
  const micro = (rows.length - opus) * (30000 * 2 + 3000 * 10)
    + opus * (30000 * 5 + 3000 * 25)
    + reviews * (12288 * 2 + 512 * 10)
    + rows.length * 2 * (5000 * 3 + 500 * 15);
  return { conversations: rows.length, judgments: rows.length * 2, reviews,
    nominalUSD: micro / 1e6, withMarginUSD: Math.ceil(micro * 13 / 100000) / 100 };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  if (process.argv.length > 3 || (process.argv[2] && process.argv[2] !== "--json"))
    throw Error("Usage: node scripts/eval/conversaciones.mjs [--json]");
  const rows = cases();
  console.log(JSON.stringify({ ...budget(rows), cases: process.argv[2] ? rows : undefined }, null, 2));
}
