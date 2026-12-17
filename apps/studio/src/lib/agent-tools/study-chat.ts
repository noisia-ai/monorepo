import {protectedAction,reviewRequest,splitBudget} from "./study-intent";
import {teamProse,readerProse} from "./conversation-prose";
import { removeUploads, trackUpload } from "@noisia/db/agent-platform";
import { teamStore, mountMemory, remember, reconcileBrand } from "./brand-memory";
import { surveyFile, mountSurvey, sandboxPermission, importSummary } from "./sandbox";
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
  managedTransport,
  managedSettings,
  sessionSpec,
  deleteRemote,
} from "./managed-transport";
import { drainOnboardingDeletions } from "@noisia/db";
import { studyEnabled, type StudyAnswer } from "./studies";
import { studyStep } from "./study-service";

const request = z
  .object({
    key: z.string().uuid(),
    csv: z.string().min(1).max(32000).optional(),
    text: z.string().trim().min(1).max(1500),
    token: z
      .string()
      .regex(/^[\w-]{43}$/u)
      .optional(),
    resume: z.boolean().optional(),
    writing:z.string().length(64).optional(),
  })
  .strict();
export async function studyChatEnabled(s: PublicationScope) {
  return toolsEnabled() && studyEnabled() && (await featureEnabled("studies", s.organization));
}

export type StudyReply =
  | { paused: true; writing?:string }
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
  const tools = studyTools(actor);
  check(tools.length > 0);
  const config = managedSettings(s.team ? "estudio" : "cliente");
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
    config,conversation,
    store,
    req.csv ? digest(req.csv) : null,
  ]);
  const thread = digest(["study", profile]);
  const storage = studyJournal(pool, { ...s, linkDigest }, thread);
  const session = managedClient();
  const turn = digest(req.key);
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
    remote?:string;
    pausedAt?: string;
    approvedPause?: string;
    paused?: boolean;
    attempts?: Record<string, { final?: { estado: string } }>;
    tools?: ToolMemory;
  } | null;
  // Continue an already requested draft without sending a new message or
  // accepting any tool, study or section from the browser.
  if(req.writing){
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
      ? await draft(s, { op: "select", study: m.study }, language)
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
  if (before?.paused)
    check(
      before.pausedAt && (s.team ? req.resume : before.approvedPause === before.pausedAt),
      "requiere_envio",
    );
  const shownBefore = before?.tools?.study?.head;
  const api = managedTransport(session, sessionSpec(sessionConfig, store ? [mountMemory(store)] : []));
  const result = await managedTurn({
    storage,
    profile,
    meter:config,limitCents:conversation,
    reviewer: !s.team?undefined:{tranche,run:()=>reviewRequest(req.text,{
      offered:before?.tools?.study?.price?.action,shown:before?.tools?.study?.shown
    },body=>session.messages.create(body))},
    key: req.key,
    personMessage: req.text,
    continueStep: before?.paused ? "step-" + before.pausedAt : undefined,
    authorize: async () => {
      await storage.authorize();
      if (store) check((await teamStore(s)) === store, "sin_acceso");
    },
    api: !req.csv
      ? api
      : {
          ...api,
          async create() {
            let file: string | undefined;
            const remote = await managedTransport(
              session,
              sessionSpec(sessionConfig, [mountMemory(store!)]),
              async () => {
                const resource = await mountSurvey(session, req.csv!);
                file = resource.file_id;
                try {
                  await trackUpload(pool, file);
                } catch {
                  await session.beta.files.delete(file);
                  throw Error("upload_unavailable");
                }
                return [resource];
              },
            ).create();
            if (file)
              await trackUpload(pool, file, remote).catch(() =>
                storage.orphan(remote).then(() => {
                  throw Error("upload_unavailable");
                }),
              );
            return remote;
          },
        },
    allowNative: (name, input) => s.team && sandboxPermission(name, input, !!req.csv),
    text: JSON.stringify({
      skill: "study",
      survey: req.csv ? "/mnt/session/uploads/survey.csv" : undefined,
      role: actor.primaryRole,
      locale: language,
      message: req.text,
    }),
    async execute(event, memory, remote, authority) {
      const refuse = { error: true, data: { codigo: "no_disponible" } };
      if(event.thread)return refuse;
      const resume=!!req.resume || !!before?.paused || authority.continuation;
      if (store && (event.name === "memoria__anotar" || event.name === "archivo__incorporar")) {
        try {
          if(resume)return refuse;
          if (event.name === "memoria__anotar") {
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
          const data = await importSummary(session, remote, event.input, req.csv);
          const m = (memory.study ??= {});
          m.result = {
            turn,
            steps: [],
            answer: {
              estado: "resumen",
              texto:
                (language === "es-MX" ? "Promedio de encuesta" : "Survey average") +
                " · " +
                (data.total / data.rows).toFixed(2),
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
      if(m.writingPause?.turn===turn)return refuse;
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
              if (input.op==="ejecutar" && protectedAction(input))
                check(before?.tools?.study?.planKey && before.tools.study.planKey===m.planKey,"revision_cambio");
              if (input.op==="componer" && protectedAction(input))
                check(before?.tools?.study?.study && before.tools.study.study===m.study,"revision_cambio");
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
                  scope: s,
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
  if (result.estado === "pausa") return s.team ? { paused: true as const } : null;
  // Provider prose is never a source of truth. Even a replay must pass the
  // current link and actor checks before a result can leave the server.
  const saved = (await storage.read()).data as { tools?: ToolMemory };
  const m = saved.tools?.study;
  const outcome = m?.result;
  if(s.team && m?.writingPause?.turn===turn && outcome?.turn===turn && outcome.answer.estado==="pausa")
    return {paused:true,writing:digest([thread,turn,m.writingPause.bound])};
  const prose=s.team?teamProse(result.mensaje):undefined;
  if (!outcome || outcome.turn !== turn || !m)
    return s.team && prose && result.estado==="pista" ? {text:prose,steps:[]} : null;
  const { answer, steps } = outcome;
  if (!s.team) {
    check(answer.estado === "lectura" && answer.pagina, "sin_acceso");
    return { text: answer.texto,prose:readerProse(result.mensaje,language,"study",answer.texto), page: answer.pagina, steps: ["leer"] };
  }
  const view =
    answer.estado === "vista" && m.study
      ? await draft(s, { op: "select", study: m.study }, language)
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
