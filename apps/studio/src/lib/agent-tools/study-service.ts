import {safePage,publish,PublicationGates} from "../study-agent/publish";
import {revisionStore} from "@noisia/db/study-book/composition-revisions";
import {composerEnabled} from "../study-agent/catalog";
import {ledger} from "@noisia/db/study-book/composition-units";
import {shouldCompose,context,schedule} from "../study-agent/units";
import type {Actor} from "./contract";
import { isDeepStrictEqual } from "node:util";
import {
  brandBriefRevisionForStudyV1,
  loadBrandEngagementV1,
  listBrandEngagementsV1,
  linkStudyToBrandEngagementV1,
  readSignalStudiesV1,
  requestSignalStudyV1,
  continueSignalStudyV1,
  updateStudyBook,
} from "@noisia/db";
import { studyBookEstimate, SIGNAL_STUDY_AGENT_TEMPLATE_V1 as recipe } from "@noisia/query-engine";
import { studyAgentContext, studySurvey } from "@noisia/db/study-agent";
import { studyPublication, type PublicationScope } from "@noisia/db/study-publication";
import { readStudyDraft, editStudyDraft } from "@noisia/db/study-revisions";
import {
  studyFormFromBriefV1,
  studyNamesFromTextV1,
  studyBriefChoiceV1,
  studyBriefLanguage,
} from "@/lib/data-os/signal-study-api";
import { pool } from "@/lib/db";
import { isSignalListeningEnabled } from "@/lib/data-os/signal-listening-api";
import { isSignalWorkspaceApiEnabled } from "@/lib/data-os/serving";
import { draft } from "../study-preview/delivery";
import { measure } from "../study-preview/evidence";
import { publishedCopy } from "./client-reading";
import { visibleProse, modelProse } from "./conversation-prose";
import { editionSchema, editable, revise } from "../study-preview/author";
import { compileStudy } from "../study-preview/document";
import { renderStudy, resolveStudyTheme } from "../study-preview/render";
import { present } from "../study-preview/publication";
import type { Language } from "../study-preview/example";
import { check, digest } from "./contract";
import { readPage, consumeStudyQuote, studyAttempt } from "./study-guards";
import { studyIntent,type Decision } from "./study-intent";
import type { StudyAnswer, StudyCall } from "./studies";

type Request = Extract<StudyCall, { op: "preparar" }>;
type Action = "iniciar" | "continuar" | "medir" | "escribir";
export type StudyMemory = {
  request?: Request;
  study?: string;
  shown?: number;
  head?: string;
  price?: { amount?:number; action: Action; bound: string; turn: string; expires: number };
  writingPause?:{turn:string;bound:string;call:Extract<StudyCall,{op:"componer"}>};
  planKey?:string;
  charge?:{turn:string;action:Action;amount:number;bound:string};
  admission?:{turn:string;effects:string[]};
  verified?: string;
  result?: { turn: string; answer: StudyAnswer; cards?:StudyAnswer[]; steps: string[] };
};
type Input = {
  actor?:Actor;
  scope: PublicationScope;
  token?: string;
  language: Language;
  text: string;
  attempts: Record<string, { final?: { estado: string } }>;
  resume: boolean;
  decision?:Decision;
  resumeWriting?:string;
  previousRecipient?:string;
  checkpoint():Promise<void>;
  turn: string;
  memory: StudyMemory;
  link: (token: string) => void;
};

