import {
  applyBrandOnboardingSheetChangesV1, type appendBrandOnboardingEventsV1, type BrandOnboardingConversationV1, type BrandOnboardingEventInputV1,
  type BrandOnboardingEventV1, type BrandOnboardingSheetV1, type readBrandOnboardingConversationV1
} from "@noisia/db";

import { emptyOnboardingView, foldOnboardingEvents, type OnboardingView } from "@/lib/onboarding/conversation-view";
import { ONBOARDING_SCRIPT_CREATES_ON, onboardingScriptNext } from "@/lib/onboarding/script";
import { onboardingSheetChanges, type OnboardingValueIssue } from "@/lib/onboarding/sheet-values";

/**
 * What a person does in an onboarding conversation, and what the script answers.
 *
 * The browser only ever sends a person's own action: a message, a form, or a change of the sheet. It cannot write an
 * event of the agent or of the system: those are written here, by the server, after the person's action is kept.
 */

type Actor = { actor_user_id: string };
export type OnboardingDeps = {
  continueBudget?: OnboardingDeps["respond"];
  resume?: OnboardingDeps["respond"];
  respond?: (args: Actor & { conversation_id: string; idempotency_key: string }, deps: OnboardingDeps, text: string) => Promise<boolean>;
  read: (args: Actor & { conversation_id: string; after_seq?: number }) => ReturnType<typeof readBrandOnboardingConversationV1>;
  append: (args: Actor & Omit<Parameters<typeof appendBrandOnboardingEventsV1>[0], "database" | "actor_user_id">) => ReturnType<typeof appendBrandOnboardingEventsV1>;
  /**
   * Creates the conversation's brand from its sheet, with the service that creates every brand, and ties the
   * conversation to it. A refusal is thrown as an `OnboardingActionError`. Asked again for the same conversation, it
   * creates nothing and gives the same brand.
   */
  createBrand: (args: Actor & { conversation_id: string; sheet: BrandOnboardingSheetV1 }) => Promise<{ brand_id: string; slug: string; name: string }>;
};

export class OnboardingActionError extends Error {
  constructor(readonly code: string, readonly status = 422, readonly issues?: OnboardingValueIssue[]) {
    super(code);
    this.name = "OnboardingActionError";
  }
}

export const ONBOARDING_MESSAGE_MAX = 4_000;
export type OnboardingActionResult = {
  conversation: BrandOnboardingConversationV1;
  /** What this request wrote, the person's and the script's, oldest first. Empty when it wrote nothing. */
  events: BrandOnboardingEventV1[];
  replayed: boolean;
  form_already_sent: boolean;
};

/** The whole conversation, however long: the log is read page by page until there is no more. */
export async function readWholeOnboardingConversation(args: Actor & { conversation_id: string }, deps: Pick<OnboardingDeps, "read">) {
  let view: OnboardingView = emptyOnboardingView(), conversation: BrandOnboardingConversationV1 | null = null;
  const events: BrandOnboardingEventV1[] = [];
  for (let page = 0; page < 200; page += 1) {
    const answer = await deps.read({ ...args, after_seq: view.last_seq });
    conversation = answer.conversation;
    events.push(...answer.events);
    view = foldOnboardingEvents(view, answer.events);
    if (!answer.more) break;
  }
  return { conversation: conversation!, view, events };
}

/** The kind of the conversation's engagement, once the sheet says it: it decides which brief its answers belong to. */
const engagementKind = (conversation: BrandOnboardingConversationV1) => {
  const value = conversation.sheet["engagement.kind"]?.value;
  return typeof value === "string" ? value : null;
};

/**
 * Keeps a person's action and lets the script take its turn.
 *
 * - `message`: what the person wrote.
 * - `form`: a form the conversation asked for and nobody sent yet, with values only for its own fields, all valid.
 * - `sheet`: a correction made on the sheet, of any field of the catalog.
 *
 * A form or a correction is kept whole or not at all. The script's answer is written in the same request, under a key
 * derived from the request's, so a retry of the request repeats neither.
 */
