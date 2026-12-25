import {limitDetail,reviewBatch,reviewResult} from "./review-batch";
import { storyQuoteLimit } from "../study-stories/schema";
import { coverage, providerAvailable } from "../study-style/photo-coverage";
import { briefCompetitors, planDesign, photoForSlide } from "./design";
import { studyBrief } from "../study-data/brand";
import { embedArtwork } from "../study-page/embed";
import { library as explorations } from "@noisia/db/study-book/composition-explorations";
import { ledger } from "@noisia/db/study-book/composition-units";
import { z } from "zod";
import { gateNotes, boundedNotes } from "./notices";
import { getRefs } from "@noisia/db/study-book/data-refs";
import { revisionStore, transaction, requireIdle, latest, type Scope, type Revision } from "@noisia/db/study-book/composition-revisions";
import {
  compositionTools as tools,
  dataTools,
  dataToolNameSchema,
  styleToolInputs,
  type Patch,
} from "../study-spec/tools";
import { storyLiteral, studyDocumentSchema, type StudyDocument } from "../study-spec/layers";
import { pageSchema, type Slide, type Block } from "../study-spec/page";
import { approvalMode, type ApprovalStep } from "../study-spec/theme";
import { gates, type Finding } from "../study-spec/gates";
import { session, teamScope, type StudyDataContext } from "../study-data/scope";
import { references } from "../study-data/refresh";
import { rowLimitMessage, runStudyDataTool, snapshotAction, StudyFilterError } from "../study-data/run";
import { assetForStudy, studyMarks, loadStudyTheme, studyRules, styleTools } from "../study-style";
import { library, composerEnabled } from "./catalog";
import { inspect, blocked, type Sources, problem } from "./gates";
import { toolDiagnostic, withRenderRetry } from "./provider";
import { renderPage, renderStories, visualChecks } from "./render";
import type { Result } from "../agent-tools/managed-turn";

