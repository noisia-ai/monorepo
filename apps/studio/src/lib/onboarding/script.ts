import type { BrandOnboardingConversationV1, BrandOnboardingEventInputV1 } from "@noisia/db";

import type { OnboardingView } from "@/lib/onboarding/conversation-view";
import { ONBOARDING_BRAND_FIELDS } from "@/lib/onboarding/field-catalog";

/**
 * The conversation without a model: the same cards, in the order of the journey, at no cost. It is how the screen is
 * built and tested before the agent exists, how someone who may not spend creates a brand, and what is left when the
 * provider is down. When the agent comes it decides the order and writes the words; the cards are these.
 *
 * The script never speaks in events: what each card says is the screen's wording, by the card's id. It only asks for
 * the next form that has not been asked for yet.
 */

const fieldsOf = (step: string, except: readonly string[] = []) =>
  ONBOARDING_BRAND_FIELDS.filter(field => field.step === step && !except.includes(field.key)).map(field => field.key);

/** The cards of the script, in order. `after`: the card that must be sent first. */
export const ONBOARDING_SCRIPT_FORMS: ReadonlyArray<{ form_id: string; fields: readonly string[]; after?: string }> = [
  // Who the brand is. Choosing an organization that already exists is offered inside the organization field.
  { form_id: "identity", fields: fieldsOf("identity") },
  // What is known of it. Every field is optional: a person in a hurry sends it empty.
  { form_id: "context", fields: fieldsOf("research"), after: "identity" }
];
/**
 * The card whose sending creates the brand. The brand is created once, with everything known of it, because that is
 * how it is prepared today: its aliases, its competitors and its notes are written with it, and its context starts
 * being prepared from them. Created earlier, each of those would be a separate correction afterwards.
 */
export const ONBOARDING_SCRIPT_CREATES_ON = "context";

/** What the script does next for a conversation: the form to ask for now, if any. Asked for once, in order, one at a time. */
export function onboardingScriptNext(conversation: Pick<BrandOnboardingConversationV1, "status">, view: OnboardingView): BrandOnboardingEventInputV1[] {
  if (conversation.status !== "open") return [];
  const forms = new Map(view.items.flatMap(item => item.type === "form" ? [[item.form_id, item.state] as const] : []));
  // One card at a time: while one waits for the person, the script asks for nothing else.
  if ([...forms.values()].includes("pending")) return [];
  const next = ONBOARDING_SCRIPT_FORMS.find(form => !forms.has(form.form_id));
  if (!next || (next.after && forms.get(next.after) !== "sent")) return [];
  return [{ author: "system", kind: "form", payload: { form_id: next.form_id, fields: [...next.fields] } }];
}
