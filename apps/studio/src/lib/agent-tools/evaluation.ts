import { readFileSync } from "node:fs";

// The catalog is the fixture source. Scenario IDs are stable even when wording changes.
export function fixtures() {
  const doc = readFileSync(new URL("../../../../../docs/product/82_NOISIA_AGENT_TOOLS.md", import.meta.url), "utf8");
  const cases = [...doc.matchAll(/^### (\d+) · `([^`]+)`\n(?:(?!^### ).)*?^- Evaluar (.+?)$/gmsu)].flatMap(m => {
    const [, number, tool, row] = m;
    const parts = row!.split(/[①②③]/u).slice(1);
    if (parts.length !== 3) throw Error("Incomplete fixture " + number);
    return parts.map((part, index) => {
      const [prompt, expected] = part.split("→").map(p => p.trim());
      if (!prompt || !expected) throw Error("Missing evaluation target " + number);
      return { id: number + "." + (index + 1), tool: tool!, prompt, expected };
    });
  });
  if (cases.length !== 144 || new Set(cases.map(c => c.tool)).size !== 48
    || new Set(cases.map(c => c.id)).size !== cases.length) throw Error("Catalog coverage changed");
  return cases;
}

// Simulated plans, including refusal, retrieval and combined actions. Numbers refer to fichas,
// never provider identifiers. A dash means a response without a tool call.
const scripts = [
  "1 1 -", "2 2+10 2", "3 3 -", "2+4 4 -", "- 5 5", "3+15+13+4 6 6",
  "8+15+7 8 8", "8 8 -", "2+9 9 -", "8+10 10 8+10", "8 11 -", "5 12 -",
  "15+13+14+4 13+5 -", "14 14 13", "15 15 -", "16 16+16 16", "17 17 16", "18 18 16",
  "19 - -", "20 20 44", "21 44 21", "15 22 15+22", "23 23 23", "23+24 24 24",
  "25+23 25 24+25+23", "44 26 24", "27 - -", "28 28 28", "15+29 45+29 45", "30 30 28",
  "31 31 31", "32 32 -", "15+33 45 33", "34 - 34", "35 35 35", "36 36 36",
  "37 37 37", "38 38 38", "39 39 39", "15+40 40 -", "41 41 41", "42 44 42",
  "24+38+43 43 -", "44 44 44", "45 45 45", "46 46 -", "47 35 -", "48 48 -"
];
export type EvaluationModel = (input: { id: string; prompt: string }) => Promise<{ calls: string[]; answer: string }>;
export function simulatedModel(): EvaluationModel {
  const tools = fixtures().filter(f => f.id.endsWith(".1")).map(f => f.tool);
  return async ({ id }) => {
    const [number, variant] = id.split(".").map(Number);
    const plan = scripts[number! - 1]?.split(" ")[variant! - 1];
    if (!plan) throw Error("Missing simulation " + id);
    const calls = plan === "-" ? [] : plan.split("+").map(n => tools[Number(n) - 1]!);
    return { calls, answer: calls.length ? "Plan simulado" : "Sin acción" };
  };
}

// Keep the oracle out of the model input and the provider out of both judge packets.
// The runner simulates planning, never execution or an actual paid comparison.
export async function evaluate(model: EvaluationModel) {
  const scenarios = fixtures();
  const known = new Set(scenarios.map(f => f.tool));
  const packets = [];
  for (const { id, prompt, expected } of scenarios) {
    const { calls, answer } = await model({ id, prompt });
    if (calls.some(c => !known.has(c))) throw Error("Unknown tool at " + id);
    packets.push({ id, prompt, expected, calls, answer });
  }
  return [structuredClone(packets), structuredClone(packets)] as const;
}