export type Draft = Omit<StudyDocument, "findings"> & Partial<Pick<StudyDocument, "findings">>;
export type Store = ReturnType<typeof revisionStore>;
import { fillStoryVoices } from "./voices";
type Edit = { reviewSlides?:string[]; automaticStories?:boolean; chatBase?: number; acceptedSuggestion?: number; origin?: "persona" | "turno"; rejections?: number; storyRejections?: number };
export type Runtime = Edit & {
  chatTool?: "exploracion.agregar";
  store: Store;
  edition: StudyDocument["edition"];
  sources: (draft: Draft, role?: "team" | "client") => Promise<Sources>;
};
export function scope(ctx: StudyDataContext): Scope {
  const s = teamScope(ctx.actor, ctx.scope);
  if (!s.study || !composerEnabled()) throw Error("acceso_denegado");
  return { ...s, study: s.study };
}
export async function sources(
  ctx: StudyDataContext,
  draft: Draft,
  role: "team" | "client" = "team",
): Promise<Sources> {
  const s = scope(ctx),
    json = JSON.stringify(draft);
  const ids = [...new Set(json.match(/[qc]_[0-9a-f]{12}/g) ?? [])];
  const [theme, rules, rows, brief,photos] = await Promise.all([
    loadStudyTheme(ctx.scope),
    studyRules(ctx.scope),
    getRefs(ctx.database, s, ids),
    studyBrief({db:ctx.database,s}),
    coverage(ctx.database,ctx.scope,draft.plan.image_style.scenes),
  ]);
  const refs = references(rows, role);
  const idsToLoad = new Set(json.match(/a_[0-9a-f]{12}/g) ?? []);
  for (const mark of [theme.logo, theme.co_brand]) if (mark?.startsWith("a_")) idsToLoad.add(mark);
  const assets: Record<string, string> = {};
  for (const asset of idsToLoad) {
    try {
      assets[asset] = await assetForStudy(ctx.database, ctx.scope, asset);
    } catch (error) {
      // Resolution distinguishes an optional logo from required evidence.
      if (!(error instanceof Error) || error.message !== "asset_missing") throw error;
    }
  }
  if (draft.page.slides.some(slide=>slide.blocks.some(b=>
    ["cover","brand_cards","heatmap","motive_brand_matrix"].includes(b.component) || ("chart" in b && b.chart.type==="heatmap")))) {
    Object.assign(assets,await studyMarks(ctx.database,ctx.scope));
  }
  Object.assign(refs, await embedArtwork(assets));
  const done = new Set(
    (await ledger(ctx.database, s).state()).filter((u) => u.status === "done").map((u) => u.name),
  );
  return {
    theme,
    rules,
    refs,
    photos,
    photosUnavailable: !providerAvailable(),
    sample:brief.sample,
    questions:brief.questions??[],
    competitors: briefCompetitors(brief.answers.competitors, brief.answers.report_competitors),
    approvals: { plan: done.has("plan"), tres_frases: done.has("hallazgos"), historias: done.has("lista") },
  };
}
export async function runtime(ctx: StudyDataContext): Promise<Runtime> {
  const store = revisionStore(ctx.database, scope(ctx));
  const { info, locale, period } = await session(ctx);
  const edition = {
    language: locale,
    markets: info.countries.filter((c) => /^[A-Z]{2}$/.test(c)),
    period,
    verbs: locale === "es-MX" ? { up: "Motiva", down: "Desmotiva" } : { up: "Motivates", down: "Discourages" },
  };
  return { store, edition, sources: (d, role) => sources(ctx, d, role) };
}
const preconditions = [
  "elemento_duplicado",
  "elemento_ausente",
  "movimiento_invalido",
  "identidad_incorrecta",
  "posicion_invalida",
  "bloque_invalido",
  "lamina_invalida",
  "historias_pendientes",
  "plan_invalido",
  "plan_con_hallazgos",
  "plan_cerrado",
  "plan_sin_aprobar",
  "capitulo_ausente",
  "hallazgos_pendientes",
  "escena_sin_origen",
  "lista_sin_aprobar",
  "historias_no_coinciden",
  "referencia_ausente",
  "sugerencia_ausente",
] as const;
function requireState(ok: unknown, code: (typeof preconditions)[number] | "revision_cambio"): asserts ok {
  if (!ok) throw Error(code);
}
function modify<T extends Slide | Block>(list: T[], id: string, p: Patch, value: T | undefined) {
  const i = list.findIndex((item) => item.id === id);
  requireState(
    p.op === "agregar" ? i === -1 : i >= 0,
    p.op === "agregar" ? "elemento_duplicado" : "elemento_ausente",
  );
  if (p.op === "quitar") {
    list.splice(i, 1);
    return;
  }
  if (p.op === "mover") {
    requireState(!value, "movimiento_invalido");
    value = list.splice(i, 1)[0];
  }
  requireState(value && value.id === id, "identidad_incorrecta");
  const at = p.posicion ?? list.length;
  requireState(at <= list.length, "posicion_invalida");
  if (p.op === "reemplazar") list[i] = value;
  else list.splice(at, 0, value);
}
export function patch(d: Draft, changes: Patch[]) {
  for (const p of changes) {
    const slides = d.page.slides;
    if (p.bloque) {
      const parent = slides.find((slide) => slide.id === p.lamina);
      requireState(parent && (!p.valor || "component" in p.valor), "bloque_invalido");
      modify(parent.blocks, p.bloque, p, p.valor);
    } else {
      requireState(!p.valor || "blocks" in p.valor, "lamina_invalida");
      modify(slides, p.lamina, p, p.valor);
    }
    const scenes = d.stories?.stories.flatMap((st) =>
      st.scenes.flatMap((scene, i) => (scene.from_slide === p.lamina ? [st.id + "/" + (i + 1)] : [])),
    );
    if (scenes?.length && !d.stale?.some((t) => t.slide === p.lamina))
      (d.stale ??= []).push({ slide: p.lamina, scenes });
  }
  d.page = pageSchema.parse(d.page);
}
const reject = (findings: Finding[], editorial = false): Result => ({
  error: true, data: { estado: "rechazada", findings, ...(editorial ? { editorial: true } : {}) },
});
const softStories = new Set(["orden","capitulo_completo","una_cifra_por_pantalla","limites_moviles"]);
// Name each proof the plan cannot use, so the agent can drop it and record the gap.
function planIssues(chapters: Draft["plan"]["chapters"]) {
  const ids = new Set<string>();
  return chapters.flatMap((c, i) => {
    const out: Finding[] = [];
    if (ids.has(c.id))
      out.push(problem("limite_campo", "chapters." + i + ".id", "El id " + c.id + " se repite. Usa ids únicos."));
    ids.add(c.id);
    c.proof.forEach((p, j) => {
      const at = "chapters." + i + ".proof." + j;
      if ("estudio" in p.params && p.params.estudio !== "actual")
        out.push(problem("limite_campo", at, "Usa estudio «actual»."));
      else if (!dataTools[p.tool].available)
        out.push(
          problem(
            "limite_campo",
            at,
            p.tool + " todavía no está disponible. Quita esta prueba y anota la fuente que falta en empty.",
          ),
        );
      else if (!dataTools[p.tool].input.safeParse(p.params).success)
        out.push(
          problem(
            "limite_campo",
            at,
            "Los parámetros de " + p.tool + " no coinciden con su herramienta. Usa los mismos que aceptó la consulta.",
          ),
        );
    });
    return out;
  });
}
const pointerHint =
  "Usa q_<12 hex>.<columna>[<dimensión>=<clave>] con la ref, las columnas y las claves k del resultado de la herramienta de datos. Ejemplo: q_0123456789ab.mentions[motivo=m01].";
