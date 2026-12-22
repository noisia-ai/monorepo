import { z } from "zod";
import type { StudyDocument } from "./layers";
import type { ResolvedPage, ResolvedStories } from "./resolved";

export const gatesByGroup = {
  cifras: ["ref_resuelve", "cifra_tecleada", "asercion", "formato_mercado", "base_presente", "base_chica", "cifra_prohibida", "embudo_conteos"],
  privacidad: ["id_interno", "autor_en_grafica", "celda_menor_5", "herramienta_o_proveedor", "exclusion_cliente"],
  texto: ["tipo_titulo", "eyebrow", "em_dash", "dos_puntos_titulo", "frase_repetida", "vocabulario_proceso", "palabra_vetada", "sujeto_pegado", "limite_campo"],
  forma: ["desborde", "recorte", "hueco_80", "desalineado", "icono_altura", "borde_izquierdo_color", "gradiente_valor", "grafica_llena", "encimado", "logos_todos_o_ninguno", "contraste"],
  grafica: ["tipo_cuenta", "limites_tipo", "eje_cero", "leyenda", "color_un_uso", "rojo_desmotiva"],
  historias: ["historia_visual", "falta_lista_historias", "climax_hallazgo", "apuesta_completa", "conteo", "orden", "capitulo_completo", "una_cifra_por_pantalla", "nota_con_base", "cifra_en_pagina", "cita_en_pagina", "base_una_vez", "limites_escena", "limites_moviles", "sin_cta_en_lienzo", "encimado_escena", "from_slide_existe"],
  reglas: ["regla:<id>"],
} as const;
export type GateGroup = keyof typeof gatesByGroup;
export const gateGroupSchema = z.enum(Object.keys(gatesByGroup) as [GateGroup, ...GateGroup[]]);
export const gates = gateGroupSchema.options.flatMap(grupo =>
  gatesByGroup[grupo].map(id => ({ id, grupo, severidad: "bloquea" as const })));
type GateId = Exclude<typeof gates[number]["id"], "regla:<id>"> | `regla:${string}`;
export const findingSchema = z.object({
  id: z.custom<GateId>(v => typeof v === "string" && (v.startsWith("regla:") ? /^regla:[\w-]+$/.test(v) : gates.some(g => g.id === v))),
  grupo: gateGroupSchema, severidad: z.enum(["bloquea", "aviso"]), lamina: z.string(),
  bloque: z.string().optional(), detalle: z.string(), arreglo: z.string(),
}).strict().refine(v => v.grupo === "reglas" ? v.id.startsWith("regla:") : gates.some(g => g.id === v.id && g.grupo === v.grupo));
export type Finding = z.infer<typeof findingSchema>;
export type Gate = (input: { document: StudyDocument; resolved?: ResolvedPage; stories?: ResolvedStories; role: "team" | "client" }) => Finding[];