async function planFor(s: PublicationScope, request: Request) {
  // The conversation and the guided screen obey the same operational switches.
  check(isSignalWorkspaceApiEnabled() && isSignalListeningEnabled(), "sin_acceso");
  const scope = { database: pool, actor_user_id: s.actor, brand_id: s.brand };
  const briefs = (await listBrandEngagementsV1(scope)).filter(
    (b) => b.status !== "archived" && b.revision > 0 && (!request.brief || b.title === request.brief),
  );
  check(briefs.length === 1, "sin_datos");
  const chosen = briefs[0]!;
  const brief = await loadBrandEngagementV1({ ...scope, engagement_id: chosen.id });
  const revision = studyBriefChoiceV1(chosen)?.revision;
  check(revision, "sin_datos");
  check(brandBriefRevisionForStudyV1(brief.engagement, revision) === "ok", "revision_cambio");
  const answers = brief.revisions.find((r) => r.revision === revision)?.answers;
  check(answers, "sin_datos");
  const questions = [
    answers.business_question,
    answers.research_question,
    answers.recurring_questions,
  ].flatMap((v) => (typeof v === "string" && v.trim() ? [v.trim().slice(0, 400)] : []));
  check(questions.length, "sin_datos");
  const context = await studyAgentContext(pool, s);
  const form = studyFormFromBriefV1(
    { name: "", subject: "", category: "", own_brand: "", competitors: "", alternatives: "", kind: "category" as const },
    { title: chosen.title, answers, brandName: context.brand },
    context.category,
  );
  const name = request.sujeto || form.subject || context.brand;
  const subject = {
    kind: form.kind,
    name,
    category: form.category || name,
    own_brand: form.own_brand || context.brand,
    alternatives: studyNamesFromTextV1(form.alternatives),
    competitors: studyNamesFromTextV1(form.competitors),
  };
  const objective =
    String(answers.decision ?? "")
      .trim()
      .slice(0, 600) || questions[0]!;
  const matches = context.studies.filter(
    (v) =>
      v.brief === chosen.id &&
      v.revision === revision &&
      v.subject.name.toLocaleLowerCase() === name.toLocaleLowerCase() &&
      isDeepStrictEqual({ ...v.subject, name }, subject),
  );
  const { existing, key } = studyAttempt(
    [s.workspace, context.identity, chosen.id, revision, subject, recipe.version],
    matches,
  );
  return { subject, language:studyBriefLanguage(answers), brief: chosen.id, revision, existing, key, map: context.map, objective, questions };
}

