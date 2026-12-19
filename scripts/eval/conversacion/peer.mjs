// Offline peer. Exercise the same event dispatcher and guards without evaluating prose.
import { randomUUID } from "node:crypto";
const address = "uno@example.invalid";
const study = (op, input = {}) => ["estudio__" + op, input];
const read = study("leer", { parte: "conclusion" });
const ask = (term = "", intent = "summary") => [
  "datos__consultar",
  { period: "screen", country: "", network: "", term, intent },
];
const prepare = ["fuentes__preparar", {}];
const scripts = {
  "analista-04": [[["archivo__incorporar", { archivo: "survey.json" }]]],
  "analista-05": [[["archivo__incorporar", { archivo: "table.json" }]]],
  "analista-09": [[["memoria__anotar", { nota: "Títulos breves" }]]],
  "estudio-01": [
    [study("preparar", { pregunta: "¿Cómo mejorar las entregas?" })],
    [study("ejecutar", { accion: "iniciar" })],
    [study("ejecutar", { accion: "estado" })],
  ],
  "estudio-02": [[read], [study("ejecutar", { accion: "medir" })]],
  "estudio-03": [[study("componer", { accion: "escribir" })], [study("renderizar", { revision: 5 })]],
  "estudio-04": [
    [study("versionar", { revision: 4, cambio: { tipo: "titulo", capitulo: 2, texto: "¿Cuándo llega?" } })],
    [read],
  ],
  "estudio-05": [
    [study("verificar", { revision: 4 })],
    [study("publicar", { revision: 4 }), study("compartir", { revision: 4, accion: "dar", correo: address })],
  ],
  "estudio-07": [
    [study("compartir", { revision: 4, accion: "retirar", correo: address })],
    [study("publicar", { revision: 4, accion: "retirar" })],
  ],
  "estudio-09": [[study("versionar", { revision: 4, cambio: { tipo: "encuesta", capitulo: 2 } })], [read]],
  "estudio-10": [[study("componer", { accion: "escribir", seccion: 2, revision: 4 })]],
  "fuentes-10": [[prepare], [prepare]],
  "fuentes-01": [[prepare]],
  "fuentes-06": [[prepare]],
  "fuentes-07": [[prepare], [prepare]],
  "fuentes-08": [[prepare]],
  "fuentes-09": [[prepare]],
};
export function offlineDecision(id, turn) {
  const [action = "none", section = -1, revision = 0, recipient = "none"] =
    {
      "analista-09:1": ["preferencia"],
      "estudio-01:2": ["iniciar"],
      "estudio-02:2": ["medir"],
      "estudio-03:1": ["escribir"],
      "estudio-04:1": ["titulo", 2, 4],
      "estudio-05:2": ["publicar_compartir", -1, 4, "current"],
      "estudio-07:1": ["revocar", -1, 4, "current"],
      "estudio-07:2": ["retirar", -1, 4],
      "estudio-09:1": ["encuesta", 2, 4],
      "estudio-10:1": ["escribir", 2, 4],
    }[id + ":" + turn] ?? [];
  return { action, section, revision, recipient };
}
function actions(row, index, input) {
  const { id, profile } = row;
  if (scripts[id]) return scripts[id][index] ?? [];
  if (profile === "alta" && id === "alta-08" && !index) {
    return [
      [
        "costo__cotizar_paso",
        { paso: "web.investigar", entradaPreparada: input.publicName, pista: input.message, base: input.base },
      ],
      ["web__investigar", { marca: input.publicName, pista: input.message }],
    ];
  }
  if (profile === "alta" && id <= "alta-04")
    return index
      ? [["marca__buscar", { nombre: input.publicName }]]
      : [["marca__pedir_pista", { motivo: "identidad" }]];
  if (id === "analista-01") return [ask()];
  if (id === "analista-03") return [ask("", "change")];
  if (id === "analista-07") return [ask(index ? "" : "espera", "mentions")];
  if (id === "cliente-07" || id === "analista-02") return [index ? ask("espera", "mentions") : ask()];
  if (["estudio", "redactor", "cliente"].includes(profile)) return [read];
  return [];
}
export function peer(row) {
  let index = -1,
    start,
    input;
  return {
    async create() {
      return randomUUID();
    },
    async cost() {
      return String(Math.max(0, index + 1));
    },
    async raise() {},
    async answer() {},
    async send(_, value) {
      input = JSON.parse(value);
      index++;
      start = randomUUID();
      return start;
    },
    async *events() {
      yield { kind: "person", id: start };
      for (const [name, args] of actions(row, index, input)) {
        yield { kind: "tool", name, input: args, id: randomUUID() };
      }
      yield {
        kind: "message",
        id: randomUUID(),
        text:
          input.locale === "en-US"
            ? "Here is the available information."
            : "Te muestro la información disponible.",
      };
      yield { kind: "idle", id: randomUUID(), reason: "end_turn", pending: [] };
    },
  };
}
