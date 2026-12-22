import { PUBLIC_BRAND_NAME } from "@noisia/db/public-brand-name";
import { featureEnabled } from "@/lib/business-features";
import { drainOnboardingDeletions, onboardingAgentScope, onboardingJournal, loadBrandCallTranscriptV1,
  type BrandOnboardingEventInputV1 } from "@noisia/db";
import { pool } from "@/lib/db";
import { check, digest, type Draft, type Grant } from "@/lib/agent-tools/contract";
import { toolsEnabled } from "@/lib/agent-tools";
import { managedTurn } from "@/lib/agent-tools/managed-turn";
import { onboardingCall, onboardingTools, pausedHumanMessage } from "@/lib/agent-tools/managed-catalog";
import { deleteRemote, managedClient, managedSettings, managedTransport, sessionSpec } from "@/lib/agent-tools/managed-transport";
import { onboardingPaid } from "@/lib/agent-tools/managed-paid";
import { currentBriefTemplate } from "@/lib/engagements/brief";
import { canCreateBrandOrTheme } from "@/lib/auth/roles";
import { readWholeOnboardingConversation, type OnboardingDeps } from "./conversation-service";
import { closingWithoutWords, copiedToSheet, messageLanguage } from "./closing";
import { brandSheetFromBrief } from "./sheet-from-brief";
import { ONBOARDING_BRAND_FIELDS } from "./field-catalog";

export const enabled = () => process.env.NOISIA_AGENT_ENABLED === "true" && toolsEnabled();
export async function cleanupSessions() {
  // Disabling creation must not prevent deletion of already closed sessions.
  try {
    const client = managedClient();
    await drainOnboardingDeletions(pool, id => deleteRemote(client, id));
  } catch { /* durable queue survives a missing key or a failed request */ }
}

