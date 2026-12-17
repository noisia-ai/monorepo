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
    text: z.string().trim().min(1).max(1500),
    token: z
      .string()
      .regex(/^[\w-]{43}$/u)
      .optional(),
    resume: z.boolean().optional(),
  })
  .strict();
export async function studyChatEnabled(s: PublicationScope) {
  return toolsEnabled() && studyEnabled() && (await featureEnabled("studies", s.organization));
}

export type StudyReply =
  | { paused: true }
  | {
      text: string;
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
  const config = managedSettings(s.team?"estudio":"cliente");
  const linkDigest = s.team ? undefined : createHash("sha256").update(req.token!).digest("hex");
  const profile = digest([actor, s, linkDigest, language, tools, config]);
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

  const before = (await storage.read()).data as {
    pausedAt?: string;
    approvedPause?: string;
    paused?: boolean;
    attempts?: Record<string, { final?: { estado: string } }>;
    tools?: ToolMemory;
  } | null;
  if (before?.paused)
    check(
      before.pausedAt && (s.team ? req.resume : before.approvedPause === before.pausedAt),
      "requiere_envio",
    );
  const shownBefore = before?.tools?.study?.head;
  const result = await managedTurn({
    storage,
    profile,
    limitCents: config.cents,
    key: req.key,
    personMessage: req.text,
    continueStep: before?.paused ? "step-" + before.pausedAt : undefined,
    authorize: storage.authorize,
    api: managedTransport(session, sessionSpec(config)),
    text: JSON.stringify({ skill: "study",role:actor.primaryRole,locale: language, message: req.text }),
    async execute(event, memory) {
      const refuse = { error: true, data: { codigo: "no_disponible" } };
      if (!tools.some((tool) => tool.name === event.name)) return refuse;
      const herramienta = event.name.replace("__", ".");
      const m: NonNullable<ToolMemory["study"]> = (memory.study ??= {});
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
              if (["publicar", "compartir", "versionar"].includes(input.op))
                check(shownBefore && shownBefore === m.head, "revision_cambio");
              return studyStep(
                {
                  scope: s,
                  memory: m,
                  language,
                  text: req.text,
                  turn,
                  attempts: before?.attempts ?? {},
                  resume: !!req.resume || !!before?.paused,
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
      const steps = m.result?.turn === turn ? m.result.steps : [];
      m.result = {
        turn,
        answer: response.resultado as StudyAnswer,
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
  if (!outcome || outcome.turn !== turn || !m) return null;
  const { answer, steps } = outcome;
  if (!s.team) {
    check(answer.estado === "lectura" && answer.pagina, "sin_acceso");
    return { text: answer.texto, page: answer.pagina, steps: ["leer"] };
  }
  const view =
    answer.estado === "vista" && m.study
      ? await draft(s, { op: "select", study: m.study }, language)
      : undefined;
  if (view) check(view.kind === "preview" && view.revision === m.head, "revision_cambio");
  return {
    text: answer.texto,
    steps,
    revision: answer.revision,
    page: answer.pagina,
    link,
    published: ["publicado", "retirado"].includes(answer.estado),
    preview: view?.kind === "preview" ? view : undefined,
  };
}

export async function cleanStudyChats() {
  await expireStudySessions(pool);
  const client = managedClient();
  await drainOnboardingDeletions(pool, (id) => deleteRemote(client, id));
}
