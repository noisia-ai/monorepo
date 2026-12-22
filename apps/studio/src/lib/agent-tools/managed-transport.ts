import {digest} from "./contract";
import { minimumReviewedBudget } from "./study-intent";
import Anthropic from "@anthropic-ai/sdk";
import type { SessionCreateParams } from "@anthropic-ai/sdk/resources/beta/sessions/sessions";
import type { BetaManagedAgentsCustomToolParams } from "@anthropic-ai/sdk/resources/beta/agents/agents";
import type { BetaManagedAgentsStreamSessionEvents } from "@anthropic-ai/sdk/resources/beta/sessions/events";
import { z } from "zod";
import type { ManagedTransport, RemoteEvent } from "./managed-turn";

export const managedBeta = "managed-agents-2026-04-01";
export type CustomTool = BetaManagedAgentsCustomToolParams;
export const profiles = ["alta", "brief", "fuentes", "analista", "estudio", "redactor", "cliente"] as const;
export type Profile = (typeof profiles)[number];
export function managedSettings(profile: Profile, env: Record<string, string | undefined> = process.env) {
  const minimum = profile === "estudio" || profile === "analista" ? minimumReviewedBudget : 1;
  const prefix = "NOISIA_AGENT_" + profile.toUpperCase();
  const id = env[prefix + "_ID"]?.trim();
  if (
    profiles.some(
      (other) => other !== profile && id && id === env["NOISIA_AGENT_" + other.toUpperCase() + "_ID"]?.trim(),
    )
  )
    throw Error("agent_identity_collision");
  return z
    .object({
      profile: z.enum(profiles),
      agent: z.string().trim().min(1),
      environment: z.string().trim().min(1),
      version: z.coerce.number().int().positive(),
      cents: z.coerce.number().int().min(minimum).max(10000),
    })
    .parse({
      profile,
      agent: id,
      version: env[prefix + "_VERSION"],
      environment: env.NOISIA_AGENT_ENVIRONMENT_ID,
      cents: env.NOISIA_AGENT_BUDGET_CENTS,
    });
}

// The previously pinned revision still owns the old editing tools. A browser
// cannot choose a provider version, even by submitting a study identifier.
export function studySettings(legacyEdition:boolean,env:Record<string,string|undefined>=process.env){
  const current=managedSettings("estudio",env);
  const previous=env.NOISIA_AGENT_ESTUDIO_LEGACY_VERSION;
  const rollback=env.NOISIA_STUDY_AGENT_ENABLED!=="true" && !!previous;
  if(!legacyEdition && !rollback)return current;
  const version=Number(previous);
  if(rollback && version===current.version)return current;
  if(!Number.isSafeInteger(version) || version<1 || version===current.version)throw Error("legacy_profile_missing");
  return {...current,version};
}

export function sessionSpec(
  config: ReturnType<typeof managedSettings>,
  resources: NonNullable<SessionCreateParams["resources"]> = [],
): SessionCreateParams {
  if (resources.length && (config.profile === "cliente" || config.profile === "alta" || config.profile === "brief"))
    throw Error("isolated_session");
  return {
    agent: { type: "agent", id: config.agent, version: config.version },
    async_tools: { type: "enabled" },
    betas: [managedBeta],
    environment_id: config.environment,
    resources,
    vault_ids: [],
    budget: { type: "limit", max_list_cost: { currency: "USD", amount: String(config.cents) } },
  };
}

