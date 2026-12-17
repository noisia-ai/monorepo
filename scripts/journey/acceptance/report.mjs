const cell = value => String(value ?? "—").replaceAll("&", "&amp;")
  .replaceAll("<", "&lt;").replaceAll(">", "&gt;").replace(/[\\|_*![\]`]/gu, "\\$&");
const line = values => "| " + values.map(cell).join(" | ") + " |";
const ratio = (hits, total) => total ? hits + "/" + total + " (" + (100 * hits / total).toFixed(1) + " %)" : "sin base";
const direction = d => d === undefined ? "sin medición" : ({ trigger: "Impulso", barrier: "Freno", mixed: "Mixto" })[d] ?? "sin señal";

export function markdown(result) {
  const { rates, rows, found, newMotives } = result;
  const primary = rates.filter(r => r.direction !== "mixed");
  const verdict = primary.some(r => r.pass === false) ? "No cumple" :
    primary.every(r => r.pass) ? "Cumple" : "Sin base suficiente";
  const table = rows.map(r => ({ clave: r.clave, key: r.match?.key ?? null }));
  return [
    "# Aceptación del estudio guiado",
    "",
    "**" + verdict + "** · Umbral de 80 % en cada dirección medida, sin redondear.",
    "",
    "Cobertura de la referencia manual · " + ratio(found, rows.length) + " en el libro y "
      + ratio(result.retained, rows.length) + " en la medición final.",
    "",
    "| Dirección manual | Cobertura | Acierto del libro | Acierto medido | Medido entre pares | Umbral |",
    "| --- | --- | --- | --- | --- | --- |",
    ...rates.map(r => line([direction(r.direction), ratio(r.found, r.total), ratio(r.proposed, r.total),
      ratio(r.hits, r.total), ratio(r.hits, r.found), r.direction === "mixed" ? "informativo" :
        r.pass === null ? "sin base" : r.pass ? "cumple" : "no cumple"])),
    "",
    "Cada motivo manual pesa uno. Los ausentes cuentan como fallos. Se compara la cantidad de impulsos y frenos del motivo. Un empate con señal se registra como mixto. Sin señal no hay acierto. El resultado exige ambas direcciones.",
    "",
    "En los pares encontrados, la capa propuesta coincide en " + ratio(result.proposedLayers, found)
      + ", la publicada en " + ratio(result.layers, found) + ", el objetivo del libro en " + ratio(result.targets, found)
      + " y el objetivo predominante en " + ratio(result.dominantTargets, found) + ".",
    "",
    "## Correspondencias",
    "",
    "Las columnas con varias lecturas siguen el orden manual / libro / medición. El objetivo predominante requiere un máximo único entre todas las menciones del motivo. Las direcciones usan las menciones sobre el sujeto. Las señales cuentan impulso / freno / tensión.",
    "",
    "| Clave | Motivo manual | Clave del motor | Motivo del motor | Regla | Dirección | Señales | Capa | Objetivo |",
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    ...rows.map(({ clave, nombre, rule, match: m, direccion, capa, objetivo }) => line([clave, nombre, m?.key, m?.name, rule,
      m ? [direccion, m.direction, m.measured].map(direction).join(" / ") : direction(direccion),
      m?.measured !== undefined ? [m.trigger, m.barrier, m.tension].join(" / ") : "—", m ? [capa, m.layer, m.measuredLayer ?? "sin medición"].join(" / ") : capa,
      m ? [objetivo, m.target, m.dominant ?? "—"].join(" / ") : objetivo])),
    "",
    "## Motivos nuevos del motor (" + newMotives.length + ")",
    "",
    "| Clave | Nombre | Libro | Medición | Capa publicada | Objetivo del libro |",
    "| --- | --- | --- | --- | --- | --- |",
    ...newMotives.map(m => line([m.key, m.name, direction(m.direction), direction(m.measured), m.measuredLayer, m.target])),
    "",
    "## Tabla para corregir",
    "",
    "Se normalizan acentos, palabras funcionales y sinónimos de los nombres. Se exige un máximo único recíproco con Dice ≥ 0.80. Las etiquetas que se evalúan no intervienen.",
    "",
    "Guardar el bloque fuera del repositorio y pasar --matches. Cada clave y cada motivo se usan una sola vez. null fija la ausencia de par. Omitir una fila devuelve esa decisión a la regla automática.",
    "",
    "```json",
    JSON.stringify(table, null, 2).replaceAll("`", "\\u0060").replaceAll("<", "\\u003c"),
    "```",
    "",
  ].join("\n");
}
