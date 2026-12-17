import { memoryFor } from "@noisia/db/agent-platform";
import { studyJournal } from "@noisia/db/study-agent";
import { pool } from "@/lib/db";
import { z } from "zod";
import { digest, check } from "./contract";
import { managedClient, managedSettings, managedTransport, sessionSpec } from "./managed-transport";
import { managedTurn, turnReceipt } from "./managed-turn";
import { teamStore, mountMemory, remember } from "./brand-memory";
import { plan, type RequestData } from "./insights/plan";
import type { Planning } from "./insights/planner";
import type { Scope } from "./insights/service";
import type { PublicationScope } from "@noisia/db/study-publication";
import type { ToolMemory } from "./managed-catalog";

type Snapshot = {
  pausedAt?: string;
  paused?: boolean;
  approvedPause?: string;
  tools?: ToolMemory;
  attempts?: Record<string, { openingCents?: string | null; final?: { estado: string } }>;
  receipts?: Record<string, string | null>;
};
async function runSkill(
  s: PublicationScope,
  feature: "questions" | "connectors",
  input: {
    key: string;
    message: string;
    resume?: boolean;
    sourcePause?: string;
    language?: string;
    role: string;
    revision?: number;
  },
) {
  check(
    process.env.NOISIA_AGENT_ENABLED === "true" && process.env.NOISIA_AGENT_TOOLS_ENABLED === "true",
    "sin_acceso",
  );
  const sources = feature === "connectors";
  check(!sources || s.team, "sin_acceso");
  const config = managedSettings(!s.team ? "cliente" : sources ? "fuentes" : "analista");
  const store = s.team ? await teamStore(s) : null;
  const profile = sources
    ? sourceProfile(config, s, store, input.key)
    : digest([config, feature, s, input.role, store, input.language]);
  const storage = studyJournal(pool, { ...s, skill: feature }, profile);
  const client = managedClient();
  const before = (await storage.read()).data as Snapshot | undefined;
  if (sources && input.sourcePause) {
    check(before?.paused && before.pausedAt === input.sourcePause, "revision_cambio");
  }
  const resume =
    before?.pausedAt && before.paused && (s.team ? input.resume : before.approvedPause === before.pausedAt);
  let key = input.key;
  // Follow the already reserved continuation on redelivery, even when the
  // first turn still has its permanent "paused" outcome.
  while (before?.attempts?.[digest(key)]?.final?.estado === "pausa") {
    const next = digest([input.key, digest(key)]);
    if (!before.attempts[digest(next)]) break;
    key = next;
  }
  if (resume) key = digest([input.key, before!.pausedAt]);
  const turn = digest(key);
  const result = await managedTurn({
    key,
    storage,
    profile,
    limitCents: config.cents,
    continueStep: resume ? "step-" + before?.pausedAt : undefined,
    personMessage: input.message,
    text: JSON.stringify({
      skill: feature,
      role: input.role,
      locale: input.language,
      message: input.message,
      revision: input.revision,
    }),
    api: managedTransport(client, sessionSpec(config, store ? [mountMemory(store)] : [])),
    authorize: async () => {
      await storage.authorize();
      if (store) check((await teamStore(s)) === store, "sin_acceso");
    },
    async execute(event, memory) {
      const refusal = { data: { codigo: "no_disponible" }, error: true };
      if (event.thread) return refusal;
      if (sources) {
        if (event.name !== "fuentes__preparar" || !z.object({}).strict().safeParse(event.input).success)
          return refusal;
        memory.prepare = turn;
        return { data: { estado: "propuesto" } };
      }
      if (store && event.name === "memoria__anotar") {
        try {
          return { data: await remember(client, s, store, event.input) };
        } catch {
          return refusal;
        }
      }
      if (event.name !== "datos__consultar" || memory.readPlan?.turn === turn) return refusal;
      const proposed = plan.safeParse(event.input);
      if (!proposed.success) return refusal;
      const { term, intent } = proposed.data;
      if (term && (intent !== "mentions" || !input.message.includes(term))) return refusal;
      // Keep only an offset into the user's question. No corpus or raw text
      // goes back to the planner. Readers execute after fresh authorization.
      memory.readPlan = {
        turn,
        plan: { ...proposed.data, term: input.message.indexOf(term) + ":" + term.length },
      };
      return { data: { estado: "planificado" } };
    },
  });
  const saved = (await storage.read()).data as Snapshot;
  return { paused: result.estado === "pausa", saved, turn };
}

export async function planQuestion(scope: Scope, r: RequestData): Promise<Planning> {
  const { workspace, organization, brand, actor } = scope;
  const s = { workspace, organization, brand, actor: actor.id, team: actor.userType === "noisia_internal" };
  const { paused, saved, turn } = await runSkill(s, "questions", {
    key: r.key,
    message: r.question,
    language: r.language,
    role: actor.primaryRole,
    resume: r.action === "continue",
  });
  if (paused) return { state: "paused" };
  const answer = saved.tools?.readPlan;
  if (!answer || answer.turn !== turn) return { state: "unavailable" };
  const [start, length] = answer.plan.term.split(":").map(Number);
  const billing = s.team
    ? turnReceipt(saved.attempts?.[digest(r.key)]?.openingCents, saved.receipts?.[turn])
    : undefined;
  return {
    state: "ready",
    plan: plan.parse({ ...answer.plan, term: r.question.slice(start!, start! + length!) }),
    ...(billing ? { billing } : {}),
  };
}

function sourceProfile(
  config: ReturnType<typeof managedSettings>,
  s: PublicationScope,
  store: string | null,
  key: string,
) {
  return digest([config, "connectors", s, "team", store, undefined, key]);
}

export async function sourcePause(s: PublicationScope, engagement: string, revision: number) {
  if (!s.team) return;
  // Rendering the imports page must never allocate a memory or start a session.
  const store = (await memoryFor(pool, s)).remote_id;
  if (!store) return;
  const profile = sourceProfile(managedSettings("fuentes"), s, store, digest([engagement, revision]));
  const before = (await studyJournal(pool, { ...s, skill: "connectors" }, profile).read()).data as
    | Snapshot
    | undefined;
  return before?.paused ? before.pausedAt : undefined;
}

export async function proposeSources(
  s: PublicationScope,
  engagement: string,
  revision: number,
  pause?: string,
) {
  const result = await runSkill(s, "connectors", {
    key: digest([engagement, revision]),
    message: "Prepare approved sources",
    sourcePause: pause,
    resume: !!pause,
    revision,
    role: "team",
  });
  return !result.paused && result.saved.tools?.prepare === result.turn;
}
