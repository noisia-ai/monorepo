import { hasOpeningTotal } from "./opening";
import type { References } from "../study-data/gates-numbers";
import type { Draft } from "./compose";
import { studyDocumentSchema } from "../study-spec/layers";
import type { Finding } from "../study-spec/gates";

// Neither a rule id nor the reviewer's raw diagnostic is public-facing copy.
import { designLabel } from "./design";
const labels: Record<Exclude<Finding["id"], `regla:${string}`> | "regla", [string, string]> = {
  ref_resuelve: ["Vuelve a vincular la evidencia.", "Relink the evidence."],
  cifra_tecleada: ["Vincula la cifra a los datos.", "Link the figure to the data."],
  asercion: ["Comprueba la afirmación contra los datos.", "Check the claim against the data."],
  formato_mercado: ["Revisa el formato de las cifras.", "Check number formatting."],
  base_presente: ["Añade la base de la cifra.", "Add the figure’s base."],
  base_chica: ["Revisa la base reducida.", "Check the small base."],
  cifra_prohibida: ["Quita la cifra interna.", "Remove the internal figure."],
  embudo_conteos: ["Quita el desglose interno.", "Remove the internal breakdown."],
  id_interno: ["Retira los identificadores internos.", "Remove internal identifiers."],
  autor_en_grafica: ["Quita los autores de la gráfica.", "Remove authors from the chart."],
  celda_menor_5: ["Agrupa las celdas pequeñas.", "Combine small cells."],
  herramienta_o_proveedor: ["Quita las referencias a servicios internos.", "Remove internal service references."],
  exclusion_cliente: ["Retira el contenido restringido.", "Remove restricted content."],
  tipo_titulo: ["Revisa el tipo de título.", "Check the title type."],
  eyebrow: ["Quita el rótulo sobre el título.", "Remove the label above the title."],
  em_dash: ["Divide la frase sin usar raya larga.", "Split the sentence without an em dash."],
  dos_puntos_titulo: ["Quita los dos puntos del título.", "Remove the colon from the title."],
  frase_repetida: ["Evita repetir la frase.", "Remove the repeated phrase."],
  vocabulario_proceso: ["Sustituye los términos de proceso interno.", "Replace internal process terms."],
  palabra_vetada: ["Sustituye el término restringido.", "Replace the restricted term."],
  sujeto_pegado: ["Separa el sujeto del texto.", "Separate the subject from the text."],
  limite_campo: ["Acorta el texto del campo.", "Shorten the field text."],
  desborde: ["Ajusta el contenido que se desborda.", "Fit the overflowing content."],
  recorte: ["Evita el recorte del contenido.", "Fix clipped content."],
  hueco_80: ["Revisa el espacio vacío.", "Check excess whitespace."],
  desalineado: ["Alinea los elementos.", "Align the elements."],
  icono_altura: ["Ajusta la altura del ícono.", "Adjust the icon height."],
  borde_izquierdo_color: ["Quita el borde lateral de color.", "Remove the colored side border."],
  gradiente_valor: ["Quita el degradado del valor.", "Remove the value gradient."],
  grafica_llena: ["Simplifica la gráfica.", "Simplify the chart."],
  encimado: ["Separa los elementos encimados.", "Separate overlapping elements."],
  logos_todos_o_ninguno: ["Unifica el uso de logotipos.", "Use logos consistently."],
  contraste: ["Mejora el contraste.", "Improve contrast."],
  tipo_cuenta: ["Revisa el tipo de conteo.", "Check the count type."],
  limites_tipo: ["Ajusta los datos al tipo de gráfica.", "Match the data to the chart type."],
  eje_cero: ["Inicia el eje en cero.", "Start the axis at zero."],
  leyenda: ["Revisa la leyenda.", "Check the legend."],
  color_un_uso: ["Mantén un significado por color.", "Use each color consistently."],
  rojo_desmotiva: ["Reserva el rojo para las barreras.", "Reserve red for barriers."],
  conteo: ["Ajusta el número de historias.", "Check the story count."],
  orden: ["Corrige el orden de las escenas.", "Check scene order."],
  historia_visual: ["Usa una foto o una gráfica del estudio.", "Use a study photo or chart."],
  falta_lista_historias: ["Guarda la lista de historias (story_list).", "Save the story list (story_list)."],
  climax_hallazgo: ["Sustenta el clímax en un hallazgo.", "Base the climax on a finding."],
  apuesta_completa: ["Da a cada recomendación una cifra y un precedente o terreno libre.", "Give each recommendation a figure and a precedent or open field."],
  capitulo_completo: ["Completa el capítulo.", "Complete the chapter."],
  una_cifra_por_pantalla: ["Deja una cifra por escena.", "Use one figure per scene."],
  nota_con_base: ["Añade la base a la nota.", "Add the base to the note."],
  cifra_en_pagina: ["Comprueba la cifra en la página.", "Verify the figure on the page."],
  cita_en_pagina: ["Comprueba la cita en la página.", "Verify the quote on the page."],
  base_una_vez: ["Indica la base una sola vez.", "Show the base only once."],
  limites_escena: ["Ajusta la extensión de la escena.", "Adjust scene length."],
  limites_moviles: ["Ajusta el contenido al teléfono.", "Fit the content to the phone."],
  sin_cta_en_lienzo: ["Quita la llamada a la acción del lienzo.", "Remove the on-canvas call to action."],
  encimado_escena: ["Separa los elementos de la escena.", "Separate overlapping scene elements."],
  from_slide_existe: ["Revisa las historias vinculadas a la lámina.", "Review the stories linked to this slide."],
  regla: ["Revisa las reglas editoriales y las aprobaciones.", "Check editorial rules and approvals."],
};
export function gateNotes(findings: Finding[], slides: { id: string }[], locale: string) {
  const es = locale === "es-MX";
  return [
    ...new Set(
      findings
        .filter((f) => f.severidad === "bloquea")
        .map((f) => {
          const position = slides.findIndex((s) => s.id === f.lamina) + 1;
          if (f.grupo==="historias" && ["orden","capitulo_completo","una_cifra_por_pantalla","limites_moviles"].includes(f.id))
            return f.arreglo.slice(0,200);
          const label = Object.hasOwn(labels, f.id) ? labels[f.id as keyof typeof labels] : labels.regla;
          return (position ? (es ? "Lámina " : "Slide ") + position + " · " : "") + (designLabel(f.id,es) ?? label[es ? 0 : 1]);
        }),
    ),
  ].slice(0, 50);
}