type Request = { actor_user_id: string; conversation_id: string; idempotency_key: string };
export async function respond(args: Request, deps: OnboardingDeps, text: string, resumeOnly = false, continueStep?: string) {
  if (!enabled()) return false;
  const who = { owner: args.actor_user_id, conversation: args.conversation_id };
  const storage = onboardingJournal(pool, who);
  const read = () => readWholeOnboardingConversation(args, deps);
  const now = await read();
  const { locale, sheet } = now.conversation;
  const initial = await onboardingAgentScope(pool, who);
  if(!await featureEnabled("onboarding",initial.org))return false;
  const config = managedSettings("alta");
  const tools = onboardingTools(initial.actor);
  if (!tools.length || now.conversation.brand_id) return false;
  const profile = digest([config, tools, locale, initial.actor, initial.org]);
  const authorize = async () => {
    const current = await onboardingAgentScope(pool, who);
    check(await featureEnabled("onboarding",current.org));
    check(canCreateBrandOrTheme(current.actor.primaryRole) && digest([initial.actor, initial.org]) === digest([current.actor, current.org]));
  };
  const first = now.events.find(e => e.kind === "message" && e.author === "person")?.payload.text;
  const requested = sheet.name?.source === "person" ? sheet.name.value : first;
  const publicName = typeof requested === "string" && PUBLIC_BRAND_NAME.test(requested) ? requested : undefined;
  const brief = "Brief";
  const action = async (key: string, events: BrandOnboardingEventInputV1[]) =>
    deps.append({ ...args, idempotency_key: "managed:" + digest([args.idempotency_key, key]), events });
  const step = (key: string, tool: string, state: string) => action(key + state, [
    { author: "agent", kind: "step", payload: { step_id: "step-" + digest(key), tool, state } }
  ]);
  const subject = Object.fromEntries(ONBOARDING_BRAND_FIELDS.filter(f => !f.personOnly && f.key !== "organization_name")
    .map(f => [f.key, sheet[f.key]?.value]));
  const material = now.view.items.flatMap(item => item.type === "attachment" && item.state === "ready" && item.file_name
    ? [item.file_name] : item.type === "message" && item.author === "person" ? ["Mensaje " + item.seq] : []);
  const personMessage=continueStep?pausedHumanMessage(continueStep,(await storage.read()).data,
    now.events.flatMap(e=>e.kind==="message" && e.author==="person" && typeof e.payload.text==="string"?[e.payload.text]:[])):text;
  const answer = await managedTurn({
    storage, authorize, profile, meter: config, limitCents: config.cents, key: args.idempotency_key,
    personMessage: text, resumeOnly, continueStep,
    api: managedTransport(managedClient(), sessionSpec(config)),
    text: JSON.stringify({ skill:"alta", role:initial.actor.primaryRole, brandFields:ONBOARDING_BRAND_FIELDS.filter(f=>!f.personOnly && f.key!=="organization_name").map(f=>[f.key,f.kind]),locale, publicName, brief, template:String(sheet["engagement.kind"]?.value??"brand_study"), material,
      fields: currentBriefTemplate(String(sheet["engagement.kind"]?.value??"brand_study"))?.sections.filter(s=>!s.internal).flatMap(s=>s.fields.map(f=>f.key)),
      base: now.conversation.last_seq, subject, message: text }),
    async execute(call, memory) {
      const key = digest(call.id);
      const tool = call.name === "web__investigar" ? "research" : call.name.startsWith("material__") ? "read_material" : "prepare";
      const show = tool !== "prepare" || call.name === "marca__proponer_valores";
      if (show) await step(key, tool, "started");
      const result = await onboardingCall(call, memory, async () => {
        const { conversation, view } = await read();
        const { actor, directory, org, link } = await onboardingAgentScope(pool, who);
        check(conversation.opened_by_user_id === actor.id && org === initial.org && !conversation.brand_id);
        const organizationId = org ?? "private:" + conversation.id;
        const thread = conversation.id;
        const kind = String(conversation.sheet["engagement.kind"]?.value ?? "brand_study");
        const draft: Draft = { thread, organizationId, revision: now.conversation.last_seq, sheet: conversation.sheet,
          template: kind, version: currentBriefTemplate(kind)?.version ?? 1, brief, gaps: {} };
        const materials: Grant["materials"] = [];
        if (call.name.startsWith("material__") || call.name==="brief__proponer_cambio") {
          for (const item of view.items) {
            if (item.type === "message" && item.author === "person") {
              materials.push({ title: "Mensaje " + item.seq, version: item.seq, lines: item.text.split("\n"), mayQuote: true });
            }
            if (item.type !== "attachment" || item.state !== "ready" || !item.transcript_id) continue;
            const file = await loadBrandCallTranscriptV1({ database: pool, actor_user_id: actor.id, transcript_id: item.transcript_id });
            check(file.uploaded_by_user_id === actor.id && file.brand_id === conversation.brand_id && file.text_storage_key);
            if(call.name==="brief__proponer_cambio"){
              materials.push({title:file.file_name,version:item.seq,lines:[],mayQuote:false,transcript:true});
              continue;
            }
            const { getTranscriptObject } = await import("@/lib/engagements/transcript-storage");
            const body = new TextDecoder().decode(await getTranscriptObject(file.text_storage_key));
            materials.push({ title: file.file_name, version: item.seq, lines: body.split("\n"), mayQuote: true });
          }
        }
        return { actor, draft, grant: { organizationId, actorId: actor.id, thread, edit: true, shared: false, epoch: 1,
          directory, materials }, personMessage, publicName, ...onboardingPaid(actor.id, locale, publicName, link),
          async persist(before, next, eventKey, sources) {
            const changes = Object.entries(next.sheet).flatMap(([field, entry]) =>
              entry.source === "agent" && digest(entry) !== digest(before.sheet[field] ?? null)
                ? [{ key: field, value: entry.value, evidence: sources[field] ? {
                  url: sources[field],
                  title: Object.values(memory.sources ?? {}).find(item => item.url === sources[field])?.title.trim().slice(0, 240) || undefined
                } : undefined }] : []);
            const events: BrandOnboardingEventInputV1[] = [];
            if (next.form?.length && !view.items.some(i => i.type === "form" && i.state === "pending")) {
              const fields = next.form.filter(f => ONBOARDING_BRAND_FIELDS.some(b => b.key === f && f !== "slug"));
              if (fields.length) events.push({ author: "agent", kind: "form", payload: { form_id: "card-" + eventKey, fields } });
            }
            if (events.length || changes.length) await deps.append({ ...args, idempotency_key: eventKey, expected_seq: conversation.last_seq,
              events, sheet: changes.length ? { source: "agent", changes } : undefined });
            now.conversation.last_seq = next.revision;
          }
        };
      });
      if (call.name === "costo__cotizar_paso" && !result.error && memory.quote) {
        await action(key+"estimate", [{author:"agent",kind:"step",payload:{
          step_id:"step-"+key,tool:"estimate",state:"completed"
        }}]);
      }
      if (show) await step(key, tool, result.error ? "failed" : "completed");
      return result;
    }
  });
  if (continueStep) await action("continued", [{ author:"agent",kind:"step",payload:{
    step_id:continueStep,tool:"prepare",state:"completed"
  } }]);
  if (answer.estado === "pausa") {
    if (!continueStep && now.view.items.some(item => item.type === "step" && item.state === "paused")) return true;
    await step(args.idempotency_key, "prepare", "paused");
    return true;
  }
  // What the brief now says and the card also asks for goes to the card, as a proposal, before the next card is drawn.
  const written = (await read()).conversation;
  const said = now.events.flatMap(e => e.kind === "message" && e.author === "person" && typeof e.payload.text === "string" ? [e.payload.text] : []);
  const fromBrief = written.brand_id ? [] : brandSheetFromBrief(written.sheet, String(written.sheet["engagement.kind"]?.value ?? "brand_study"), said);
  // What the conversation says after the agent is in the language the person is writing in, as the agent's answer is.
  const language = messageLanguage(said.at(-1) ?? text, locale);
  const copied = fromBrief.length ? (await deps.append({ ...args, idempotency_key: "managed:" + digest([args.idempotency_key, "sheet-from-brief"]),
    events: [], sheet: { source: "call", changes: fromBrief } })).sheet.applied : [];
  // The prose guard can drop the agent's whole closing. The person is still told what the turn kept.
  const closing = answer.mensaje || closingWithoutWords(language, sheet, (await read()).conversation.sheet);
  await action("message", [{ author: "agent", kind: "message", payload: { text: closing } }]);
  // The agent's own closing was written before the card got these values, so it cannot mention them.
  if (answer.mensaje && copied.length) await action("sheet-from-brief-note", [{ author: "agent", kind: "message", payload: { text: copiedToSheet(language, copied) } }]);
  return answer.estado === "pista";
}
