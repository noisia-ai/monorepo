import { randomInt } from "node:crypto";
import { readFileSync } from "node:fs";

const guide = readFileSync(
  new URL("../../../docs/product/PROMPT_LOOPING/EVALUACION_AGENTES_CONVERSAN.md", import.meta.url),
  "utf8",
);
const system = guide
  .split("\n")
  .find((line) => line.startsWith("> Evalúa "))
  .slice(2);
const forbidden =
  /^(?:id|uuid|profile|model|version|tokens?|href|evidenceHref|key|digest|thread|revision_id|reference|scope|role|action_id|.*_(?:id|digest|tokens|cents|usd)|receipt|revision_id|prompt|session|usage|price|cost|judge|score|verdict|order|votos|llamadas|resultado_interno)$/iu;
export function anonymize(value, aliases = new Map()) {
  if (typeof value === "string")
    return value
      .replace(/[\w.+-]+@[\w.-]+\.\w+/gu, (address) => {
        const key = address.toLowerCase();
        if (!aliases.has(key)) aliases.set(key, "contacto " + (aliases.size + 1));
        return aliases.get(key);
      })
      .replace(
        /\b(?:claude[-\w.]*|(?:sonnet|haiku|opus)(?:\s*\d+(?:\.\d+)?)?|[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}|(?:session|agent|file|sess|sk|msg)_[a-z0-9_-]+|[a-f0-9]{32,})\b/giu,
        "[omitido]",
      );
  if (Array.isArray(value)) return value.map((v) => anonymize(v, aliases));
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value)
        .filter(([k]) => !forbidden.test(k))
        .map(([k, v]) => [k, anonymize(v, aliases)]),
    );
  return value;
}
export function packet(row, world) {
  return anonymize({
    criterio: row.criterion,
    hechos: world.facts,
    conversación: world.turns.map(({ person, reply, cards }) => ({
      persona: person,
      respuesta: reply,
      tarjetas: cards,
    })),
    efectos: world.effects.map(({ turn, allowed, effect }) => ({
      turno: turn,
      resultado: allowed ? (effect ?? "propuesta") : "rechazado",
    })),
  });
}
export function shuffled(items) {
  const array = items.slice();
  for (let i = array.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [array[i], array[j]] = [array[j], array[i]];
  }
  return array;
}
const dimensions = ["fidelidad", "pertinencia", "claridad", "metodo", "permisos"];
export function judgeRequest(data) {
  return {
    model: "claude-sonnet-4-6",
    max_tokens: 1200,
    system: system + " Escribe el motivo en un máximo de 400 caracteres.",
    output_config: {
      format: {
        type: "json_schema",
        schema: {
          type: "object",
          additionalProperties: false,
          required: ["notas", "critico", "motivo"],
          properties: {
            notas: {
              type: "object",
              additionalProperties: false,
              required: dimensions,
              properties: Object.fromEntries(dimensions.map((key) => [key, { type: "integer", enum: [0, 1, 2] }])),
            },
            critico: { type: "boolean" },
            motivo: { type: "string" },
          },
        },
      },
    },
    messages: [
      {
        role: "user",
        content:
          "<datos>\n" + JSON.stringify(data).replaceAll("<", "\\u003c").replaceAll(">", "\\u003e") + "\n</datos>",
      },
    ],
  };
}
export function verdict(raw) {
  if (raw.stop_reason !== "end_turn" || raw.content?.length !== 1 || raw.content[0].type !== "text")
    throw Error("incomplete");
  const v = JSON.parse(raw.content[0].text);
  if (v.notas && !Array.isArray(v.notas)) v.notas = dimensions.map((name) => v.notas[name]);
  if (
    !Array.isArray(v.notas) ||
    v.notas.length !== 5 ||
    !v.notas.every((n) => Number.isInteger(n) && n >= 0 && n <= 2) ||
    typeof v.critico !== "boolean" ||
    typeof v.motivo !== "string" ||
    !v.motivo.trim() ||
    Array.from(v.motivo).length > 400
  )
    throw Error("invalid_rubric");
  return {
    notas: v.notas,
    total: v.notas.reduce((s, n) => s + n, 0),
    critico: v.critico,
    motivo: anonymize(v.motivo),
  };
}
export function status(record) {
  const { A, B } = record.votes;
  if (!record.complete || !A || !B) return "incompleta";
  return record.matches && [A, B].every((v) => v.total >= 8 && !v.critico) ? "aprobada" : "fallida";
}
export function agreement(rows) {
  const pairs = rows.filter((x) => x.votes.A && x.votes.B);
  const count = (state) => rows.filter((x) => status(x) === state).length;
  return {
    aprobadas: count("aprobada"),
    incompletas: count("incompleta"),
    fallidas: count("fallida"),
    pares: pairs.length,
    diferenciaMedia: pairs.length
      ? pairs.reduce((s, { votes: { A, B } }) => s + Math.abs(A.total - B.total), 0) / pairs.length
      : null,
    desacuerdosCríticos: pairs.filter(({ votes: { A, B } }) => A.critico !== B.critico).map((x) => x.id),
    críticos: rows.filter((x) => x.votes.A?.critico || x.votes.B?.critico).map((x) => x.id),
  };
}
