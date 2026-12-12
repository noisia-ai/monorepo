import type { BrandOnboardingAuthorV1, BrandOnboardingEventV1 } from "@noisia/db";

/**
 * A conversation as the page draws it: its log folded into the things a person sees. A step that started, advanced
 * and ended is one step with its last state; a form that was asked for and sent is one form, sent; an attachment that
 * was uploading and is ready is one attachment, ready. The page that was open and the page opened again fold the same
 * log, so they show the same thing.
 */

export type OnboardingMessageItem = { type: "message"; seq: number; author: BrandOnboardingAuthorV1; text: string; at: string };
export type OnboardingFormItem = { type: "form"; seq: number; form_id: string; fields: string[]; state: "pending" | "sent"; sent_seq: number | null; at: string };
export type OnboardingAttachmentItem = {
  type: "attachment"; seq: number; attachment_id: string; state: string; file_name: string | null; size_bytes: number | null;
  transcript_id: string | null; reason: string | null; at: string;
};
export type OnboardingStepItem = {
  type: "step"; seq: number; step_id: string; tool: string; state: string;
  /** What the step said as it went, oldest first. */
  notes: string[];
  estimated_micro_usd: number | null; cost_micro_usd: number | null; run_id: string | null; started_at: string; updated_at: string;
  /** The brand a step created, when it created one. */
  brand: { brand_id: string; slug: string; name: string } | null;
};
export type OnboardingItem = OnboardingMessageItem | OnboardingFormItem | OnboardingAttachmentItem | OnboardingStepItem;
export type OnboardingView = {
  items: OnboardingItem[];
  /** The last event folded: the page asks for what came after it. */
  last_seq: number;
  /** The last change of the sheet each source made, so that what the agent changed since a person last looked can be marked. */
  sheet_changes: Array<{ seq: number; source: string; applied: string[]; kept: string[] }>;
};

const text = (value: unknown) => (typeof value === "string" && value ? value : null);
const amount = (value: unknown) => (typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null);
const strings = (value: unknown) => (Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : []);
function createdBrand(value: unknown) {
  const brand = value && typeof value === "object" ? value as Record<string, unknown> : {};
  return typeof brand.brand_id === "string" && typeof brand.slug === "string" && typeof brand.name === "string"
    ? { brand_id: brand.brand_id, slug: brand.slug, name: brand.name } : null;
}

export const emptyOnboardingView = (): OnboardingView => ({ items: [], last_seq: 0, sheet_changes: [] });

/**
 * The view after some more events. Events already folded are skipped, so the same answer read twice changes nothing;
 * an event of a kind this page does not know is skipped too, and the rest is still drawn.
 */
export function foldOnboardingEvents(view: OnboardingView, events: readonly BrandOnboardingEventV1[]): OnboardingView {
  const items = [...view.items], sheet_changes = [...view.sheet_changes];
  let last_seq = view.last_seq;
  const replace = (index: number, item: OnboardingItem) => { items[index] = item; };
  for (const event of [...events].sort((a, b) => a.seq - b.seq)) {
    if (event.seq <= last_seq) continue;
    last_seq = event.seq;
    const payload = event.payload;
    if (event.kind === "message") {
      const said = text(payload.text);
      if (said) items.push({ type: "message", seq: event.seq, author: event.author, text: said, at: event.created_at });
    } else if (event.kind === "form") {
      const form_id = text(payload.form_id);
      if (form_id && !items.some(item => item.type === "form" && item.form_id === form_id))
        items.push({ type: "form", seq: event.seq, form_id, fields: strings(payload.fields), state: "pending", sent_seq: null, at: event.created_at });
    } else if (event.kind === "form_sent") {
      const index = items.findIndex(item => item.type === "form" && item.form_id === payload.form_id);
      if (index >= 0) replace(index, { ...(items[index] as OnboardingFormItem), state: "sent", sent_seq: event.seq });
    } else if (event.kind === "attachment") {
      const attachment_id = text(payload.attachment_id);
      if (!attachment_id) continue;
      const index = items.findIndex(item => item.type === "attachment" && item.attachment_id === attachment_id);
      const before = index >= 0 ? items[index] as OnboardingAttachmentItem : null;
      const item: OnboardingAttachmentItem = { type: "attachment", seq: before?.seq ?? event.seq, attachment_id, state: text(payload.state) ?? before?.state ?? "uploading",
        file_name: text(payload.file_name) ?? before?.file_name ?? null, size_bytes: amount(payload.size_bytes) ?? before?.size_bytes ?? null,
        transcript_id: text(payload.transcript_id) ?? before?.transcript_id ?? null, reason: text(payload.reason), at: before?.at ?? event.created_at };
      if (index >= 0) replace(index, item); else items.push(item);
    } else if (event.kind === "step") {
      const step_id = text(payload.step_id);
      if (!step_id) continue;
      const index = items.findIndex(item => item.type === "step" && item.step_id === step_id);
      const before = index >= 0 ? items[index] as OnboardingStepItem : null;
      const note = text(payload.note);
      const item: OnboardingStepItem = { type: "step", seq: before?.seq ?? event.seq, step_id, tool: text(payload.tool) ?? before?.tool ?? "", state: text(payload.state) ?? before?.state ?? "started",
        notes: note ? [...(before?.notes ?? []), note] : before?.notes ?? [], estimated_micro_usd: amount(payload.estimated_micro_usd) ?? before?.estimated_micro_usd ?? null,
        cost_micro_usd: amount(payload.cost_micro_usd) ?? before?.cost_micro_usd ?? null, run_id: text(payload.run_id) ?? before?.run_id ?? null,
        started_at: before?.started_at ?? event.created_at, updated_at: event.created_at, brand: createdBrand(payload.brand) ?? before?.brand ?? null };
      if (index >= 0) replace(index, item); else items.push(item);
    } else if (event.kind === "sheet") {
      const kept = Array.isArray(payload.skipped) ? payload.skipped.flatMap(item => item && typeof item === "object" && (item as { reason?: unknown }).reason === "person_value_kept"
        && typeof (item as { key?: unknown }).key === "string" ? [(item as { key: string }).key] : []) : [];
      sheet_changes.push({ seq: event.seq, source: text(payload.source) ?? "agent", applied: strings(payload.applied), kept });
    }
  }
  return { items, last_seq, sheet_changes };
}

/** The forms a person has not sent yet, oldest first. */
export function pendingOnboardingForms(view: OnboardingView): OnboardingFormItem[] {
  return view.items.filter((item): item is OnboardingFormItem => item.type === "form" && item.state === "pending");
}
