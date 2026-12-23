import {chatEdit} from "./composition-chat";
import {studyPublication} from "@noisia/db/study-publication";
import {ledger} from "@noisia/db/study-book/composition-units";
import {revisionStore} from "@noisia/db/study-book/composition-revisions";
import {composerEnabled,ongoing} from "../study-agent/catalog";
import {context} from "../study-agent/units";
import {dataToolNameSchema} from "../study-spec/tools";
import {runTool,toolFailure} from "../study-agent/compose";
import { currentStudyOffer } from "./study-guards";
import { studyContinuation } from "./file-continuation";
import {sessionTransport} from "./workspace-file";
import {uploadLimit} from "./file-limits";
import {protectedAction,reviewRequest,splitBudget} from "./study-intent";
import {teamProse,readerProse} from "./conversation-prose";
import { removeUploads } from "@noisia/db/agent-platform";
import { teamStore, remember, reconcileBrand } from "./brand-memory";
import { surveyFile, aggregateText, sandboxPermission, importSummary } from "./sandbox";
import { createHash } from "node:crypto";
import { z } from "zod";
import { studyJournal, expireStudySessions } from "@noisia/db/study-agent";
import type { PublicationScope } from "@noisia/db/study-publication";
import { pool } from "@/lib/db";
import { featureEnabled } from "@/lib/business-features";
import { draft } from "../study-preview/delivery";
import type { Language } from "../study-preview/example";
import { check, digest, type Actor, type Draft } from "./contract";
import { toolsEnabled, toolConversation } from "./index";
import { managedTurn } from "./managed-turn";
import { studyTools, type ToolMemory } from "./managed-catalog";
import {
  managedClient,
  managedSettings,studySettings,
  deleteRemote,
} from "./managed-transport";
import { drainOnboardingDeletions } from "@noisia/db";
import { studyEnabled, type StudyAnswer } from "./studies";
import { studyStep } from "./study-service";

const request = z
  .object({
    key: z.string().uuid(),
    csv: z.string().min(1).max(uploadLimit).optional(),
    text: z.string().trim().min(1).max(1500),
    token: z
      .string()
      .regex(/^[\w-]{43}$/u)
      .optional(),
    resume: z.boolean().optional(),
    continuation: z.string().length(64).optional(),
    writing:z.string().length(64).optional(),
  })
  .strict();
export async function studyChatEnabled(s: PublicationScope) {
  return toolsEnabled() && studyEnabled() && (await featureEnabled("studies", s.organization));
}

export type StudyReply =
  | { waiting: true }
  | { paused: true; writing?:string; continuation?: string }
  | {
      text: string;
      prose?:string;
      cards?:StudyAnswer[];
      steps: string[];
      page?: number;
      link?: string;
      published?: boolean;
      revision?: number;
      preview?: Extract<import("../study-preview/publication").StudyView, { kind: "preview" }>;
    }
  | null;