const hints: Record<string, string> = {
  invalid_box: "Usa [izquierda, arriba, derecha, abajo] con área positiva sobre 1920 × 1080 o 1024 × 1536 para retrato. Mantén las cuatro coordenadas dentro del lienzo.",
  scene_count: "Iguala count al número de fichas de image_style.scenes.",
  duplicate_scene: "Usa una key distinta por escena.",
  "Invalid pointer": pointerHint,
  "Invalid reference":
    'Escribe la cifra como {"ref":"q_<12 hex>[<dimensión>=<clave>]","field":"<columna>"}, con la ref, la columna y las claves k del resultado de la herramienta de datos. Ejemplo: {"ref":"q_0123456789ab[motivo=m01]","field":"mentions"}.',
  "Invalid assertion":
    "Escribe expr como una comparación entre variables, por ejemplo a > b o a + b >= c, y declara cada variable en vars con un puntero.",
};
const saved = (r: Revision): Result => ({
  data: {
    revision: r.revision,
    stale: (r.document as Draft).stale ?? [],
    ...(r.degraded ? { degraded: true, pendientes: r.pending } : {}),
    ...(r.origin === "turno" && r.suggestions?.length && r.reason === "sugerencia"
      ? { estado: "sugerencia" }
      : {}),
  },
});
const writable = new Set([
  "plan.proponer",
  "hallazgos.guardar",
  "pagina.guardar",
  "historias.lista",
  "historias.guardar",
]);
// Report the first divergence in list order. Do not echo story content or evidence.
function storyMismatch(d: Draft) {
  const items = d.story_list?.items ?? [];
  const stories = d.stories?.stories ?? [];
  for (let i = 0; i < Math.max(items.length, stories.length); i++) {
    const item = items[i],
      story = stories[i];
    const historia = item?.id ?? story?.id;
    if (!item || !story || item.id !== story.id || item.kind !== story.kind)
      return {
        historia,
        posicion: i + 1,
        esperado: item ? { id: item.id, kind: item.kind } : null,
        recibido: story ? { id: story.id, kind: story.kind } : null,
        arreglo: "Respeta la cantidad, el orden, el id y el tipo de cada historia de historias.lista.",
      };
    for (let j = 0; j < Math.max(item.scenes.length, story.scenes.length); j++) {
      const expected = item.scenes[j],
        actual = story.scenes[j];
      if (!expected || !actual || expected.type !== actual.type || expected.from_slide !== actual.from_slide)
        return {
          historia,
          escena: j + 1,
          esperado: expected ? { type: expected.type, from_slide: expected.from_slide } : null,
          recibido: actual ? { type: actual.type, from_slide: actual.from_slide } : null,
          arreglo:
            "Ajusta la escena a historias.lista. Las posiciones comienzan en uno y null indica una escena ausente.",
        };
    }
  }
}
const validationCodes = new Set([
  ...preconditions,
  "entrada_invalida",
  "filtro_no_disponible",
  "limite_campo",
  "free_too_long",
  "free_too_deep",
  "laminas_invalidas",
  "historias_invalidas",
  "imagen_invalida",
  "no_disponible",
  "composicion_en_curso",
  "herramienta",
  "acceso_denegado", "mapa_reemplazado",
  "turno_distinto",
  "study_forbidden",
]);
export function toolFailure(error: unknown): Result {
  const e = error as { code?: string; message?: string } | null;
  const code = error instanceof z.ZodError ? "entrada_invalida" : (e?.code ?? e?.message ?? "");
  if (validationCodes.has(code) || ["instantanea_demasiado_grande","cita_no_capturable","revision_cambio",
    "referencia_cambiada","demasiadas_filas"].includes(code)) console.warn("study_tool_failure", {code});
  if (code === "instantanea_demasiado_grande")
    return { error: true, data: { estado: "validacion", codigo: code, accion: snapshotAction } };
  if (code === "cita_no_capturable")
    return { error: true, data: { estado: "validacion", codigo: code, accion: "Elige otra cita." } };
  if (code === "revision_cambio" || code === "referencia_cambiada")
    return { error: true, data: { estado: "revision_cambio", codigo: code, accion: "pagina.leer" } };
  if (code === "demasiadas_filas")
    return { error: true, data: { estado: "validacion", codigo: code, mensaje: rowLimitMessage } };
  if (error instanceof StudyFilterError)
    return { error: true, data: { estado: "validacion", codigo: code, mensaje: error.message } };
  if (error instanceof z.ZodError) {
    // Name the first offending field so the agent can correct its own input. Only the agent's input is echoed.
    const issue = error.issues[0];
    const campo = issue?.path.map(String).join(".") || "entrada";
    return {
      error: true,
      data: {
        estado: "validacion",
        codigo: "entrada_invalida",
        campo,
        mensaje: ("Corrige " + campo + ": " + (issue?.message ?? "valor no válido")).slice(0, 240),
      },
    };
  }
  if (validationCodes.has(code)) return { error: true, data: { estado: "validacion", codigo: code } };
  // The agent only sees a retryable failure. The operator needs the cause in the logs.
  console.error("study_tool_failure", toolDiagnostic(error));
  return { error: true, data: { estado: "infraestructura", codigo: "infraestructura", reintentar: true } };
}
function edited(name: string, input: unknown) {
  switch (name) {
    case "pagina.guardar":
      return tools[name].parse(input).cambios.map((c) => "slide:" + c.lamina);
    case "hallazgos.guardar":
      return ["claims", "three"];
    case "historias.lista":
      return ["story_list", "stories"];
    case "historias.guardar":
      return ["stories"];
    default:
      return [];
  }
}
function checkDraft(d: Draft, s: Sources) {
  if (!d.findings) return [];
  const doc = { ...d, findings: d.findings, stories: d.stale?.length ? undefined : d.stories };
  if (doc.page.slides.length) studyDocumentSchema.innerType().parse(doc);
  return inspect(doc, s).findings.filter((f) => f.severidad === "bloquea");
}
export async function compose(env: Runtime, name: string, input: unknown, key: string): Promise<Result> {
  try {
    if (!Object.hasOwn(tools, name)) throw Error("herramienta");
    const request = { name, input };
    if (writable.has(name)) {
      const prior = await env.store.replay(key, request);
      if (prior) return env.reviewSlides && name==="pagina.guardar"?reviewResult(prior):saved(prior);
      if(env.reviewSlides && name==="pagina.guardar")return await reviewBatch(env,input,key,patch);
    }
    const call = tools[name as keyof typeof tools].parse(input);
    const current = await env.store.read("revision" in call ? call.revision : undefined);
    const revision = current?.revision ?? 0;
    if (name === "pagina.leer") {
      if (!current) return { data: { revision: 0 } };
      const { laminas } = tools["pagina.leer"].parse(input);
      const d = current.document as Draft;
      return {
        data: {
          revision,
          pendientes: current.pending,
          sugerencias: current.suggestions,
          autoria: current.authorship,
          document: laminas ? { ...d, page: { slides: d.page.slides.filter((s) => laminas.includes(s.id)) } } : d,
        },
      };
    }
    if (!writable.has(name)) {
      requireState(current && "revision" in call && revision === call.revision, "revision_cambio");
      const d = studyDocumentSchema.parse(current.document);
      // Previews and checks see what the client will read. Team-only fields, such as the
      // writer of a quote, never enter the sealed document the renderer guards.
      const { page, stories, findings } = inspect(d, await env.sources(d, "client"), name === "compuertas.correr");
      if (!page) return reject(findings);
      if (name === "pagina.renderizar") {
        const a = tools[name].parse(input);
        return await withRenderRetry("slides",()=>renderPage(page, a.laminas, a.modo));
      }
      if (name === "historias.renderizar" && stories && !d.stale?.length)
        return await withRenderRetry("stories",()=>renderStories(page, stories, tools["historias.renderizar"].parse(input).historias));
      requireState(name === "compuertas.correr", "historias_pendientes");
      const a = tools[name].parse(input);
      if (["todas", "forma", "historias"].includes(a.grupo))
        findings.push(...(await visualChecks(page, stories, a.laminas)));
      return { data: { revision, findings: findings.filter((f) => a.grupo === "todas" || a.grupo === f.grupo) } };
    }
    const origin = env.origin ?? "turno";
    const chat = env.chatBase !== undefined;
    if (chat) requireState(env.chatBase === revision, "revision_cambio");
    const manual = origin === "persona" && !chat;
    const authorship = { ...current?.authorship };
    const targets = edited(name, input);
    const suggestions = (current?.suggestions ?? []).filter(
      (_, index) => origin !== "persona" || index !== env.acceptedSuggestion,
    );
    let d: Draft;
    let baseline: (() => Finding[]) | undefined;
    if (name === "plan.proponer") {
      const prior = current?.document as Draft | undefined;
      // The plan can be replaced while its stage is open and nothing depends on it yet.
      if (prior) {
        requireState(!prior.findings && !prior.page.slides.length, "plan_con_hallazgos");
        requireState(manual || !(await env.sources(prior)).approvals?.plan, "plan_cerrado");
      }
      const plan = tools[name].parse(input);
      const issues = planIssues(plan.chapters);
      if (plan.image_style.scenes.length) {
        const { checkScenes } = await import("../study-style/images");
        try {
          checkScenes(plan.image_style);
        } catch (error) {
          if (!(error instanceof Error) || !["unsafe_brief", "repeated_scene"].includes(error.message))
            throw error;
          const { scene, axis } = error as { scene?: string; axis?: string };
          issues.push(
            problem(
              "limite_campo",
              "image_style.scenes",
              error.message === "unsafe_brief"
                ? axis === "finding"
                  ? `En la escena ${scene}, finding cita texto o una cuenta. Escribe el tema del hallazgo con tus palabras, sin comillas ni nombres.`
                  : `La escena ${scene} pide algo que no se fotografía. Describe adultos en una escena documental sin marcas, textos ni figuras públicas.`
                : axis === "people"
                  ? "Todas las escenas tienen la misma cantidad de personas. Usa al menos dos valores distintos de people."
                  : axis === "setting"
                    ? "Todas las escenas están en el mismo setting. Alterna al menos dos, por ejemplo inside y outside."
                    : `Dos escenas repiten ${axis}. Cada escena necesita un valor distinto de emotion, light y camera.`,
            ),
          );
        }
      }
      if (!plan.chapters.length || issues.length)
        return { error: true, data: { estado: "validacion", codigo: "plan_invalido", findings: issues } };
      d = {
        version: "study-agent-v1",
        edition: env.edition,
        plan: { ...plan, status: "propuesto" },
        page: { slides: [] },
      };
    } else {
      requireState(current && "base_revision" in call && call.base_revision === revision, "revision_cambio");
      d = structuredClone(current.document) as Draft;
      if (origin === "turno" && targets.some((k) => authorship[k] === "persona")) {
        const proposed = [...suggestions.slice(-9), request];
        // A suggestion contains untrusted material. Never feed it to the page resolver.
        const r = await env.store.save({
          base: revision,
          key,
          origin,
          reason: "sugerencia",
          document: d,
          input: request,
          authorship,
          suggestions: proposed,
          pending: boundedNotes(current.pending ?? []),
          degraded: current.degraded,
        });
        return saved(r);
      }
      const previous = await env.sources(d);
      // Compare with a distinct revision only if the candidate actually has blockers.
      // An earlier broken story is never a reason to accept another broken story.
      const before = current.document as Draft;
      if (name === "historias.guardar" || name === "historias.lista") {
        baseline = () => checkDraft({ ...before, stories: undefined }, previous);
      } else if (name === "hallazgos.guardar") {
        baseline = () => checkDraft(before, previous);
      }
      requireState(
        d.plan.status === "aprobado" || previous.approvals?.plan || manual,
        "plan_sin_aprobar",
      );
      if (name === "hallazgos.guardar") {
        const { claims, three } = tools[name].parse(input);
        requireState(
          claims.every((c) => d.plan.chapters.some((ch) => ch.id === c.chapter)),
          "capitulo_ausente",
        );
        d.findings = { claims, three };
      } else {
        requireState(
          d.findings &&
            (approvalMode(previous.rules, "tres_frases") === "automatico" || previous.approvals?.tres_frases),
          "hallazgos_pendientes",
        );
        if (name === "pagina.guardar") patch(d, tools[name].parse(input).cambios);
        else if (name === "historias.lista") {
          const { items } = tools[name].parse(input);
          requireState(
            items.length &&
              items.every(
                (it) =>
                  d.findings!.claims.some((c) => c.id === it.claim) &&
                  it.scenes.every((sc) => d.page.slides.some((s) => s.id === sc.from_slide)),
              ),
            "escena_sin_origen",
          );
          for (const item of items) for (const [index, scene] of item.scenes.entries()) {
            if (scene.type !== "quote" && scene.type !== "post") continue;
            const slide = d.page.slides.find(s => s.id === scene.from_slide)!;
            const fits = slide.blocks.some(block => "data" in block && Object.values(block.data).some(value =>
              Array.isArray(value) && value.some(id => {
                const q = previous.refs[id];
                if (!q || typeof q === "string" || !("text" in q) || !q.verified || q.id !== id) return false;
                return storyLiteral.safeParse(q.text).success;
              })));
            if (!fits) return {
              error: true,
              data: { estado: "validacion", codigo: "cita_no_cabe", historia: item.id, escena: index + 1, lamina: slide.id,
                arreglo: d.edition.language==="es-MX"
                  ? `Escena ${index+1}. No hay una cita literal de hasta ${storyQuoteLimit} caracteres. Busca con citas.candidatas y cortas=true, añade la cita con pagina.guardar o elige otra lámina u otro tipo de escena. Si no hay voz, omítela sin recortar la cita.`
                  : `Scene ${index+1}. No literal quote fits the ${storyQuoteLimit} character limit. Use citas.candidatas with cortas=true and add it with pagina.guardar. If none exists, omit the voice without shortening a quote.` },
            };
          }
          d.story_list = { items, status: "propuesta" };
          delete d.stories;
        } else {
          requireState(
            name === "historias.guardar" &&
              (d.story_list?.status === "aprobada" ||
                previous.approvals?.historias ||
                approvalMode(previous.rules, "historias") === "automatico"),
            "lista_sin_aprobar",
          );
          d.stories = tools[name].parse(input).cambios;
          const mismatch = storyMismatch(d);
          if (mismatch)
            return {
              error: true,
              data: { estado: "validacion", codigo: "historias_no_coinciden", ...mismatch },
            };
          if(env.automaticStories && origin==="turno" && authorship.story_list!=="persona" &&
             approvalMode(previous.rules,"historias")==="automatico")fillStoryVoices(d,previous.refs);
          delete d.stale;
        }
      }
    }
    const s = await env.sources(d);
    if (name === "pagina.guardar") {
      for (const slide of d.page.slides) {
        if (!slide.image && photoForSlide(d.plan, slide, s)?.fallback) slide.background = "tema";
      }
    }
    if(name==="plan.proponer"){
      const issues=planDesign(d.plan,s);
      if(issues.length)return reject(issues);
    }
    const auto = (step: ApprovalStep) => approvalMode(s.rules, step) === "automatico";
    if (auto("plan")) d.plan.status = "aprobado";
    if (d.story_list && auto("historias")) d.story_list.status = "aprobada";
    const remaining = checkDraft(d, s);
    const existing = remaining.length && !manual ? baseline?.() : undefined;
    const introduced = existing ? remaining.filter(f =>
      !existing.some(old => old.id === f.id && old.lamina === f.lamina)) : remaining;
    if (name === "historias.guardar" && !manual) {
      const storyIssues = introduced.filter(f => f.grupo !== "texto" || f.bloque === "historias");
      const hard = storyIssues.some(f => f.grupo !== "historias" || !softStories.has(f.id));
      if (hard || (storyIssues.length && !env.storyRejections)) return reject(storyIssues,!hard);
    } else if (!manual && (env.rejections ?? 0) < 2) {
      // Editing one slide should not require fixing unrelated slides first.
      const added = introduced.filter(f => name !== "pagina.guardar" ||
        targets.includes("slide:" + f.lamina) || f.id === "frase_repetida" ||
        !d.page.slides.some(slide => slide.id === f.lamina));
      if (added.length) return reject(added);
    }
    if (origin === "persona") for (const k of targets) authorship[k] = "persona";
    return saved(
      await env.store.save({
        base: revision,
        key,
        origin,
        reason: chat ? "chat:" + (env.chatTool ?? name) : name,
        document: d,
        input: request,
        degraded: remaining.length > 0,
        pending: gateNotes(remaining, d.page.slides, d.edition.language),
        authorship,
        suggestions,
      }),
    );
  } catch (e) {
    if (e instanceof z.ZodError) {
      const findings = e.issues.map((i) => {
        const g = gates.find(
          (t) =>
            t.id === i.message ||
            (t.id === "em_dash" && i.message === "Invalid text" && JSON.stringify(input).includes("—")),
        );
        return problem(
          g?.id ?? "limite_campo",
          i.path.join(".") || "documento",
          (name==="pagina.guardar" && i.path[0]==="cambios" && typeof i.path[1]==="number"
            ? limitDetail((input as {cambios:unknown[]}).cambios[i.path[1]],env.edition.language==="es-MX") : undefined) ??
          (i.path.includes("boxes") ? hints.invalid_box : hints[i.message]) ??
            (i.code === "too_big" && i.type === "string"
              ? "Excede el máximo de " + i.maximum + " caracteres. Si es una cita, no la recortes: cambia la escena con historias.lista o usa otra lámina."
              : undefined) ??
            (i.path[0] === "image_style" && i.path[1] === "scenes"
              ? "Usa una ficha completa por escena, con key, shape y los campos del esquema, en lugar de una frase."
              : "Revisa el valor y el contrato del campo."),
          g?.grupo ?? "texto",
        );
      });
      return { error: true, data: { estado: "validacion", codigo: "esquema_incompatible", findings } };
    }
    return toolFailure(e);
  }
}
// Explicit team actions only. Resolve the payload from the locked revision,
// never accept a replacement document or a tool name from the browser.
export async function editorialChoice(
  env: Runtime,
  head: Revision,
  action: "accept" | "discard" | "keepStories",
  key: string,
  index?: number,
) {
  requireState((await env.store.read())?.id === head.id, "revision_cambio");
  const draft = structuredClone(head.document) as Draft;
  const suggestions = head.suggestions ?? [];
  if (action === "keepStories") {
    requireState(
      head.authorship?.stories === "persona" && draft.stories && draft.stale?.length,
      "historias_pendientes",
    );
    delete draft.stale;
  } else {
    const item = index === undefined ? undefined : suggestions[index];
    requireState(item && writable.has(item.name) && item.name !== "plan.proponer", "sugerencia_ausente");
    if (action === "accept") {
      const input = { ...(item.input as object), base_revision: head.revision };
      const saved = await compose({ ...env, origin: "persona", acceptedSuggestion: index }, item.name, input, key);
      if (saved.error) throw Error("sugerencia_ausente");
      return;
    }
  }
  const remaining = checkDraft(draft, await env.sources(draft));
  await env.store.save({
    base: head.revision,
    key,
    reason: action,
    origin: "persona",
    input: { action, index },
    document: draft,
    authorship: head.authorship,
    suggestions: suggestions.filter((_, i) => action !== "discard" || i !== index),
    degraded: remaining.length > 0,
    pending: gateNotes(remaining, draft.page.slides, draft.edition.language),
  });
}
export async function runTool(
  ctx: StudyDataContext,
  name: string,
  input: unknown,
  key: string,
  edit: Edit = {},
): Promise<Result> {
  const s = scope(ctx);
  await revisionStore(ctx.database, s).read();
  if (dataToolNameSchema.safeParse(name).success) return { data: await runStudyDataTool(name, input, ctx) };
  if (name === "estilo.catalogo")
    return { data: { ...library(), saved: await explorations(ctx.database, s).list() } };
  if (name.startsWith("exploracion.") || name === "correccion.anotar")
    return explore(await runtime(ctx), explorations(ctx.database, s), name, input, key, edit);
  if (name === "reglas.proponer" && edit.chatBase !== undefined) {
    const { proposalTools } = await import("../study-style/harvest");
    return transaction(ctx.database, s, async db => {
      await requireIdle(db, s);
      requireState((await latest(db, s))?.revision === edit.chatBase, "revision_cambio");
      return { data: await proposalTools(db, ctx.scope)[name](input) };
    });
  }
  if (Object.hasOwn(styleTools, name)) {
    const parsed =
      name === "reglas.proponer"
        ? tools[name].parse(input)
        : styleToolInputs[name as keyof typeof styleToolInputs].parse(input);
    const data = await styleTools[name]!(parsed, ctx.scope);
    if (data && typeof data === "object" && "estado" in data && data.estado === "validacion")
      return { error: true, data };
    return { data };
  }
  return compose({ ...(await runtime(ctx)), ...edit }, name, input, key);
}