export async function sendOnboardingPersonAction(args: Actor & { conversation_id: string; idempotency_key: string; action: unknown }, deps: OnboardingDeps): Promise<OnboardingActionResult> {
  const action = typeof args.action === "object" && args.action !== null && !Array.isArray(args.action) ? args.action as Record<string, unknown> : {};
  const before = await readWholeOnboardingConversation(args, deps);
  if (before.conversation.status !== "open") throw new OnboardingActionError("onboarding_closed", 409);
  const kind = engagementKind(before.conversation);
  let events: BrandOnboardingEventInputV1[] = [];
  let sheet: Parameters<OnboardingDeps["append"]>[0]["sheet"];

  if (action.type === "continue_budget") {
    const step = action.step_id;
    if (!deps.continueBudget || typeof step !== "string" || !/^step-[a-f0-9]{64}$/u.test(step))
      throw new OnboardingActionError("onboarding_action_invalid");
    if (!before.view.items.some(i=>i.type==="step" && i.tool==="prepare" && i.step_id===step && i.state==="paused"))
      throw new OnboardingActionError("onboarding_action_invalid",409);
    const next = {...args,idempotency_key:"continue:"+step};
    const waiting = await deps.continueBudget(next,deps,step).catch(()=>{
      throw new OnboardingActionError("onboarding_action_invalid",409);
    });
    if (!waiting) await runOnboardingScript({...next,idempotency_key:next.idempotency_key+":script"},deps);
    const current=await readWholeOnboardingConversation(args,deps);
    return { conversation:current.conversation,events:current.events,replayed:false,form_already_sent:false };
  }
  if (action.type === "message") {
    const text = typeof action.text === "string" ? action.text.trim() : "";
    if (!text || text.length > ONBOARDING_MESSAGE_MAX) throw new OnboardingActionError("onboarding_message_invalid");
    events = [{ author: "person", kind: "message", payload: { text } }];
  } else if (action.type === "form") {
    const form = before.view.items.find(item => item.type === "form" && item.form_id === action.form_id);
    if (!form || form.type !== "form") throw new OnboardingActionError("onboarding_form_not_found", 404);
    // Another tab already sent it: the page is given the conversation as it is, and nothing is written.
    if (form.state === "sent") return { conversation: before.conversation, events: [], replayed: false, form_already_sent: true };
    const checked = onboardingSheetChanges(action.values ?? {}, { source: "person", engagementKind: kind, allowed: form.fields });
    if ("issues" in checked) throw new OnboardingActionError("onboarding_values_invalid", 422, checked.issues);
    events = [{ author: "person", kind: "form_sent", payload: { form_id: form.form_id, fields: checked.changes.map(change => change.key) } }];
    if (checked.changes.length) sheet = { source: "person", changes: checked.changes };
    // The last card before the brand: the brand is created first, from the sheet as this form leaves it. If it cannot
    // be created nothing is kept, the form stays open and the person is told what to correct. If an earlier try of
    // this request created it and then could not keep the form, the creation gives the same brand and the form is kept now.
    if (form.form_id === ONBOARDING_SCRIPT_CREATES_ON && !before.view.items.some(item => item.type === "step" && item.step_id === "create_brand")) {
      const filled = applyBrandOnboardingSheetChangesV1(before.conversation.sheet, "person", checked.changes, before.conversation.last_seq + 2).sheet;
      const brand = await deps.createBrand({ actor_user_id: args.actor_user_id, conversation_id: args.conversation_id, sheet: filled });
      events.push({ author: "system", kind: "step", payload: { step_id: "create_brand", tool: "create_brand", state: "completed", brand } });
    }
  } else if (action.type === "sheet") {
    const checked = onboardingSheetChanges(action.values, { source: "person", engagementKind: kind });
    if ("issues" in checked) throw new OnboardingActionError("onboarding_values_invalid", 422, checked.issues);
    if (!checked.changes.length) throw new OnboardingActionError("onboarding_values_invalid", 422, [{ key: "", issue: "invalid" }]);
    sheet = { source: "person", changes: checked.changes };
  } else throw new OnboardingActionError("onboarding_action_invalid");

  const written = await deps.append({ actor_user_id: args.actor_user_id, conversation_id: args.conversation_id, idempotency_key: args.idempotency_key, events, sheet });
  if (written.form_already_sent) return { conversation: written.conversation, events: [], replayed: false, form_already_sent: true };
  if (deps.respond && action.type === "message") {
    const turn = written.replayed ? deps.resume : deps.respond;
    const waitForClue = await turn?.(args, deps, String(action.text).trim()).catch(() => false);
    if (!waitForClue && !written.replayed) await runOnboardingScript({ ...args, idempotency_key: args.idempotency_key + ":script" }, deps);
    const current = await readWholeOnboardingConversation(args, deps);
    return { conversation: current.conversation, events: current.events, replayed: written.replayed, form_already_sent: false };
  }
  const scripted = await runOnboardingScript({ ...args, idempotency_key: `${args.idempotency_key}:script` }, deps);
  return { conversation: scripted?.conversation ?? written.conversation, events: [...written.events, ...(scripted?.events ?? [])], replayed: written.replayed, form_already_sent: false };
}

/**
 * Lets the script take its turn: it asks for the next card, if there is one to ask for. Called when a conversation is
 * opened and after everything a person does. Null when the script has nothing to say.
 */
export async function runOnboardingScript(args: Actor & { conversation_id: string; idempotency_key: string }, deps: OnboardingDeps) {
  const now = await readWholeOnboardingConversation(args, deps);
  const next = onboardingScriptNext(now.conversation, now.view);
  return next.length ? deps.append({ actor_user_id: args.actor_user_id, conversation_id: args.conversation_id, idempotency_key: args.idempotency_key, events: next }) : null;
}
