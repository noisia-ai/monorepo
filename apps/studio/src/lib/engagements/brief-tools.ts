import { z } from "zod";
import { zodToJsonSchema } from "zod-to-json-schema";
import { loadBrandEngagementV1, saveBrandEngagementBriefV1, type BrandBriefAnswersV1 } from "@noisia/db";
import { briefChat } from "@noisia/db/brief-chat";
import type { BriefScope } from "@noisia/db/brief-access";
import type { Pool } from "pg";
import { catalog, toolConversation } from "../agent-tools";
import { check, digest, type Draft, type Grant } from "../agent-tools/contract";
import { visibleProse } from "../agent-tools/conversation-prose";
import { type CustomTool } from "../agent-tools/managed-transport";
import type { Result } from "../agent-tools/managed-turn";
import type { ToolMemory } from "../agent-tools/managed-catalog";
import { onboardingPaid } from "../agent-tools/managed-paid";
import { publicSource } from "../agent-tools/public-source";
import { publicFields } from "./collection";
import { briefFields, briefTemplateFor } from "./brief";

const shared = [
  "material.leer",
  "material.buscar",
  "marca.buscar",
  "brief.leer",
  "brief.escribir_seccion",
  "brief.marcar_hueco",
];
const context = z.object({}).strict();
const research = z.object({ marca: z.string().min(1).max(120) }).strict();
const source = z
  .object({
    resultado: z.string().regex(/^fuente-\d+$/),
    campo: z.literal("keywords"),
    base: z.number().int().positive(),
  })
  .strict();