export async function studyStep(ctx: Input, call: StudyCall): Promise<StudyAnswer> {
  const { scope: s, memory: m, turn, text, language } = ctx;
  if(ctx.resumeWriting){
    check(s.team && call.op==="componer" && call.accion==="escribir" &&
      m.writingPause?.bound===ctx.resumeWriting && isDeepStrictEqual(m.writingPause.call,call),"requiere_envio");
  } else check(studyIntent(text,call,m.shown,ctx.resume,ctx.decision,ctx.previousRecipient),"requiere_envio");
  const t = (en: string, es: string) => (language === "es-MX" ? es : en);
  const access = { database: pool, workspace_id: s.workspace, actor_user_id: s.actor };
  const answer = (estado: string, texto: string, revision?: number): StudyAnswer => ({
    estado,
    texto,
    ...(revision ? { revision } : {}),
  });
  const offer = (action: Action, amount: number, bound: string, detail: string) => {
    check(s.team && Number.isSafeInteger(amount) && amount >= 0);
    m.price = { action, amount, bound, turn, expires: Date.now() + 300000 };
    return answer("cotizado", detail);
  };
  async function reserve(action:Action,amount:number,bound:string){
    check(m.charge?.turn!==turn && Number.isSafeInteger(amount) && amount>=0,"requiere_envio");
    // An existing proposal must still identify this exact operation. The
    // amount is recomputed even when no separate proposal was requested.
    if(m.price?.action===action && m.price.turn!==turn){
      check(m.price.bound===bound,"revision_cambio");
      if(m.price.expires>Date.now() && m.result?.turn===m.price.turn && m.result.answer.estado==="cotizado")
        consumeStudyQuote(m,turn,action,bound,ctx.attempts);
    }
    delete m.price;
    m.charge={turn,action,amount,bound};
    await ctx.checkpoint();
  }
  if (call.op === "leer") {
    const result = await studyPublication(pool, s, { op: "read", token: ctx.token });
    if(result?.kind==="reader" && result.spec){
      const page=safePage(result.spec.page);
      const choices=page.slides;
      const chapter=[...new Set(choices.flatMap(sl=>sl.chapter?[sl.chapter]:[]))][(call.capitulo??1)-1];
      const i=call.parte==="conclusion"?choices.length-1:call.parte==="apertura"?0:choices.findIndex(sl=>call.parte==="capitulo"?
        !!chapter && sl.chapter===chapter:sl.blocks.some(b=>b.component==="recommendations" && call.parte==="acciones"));
      const slide=choices[i];
      check(slide,"sin_datos");
      const texto=[slide.title,...slide.blocks.flatMap(b=>[...Object.values(b.text),...Object.values(b.values).map(v=>v.text)]),slide.footnote].filter(Boolean).join(" · ").slice(0,2000);
      check(publishedCopy(texto),"sin_acceso");
      return {estado:"lectura",texto,pagina:i+1};
    }
    const reader = present(result);
    check(result?.kind === "reader" && reader?.kind === "reader", "sin_acceso");
    return readPage(reader, result.edition.manifest.recipe, call);
  }
  check(s.team, "sin_acceso");
  if (call.op === "preparar") {
    check(!call.sujeto || text.toLowerCase().includes(call.sujeto.toLowerCase()), "requiere_envio");
    const plan = await planFor(s, call);
    m.planKey=plan.key;
    m.request = call;
    if (m.study !== plan.existing?.id) {
      delete m.shown;
      delete m.verified;
      delete m.head;
      delete m.price;
    }
    m.study = plan.existing?.id;
    const label =
      "T&B · " +
      plan.subject.name +
      " · " +
      t("current listening map · all dates", "mapa vigente · todo el periodo") +
      " · Study XL";
    if (plan.existing) {
      const version = (await readStudyDraft(pool, s, plan.existing.id))?.version;
      if (version) {
        m.shown = version.revision;
        m.head = version.id;
      }
      return answer(
        "existente",
        label + t(". Reuse the current study.", ". Reutiliza el estudio vigente."),
        version?.revision,
      );
    }
    return { ...answer("preparado", label), referencias: plan.questions.slice(0, 3) };
  }
  if (call.op === "ejecutar") {
    check(m.request, "sin_datos");
    const plan = await planFor(s, m.request);
    check(m.planKey===plan.key,"revision_cambio");
    const read = await readSignalStudiesV1({ ...access, study_id: m.study });
    check(read.can_run, "sin_acceso");
    if (!m.study) {
      check(!plan.existing, "revision_cambio");
      const cost = studyBookEstimate(recipe, process.env).total;
      const bound = digest([plan.key, cost]);
      if (call.accion === "cotizar")
        return offer(
          "iniciar",
          cost,
          bound,
          "T&B · " +
            plan.subject.name +
            " · " +
            t("current map, all dates", "mapa vigente, todo el periodo") +
            " · " +
            t("Motive book ready to start.", "El libro de motivos está listo para empezar."),
        );
      check(call.accion === "iniciar", "requiere_envio");
      await reserve("iniciar",cost,bound);
      const ceiling = process.env.NOISIA_STUDY_CAP_MICRO_USD;
      const created = await requestSignalStudyV1({
        ...access,
        name: ("T&B · " + plan.subject.name).slice(0, 200),
        subject: plan.subject,
        language:plan.language,
        step_estimate: m.charge!.amount,
        idempotency_key: "assistant:" + plan.key,
        ...(ceiling ? { cap_micro_usd: Number(ceiling) } : {}),
        template: {
          ...recipe,
          author: { ...recipe.author, brief: { objective: plan.objective, questions: plan.questions } },
        },
      });
      await linkStudyToBrandEngagementV1({
        database: pool,
        brand_id: s.brand,
        actor_user_id: s.actor,
        engagement_id: plan.brief,
        study_id: created.study_id,
        brief_revision: plan.revision,
      });
      m.study = created.study_id;
      return answer("en_cola", t("Study queued.", "Estudio en cola."));
    }
    check(m.study === plan.existing?.id, "revision_cambio");
    const current = read.studies.find((row) => row.id === m.study);
    check(current, "sin_datos");
    if (current.status === "completed")
      return answer(
        "terminado",
        t("The study is ready for writing.", "El estudio está listo para redactar."),
      );
    const book = current.book,
      basis = current.estimate_basis;
    const cost =
      book && basis
        ? Math.ceil(
            book.motives.reduce((n, v) => n + (v.definition.length + v.name.length + 600) / 3.2, 180) *
              basis.price *
              basis.mentions +
              basis.residual,
          )
        : (current.quote?.estimated_micro_usd ?? studyBookEstimate(recipe, process.env).total);
    const bound = digest([
      m.study,
      current.step,
      current.status,
      current.spent_micro_usd,
      current.cap_micro_usd,
      book?.revision,
      cost,
    ]);
    if (book) {
      if (call.accion === "cotizar" || call.accion === "estado")
        return offer(
          "medir",
          cost,
          bound,
          t("Ready to measure the plan.", "Podemos medir el plan."),
        );
      check(call.accion === "medir");
      await reserve("medir",cost,bound);
      await updateStudyBook({
        ...access,
        study_id: m.study,
        step_estimate: m.charge!.amount,
        action: "measure_plan",
        revision: book.revision,
        motives: book.motives,
        idempotency_key: bound,
      });
    } else if (current.can_continue) {
      if (call.accion === "cotizar" || call.accion === "estado")
        return offer("continuar", cost, bound, t("Paused. You can continue.", "En pausa. Puedes continuar."));
      check(call.accion === "continuar");
      await reserve("continuar",cost,bound);
      check((await continueSignalStudyV1({ ...access, study_id: m.study, step_estimate:m.charge!.amount })).continued, "revision_cambio");
    } else return answer("estado", current.status);
    return answer("en_cola", t("Study resumed.", "Se reanudó el estudio."));
  }
  const study = m.study;
  check(study, "sin_datos");
  if (call.op === "componer") {
    if(await shouldCompose(()=>ledger(pool,{...s,study}).legacy())){
      check(ctx.actor && !ctx.resumeWriting && call.seccion===undefined,"requiere_envio");
      if(call.accion==="cotizar")return answer("cotizado",t("Ready to compose.","Listo para componer."));
      await schedule(pool,context(pool,{...s,study},ctx.actor,language),{request:"start"});
      return answer("en_cola",t("Composition queued.","Composición en cola."));
    }
    const rewrite = call.seccion === undefined ? undefined : { id: m.head!, chapter: call.seccion };
    check(!rewrite || (m.head && call.revision === m.shown), "revision_cambio");
    let view = await draft(s, { op: "select", study }, rewrite);
    if(ctx.resumeWriting)check(view?.kind==="offer","revision_cambio");
    if (view?.kind === "offer") {
      check(view.estimate !== undefined);
      const bound = digest([study, view.offer, view.estimate, rewrite]);
      if(ctx.resumeWriting)check(view.paused && bound===ctx.resumeWriting,"revision_cambio");
      if(view.paused && !ctx.resumeWriting && call.accion==="escribir"){
        m.writingPause={turn,bound,call};
        return answer("pausa",t("Writing paused. You can continue.","Redacción en pausa. Puedes continuar."));
      }
      if (call.accion === "cotizar")
        return offer(
          "escribir",
          view.estimate,
          bound,
          (view.paused ? t("Paused · ", "En pausa · ") : "") +
            (rewrite
              ? t("Section ", "Sección ") +
                rewrite.chapter +
                " · " +
                t("Revision ", "Revisión ") +
                call.revision +
                " · "
              : "") +
            t("Ready to write the draft.", "Podemos redactar el borrador."),
        );
      delete m.writingPause;
      await reserve("escribir",view.estimate,bound);
      view = await draft(
        s,
        { op: "write", study, language: view.language, offer: view.offer, resume: view.paused },
        rewrite,
      );
    }
    if (view?.kind === "unavailable")
      return answer(
        view.reason,
        t(
          "Writing stopped. Check the receipt before retrying.",
          "Se detuvo la redacción. Revisa el recibo antes de reintentar.",
        ),
      );
    check(view?.kind === "preview", "revision_cambio");
    m.head = view.revision;
    m.shown = view.number;
    delete m.verified;
    return answer("borrador", view.reader.pages[0]!.title, view.number);
  }
  if(call.op==="publicar" || call.op==="compartir" || call.op==="versionar"){
    if(m.admission?.turn!==turn)m.admission={turn,effects:[]};
    check(!m.admission.effects.includes(call.op),"requiere_envio");
    if(call.op==="compartir" && ctx.decision?.action==="publicar_compartir")
      check(m.result?.turn===turn && m.result.answer.estado==="publicado" && m.result.answer.revision===call.revision,"requiere_envio");
    m.admission.effects.push(call.op);
    await ctx.checkpoint();
  }
  if (call.op === "publicar" && call.accion === "retirar") {
    const result = await studyPublication(pool, s, {
      op: "withdraw",
      published: { study, number: call.revision },
    });
    check(result?.kind === "done", "revision_cambio");
    return answer("retirado", t("Study withdrawn.", "Estudio retirado."), call.revision);
  }
  if (call.op !== "compartir" || call.accion === "dar")
    check(m.shown === call.revision && m.head, "revision_cambio");
  if (call.op === "compartir") {
    const result = await studyPublication(pool, s, {
      op: call.accion === "dar" ? "share" : "revoke",
      email: call.correo,
      published: { study, number: call.revision },
    });
    check(result?.kind === "link" || result?.kind === "done", "sin_acceso");
    if (result.kind === "link") ctx.link(result.token);
    return answer(
      result.kind === "link" ? "compartido" : "revocado",
      result.kind === "link"
        ? t("Link created. No email sent.", "Enlace creado. No se envió correo.")
        : t("Access revoked.", "Acceso revocado."),
      call.revision,
    );
  }
  if(composerEnabled() && call.op==="publicar" && ctx.actor){
    const head=await revisionStore(pool,{...s,study}).read();
    if(head){
      check(m.head===head.id && call.revision===head.revision,"revision_cambio");
      const result=await publish(context(pool,{...s,study},ctx.actor,language),head.id).catch(error=>{
        if(error instanceof PublicationGates)return {kind:"gates" as const,issues:error.issues};
        if(error instanceof Error && error.message==="publication_exists")return null;
        throw error;
      });
      if(!result)return answer("cambio",t("Withdraw the current publication first.","Retira primero la publicación vigente."));
      if(result.kind==="gates")return answer("cambio",result.issues.join(" "));
      if(result.kind==="changed")return answer("cambio",t("Data changed on slides ","Cambiaron los datos en las láminas ")+result.slides.join(", "));
      return answer("publicado",result.reviewUnavailable?t("Study published. Independent review unavailable.","Estudio publicado. Revisión independiente no disponible."):t("Study published.","Estudio publicado."),head.revision);
    }
  }
  const record = await readStudyDraft(pool, s, study);
  check(m.head && record?.version?.id === m.head && record.job, "revision_cambio");
  const facts = measure(record.source, record.job.language),
    parent = editionSchema.parse(record.version.document);
  check(parent.revision === call.revision, "revision_cambio");
  const document = compileStudy(facts, parent);
  if (call.op === "verbatims") {
    const quotes = facts.chapters[call.capitulo - 1]!.quotes;
    return {
      ...answer("literal", quotes.map((q) => q.text).join("\n"), parent.revision),
      referencias: quotes.map((q) => q.url),
    };
  }
  if (call.op === "titular") {
    const i = call.capitulo - 1;
    return answer(
      "propuesta",
      call.clase === "hallazgo"
        ? parent.story.chapters[i]!.finding
        : t("Share and direction of ", "Peso y dirección de ") +
            facts.chapters[i]!.name +
            " · " +
            facts.subject,
      parent.revision,
    );
  }
  if (call.op === "versionar") {
    const c = call.cambio;
    const changes = editable(parent);
    if (c.tipo === "lectura") {
      check(modelProse(c.texto, facts));
      changes.chapters[c.capitulo - 1]!.interpretation = c.texto;
    }
    if (c.tipo === "titulo" && !c.capitulo) changes.title = c.texto;
    const next = revise(facts, parent, changes);
    if (c.tipo === "titulo") {
      check(modelProse(c.texto, facts), "entrada_invalida");
      if (c.capitulo) (next.headings ??= [null, null])[c.capitulo - 1] = c.texto;
    } else if (c.tipo === "tema") {
      const { layers } = await studyAgentContext(pool, s);
      const overrides = {
        ...(c.acento ? { accent: c.acento } : {}),
        ...(c.logo ? { logo: c.logo } : {}),
        ...(c.iconos ? { icons: c.iconos } : {}),
      };
      check(layers.length || Object.keys(overrides).length, "sin_datos");
      const { accent, ...theme } = resolveStudyTheme(...layers, {
        revision: next.revision,
        values: overrides,
      });
      next.theme = theme;
      next.accent = accent;
    } else if (c.tipo === "encuesta") {
      next.survey = { chapter: c.capitulo, ...(await studySurvey(pool, s)) };
    }
    const built = renderStudy(facts, next);
    check(
      await editStudyDraft(pool, s, study, m.head, { document: next, manifest: built.manifest }),
      "revision_cambio",
    );
    const head = (await readStudyDraft(pool, s, study))?.version;
    check(head && isDeepStrictEqual(head.manifest, built.manifest), "revision_cambio");
    m.head = head.id;
    m.shown = head.revision;
    delete m.verified;
    return answer(
      "guardado",
      c.tipo === "titulo" || c.tipo === "lectura"
        ? c.texto
        : c.tipo === "tema"
          ? t("Brand theme applied.", "Tema de marca aplicado.")
          : t("Survey · Separate comparison", "Encuesta · Comparación independiente"),
      head.revision,
    );
  }
  const built = renderStudy(facts, parent);
  check(isDeepStrictEqual(built.manifest, record.version.manifest), "revision_cambio");
  if (call.op === "renderizar") {
    const current = await studyPublication(pool, s, { op: "read", expectedRevision: m.head });
    const formatos: ("html" | "pdf" | "pptx")[] = ["html"];
    if (current?.kind === "reader") {
      formatos.push("pdf");
      if (current.hasPresentation) formatos.push("pptx");
    }
    check(formatos.includes(call.formato), "sin_datos");
    return { ...answer("vista", built.pages[0]!.title, parent.revision), formatos };
  }
  for (const page of document.pages) {
    check(visibleProse(page.title, facts) && page.text.every(line=>visibleProse(line, facts)), "sin_datos");
    for (const tile of page.tiles) {
      const metric = tile.metric;
      if (metric)
        check(
          metric.cut.key === record.source.cut &&
            metric.base > 0 &&
            metric.value === Math.round((100 * metric.numerator) / metric.base),
          "sin_datos",
        );
      if (tile.quote)
        check(
          record.source.originals.some((v) => v.url === tile.quote!.url && v.text.includes(tile.quote!.text)),
          "sin_datos",
        );
    }
  }
  if (parent.survey) {
    const fresh = await studySurvey(pool, s, parent.survey.batch);
    check(
      fresh.source === parent.survey.source && isDeepStrictEqual(fresh.percent, parent.survey.percent),
      "revision_cambio",
    );
  }
  if (call.op === "verificar") {
    m.verified = m.head;
    return answer(
      "verificado",
      t("Figures and sources verified.", "Cifras y fuentes verificadas."),
      parent.revision,
    );
  }
  check(call.op === "publicar" && m.verified === m.head, "revision_cambio");
  const published = await draft(s, { op: "publish", study, revision: m.head });
  check(published?.kind === "done", "revision_cambio");
  return answer("publicado", t("Study published.", "Estudio publicado."), parent.revision);
}