export async function explore(
  env: Runtime, lib: Pick<ReturnType<typeof explorations>, "save" | "note">,
  name: string, input: unknown, key: string, edit: Edit,
): Promise<Result> {
  const head = await env.store.read();
  requireState(head, "revision_cambio");
  if (edit.chatBase !== undefined) requireState(edit.chatBase === head.revision, "revision_cambio");
  const d = studyDocumentSchema.parse(head.document);
  if (name === "correccion.anotar") {
    const a = tools[name].parse(input);
    requireState(
      d.page.slides.some((s) => s.id === a.lamina),
      "lamina_invalida",
    );
    await lib.note(key, head.revision, a.lamina, a.porque, a.alcance);
    return { data: { estado: "anotada" } };
  }
  const { spec, destino } = tools["exploracion.crear"].parse(input);
  requireState("ref" in spec.data, "referencia_ausente");
  const block = { id: "b1", area: "main" as const, component: "chart" as const, chart: spec };
  const slide = {
    id: "s01",
    layout: "full" as const,
    title: spec.title.text,
    title_kind: spec.title.kind,
    blocks: [block],
  };
  const preview = studyDocumentSchema.parse({
    ...d,
    page: { slides: [slide] },
    story_list: undefined,
    stories: undefined,
    stale: undefined,
  });
  const { page, findings } = inspect(preview, await env.sources(preview, "client"));
  if (!page || blocked(findings)) return reject(findings);
  if (name === "exploracion.guardar") {
    await lib.save(key, destino, spec, head.revision);
    return { data: { estado: "guardada", nombre: destino } };
  }
  if (name === "exploracion.agregar") {
    const target = d.page.slides.find((sl) => sl.id === destino);
    const slot =
      target &&
      Array.from({ length: 9 }, (_, i) => "b" + (i + 1)).find((id) => !target.blocks.some((b) => b.id === id));
    if (target && !slot) throw Error("limite_campo");
    const change = target
      ? {
          op: "agregar",
          lamina: destino,
          bloque: slot,
          valor: { ...block, id: slot, area: target.blocks[0]!.area },
        }
      : { op: "agregar", lamina: destino, valor: { ...slide, id: destino } };
    return compose(
      { ...env, ...edit, origin: "persona", chatTool: name },
      "pagina.guardar",
      { base_revision: head.revision, cambios: [change] },
      key,
    );
  }
  return renderPage(page, [slide.id]);
}

export function suggestionCards(head?: Revision) {
  return (head?.suggestions ?? []).map(({ name, input }) => {
    const text = (value: unknown) => (typeof value === "string" ? value.slice(0, 200) : "");
    if (name === "pagina.guardar") {
      const data = tools[name].safeParse(input);
      const change = data.data?.cambios[0]?.valor;
      return { label: "suggestSlide", text: text(change && "title" in change ? change.title : undefined) };
    }
    if (name === "hallazgos.guardar")
      return { label: "suggestFindings", text: text(tools[name].safeParse(input).data?.claims[0]?.text) };
    if (name === "historias.lista")
      return { label: "suggestList", text: text(tools[name].safeParse(input).data?.items[0]?.question) };
    return {
      label: "suggestStories",
      text: text(tools["historias.guardar"].safeParse(input).data?.cambios.stories[0]?.title),
    };
  });
}