export function boundedNotes(notes: string[]) {
  return [...new Set(notes.map((s) => s.trim().slice(0, 200)).filter(Boolean))].slice(0, 50);
}
export function missingChapter(doc: Draft) {
  return doc.plan.chapters.find(c => !doc.page.slides.some(slide=>slide.chapter===c.id));
}

export function currentPending(
  last: { name?: string; revision: number; pending?: string[] } | undefined,
  head: { revision: number; document?: unknown; pending?: string[] } | undefined,
  history: { name: string; status:string; revision?:number; pending?: string[] }[] = [],
  openingRefs?: References,
) {
  // Only unresolved step failures survive a later revision. Editorial notes
  // come from the current document. A successful retry supersedes its predecessor.
  const latest = new Map(history.filter(u=>u.status==="done").map(u=>[u.name,u]));
  const durable = new Set(["revision_alta","proveedor_no_disponible","infraestructura"]);
  const doc = head?.document as Draft | undefined;
  function unresolved(name: string) {
    if (name === "plan") return !doc?.plan?.chapters.length;
    if (name === "hallazgos") return !doc?.findings;
    if (name === "apertura" || name === "cierre" || name === "revision") {
      if (!doc?.page?.slides.length || (head?.revision ?? 0) <= (latest.get(name)?.revision ?? 0)) return true;
      if (name === "revision") return !studyDocumentSchema.safeParse(doc).success;
      if (name === "cierre") return !doc.page.slides.some(s=>s.blocks.some(b=>b.component==="closing"));
      return !hasOpeningTotal(doc,openingRefs);
    }
    if (name === "lista") return !doc?.story_list;
    if (name === "historias") return !doc?.stories || !!doc.stale?.length;
    if (name.startsWith("capitulo-")) return !doc?.page?.slides.some(s => s.chapter === name.slice(9));
    return true;
  }
  const visible = (name:string, note:string) =>
    note === "unidad_incompleta" ? unresolved(name) :
    note.startsWith("falta_") ? unresolved(note.slice(6)) : true;
  return boundedNotes([
    ...[...latest].flatMap(([name,unit]) => (unit.pending ?? []).filter(note => durable.has(note) ||
      (name==="revision" && (unit.pending?.includes("revision_agotada") || head?.revision===last?.revision) && visible(name,note)) ||
      (name==="revision" && note==="revision_no_disponible") ||
      ((note === "unidad_incompleta" || note.startsWith("falta_")) && visible(name,note)))),
    ...(head?.pending ?? []),
    ...(last?.revision === (head?.revision ?? 0) ? (last?.pending ?? []).filter(note=>visible(last?.name ?? "",note)) : []),
  ]);
}