function project(event: BetaManagedAgentsStreamSessionEvents): RemoteEvent | undefined {
  switch (event.type) {
    case "agent.thread_context_compacted":
      return { kind: "compaction", id: event.id };
    case "span.model_request_end": {
      const usage = event.model_usage;
      const read = usage?.cache_read_input_tokens, write = usage?.cache_creation_input_tokens;
      const input = usage?.input_tokens;
      if (![input, read, write].every(n => Number.isSafeInteger(n) && n >= 0)) return;
      return { kind: "tokens", id: event.id, read, write, input, at: Date.parse(event.processed_at) };
    }
    case "agent.custom_tool_use":
      if (event.evaluated_permission === "ask")
        return { kind: "tool", id: event.id, name: "custom", input: {}, native: true };
      // Async sessions carry an explicit decision. A legacy event without
      // one is not authority to run a tool, including on history replay.
      if (event.evaluated_permission !== "allow") return;

      return {
        kind: "tool",
        id: event.id,
        name: event.name,
        input: event.input,
        thread: event.session_thread_id ?? undefined,
      };
    case "user.custom_tool_result":
      return { kind: "ack", id: event.id, ref: event.custom_tool_use_id };
    case "user.message":
      return { kind: "person", id: event.id };
    case "agent.message":
      return {
        kind: "message",
        id: event.id,
        text: event.content.map((block) => (block.type === "text" ? block.text : "")).join(""),
      };
    case "session.status_idle": {
      const reason = event.stop_reason;
      return {
        kind: "idle",
        id: event.id,
        reason: reason.type,
        pending: reason.type === "requires_action" ? reason.event_ids : [],
      };
    }
    case "user.tool_confirmation":
      return { kind: "ack", id: event.id, ref: event.tool_use_id };
    case "agent.tool_use":
      if (event.evaluated_permission !== "ask") return;
      return {
        kind: "tool",
        id: event.id,
        name: event.session_thread_id ? "delegate" : event.name,
        input: event.input,
        native: true,
      };
    case "session.status_terminated":
    case "agent.mcp_tool_use":
      return { kind: "idle", id: event.id, reason: "failed", pending: [] };
  }
}

export function managedClient() {
  if (!process.env.ANTHROPIC_API_KEY) throw Error("agent_unavailable");
  return new Anthropic({ maxRetries: 0, timeout: 45000, logLevel: "off" });
}

// The session, never a model-supplied filename, selects the outputs.
// Snapshot all pages before deleting so pagination cannot skip an extra copy.
export async function clearOutputs(client: Anthropic, id: string) {
  if (!id) throw Error("file_scope");
  const outputs = new Set<string>();
  try {
    for await (const file of client.beta.files.list({ scope_id: id, betas: [managedBeta] })) {
      if (file.downloadable) outputs.add(file.id);
    }
  } catch (error) {
    if (!(error instanceof Anthropic.NotFoundError)) throw error;
  }
  let failed = false;
  for (const file of outputs) {
    try { await client.beta.files.delete(file); }
    catch (error) { if ((error as {status?: number}).status !== 404) failed = true; }
  }
  // Keep the durable session deletion pending until all files are gone.
  if (failed) throw Error("output_cleanup");
}

export async function deleteRemote(client: Anthropic, id: string) {
  await clearOutputs(client, id);
  try {
    await client.beta.sessions.delete(id);
  } catch (error) {
    if (!(error instanceof Anthropic.NotFoundError)) throw error;
  }
}

export function answerContent(result:import("./managed-turn").Result,tool?:string) {
  const content=[{ type:"text" as const,text:JSON.stringify(result.data) }];
  if(!result.images?.length) return content;
  if(result.error || !/^(?:pagina__renderizar|historias__renderizar|exploracion__(?:crear|ajustar|agregar|guardar))$/.test(tool??"") ||
     result.images.length>4) throw Error("invalid_tool_images");
  return [...content,...result.images.map(data=>{
    const png=Buffer.from(data,"base64");
    if(png.length<33 || png.length>5*1024*1024 || png.toString("base64")!==data ||
       png.subarray(0,16).toString("hex")!=="89504e470d0a1a0a0000000d49484452" ||
       !png.readUInt32BE(16) || png.readUInt32BE(16)>1280 || !png.readUInt32BE(20))throw Error("invalid_tool_images");
    return {type:"image" as const,source:{type:"base64" as const,media_type:"image/png" as const,data}};
  })];
}

