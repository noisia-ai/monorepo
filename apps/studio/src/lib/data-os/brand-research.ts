import { createHash } from "node:crypto";

import { z } from "zod";

import type { AnthropicToolRequest } from "@/lib/anthropic/messages";
import { buildAnthropicWebSearchTool } from "@/lib/anthropic/web-search";
import { brandMarketsSchema } from "@/lib/validation/brand";
import { describeCountryCodes } from "@/lib/country-catalog";

/**
 * Research of a brand before it is created: one call that may search the web
 * and comes back with drafts for the fields of the form. This file builds the
 * request and checks the answer; it calls nobody and saves nothing. The
 * prompt and the shape of the answer are the ones the route always had.
 */

export const BRAND_RESEARCH_TOOL = "build_brand_os_suggestions";

export const brandResearchInputSchema = z.object({
  brand: z.string().min(2).max(160),
  display_name: z.string().max(160).optional(),
  organization_name: z.string().max(180).optional(),
  countries: brandMarketsSchema,
  industry: z.string().min(2).max(120),
  subindustries: z.array(z.string().min(2).max(160)).min(1).max(16),
  description: z.string().max(12000).optional(),
  aliases: z.array(z.string().min(1).max(240)).max(80).default([]),
  competitors: z.array(z.string().min(2).max(240)).max(80).default([]),
  knowledge_notes: z.string().max(50000).optional(),
  locale: z.enum(["es-MX", "en-US"]).default("es-MX"),
  refine_instruction: z.string().max(600).optional()
});
export type BrandResearchInput = z.infer<typeof brandResearchInputSchema>;

export type BrandIntakeSuggestions = {
  strategic_description: string;
  aliases: string[];
  competitors: string[];
  knowledge_base_notes: string;
  research_assumptions: string[];
};

export type BrandResearchLimits = { maxOutputTokens: number; maxWebSearches: number; model: string };

/** The request for the provider. The same body, without `max_tokens`, is what gets its tokens counted beforehand. */
export function brandResearchRequest(input: BrandResearchInput, limits: BrandResearchLimits): AnthropicToolRequest {
  return {
    model: limits.model,
    max_tokens: limits.maxOutputTokens,
    ...(limits.model === "claude-sonnet-5-5" ? {} : { temperature: 0.1 }),
    system: [
        "Eres un estratega senior de Noisia creando un Brand OS intake inicial.",
        "Noisia colabora con marcas para construir inteligencia social, social listening, Data OS, análisis de señales y decisiones de marketing basadas en evidencia.",
        "Para una marca específica debes investigar en web antes de preparar los campos. Busca sitio oficial, app stores, perfiles/handles, noticias, competidores y contexto de mercado.",
        "Desambigua marcas con nombres compartidos: no confundas estudios, personas, memes o conceptos históricos con la marca comercial capturada.",
        "No inventes hechos verificables como revenue, campañas actuales, pricing, presencia geográfica o claims legales; si no aparece en fuentes, márcalo como hipótesis.",
        "No escribas prefacios, resúmenes ni explicación fuera de la herramienta; usa todo el presupuesto de salida en el tool call estructurado.",
        "Al terminar la investigación, llama build_brand_os_suggestions. No agregues texto final fuera de la herramienta.",
        input.locale === "en-US"
          ? "Write every suggested field in professional English."
          : "Escribe todos los campos sugeridos en español profesional."
          ].join(" "),
    tools: [
      buildAnthropicWebSearchTool({ maxUses: limits.maxWebSearches }),
        {
          name: "build_brand_os_suggestions",
          description: "Prepara sugerencias investigadas para los campos existentes del Brand OS, sin crear campos nuevos.",
          input_schema: {
            type: "object",
            additionalProperties: false,
            properties: {
              strategic_description: { type: "string", maxLength: 1400 },
              aliases: { type: "array", maxItems: 18, items: { type: "string" } },
              competitors: { type: "array", maxItems: 18, items: { type: "string" } },
              knowledge_base_notes: { type: "string", maxLength: 5000 },
              research_assumptions: { type: "array", maxItems: 6, items: { type: "string" } }
            },
            required: [
              "strategic_description",
              "aliases",
              "competitors",
              "knowledge_base_notes",
              "research_assumptions"
            ]
          }
        }
    ],
    // The model searches first and then calls the tool, so the tool cannot be forced from the start.
    tool_choice: { type: "auto" },
    messages: [{ role: "user", content: buildPrompt(input) }]
  };
}

/** What identifies a request: asking the same thing twice gives the same digest. */
export function brandResearchRequestDigest(request: AnthropicToolRequest) {
  return `sha256:${createHash("sha256").update(JSON.stringify(request)).digest("hex")}`;
}