export async function studyChat(
  s: PublicationScope,
  actor: Actor,
  language: Language,
  raw: unknown,
  selected?:string,
): Promise<StudyReply> {
  const req = request.parse(raw);
  check(
    (await studyChatEnabled(s)) &&
      actor.id === s.actor &&
      actor.status === "active" &&
      (s.team
        ? actor.userType === "noisia_internal"
        : actor.userType === "client" && req.token && actor.organizationId === s.organization),
    "sin_acceso",
  );
  let selection:string|undefined;
  let legacy=false;
  if(s.team && composerEnabled() && !req.csv){
    if(selected)selection=z.string().uuid().parse(selected);
    else{
      const published=await studyPublication(pool,s,{op:"read"});
      if(published?.kind==="empty" && published.ambiguous)
        return {text:language==="es-MX"?"Elige un estudio para continuar.":"Choose a study to continue.",steps:[]};
      if(published?.kind==="reader")selection=published.spec?.study??published.legacyStudy;
    }
    if(selection)legacy=await ledger(pool,{...s,study:selection}).legacy();
  }
  const tools = studyTools(actor,legacy);
  check(tools.length > 0);
  const config = s.team?studySettings(legacy):managedSettings("cliente");
  const {conversation,tranche}=splitBudget(config.cents,s.team);
  const sessionConfig={...config,cents:conversation};
  const linkDigest = s.team ? undefined : createHash("sha256").update(req.token!).digest("hex");
  check(!req.csv || s.team, "sin_acceso");
  if (req.csv) surveyFile(req.csv);
  const store = s.team ? await teamStore(s) : null;
  const profile = digest([
    actor,
    s,
    linkDigest,
    language,
    tools,
    ...(selection?[selection]:[]),
    config,conversation,selection && !legacy?"composition-chat-v3":"read-only-v2",
    store,
    req.csv ? digest(req.csv) : null,
  ]);
  const thread = digest(["study", profile]);
  const storage = studyJournal(pool, { ...s, linkDigest }, thread);
  const session = managedClient();
  const state: Draft = {
    thread,
    organizationId: s.organization,
    sheet: {},
    brief: "",
    template: "",
    version: 1,
    revision: 0,
    gaps: {},
  };
  let link: string | undefined;

  const snapshot=await storage.read();
  const before = snapshot.data as {
    active?:string;
    recoverable?:string;
    remote?:string;
    pausedAt?: string;
    approvedPause?: string;
    paused?: boolean;
    attempts?: Record<string, { continuation?: boolean; final?: { estado: string } }>;
    tools?: ToolMemory;
  } | null;
  // Continue an already requested draft without sending a new message or
  // accepting any tool, study or section from the browser.
  if(req.writing){
    const turn = digest(req.key);
    const m=before?.tools?.study;
    const pending=m?.writingPause;
    check(s.team && req.resume && before && !before.active && !before.paused && before.remote &&
      m && pending && req.writing===digest([thread,pending.turn,pending.bound]) &&
      m.result?.turn===pending.turn && m.result.answer.estado==="pausa" &&
      before.attempts?.[pending.turn]?.final,"revision_cambio");
    await storage.authorizeMutation();
    let revision=snapshot.revision;
    const checkpoint=async()=>{
      await storage.authorizeMutation();
      revision=await storage.save(revision,before,before.remote!);
    };
    const answer=await studyStep({scope:s,memory:m,turn,text:"",language,
      resume:true,resumeWriting:pending.bound,attempts:before.attempts??{},checkpoint,
      link:()=>{throw Error("not_allowed");}},pending.call);
    m.result={turn,answer,steps:["componer"]};
    await checkpoint();
    const preview = answer.estado === "borrador" && m.study
      ? await draft(s, { op: "select", study: m.study })
      : undefined;
    if (answer.estado === "borrador") {
      check(preview?.kind === "preview" && preview.revision === m.head &&
        preview.number === answer.revision, "revision_cambio");
      await storage.authorizeMutation();
    }
    return {text:answer.texto,steps:m.result.steps,revision:answer.revision,
      preview:preview?.kind === "preview" ? preview : undefined,
      prose:answer.estado==="borrador"?(language==="es-MX"?"Retomé la redacción del estudio.":"I resumed writing the study."):undefined};
  }
  const pausedAt = before?.paused ? before.pausedAt : undefined;
  if (s.team && pausedAt && !req.resume)
    return { paused: true, continuation: digest([thread, pausedAt]) };
  if(!s.team && pausedAt && before?.approvedPause!==pausedAt)return {waiting:true};
  const key = req.resume ? studyContinuation(thread, pausedAt, req, before?.attempts, before?.active ?? before?.recoverable) : req.key;
  const turn = digest(key);
  if (before?.paused)
    check(
      before.pausedAt && (s.team ? req.resume : before.approvedPause === before.pausedAt),
      "requiere_envio",
    );
  const shownBefore = before?.tools?.study?.head;
  let chain:{base:number;head:string}|undefined;
  const api=sessionTransport(session,sessionConfig,store,storage.orphan,req.csv);
  const result = await managedTurn({
    storage,
    profile,
    meter:{...config,legacy},limitCents:conversation,
    reviewer: !s.team?undefined:{tranche,run:()=>reviewRequest(req.text,{
      offered:currentStudyOffer(before?.tools?.study,before?.attempts),shown:before?.tools?.study?.shown
    },body=>session.messages.create(body))},
    key,
    personMessage: req.text,
    continueStep: before?.paused ? "step-" + before.pausedAt : undefined,
    authorize: async () => {
      await storage.authorize();
      if (store) check((await teamStore(s)) === store, "sin_acceso");
    },
    api,discardProse:!!req.csv,
    allowNative: (name, input) => s.team && sandboxPermission(name, input, !!req.csv),
    text: JSON.stringify({
      skill: "study",
      ...(selection && !legacy ? {edition:
        "Si te piden corregir la edición o terminar historias, lee pagina.leer y guarda sobre su revisión. Usa la revisión de cada guardado como base del siguiente. Respeta las aprobaciones. Con composicion_en_curso espera a que termine la unidad."} : {}),
      survey: req.csv ? "/mnt/session/uploads/survey.csv" : undefined,
      role: actor.primaryRole,
      locale: language,
      message: req.text,
    }),
    async execute(event, memory, remote, authority) {
      const refuse = { error: true, data: { codigo: "no_disponible" } };
      if(event.thread || (req.csv && event.name!=="archivo__incorporar"))return refuse;
      const resume=!!req.resume || !!before?.paused || authority.continuation;
      if (store && (event.name === "memoria__anotar" || event.name === "archivo__incorporar")) {
        try {
          if (event.name === "memoria__anotar") {
            if(resume)return refuse;
            await storage.authorizeMutation();
            if((await authority.review())?.action!=="preferencia")return refuse;
            await storage.authorizeMutation();
            const data = await remember(session, s, store, event.input,req.text);
            const m = (memory.study ??= {});
            m.result = {
              turn,
              steps: [],
              answer: {
                estado: "guardado",
                texto: language === "es-MX" ? "Preferencia guardada." : "Preference saved.",
              },
            };
            return { data };
          }
          if (!req.csv) return refuse;
          // Only a verified read of this session's mounted file can finish
          // during a continuation. A file turn cannot invoke any other tool.
          const data = await importSummary(session, remote, event.input, req.csv);
          await storage.authorize();
          check((await teamStore(s)) === store, "sin_acceso");
          const m = (memory.study ??= {});
          m.result = {
            turn,
            steps: [],
            answer: {
              estado: "resumen",
              texto:aggregateText(data,language==="es-MX"),
            },
          };
          return { data };
        } catch {
          return refuse;
        }
      }
      // Composition is charged by the existing delivery service. A nested
      // writer would spend separately before the server could check a quote.
      if (!tools.some((tool) => tool.name === event.name)) return refuse;
      const herramienta = event.name.replace("__", ".");
      const m: NonNullable<ToolMemory["study"]> = (memory.study ??= {});
      if(selection && !m.study)m.study=selection;
      if(m.writingPause?.turn===turn)return refuse;
      if(legacy && !ongoing.has(event.name) && m.study!==selection)return refuse;
      if(s.team && !legacy && composerEnabled() && !ongoing.has(event.name)){
        if(!m.study || selection && selection!==m.study)return refuse;
        try{
          const bound={...s,study:m.study};
          const ctx=context(pool,bound,actor,language);
          const editing=["plan.proponer","reglas.proponer","exploracion.agregar","exploracion.guardar","correccion.anotar","hallazgos.guardar","pagina.guardar","historias.guardar","historias.lista"].includes(herramienta);
          const readOnly=dataToolNameSchema.safeParse(herramienta).success ||
            ["estilo.catalogo","estilo.tema","pagina.leer","pagina.renderizar","historias.renderizar",
              "compuertas.correr","exploracion.crear","exploracion.ajustar"].includes(herramienta);
          if(!editing && !readOnly)return refuse;
          const revisions=revisionStore(pool,bound);
          const edit=editing?await chatEdit({
            study:m.study,selected:selection,previous:before?.tools?.study?.study,seen:m.head,resume,chain,
            review:authority.review,read:revisions.read,units:ledger(pool,bound).state,
            authorize:()=>storage.authorizeMutation(),
          }):undefined;
          const result=await runTool(ctx,herramienta,event.input,digest([turn,event.id]),{...edit,rejections:authority.rejections,storyRejections:authority.storyRejections});
          if(!result.error && (editing || herramienta==="pagina.leer")){
            const head=await revisions.read();
            if(head && result.data && typeof result.data==="object" && "revision" in result.data && result.data.revision===head.revision){
              if(edit && head.revision===edit.chatBase+1)
                chain={base:chain?.base??edit.chatBase,head:head.id};
              m.head=head.id;m.shown=head.revision;
              m.result={turn,steps:["leer"],answer:{estado:"revision",texto:language==="es-MX"?"Revisión "+head.revision:"Revision "+head.revision,revision:head.revision}};
            }
          }
          return result;
        }catch(error){return toolFailure(error);}
      }
      const runner = toolConversation(state, {
        actor: async () => actor,
        access: async () => ({
          thread,
          actorId: s.actor,
          organizationId: s.organization,
          epoch: 1,
          shared: !s.team,
          edit: s.team,
          materials: [],
          directory: [],
          study: {
            run: async (input) => {
              if(!legacy && composerEnabled() && s.team && !resume && input.op==="ejecutar" && input.accion==="estado" &&
                m.study && (selection??before?.tools?.study?.study)===m.study && (await authority.review())?.action==="escribir")
                input={op:"componer",accion:"escribir"};
              if (input.op==="ejecutar" && protectedAction(input))
                check(before?.tools?.study?.planKey && before.tools.study.planKey===m.planKey,"revision_cambio");
              if (input.op==="componer" && protectedAction(input))
                check(m.study && (selection??before?.tools?.study?.study)===m.study,"revision_cambio");
              if (["publicar", "compartir", "versionar"].includes(input.op))
                check(shownBefore && shownBefore === m.head, "revision_cambio");
              const restricted=protectedAction(input);
              if(restricted){
                if(resume || !s.team)return Promise.reject(Error("sin_acceso"));
                await storage.authorizeMutation();
              }
              const decision=restricted?await authority.review():undefined;
              return studyStep(
                {
                  scope: s,actor,
                  memory: m,
                  language,
                  text: req.text,
                  turn,
                  attempts: before?.attempts ?? {},
                  resume,decision,previousRecipient:authority.previousRecipient,
                  checkpoint: async()=>{await authority.checkpoint();await storage.authorizeMutation();},
                  token: req.token,
                  link: (v) => {
                    link = v;
                  },
                },
                input,
              );
            },
          },
        }),
      });
      const response = await runner.run(event.id, { herramienta, entrada: event.input });
      if (response.estado !== "done") {
        // A rejected follow-up cannot erase a committed action or its link.
        return { error: true, data: { codigo: response.codigo } };
      }
      const prior=m.result?.turn===turn?m.result:undefined;
      const steps=prior?.steps??[];
      const cards=prior?[...(prior.cards??[]),prior.answer].slice(-5):[];
      m.result = {
        turn,
        answer: response.resultado as StudyAnswer,
        cards,
        steps: [...steps, herramienta.slice("estudio.".length)],
      };
      return { data: response.resultado };
    },
  });
  if (result.estado === "pausa") return s.team ? { paused: true as const, continuation: digest([thread, turn]) } : {waiting:true};
  // Provider prose is never a source of truth. Even a replay must pass the
  // current link and actor checks before a result can leave the server.
  const saved = (await storage.read()).data as { tools?: ToolMemory };
  const m = saved.tools?.study;
  const outcome = m?.result;
  if(s.team && m?.writingPause?.turn===turn && outcome?.turn===turn && outcome.answer.estado==="pausa")
    return {paused:true,writing:digest([thread,turn,m.writingPause.bound])};
  const prose=req.csv?(language==="es-MX"?"Comprobé el resultado con el archivo.":"I checked the result against the file."):
    s.team?teamProse(result.mensaje):undefined;
  if (s.team && req.csv && req.resume && outcome?.answer.estado === "resumen" && req.continuation === digest([thread, outcome.turn]))
    return { text: outcome.answer.texto, prose, steps: [] };
  if (!outcome || outcome.turn !== turn || !m)
    return s.team && !req.csv && prose ? {text:prose,steps:[]} : null;
  const { answer, steps } = outcome;
  if (!s.team) {
    check(answer.estado === "lectura" && answer.pagina, "sin_acceso");
    const {clientReading}=await import("./client-reading");
    const verified=clientReading({text:answer.texto,page:answer.pagina,steps:[]});
    return verified && "text" in verified?{...verified,prose:readerProse(result.mensaje,language,"study",verified.text)}:null;
  }
  const view =
    answer.estado === "vista" && m.study
      ? await draft(s, { op: "select", study: m.study })
      : undefined;
  if (view) check(view.kind === "preview" && view.revision === m.head, "revision_cambio");
  return {
    text: answer.texto,
    prose,
    cards:outcome.cards,
    steps,
    revision: answer.revision,
    page: answer.pagina,
    link,
    published: [...(outcome.cards??[]),answer].some(c=>["publicado","retirado"].includes(c.estado)),
    preview: view?.kind === "preview" ? view : undefined,
  };
}

export async function cleanStudyChats() {
  await expireStudySessions(pool);
  const client = managedClient();
  await reconcileBrand().catch(() => {});
  await removeUploads(pool, async (file) => {
    try {
      await client.beta.files.delete(file);
    } catch (e) {
      if ((e as { status?: number }).status !== 404) throw e;
    }
  });
  await drainOnboardingDeletions(pool, (id) => deleteRemote(client, id));
}