// https://platform.claude.com/docs/en/api/beta/sessions/events/send
// Called only by the winner of an explicit Restart, never by preview or polling.
export async function interruptRunning(client: Anthropic, id: string) {
  const sessions = client.beta.sessions;
  const options = { timeout: 3000, maxRetries: 0 };
  try {
    if ((await sessions.retrieve(id, {}, options)).status === "running")
      await sessions.events.send(id, { events: [{ type: "user.interrupt" }] }, options);
  } catch (error) {
    // A retired session can no longer run. Otherwise fail closed before funding its replacement.
    if (!(error instanceof Anthropic.APIError && error.status === 404)) throw error;
  }
}

export function managedTransport(
  client: Anthropic,
  spec: SessionCreateParams,
  attach?: () => Promise<NonNullable<SessionCreateParams["resources"]>>,
): ManagedTransport {
  const sessions = client.beta.sessions;
  // Inspect the latest turn, including requests left behind when the sender
  // lost its acknowledgement. An inactive, empty history is distinct from a
  // failed or incomplete read. Only the caller knows if this is the first send.
  async function lastTurn(id: string) {
    if ((await sessions.retrieve(id)).status !== "idle") return;
    let completed = false;
    let waiting: string[] | undefined;
    const native = new Map<string, boolean>();
    for await (const event of sessions.events.list(id, { order: "desc" })) {
      if (!completed && !waiting) {
        if (event.type === "session.status_idle") {
          const reason = event.stop_reason;
          if (reason.type === "end_turn") completed = true;
          else if (reason.type === "requires_action" && reason.event_ids?.length) waiting = reason.event_ids;
          else return;
        } else if (event.type === "session.status_running" || event.type === "user.custom_tool_result" ||
                   event.type === "user.tool_confirmation") return;
      }
      if (waiting?.includes(event.id)) {
        // Older custom calls carry no permission decision. An explicit
        // requires_action id lets us interrupt them, never execute them.
        if (event.type === "agent.custom_tool_use" && event.evaluated_permission === undefined)
          native.set(event.id, false);
        else {
          const tool = project(event);
          if (tool?.kind === "tool") native.set(event.id, !!tool.native);
        }
      }
      if (event.type === "user.message") {
        // History is paginated. Recheck the live status after the read.
        if ((!completed && !waiting) || (await sessions.retrieve(id)).status !== "idle") return;
        const block = event.content[0];
        const hash = event.content.length === 1 && block?.type === "text" ? digest(block.text) : undefined;
        if (waiting?.some(ref => !native.has(ref))) return;
        return { id: event.id, hash, pending: waiting?.map(ref => ({ ref, native: native.get(ref)! })) };
      }
    }
    if (!waiting && (await sessions.retrieve(id)).status === "idle") return "empty" as const;
  }
  return {
    async create() {
      const { config } = await client.beta.environments.retrieve(spec.environment_id);
      if (
        config.type !== "cloud" ||
        config.networking.type !== "limited" ||
        !Array.isArray(config.networking.allowed_hosts) ||
        config.networking.allowed_hosts.length ||
        config.networking.allow_mcp_servers !== false ||
        config.networking.allow_package_managers !== false
      )
        throw Error("environment_not_isolated");
      const extra = attach ? await attach() : [];
      return (await sessions.create({ ...spec, resources: [...(spec.resources ?? []), ...extra] })).id;
    },
    async lower(id,totalCents){
      const current=await sessions.retrieve(id);
      if(!current.budget || Number(current.budget.max_list_cost.amount)<totalCents)throw Error("budget_changed");
      if(Number(current.budget.max_list_cost.amount)===totalCents)return;
      const updated=await sessions.update(id,{budget:{type:"limit",max_list_cost:{currency:"USD",amount:String(totalCents)}}});
      if(Number(updated.budget?.max_list_cost.amount)!==totalCents)throw Error("budget_changed");
    },
    async raise(id, totalCents) {
      const target = String(totalCents);
      const existing = await sessions.retrieve(id);
      if (existing.budget?.max_list_cost.amount === target) return;
      if (!existing.budget || Number(existing.budget.max_list_cost.amount) >= totalCents)
        throw Error("budget_changed");
      await sessions.update(id, {
        budget: { type: "limit", max_list_cost: { currency: "USD", amount: target } },
      });
    },
    async ended(id, start, sentHash) {
      const last = await lastTurn(id);
      return !!last && last !== "empty" && !last.pending && (start ? last.id === start : !!sentHash && last.hash === sentHash);
    },
    async delivery(id, sentHash, predecessor) {
      const last = await lastTurn(id);
      if (!last) return "unknown";
      if (last === "empty") return predecessor ? "unknown" : "absent";
      if (last.pending)
        return last.id !== predecessor && last.hash === sentHash
          ? { start: last.id, pending: last.pending }
          : "unknown";
      // A different text alone proves nothing. Only the exact preceding
      // message still being last can establish non-delivery.
      if (predecessor && last.id === predecessor) return "absent";
      return last.hash === sentHash ? { start: last.id } : "unknown";
    },
    async send(id, text, key) {
      const sent = await sessions.events.send(id, {
        events: [{ type: "user.message", content: [{ type: "text", text }] }],
      }, key ? { headers: { "Idempotency-Key": key } } : undefined);
      const person = sent.data?.[0];
      if (person?.type !== "user.message") throw Error("delivery_unknown");
      return person.id;
    },
    async answer(id, ref, result,tool) {
      try {
        if (result.permission) {
          await sessions.events.send(id, {
            events: [{ type: "user.tool_confirmation", tool_use_id: ref, result: result.permission }],
          });
          return;
        }
        let content;
        try {
          content = answerContent(result, tool);
        } catch (error) {
          if (!(error instanceof Error) || error.message !== "invalid_tool_images") throw error;
          result = { error: true, data: { estado: "validacion", codigo: "imagen_invalida" } };
          content = answerContent(result);
        }
        await sessions.events.send(id, {
          events: [
            {
              type: "user.custom_tool_result",
              custom_tool_use_id: ref,
              content,
              is_error: result.error,
            },
          ],
        });
      } catch (error) {
        // A translated error or an unrelated conflict cannot acknowledge a
        // send. Match the provider's durable event, session and exact tool id.
        if (!(error instanceof Anthropic.APIError) || ![400,409].includes(error.status ?? 0)) throw error;
        for await (const event of sessions.events.list(id, { order: "desc" })) {
          if (result.permission
            ? event.type === "user.tool_confirmation" && event.tool_use_id === ref
            : event.type === "user.custom_tool_result" && event.custom_tool_use_id === ref) return;
        }
        throw error;
      }
    },
    async *events(id, signal) {
      // Subscribe first. The overlap with paginated history is deliberate.
      const controller = new AbortController();
      const interrupt = () => controller.abort();
      signal?.addEventListener("abort", interrupt, {once:true});
      const timer = setTimeout(() => controller.abort(), 180000);
      try {
        const validate = (event: BetaManagedAgentsStreamSessionEvents) => {
          const item = project(event);
          if (item?.kind === "tool" && item.thread) throw Error("delegate_forbidden");
          return item;
        };
        const stream = await sessions.events.stream(id, {}, { signal: controller.signal });
        for await (const event of sessions.events.list(id, { order: "asc" }, { signal: controller.signal })) {
          const item = validate(event);
          if (item) yield item;
        }
        for await (const event of stream) {
          const item = validate(event);
          if (item) yield item;
        }
      } finally {
        signal?.removeEventListener("abort", interrupt);
        clearTimeout(timer);
        controller.abort();
      }
    },
    async cost(id) {
      return (await sessions.retrieve(id)).usage.list_cost?.amount ?? null;
    },
  };
}