/**
 * The drafts in what the model answered: what it put in the tool call, or, if
 * it wrote its answer as text, the JSON in that text. Null when there is
 * nothing usable, so the call is recorded as answered without an answer.
 */
export function brandResearchSuggestions(answer: { input: unknown; text: string }, input: BrandResearchInput): BrandIntakeSuggestions | null {
  let raw: Partial<BrandIntakeSuggestions> | null = answer.input && typeof answer.input === "object" ? answer.input as Partial<BrandIntakeSuggestions> : null;
  if (!raw) {
    try { raw = parseJson(answer.text); } catch { return null; }
  }
  const suggestions = normalizeSuggestions(raw, input);
  return usableSuggestions(suggestions) ? suggestions : null;
}

function buildPrompt(input: BrandResearchInput) {
  return [
    "Investiga la marca y genera un draft de campos para New Brand / Brand OS.",
    "",
    "Contexto capturado:",
    JSON.stringify(
      {
        brand: input.brand,
        display_name: input.display_name,
        organization_name: input.organization_name,
        countries: input.countries,
        country_labels: describeCountryCodes(input.countries),
        ...(input.countries.length ? {} : { market_scope: "Global, without geographic restriction" }),
        industry: input.industry,
        subindustries: input.subindustries,
        current_description: input.description,
        current_aliases: input.aliases,
        current_competitors: input.competitors,
        current_knowledge_notes: input.knowledge_notes,
        refine_instruction: input.refine_instruction
      },
      null,
      2
    ),
    "",
    "Investigación requerida antes de responder:",
    "- Identifica qué empresa/marca es realmente. Para nombres ambiguos, desambigua con país, industria y subindustria.",
    "- Revisa sitio oficial, app stores si aplica, perfiles/handles públicos, noticias recientes y fuentes de mercado.",
    "- Identifica qué vende/ofrece, modelo de negocio, canales, servicios, claims públicos y señales de expansión o relanzamiento.",
    "- Investiga aliases/handles útiles para social listening. No inventes handles exactos si no aparecen; usa variaciones de búsqueda como aliases.",
    "- Investiga competidores relevantes en el mercado capturado, mezclando especialistas, marketplaces y retailers cuando aplique.",
    "- Redacta retos de marketing/social listening derivados de la investigación: confianza, precio, entrega, app, servicio, categoría, ruido y desambiguación.",
    "",
    "Campos que debes preparar:",
    "- strategic_description: 90-140 palabras. Define quién es la marca, qué vende/ofrece, canales/modelo, mercado y por qué importa para Noisia. No describas el formulario.",
    "- aliases: 8-18 aliases/handles/términos de búsqueda útiles. Incluye handles públicos sólo si fueron encontrados; incluye variaciones sin acentos y desambiguadores.",
    "- competitors: 8-16 competidores relevantes investigados. Nombres limpios, uno por item.",
    "- knowledge_base_notes: notas de investigación accionables en 8-14 bullets. Incluye qué vende, qué promete, canales, contexto/noticias, posibles fricciones, desambiguación, 'Principales retos de investigación' con 4-6 retos, y fuentes consultadas como bullets de texto.",
    "- research_assumptions: 2-5 notas breves sobre qué fue inferido y qué requiere validación con fuentes. Esto es metadata interna, no un campo visible.",
    "",
    "Reglas:",
    input.locale === "en-US"
      ? "- Write in professional, direct English in Noisia's strategy style."
      : "- Escribe en español profesional, directo, estilo estrategia Noisia.",
    "- Usa los mercados por nombre al buscar; los codigos ISO describen el mercado de la marca, no la ubicacion del usuario que investiga.",
    "- Evita decir 'probablemente' en exceso; usa 'hipótesis inicial' sólo donde haga falta.",
    "- Si una fuente demuestra un dato, escríbelo como hecho y agrega la fuente dentro de knowledge_base_notes.",
    "- Si el usuario ya escribió contenido, respétalo y mejóralo, no lo contradigas.",
    "- Devuelve SOLO JSON válido con estas claves exactas: strategic_description, aliases, competitors, knowledge_base_notes, research_assumptions."
  ].join("\n");
}

function parseJson(raw: string) {
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end < start) throw new Error("Structured suggestions were not returned.");
  return JSON.parse(raw.slice(start, end + 1)) as Partial<BrandIntakeSuggestions>;
}