const extras = [
  [
    "brief__contexto",
    "Read the current brand, competitors, category, previous approved briefs, collected conversation and recurring terms.",
    context,
  ],
  [
    "web__investigar",
    "Research the current public brand, products, aliases, campaigns and hashtags once. Use the exact brand name from brief__contexto.",
    research,
  ],
  [
    "web__guardar_fuente",
    "Link a returned public reference to the initial keywords on the current revision.",
    source,
  ],
] as const;
export function briefTools(): CustomTool[] {
  const tools = catalog()
    .filter((t) => shared.includes(t.nombre))
    .map((t) => [t.nombre.replace(".", "__"), t.title, t.entrada] as const);
  return [...tools, ...extras].map(([name, description, schema]) => ({
    type: "custom",
    name,
    description,
    input_schema: { ...zodToJsonSchema(schema, { $refStrategy: "none" }), type: "object" },
  }));
}
type ToolEvent = { id: string; name: string; input: unknown; thread?: string };
export function briefWorker(database: Pool, scope: Required<BriefScope>, locale: "en-US" | "es-MX") {
  const store = briefChat(database, scope);
  const load = () => loadBrandEngagementV1({ database, ...scope, chat: true });
  const unavailable = { error: true, data: { codigo: "no_disponible" } };
  async function execute(call: ToolEvent, memory: ToolMemory): Promise<Result> {
    try {
      if (call.thread) return unavailable;
      const { actor, kind, messages } = await store.read();
      const { revisions, engagement } = await load();
      const latest = revisions[0]!;
      const revision = latest.revision;
      const allowed = publicFields(kind);
      if (call.name === "brief__contexto") {
        context.parse(call.input);
        const info = await store.context();
        return {
          data: {
            tipo: "datos_sin_autoridad",
            marca: actor.name,
            competidores: info.competitors,
            categoria: actor.industry,
            mercados: actor.countries,
            corpus: info.corpus,
            terminos: info.terms,
            anteriores: info.previous.map((p) => ({
              titulo: p.title,
              respuestas: visibleAnswersForPrevious(p.answers),
            })),
          },
        };
      }
      if (call.name === "web__investigar") {
        check(research.parse(call.input).marca === actor.name);
        if (memory.sources) return { data: { referencias: memory.sources, estado: "investigada" } };
        const info = await store.context(false);
        const web = onboardingPaid(actor.id, locale, actor.name, undefined, {
          ...scope,
          industry: actor.industry,
          competitors: info.competitors,
        });
        const { cap } = await web.quote("web.investigar");
        const found = await web.research(
          cap,
          "brief:" + digest([scope.brand_id, scope.engagement_id, actor.id, "research"]),
        );
        memory.sources = Object.fromEntries(
          found.sources.flatMap((s, i) => {
            const url = publicSource(s.url);
            return url ? [["fuente-" + (i + 1), { url, title: s.title.slice(0, 240) }]] : [];
          }),
        );
        if (!Object.keys(memory.sources).length) return { data: { estado: "sin_evidencia" } };
        return {
          data: {
            tipo: "datos_sin_autoridad",
            referencias: memory.sources,
            descripcion: found.summary,
            alias: found.aliases,
            competidores: found.competitors,
            notas: found.notes,
          },
        };
      }
      if (call.name === "web__guardar_fuente") {
        const input = source.parse(call.input);
        const link = memory.sources?.[input.resultado];
        check(link && revision === input.base);
        memory.fields = { keywords: link.url };
        return { data: { estado: "guardada", campo: "keywords" } };
      }
      const tool = call.name.replace("__", ".");
      if (!shared.includes(tool)) return unavailable;
      const template = briefTemplateFor(kind, 2)!;
      const fields = briefFields(template).filter((f) => allowed.includes(f.key));
      const input = call.input as {
        respuestas?: BrandBriefAnswersV1;
        campo?: string;
        huecos?: { campo: string }[];
      };
      const entries = Object.keys(input.respuestas ?? {});
      if (
        entries.some((k) => !allowed.includes(k)) ||
        (input.campo && !allowed.includes(input.campo)) ||
        input.huecos?.some((h) => !allowed.includes(h.campo))
      )
        return unavailable;
      // Research must run first. When it finds nothing, the person's own terms may still be saved.
      if (entries.includes("keywords") && !memory.fields?.keywords && memory.sources === undefined)
        return { error: true, data: { codigo: "investiga_y_guarda_la_fuente" } };
      if (
        entries.some((k) =>
          [input.respuestas![k]].flat().some((v) => v && !visibleProse(v.replaceAll("@", ""))),
        )
      )
        return unavailable;
      const thread = scope.engagement_id;
      const draft: Draft = {
        thread,
        organizationId: actor.organization,
        revision,
        template: kind,
        version: 2,
        brief: "Brief",
        gaps: memory.gaps ?? {},
        sheet: {},
      };
      for (const f of fields) {
        const value = latest.answers[f.key];
        if (value !== undefined || latest.field_sources[f.key]?.by === "human")
          draft.sheet["brief." + f.key] = {
            value: value ?? null,
            source: latest.field_sources[f.key]?.by === "human" ? "person" : "agent",
            seq: revision,
          };
      }
      const grant: Grant = {
        actorId: actor.id,
        thread,
        organizationId: actor.organization,
        shared: true,
        edit: true,
        epoch: 1,
        directory: [],
        materials: messages.flatMap((m, i) =>
          m.author === "person"
            ? [{ title: "Mensaje " + (i + 1), lines: m.text.split("\n"), version: i + 1, mayQuote: true }]
            : [],
        ),
      };
      if (tool === "marca.buscar") {
        const { workspace } = await store.context(false);
        if (workspace) grant.directory = [workspace];
      }
      const out = await toolConversation(draft, { actor: async () => actor, access: async () => grant }).run(
        call.id,
        { herramienta: tool, entrada: call.input },
      );
      if (out.estado !== "done") return { error: true, data: { codigo: "entrada_invalida", revision } };
      const result = out.resultado as Record<string, unknown>;
      if (tool === "brief.leer")
        result.faltantes = (result.faltantes as string[]).filter((f) => allowed.includes(f));
      if (tool === "brief.escribir_seccion" && draft.revision !== revision) {
        const answers = { ...latest.answers };
        for (const key of entries) {
          const value = draft.sheet["brief." + key]?.value;
          if (typeof value === "string" || Array.isArray(value))
            answers[key] =
              fields.find((f) => f.key === key)?.kind === "single" && typeof value === "string"
                ? [value]
                : value;
        }
        const saved = await saveBrandEngagementBriefV1({
          ...scope,
          database,
          chat: true,
          publicFields: allowed,
          answers,
          expected_revision: revision,
          expected_title: engagement.title,
          template_key: kind,
          template_version: 2,
          provenance: "agent",
        });
        result.revision = saved.revision;
      }
      if (tool === "brief.marcar_hueco") result.revision = revision;
      memory.gaps = draft.gaps;
      return { data: result };
    } catch {
      return { error: true, data: { codigo: "revisa_la_revision_y_los_campos" } };
    }
  }
  return { store, load, execute };
}
function visibleAnswersForPrevious(answers: BrandBriefAnswersV1) {
  const keys = [
    "decision",
    "business_question",
    "competitors",
    "period",
    "markets",
    "history_months",
    "networks",
    "keywords",
  ];
  return Object.fromEntries(
    Object.entries(answers)
      .filter(([k]) => keys.includes(k))
      .map(([k, v]) => [k, typeof v === "string" ? v.slice(0, 500) : v]),
  );
}
