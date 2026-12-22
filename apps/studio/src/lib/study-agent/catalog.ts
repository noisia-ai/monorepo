import { zodToJsonSchema } from "zod-to-json-schema";
import type { Actor } from "../agent-tools/contract";
import type { CustomTool } from "../agent-tools/managed-transport";
import { studyDataTools } from "../study-data/catalog";
import { compositionTools, styleToolInputs, wireName } from "../study-spec/tools";
import { components } from "../study-spec/components";
import { charts } from "../study-spec/chart";

export const composerEnabled = () =>
  process.env.NOISIA_STUDY_AGENT_ENABLED === "true" &&
  process.env.NOISIA_AGENT_ENABLED === "true" &&
  process.env.NOISIA_AGENT_STUDIES_ENABLED === "true";
export const library = () => ({ components, charts });
const descriptions: Record<keyof typeof compositionTools | keyof typeof styleToolInputs, string> = {
  "estilo.catalogo": "Consulta componentes, límites de altura, variantes y gráficas disponibles.",
  "estilo.tema": "Lee el tema autorizado.",
  "imagen.generar": "Genera una foto del plan aprobado. En escena envía la key exacta de la ficha de image_style.scenes, por ejemplo {\"escena\":\"portada\"}. El servidor obtiene title y dek del estudio, market de la edición e industry de la marca. Reutiliza primero la candidata más reciente de esa clave con la ficha actual. Devuelve el identificador de la foto o {asset, warnings} si hay avisos. Con warning without_photo usa el fondo de tema y lee reason. low_luminance indica que la caja pisa la foto, muévela al lado blanco según arreglo. bake_failed indica preparación fallida, review_rejected incluye defects, review_failed indica revisión fallida, generation_failed incluye status si lo hay, timeout indica espera agotada y unavailable indica proveedor no disponible. Máximo tres compras por clave incluso al editar la ficha.",
  "logo.buscar": "Busca el logo permitido de una marca.",
  "icono.buscar": "Busca un ícono para el término.",
  "fondo.generar": "Genera un fondo del tema desde s02. Para la portada s01 usa imagen.generar.",
  "plan.proponer": "Vincula preguntas, capítulos, pruebas y fuentes en el plan. Usa sólo las herramientas de datos que tienes y anota en empty la fuente que falte. Mientras la etapa del plan siga abierta puedes reemplazarlo completo. En image_style incluye count y una ficha por foto en scenes, por ejemplo {\"key\":\"portada\",\"shape\":\"cover\",\"finding\":\"La facilidad decide\",\"people\":1,\"face\":\"visible\",\"emotion\":\"curiosidad\",\"camera\":\"plano medio\",\"light\":\"natural\",\"setting\":\"inside\",\"brief\":\"Una adulta elige su comida\",\"place\":\"Restaurante\",\"boxes\":[[40,10,300,90]]}. En boxes marca de uno a cinco rectángulos reservados para texto en píxeles [izquierda, superior, derecha, inferior], medidos desde la esquina superior izquierda. Usa el lienzo de 1920×1080 para cover y divider, o 1024×1536 para portrait (vertical). Usa una key única por ficha y repítela en escena de imagen.generar. Omite title y dek del estudio, market de la edición e industry de la marca. El servidor los añade. Cada ficha lleva emoción, luz y cámara distintas, y entre fichas alterna al menos dos cantidades de personas y dos valores de setting. En finding escribe el tema del hallazgo con tus palabras, sin comillas, citas ni nombres.",
  "hallazgos.guardar": "Guarda afirmaciones con referencias y las tres frases de síntesis. Cada ref y cada variable de asserts es un puntero q_<12 hex>.<columna>[<dimensión>=<clave>] con la ref, la columna y la clave k de un resultado de datos, por ejemplo q_0123456789ab.mentions[motivo=m01]. En quotes van los ids c_ de citas.candidatas.",
  "pagina.leer": "Lee la revisión de trabajo y las láminas solicitadas. La revisión inicial es cero.",
  "pagina.guardar":
    "Edita láminas o bloques sobre la última revisión. Posiciones desde cero. Cada cifra del texto va como {{ref:<puntero>}} o {{ref:<puntero>|<formato>}}, con los mismos punteros de los hallazgos. En listas y tarjetas usa el mismo sufijo numérico por elemento en texto, valores, imágenes y citas (label_1, body_1, quote_1). Corrige cada rechazo.",
  "historias.lista": "Propón historias desde los hallazgos y vincula cada escena a su lámina.",
  "historias.guardar": "Guarda la composición móvil completa con sus referencias. Cada cifra de una escena es {\"ref\":\"q_<12 hex>[<dimensión>=<clave>]\",\"field\":\"<columna>\"}; también vale el puntero completo como ref con su misma columna en field.",
  "pagina.renderizar": "Inspecciona hasta cuatro láminas en imagen y comprueba la forma.",
  "historias.renderizar": "Inspecciona hasta dos historias con todas sus escenas en orden.",
  "compuertas.correr": "Revisa la edición y corrige los bloqueos antes de terminar.",
  "correccion.anotar": "Anota la razón de la corrección del equipo.",
  "reglas.proponer": "Propón una regla de estilo sin aplicarla.",
  "exploracion.crear": "Dibuja una gráfica con una referencia.",
  "exploracion.ajustar": "Ajusta y vuelve a dibujar la gráfica.",
  "exploracion.agregar": "Inserta la gráfica en la lámina indicada.",
  "exploracion.guardar": "Guarda la gráfica por nombre en la marca.",
};
export const ongoing = new Set([
  "estudio__leer",
  "estudio__preparar",
  "estudio__ejecutar",
  "estudio__publicar",
  "estudio__compartir",
]);
export function composerTools(actor: Actor): CustomTool[] {
  if (!composerEnabled() || actor.userType !== "noisia_internal" || actor.status !== "active") return [];
  // Only describes the wire shape. No runtime scope is accepted from the model.
  const data = studyDataTools(actor, {
    actorId: actor.id,
    organizationId: "actual",
    brandId: "actual",
    workspaceId: "actual",
    studyId: "actual",
  });
  const inputs = { ...styleToolInputs, ...compositionTools };
  return [
    ...data.map((t) => ({ ...t, type: "custom" as const })),
    ...Object.entries(inputs).map(([name, schema]) => ({
      name: wireName(name),
      description: descriptions[name as keyof typeof inputs],
      type: "custom" as const,
      input_schema: { ...zodToJsonSchema(schema, { $refStrategy: "none" }), type: "object" as const },
    })),
  ];
}