function normalizeSuggestions(
  value: Partial<BrandIntakeSuggestions>,
  input: BrandResearchInput
): BrandIntakeSuggestions {
  const aliases = uniqueList([
    ...uniqueList(value.aliases),
    ...fallbackBrandAliases(input)
  ]).slice(0, 16);
  const strategicDescription = compact(value.strategic_description, 1800)
    || fallbackStrategicDescription(input);
  const knowledgeBaseNotes = compact(value.knowledge_base_notes, 5000)
    || fallbackKnowledgeNotes(input);
  return {
    strategic_description: strategicDescription,
    aliases,
    competitors: uniqueList(value.competitors).slice(0, 24),
    knowledge_base_notes: knowledgeBaseNotes,
    research_assumptions: uniqueList([
      ...uniqueList(value.research_assumptions),
      ...(aliases.length < 6
        ? [input.locale === "en-US"
          ? "Aliases were supplemented with deterministic intake variants; validate exact handles before final queries."
          : "Aliases complementados con variaciones deterministicas del intake; validar handles exactos antes de queries finales."]
        : [])
    ]).slice(0, 8)
  };
}

function usableSuggestions(value: BrandIntakeSuggestions) {
  return value.strategic_description.length >= 120
    || value.knowledge_base_notes.length >= 240
    || value.aliases.length > 0
    || value.competitors.length > 0;
}

function uniqueList(value: unknown) {
  if (!Array.isArray(value)) return [];
  return Array.from(
    new Set(
      value
        .map((item) => (typeof item === "string" ? item.replace(/\s+/g, " ").trim() : ""))
        .filter(Boolean)
    )
  );
}

function compact(value: unknown, maxLength: number) {
  if (typeof value !== "string") return "";
  const clean = value.replace(/\r\n/g, "\n").trim();
  return clean.length > maxLength ? clean.slice(0, maxLength) : clean;
}

function fallbackBrandAliases(input: BrandResearchInput) {
  const brand = compact(input.brand, 160);
  const displayName = compact(input.display_name, 160);
  const organization = compact(input.organization_name, 180);
  return uniqueList([
    brand,
    displayName,
    organization,
    brand.toLowerCase(),
    brand.normalize("NFD").replace(/[\u0300-\u036f]/g, ""),
    `${brand} ${input.industry}`,
    ...input.subindustries.map((subindustry) => `${brand} ${subindustry}`)
  ]);
}

function fallbackStrategicDescription(input: BrandResearchInput) {
  const countryLabels = describeCountryCodes(input.countries).join(", ");
  if (input.locale === "en-US") {
    return [
      `${input.display_name || input.brand} requires researched validation as a ${input.industry} brand`,
      input.subindustries.length > 0 ? `with an initial focus on ${input.subindustries.join(", ")}` : "",
      countryLabels ? `for ${countryLabels}` : "",
      "before opening corpus ingestion, queries, and analysis.",
      "This operational draft keeps Brand OS moving when external research is incomplete; validate it against the official site, public handles, actual competitors, first-party performance, and social listening before treating it as canonical context."
    ].filter(Boolean).join(" ");
  }
  return [
    `${input.display_name || input.brand} requiere validacion investigada como marca de ${input.industry}`,
    input.subindustries.length > 0 ? `con foco inicial en ${input.subindustries.join(", ")}` : "",
    countryLabels ? `para ${countryLabels}` : "",
    "antes de abrir corpus, queries y analisis.",
    "Este borrador operativo existe para no bloquear el Brand OS cuando la investigacion externa regresa incompleta; debe validarse con sitio oficial, handles publicos, competidores reales, performance propia y social listening antes de usarse como contexto canonico."
  ].filter(Boolean).join(" ");
}

function fallbackKnowledgeNotes(input: BrandResearchInput) {
  const countryLabels = describeCountryCodes(input.countries).join(", ");
  if (input.locale === "en-US") {
    return [
      `- Initial intake: ${input.display_name || input.brand} / ${input.organization_name || input.brand}.`,
      `- Captured market: ${countryLabels || "Global"}.`,
      `- Initial taxonomy: ${input.industry}${input.subindustries.length ? ` / ${input.subindustries.join(", ")}` : ""}.`,
      "- Validate next: official site, sales channels, app, social profiles, public claims, recent news, and direct competitors.",
      "- Main research challenges: disambiguate mentions, separate generic category noise, map actual competitors, validate purchase barriers and triggers, and connect findings to Data OS.",
      "- This block is a traceable fallback and must not be treated as final research."
    ].join("\n");
  }
  return [
    `- Intake inicial: ${input.display_name || input.brand} / ${input.organization_name || input.brand}.`,
    `- Mercado capturado: ${countryLabels || "Global"}.`,
    `- Taxonomia inicial: ${input.industry}${input.subindustries.length ? ` / ${input.subindustries.join(", ")}` : ""}.`,
    "- Pendiente validar: sitio oficial, canales de venta, app, perfiles sociales, claims publicos, notas recientes y competidores directos.",
    "- Principales retos de investigacion: desambiguar menciones, separar ruido generico de categoria, mapear competidores reales, validar barreras/triggers de compra y conectar hallazgos con Data OS.",
    "- Este bloque es un fallback trazable; no debe tratarse como investigacion final."
  ].join("\n");
}
