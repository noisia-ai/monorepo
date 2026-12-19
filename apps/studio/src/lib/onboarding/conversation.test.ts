import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

import {
  applyBrandOnboardingSheetChangesV1, brandOnboardingEventInputV1, type BrandOnboardingConversationV1, type BrandOnboardingEventV1
} from "@noisia/db";

import { OnboardingActionError, readWholeOnboardingConversation, runOnboardingScript, sendOnboardingPersonAction, type OnboardingDeps } from "./conversation-service";
import { emptyOnboardingView, foldOnboardingEvents, pendingOnboardingForms } from "./conversation-view";
import { ONBOARDING_BRAND_FIELDS, onboardingField } from "./field-catalog";
import { createOnboardingBrand, ONBOARDING_SLUG_ATTEMPTS, onboardingBrandCreationOutcome, onboardingBrandCreationRequest } from "./brand-payload";
import { ONBOARDING_SCRIPT_CREATES_ON, ONBOARDING_SCRIPT_FORMS, onboardingScriptNext } from "./script";
import { onboardingSheetChanges, onboardingSheetValue } from "./sheet-values";
import { createBrandSchema } from "../validation/brand";

const actor = "00000000-0000-4000-8000-0000000000a1", id = "00000000-0000-4000-8000-0000000000c1", brandId = id;
const at = "2026-12-12T12:00:00.000Z";

/**
 * A conversation kept in memory with the rules of the real one that matter here: events in order, a request written
 * once, a form sent once, and the sheet changed only through the function that keeps what a person wrote.
 */
function memory(start: Partial<BrandOnboardingConversationV1> = {}, pageSize = 500) {
  let conversation: BrandOnboardingConversationV1 = { id, opened_by_user_id: actor, brand_id: null, engagement_id: null, locale: "es-MX", status: "open", sheet: {},
    form_drafts: {}, last_seq: 0, created_at: at, updated_at: at, closed_at: null, ...start };
  const events: BrandOnboardingEventV1[] = [], keys = new Set<string>(), calls: Array<Parameters<OnboardingDeps["append"]>[0]> = [];
  const creations: Array<Parameters<OnboardingDeps["createBrand"]>[0]> = [];
  const creation: { refuse: OnboardingActionError | null } = { refuse: null };
  const deps: OnboardingDeps = {
    // The creation of a brand, as the real one behaves here: it may refuse, and it ties the conversation to the brand.
    createBrand: async (args) => {
      creations.push(args);
      if (creation.refuse) throw creation.refuse;
      conversation = { ...conversation, brand_id: brandId };
      return { brand_id: brandId, slug: "synthetic-fryers", name: String(args.sheet.name?.value) };
    },
    read: async (args) => {
      const after = args.after_seq ?? 0, rest = events.filter(event => event.seq > after);
      return { conversation, events: rest.slice(0, pageSize), more: rest.length > pageSize };
    },
    append: async (args) => {
      calls.push(args);
      const same = { conversation, events: [] as BrandOnboardingEventV1[], sheet: { applied: [] as string[], skipped: [] as Array<{ key: string; reason: string }> } };
      if (args.idempotency_key && keys.has(args.idempotency_key)) return { ...same, replayed: true, form_already_sent: false };
      const inputs = args.events.map(brandOnboardingEventInputV1);
      if (inputs.some(input => input.kind === "form_sent" && events.some(event => event.kind === "form_sent" && event.payload.form_id === input.payload.form_id)))
        return { ...same, replayed: false, form_already_sent: true };
      if (args.idempotency_key) keys.add(args.idempotency_key);
      const written: BrandOnboardingEventV1[] = [];
      const write = (event: Omit<BrandOnboardingEventV1, "seq" | "created_at">) => { const kept = { ...event, seq: events.length + 1, created_at: at }; events.push(kept); written.push(kept); };
      for (const input of inputs) write(input);
      let outcome = same.sheet;
      if (args.sheet?.changes.length) {
        const result = applyBrandOnboardingSheetChangesV1(conversation.sheet, args.sheet.source, args.sheet.changes, events.length + 1);
        outcome = { applied: result.applied, skipped: result.skipped };
        write({ author: args.sheet.source === "person" ? "person" : "system", kind: "sheet", payload: { source: args.sheet.source, ...outcome } });
        conversation = { ...conversation, sheet: result.sheet };
      }
      conversation = { ...conversation, last_seq: events.length };
      return { conversation, events: written, replayed: false, form_already_sent: false, sheet: outcome };
    }
  };
  return { deps, events, calls, creations, creation, set: (change: Partial<BrandOnboardingConversationV1>) => { conversation = { ...conversation, ...change }; }, get conversation() { return conversation; } };
}
const refuses = (work: Promise<unknown>, code: string, status: number) => assert.rejects(work, (error: unknown) =>
  error instanceof OnboardingActionError && error.code === code && error.status === status, code);
const send = (store: ReturnType<typeof memory>, key: string, action: unknown) =>
  sendOnboardingPersonAction({ actor_user_id: actor, conversation_id: id, idempotency_key: key, action }, store.deps);

test("a value is kept on the sheet as its field takes it, and refused for what is wrong with it", () => {
  const value = (key: string, raw: unknown, kind = "brand_study") => onboardingSheetValue(onboardingField(key, kind)!, raw);
  // Texts are tidied; an empty one is "left empty", never an error.
  assert.deepEqual(value("name", "  Synthetic   Fryers "), { value: "Synthetic Fryers" });
  assert.deepEqual([value("name", "   "), value("name", null), value("name", undefined)], [{ value: null }, { value: null }, { value: null }]);
  assert.deepEqual([value("name", "x"), value("name", "x".repeat(161)), value("name", 7)], [{ issue: "too_short" }, { issue: "too_long" }, { issue: "invalid" }]);
  // A long text keeps its lines.
  assert.deepEqual(value("description", " line one\n\nline two "), { value: "line one\n\nline two" });
  // Lists: tidy, none empty, none twice whatever its capitals.
  assert.deepEqual(value("competitors", [" One ", "one", "", "Two  Three"]), { value: ["One", "Two Three"] });
  assert.deepEqual([value("competitors", []), value("competitors", ["x"]), value("competitors", "One"), value("competitors", [1])],
    [{ value: null }, { issue: "too_short" }, { issue: "invalid" }, { issue: "invalid" }]);
  assert.deepEqual(value("competitors", Array.from({ length: 101 }, (_, index) => `Rival ${index}`)), { issue: "too_many" });
  // Subindustries are one text for the brand: together they fit in its limit.
  assert.deepEqual(value("industry_sub", ["Pet Food", "Marketplace"]), { value: ["Pet Food", "Marketplace"] });
  assert.deepEqual(value("industry_sub", Array.from({ length: 60 }, (_, index) => `Subindustry ${index}`)), { issue: "too_long" });
  // Countries are codes the product knows.
  assert.deepEqual(value("countries", ["mx", "MX", " co "]), { value: ["MX", "CO"] });
  assert.deepEqual([value("countries", ["ZZ"]), value("countries", "MX"), value("countries", [])], [{ issue: "option_invalid" }, { issue: "invalid" }, { value: [] }]);
  assert.deepEqual([value("timezone", "America/Mexico_City"), value("timezone", "Mars/Olympus")], [{ value: "America/Mexico_City" }, { issue: "invalid" }]);
  assert.deepEqual([value("organization_id", "00000000-0000-4000-8000-0000000000AB"), value("organization_id", "nope")],
    [{ value: "00000000-0000-4000-8000-0000000000ab" }, { issue: "invalid" }]);
  assert.deepEqual([value("status", "paused"), value("status", "deleted"), value("mfp_opt_in", true), value("mfp_opt_in", "yes")],
    [{ value: "paused" }, { issue: "option_invalid" }, { value: true }, { issue: "invalid" }]);
  // A brief answer: free text, one option, or several.
  assert.deepEqual(value("brief.business_question", " Why do people stop buying? "), { value: "Why do people stop buying?" });
  assert.deepEqual([value("brief.period", "last_6_months"), value("brief.period", "forever")], [{ value: "last_6_months" }, { issue: "option_invalid" }]);
  assert.deepEqual([value("brief.study_formats", ["pdf", "pptx", "pdf"]), value("brief.study_formats", ["fax"]), value("brief.study_formats", [])],
    [{ value: ["pdf", "pptx"] }, { issue: "option_invalid" }, { value: null }]);
});

test("a set of values is taken whole or not at all, and only for fields that may be written", () => {
  assert.deepEqual(onboardingSheetChanges({ name: " Synthetic ", countries: ["mx"] }, { source: "person" }),
    { changes: [{ key: "name", value: "Synthetic" }, { key: "countries", value: ["MX"] }] });
  // One wrong value and nothing is kept; every problem is named.
  assert.deepEqual(onboardingSheetChanges({ name: "x", countries: ["ZZ"], display_name: "Fine" }, { source: "person" }),
    { issues: [{ key: "name", issue: "too_short" }, { key: "countries", issue: "option_invalid" }] });
  assert.deepEqual(onboardingSheetChanges({ preparation: {}, "<script>": "x" }, { source: "person" }),
    { issues: [{ key: "preparation", issue: "unknown_field" }, { key: "<script>", issue: "unknown_field" }] });
  // A form writes only the fields it asked for.
  assert.deepEqual(onboardingSheetChanges({ name: "Synthetic", description: "Not on this form" }, { source: "person", allowed: ["name", "countries"] }),
    { issues: [{ key: "description", issue: "unknown_field" }] });
  // A brief answer belongs to the conversation's kind of engagement, or to the kind the same request sets.
  assert.deepEqual(onboardingSheetChanges({ "brief.business_question": "Why?" }, { source: "person" }), { issues: [{ key: "brief.business_question", issue: "unknown_field" }] });
  assert.deepEqual(onboardingSheetChanges({ "brief.business_question": "Why?" }, { source: "person", engagementKind: "brand_study" }), { changes: [{ key: "brief.business_question", value: "Why?" }] });
  assert.deepEqual(onboardingSheetChanges({ "engagement.kind": "brand_study", "brief.business_question": "Why?" }, { source: "person" }),
    { changes: [{ key: "engagement.kind", value: "brand_study" }, { key: "brief.business_question", value: "Why?" }] });
  // What only a person fills is refused from any reading; a person fills it.
  for (const source of ["call", "research", "agent"] as const)
    assert.deepEqual(onboardingSheetChanges({ mfp_opt_in: true, name: "Synthetic" }, { source }), { issues: [{ key: "mfp_opt_in", issue: "person_only" }] });
  assert.deepEqual(onboardingSheetChanges({ "brief.limit_peaks": ["read_and_agreed"] }, { source: "agent", engagementKind: "political_study" }), { issues: [{ key: "brief.limit_peaks", issue: "person_only" }] });
  assert.deepEqual(onboardingSheetChanges({ mfp_opt_in: true }, { source: "person" }), { changes: [{ key: "mfp_opt_in", value: true }] });
  for (const body of [null, "name", ["name"], 7]) assert.deepEqual(onboardingSheetChanges(body, { source: "person" }), { issues: [{ key: "", issue: "invalid" }] });
});

test("the log folds into what a person sees: one step with its last state, one form sent, one attachment ready", () => {
  const event = (seq: number, author: BrandOnboardingEventV1["author"], kind: BrandOnboardingEventV1["kind"], payload: Record<string, unknown>): BrandOnboardingEventV1 =>
    ({ seq, author, kind, payload, created_at: `2026-12-12T12:00:${String(seq).padStart(2, "0")}.000Z` });
  const log = [
    event(1, "person", "attachment", { attachment_id: "a1", state: "uploading", file_name: "call.pdf", size_bytes: 2048 }),
    event(2, "system", "attachment", { attachment_id: "a1", state: "ready", transcript_id: "00000000-0000-4000-8000-0000000000e1" }),
    event(3, "agent", "step", { step_id: "s1", tool: "read_call", state: "started", estimated_micro_usd: 120_000 }),
    event(4, "agent", "step", { step_id: "s1", tool: "read_call", state: "progress", note: "text extracted" }),
    event(5, "agent", "step", { step_id: "s1", tool: "read_call", state: "completed", note: "quotes checked", cost_micro_usd: 98_000 }),
    event(6, "agent", "message", { text: "I read the call." }),
    event(7, "agent", "form", { form_id: "identity", fields: ["name", "countries"] }),
    event(8, "agent", "sheet", { source: "call", applied: ["name"], skipped: [] }),
    event(9, "person", "form_sent", { form_id: "identity" }),
    event(10, "person", "sheet", { source: "person", applied: ["name"], skipped: [] }),
    event(11, "agent", "sheet", { source: "research", applied: ["competitors"], skipped: [{ key: "name", reason: "person_value_kept" }, { key: "industry", reason: "unchanged" }] })
  ];
  const view = foldOnboardingEvents(emptyOnboardingView(), log);
  assert.deepEqual(view.items.map(item => [item.type, item.seq]), [["attachment", 1], ["step", 3], ["message", 6], ["form", 7]]);
  const [attachment, step, message, form] = view.items;
  assert.deepEqual(attachment, { type: "attachment", seq: 1, attachment_id: "a1", state: "ready", file_name: "call.pdf", size_bytes: 2048,
    transcript_id: "00000000-0000-4000-8000-0000000000e1", reason: null, at: "2026-12-12T12:00:01.000Z" });
  assert.deepEqual(step, { type: "step", seq: 3, step_id: "s1", tool: "read_call", state: "completed", notes: ["text extracted", "quotes checked"], run_id: null, started_at: "2026-12-12T12:00:03.000Z", updated_at: "2026-12-12T12:00:05.000Z", brand: null });
  // A step that created a brand names it, so the page can open it.
  const made = foldOnboardingEvents(emptyOnboardingView(), [event(1, "system", "step", { step_id: "create_brand", tool: "create_brand", state: "completed",
    brand: { brand_id: "00000000-0000-4000-8000-0000000000b1", slug: "synthetic-fryers", name: "Synthetic Fryers", extra: "dropped" } })]).items[0];
  assert.deepEqual(made?.type === "step" ? made.brand : null, { brand_id: "00000000-0000-4000-8000-0000000000b1", slug: "synthetic-fryers", name: "Synthetic Fryers" });
  assert.deepEqual(message, { type: "message", seq: 6, author: "agent", text: "I read the call.", at: "2026-12-12T12:00:06.000Z" });
  assert.deepEqual(form, { type: "form", seq: 7, form_id: "identity", fields: ["name", "countries"], state: "sent", sent_seq: 9, at: "2026-12-12T12:00:07.000Z" });
  assert.deepEqual(view.sheet_changes.at(-1), { seq: 11, source: "research", applied: ["competitors"], kept: ["name"] });
  assert.deepEqual([view.last_seq, pendingOnboardingForms(view)], [11, []]);

  // Read in two parts, or with a part read twice, the page shows the same thing.
  const inParts = foldOnboardingEvents(foldOnboardingEvents(foldOnboardingEvents(emptyOnboardingView(), log.slice(0, 4)), log.slice(2, 8)), log);
  assert.deepEqual(inParts, view);
  // An event of a kind this page does not know yet is skipped, and the rest is still drawn.
  const future = foldOnboardingEvents(view, [{ seq: 12, author: "agent", kind: "chart" as never, payload: {}, created_at: at }, event(13, "agent", "form", { form_id: "context", fields: ["description"] })]);
  assert.deepEqual([future.last_seq, pendingOnboardingForms(future).map(item => item.form_id)], [13, ["context"]]);
});

test("the script asks for one card at a time, in order", () => {
  // Its cards only name fields of the catalog, and between them they ask for everything of identity and of context.
  const known = new Set(ONBOARDING_BRAND_FIELDS.map(field => field.key));
  for (const form of ONBOARDING_SCRIPT_FORMS) for (const key of form.fields) assert.ok(known.has(key), `${form.form_id}: ${key}`);
  assert.deepEqual(ONBOARDING_SCRIPT_FORMS.flatMap(form => form.fields).sort(), ONBOARDING_BRAND_FIELDS.filter(field => field.step !== "sheet").map(field => field.key).sort());

  const open = { status: "open" as const };
  const asked = (form_id: string, state: "pending" | "sent") => ({ type: "form" as const, seq: 1, form_id, fields: [], state, sent_seq: state === "sent" ? 2 : null, at });
  const view = (...items: ReturnType<typeof asked>[]) => ({ ...emptyOnboardingView(), items });
  const first = onboardingScriptNext(open, view());
  assert.deepEqual(first.map(event => [event.author, event.kind, event.payload.form_id]), [["system", "form", "identity"]]);
  assert.deepEqual(brandOnboardingEventInputV1(first[0]), first[0], "what it asks for is an event the log takes");
  assert.deepEqual(onboardingScriptNext(open, view(asked("identity", "pending"))), [], "while a card waits, nothing else is asked");
  assert.deepEqual(onboardingScriptNext(open, view(asked("identity", "sent"))).map(event => event.payload.form_id), ["context"]);
  assert.deepEqual(onboardingScriptNext(open, view(asked("identity", "sent"), asked("context", "pending"))), []);
  assert.deepEqual(onboardingScriptNext(open, view(asked("identity", "sent"), asked("context", "sent"))), []);
  assert.deepEqual(onboardingScriptNext({ status: "discarded" }, view()), [], "a closed conversation is asked nothing");
  // The brand is created when the last of these cards is sent.
  assert.equal(ONBOARDING_SCRIPT_FORMS.at(-1)!.form_id, ONBOARDING_SCRIPT_CREATES_ON);
});

test("a person's action is kept, and the script answers in the same request", async () => {
  const store = memory();
  // Opening: the script asks for the first card, once.
  const opened = await runOnboardingScript({ actor_user_id: actor, conversation_id: id, idempotency_key: `open:${id}` }, store.deps);
  assert.deepEqual(opened!.events.map(event => [event.seq, event.author, event.kind, event.payload.form_id]), [[1, "system", "form", "identity"]]);
  assert.equal(await runOnboardingScript({ actor_user_id: actor, conversation_id: id, idempotency_key: "again" }, store.deps), null, "the card is already there");

  // A form is refused whole when a value is wrong, naming each problem; nothing is written.
  await assert.rejects(send(store, "request-0001", { type: "form", form_id: "identity", values: { name: "x", countries: ["ZZ"] } }), (error: unknown) =>
    error instanceof OnboardingActionError && error.code === "onboarding_values_invalid" && error.status === 422
    && JSON.stringify(error.issues) === JSON.stringify([{ key: "name", issue: "too_short" }, { key: "countries", issue: "option_invalid" }]));
  await refuses(send(store, "request-0002", { type: "form", form_id: "identity", values: { description: "not asked by this card" } }), "onboarding_values_invalid", 422);
  await refuses(send(store, "request-0003", { type: "form", form_id: "nope", values: {} }), "onboarding_form_not_found", 404);
  assert.equal(store.events.length, 1);

  // Sent: the form, the person's values on the sheet, and the script asks for the next card. No brand yet.
  const sent = await send(store, "request-0004", { type: "form", form_id: "identity", values: { name: " Synthetic Fryers ", countries: ["mx"], industry: "" } });
  assert.deepEqual(sent.events.map(event => [event.seq, event.author, event.kind, event.payload.form_id ?? null]),
    [[2, "person", "form_sent", "identity"], [3, "person", "sheet", null], [4, "system", "form", "context"]]);
  assert.deepEqual([store.creations.length, store.conversation.brand_id], [0, null]);
  assert.deepEqual(sent.events[0]!.payload, { form_id: "identity", fields: ["name", "countries", "industry"] });
  assert.deepEqual([sent.conversation.sheet.name, sent.conversation.sheet.industry?.value], [{ value: "Synthetic Fryers", source: "person", seq: 3 }, null]);
  assert.deepEqual([sent.replayed, sent.form_already_sent], [false, false]);
  // The person's events never carry another author, whatever the body says.
  assert.ok(store.calls.every(call => call.events.every(event => (event as { author: string }).author !== "agent")));

  // The same form from another tab writes nothing and says so.
  const secondTab = await send(store, "request-0005", { type: "form", form_id: "identity", values: { name: "From the other tab" } });
  assert.deepEqual([secondTab.form_already_sent, secondTab.events, store.conversation.sheet.name!.value, store.events.length], [true, [], "Synthetic Fryers", 4]);

  // The same request again writes nothing.
  const retry = await send(store, "request-0006", { type: "sheet", values: { display_name: "Fryers" } });
  assert.deepEqual(retry.events.map(event => event.kind), ["sheet"]);
  const again = await send(store, "request-0006", { type: "sheet", values: { display_name: "Fryers" } });
  assert.deepEqual([again.replayed, again.events, store.events.length], [true, [], 5]);

  // A correction on the sheet takes any field of the catalog, and only those.
  await refuses(send(store, "request-0007", { type: "sheet", values: { nope: "x" } }), "onboarding_values_invalid", 422);
  await refuses(send(store, "request-0008", { type: "sheet", values: {} }), "onboarding_values_invalid", 422);
  // A message is the person's words.
  const said = await send(store, "request-0009", { type: "message", text: "  Add a competitor later  " });
  assert.deepEqual(said.events.map(event => [event.author, event.kind, event.payload.text]), [["person", "message", "Add a competitor later"]]);
  for (const action of [{ type: "message", text: " " }, { type: "message", text: "x".repeat(4_001) }, { type: "step" }, { type: "agent_message", text: "hi" }, null, "form"])
    await assert.rejects(send(store, "request-0010", action), (error: unknown) => error instanceof OnboardingActionError && error.status === 422);

  // The last card before the brand. If the brand cannot be created, nothing is kept and the card stays open.
  const before = store.events.length;
  store.creation.refuse = new OnboardingActionError("brand_duplicate_brand", 409);
  await refuses(send(store, "request-0011", { type: "form", form_id: "context", values: { competitors: ["One", "Two"] } }), "brand_duplicate_brand", 409);
  assert.deepEqual([store.events.length, store.conversation.brand_id, store.conversation.sheet.competitors], [before, null, undefined]);
  // It is created from the sheet as this card leaves it: what was there, and what the card brings.
  store.creation.refuse = null;
  const created = await send(store, "request-0012", { type: "form", form_id: "context", values: { competitors: ["One", "Two"], description: "Air fryers for small kitchens" } });
  const filled = store.creations.at(-1)!.sheet;
  assert.deepEqual([filled.name!.value, filled.display_name!.value, filled.competitors!.value, filled.description!.value], ["Synthetic Fryers", "Fryers", ["One", "Two"], "Air fryers for small kitchens"]);
  assert.deepEqual(created.events.map(event => [event.author, event.kind]), [["person", "form_sent"], ["system", "step"], ["person", "sheet"]]);
  assert.deepEqual(created.events[1]!.payload, { step_id: "create_brand", tool: "create_brand", state: "completed", brand: { brand_id: brandId, slug: "synthetic-fryers", name: "Synthetic Fryers" } });
  assert.deepEqual([created.conversation.brand_id, store.creations.length], [brandId, 2]);
  // With its brand, a later card or correction creates nothing again.
  await send(store, "request-0013", { type: "sheet", values: { industry: "Appliances" } });
  assert.equal(store.creations.length, 2);

  // A closed conversation takes nothing.
  store.set({ status: "completed" });
  await refuses(send(store, "request-0014", { type: "message", text: "late" }), "onboarding_closed", 409);
});

test("a long conversation is read whole, page by page", async () => {
  const store = memory({}, 2);
  for (let index = 0; index < 5; index += 1)
    await store.deps.append({ actor_user_id: actor, conversation_id: id, events: [{ author: "person", kind: "message", payload: { text: `message ${index}` } }] });
  const whole = await readWholeOnboardingConversation({ actor_user_id: actor, conversation_id: id }, store.deps);
  assert.deepEqual([whole.view.items.length, whole.view.last_seq, whole.conversation.last_seq], [5, 5, 5]);
});

test("the brand of a conversation is asked of the service that creates every brand, as the form asks it", () => {
  const sheet = applyBrandOnboardingSheetChangesV1({}, "person", [
    { key: "name", value: "Synthetic Fryers" }, { key: "organization_name", value: "Synthetic Org" }, { key: "countries", value: ["MX", "CO"] },
    { key: "industry_sub", value: ["Pet Food", "Marketplace"] }, { key: "timezone", value: "America/Mexico_City" }, { key: "competitors", value: ["One"] },
    { key: "description", value: null }, { key: "mfp_opt_in", value: false }], 1).sheet;
  const request = onboardingBrandCreationRequest(id, sheet);
  assert.deepEqual(request, { name: "Synthetic Fryers", display_name: "Synthetic Fryers", organization_name: "Synthetic Org", slug: "synthetic-fryers", countries: ["MX", "CO"],
    industry: undefined, industry_sub: "Pet Food, Marketplace", timezone: "America/Mexico_City", description: undefined, brand_seed_handles: [], competitors: ["One"],
    knowledge_notes: undefined, status: "active", preparation: { idempotency_key: id }, onboarding_conversation_id: id });
  // The creation's own schema takes it; the two keys it adds travel beside the schema's fields.
  const { onboarding_conversation_id: conversation, ...brand } = JSON.parse(JSON.stringify(request)) as Record<string, unknown>;
  assert.equal(conversation, id);
  assert.equal(createBrandSchema.safeParse(brand).success, true);
  // An organization that exists is named by its id and not by a name; a slug a person wrote is kept; MFP only when chosen.
  const chosen = onboardingBrandCreationRequest(id, applyBrandOnboardingSheetChangesV1(sheet, "person", [
    { key: "organization_id", value: "00000000-0000-4000-8000-0000000000ab" }, { key: "slug", value: "fryers-mx" }, { key: "mfp_opt_in", value: true }], 2).sheet);
  assert.deepEqual([chosen.organization_id, "organization_name" in chosen, chosen.slug, chosen.mfp_opt_in], ["00000000-0000-4000-8000-0000000000ab", false, "fryers-mx", true]);
  // A sheet without what a brand needs gives a request the creation refuses, naming the fields.
  assert.equal(createBrandSchema.safeParse(JSON.parse(JSON.stringify(onboardingBrandCreationRequest(id, {})))).success, false);

  // What the creation answers: the brand, or its refusal with the fields it is about.
  assert.deepEqual(onboardingBrandCreationOutcome(201, { data: { id: brandId, slug: "synthetic-fryers", name: "Synthetic Fryers", status: "active" } }),
    { brand_id: brandId, slug: "synthetic-fryers", name: "Synthetic Fryers" });
  const refused = (status: number, body: unknown, code: string, answered: number, issues?: unknown) => assert.throws(() => onboardingBrandCreationOutcome(status, body), (error: unknown) =>
    error instanceof OnboardingActionError && error.code === code && error.status === answered && JSON.stringify(error.issues) === JSON.stringify(issues));
  refused(422, { error: "validation_error", details: { fields: [{ path: "name", message: "x" }, { path: "countries", message: "y" }] } }, "brand_validation_error", 422,
    [{ key: "name", issue: "invalid" }, { key: "countries", issue: "invalid" }]);
  refused(409, { error: "duplicate_brand" }, "brand_duplicate_brand", 409);
  refused(404, { error: "onboarding_not_found" }, "brand_onboarding_not_found", 404);
  refused(500, null, "brand_creation_failed", 502);
  refused(201, { data: {} }, "brand_creation_failed", 502);
});

const ROUTES = path.resolve(import.meta.dirname, "../../app/api/onboarding");
function routeFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(directory, entry.name);
    return entry.isDirectory() ? routeFiles(file) : entry.name === "route.ts" ? [file] : [];
  });
}

test("every route of the conversation is behind its switch and identifies a team member before it touches the database", () => {
  const files = routeFiles(ROUTES);
  assert.equal(files.length, 5);
  for (const file of files) {
    const source = readFileSync(file, "utf8");
    assert.match(source, /export const dynamic = "force-dynamic";/u, file);
    // A route writes no SQL: it calls the functions that authorize and write.
    assert.doesNotMatch(source, /pool\.query|\.connect\(|SELECT |INSERT |UPDATE /u, file);
    const handlers = source.split(/export async function (?:GET|POST|PUT|PATCH|DELETE)\b/u).slice(1);
    assert.ok(handlers.length > 0, file);
    for (const handler of handlers) {
      const guard = handler.search(/await onboardingActor\((?:context\.params)?\)/u);
      const refusal = handler.indexOf('if ("response" in access) return access.response;');
      const reach = [handler.indexOf("database: pool"), handler.indexOf("onboardingDeps(access.appUser"), handler.indexOf("await agentEnabled(")].filter(index => index >= 0);
      assert.ok(guard >= 0 && refusal > guard, `${file}: no guard`);
      assert.ok(reach.length > 0 && Math.min(...reach) > refusal, `${file}: the database is reached before the guard`);
      // Who acts comes from the session, never from the body; and no route lets the body name an author.
      assert.ok(handler.includes("...access.actor"), file);
      assert.equal(/body\.(actor_user_id|author|opened_by_user_id)/u.test(handler), false, file);
    }
  }
  const api = readFileSync(path.resolve(import.meta.dirname, "onboarding-api.ts"), "utf8");
  const guard = api.slice(api.indexOf("export async function onboardingActor"));
  // The switch comes first: off, the routes answer as if they were not there, to anyone.
  assert.ok(guard.indexOf("if (!isConversationalOnboardingEnabled()) return { response: notFound() }") < guard.indexOf("getAuthenticatedAppUser()"));
  assert.match(guard, /if \(!session\) return \{ response: unauthorized\(/u);
  assert.match(guard, /if \(appSessionAudience\(session\.appUser\) !== "team"\) return \{ response: forbidden\(\) \}/u);
  assert.match(api, /return env\.NOISIA_CONVERSATIONAL_ONBOARDING === "true";/u);
});

test("nobody is asked for a slug: the name's is tried, and the next one when another brand has it", async () => {
  const sheet = applyBrandOnboardingSheetChangesV1({}, "person", [{ key: "name", value: "Synthetic Fryers" }, { key: "organization_name", value: "Synthetic Org" },
    { key: "countries", value: ["MX"] }, { key: "timezone", value: "America/Mexico_City" }], 1).sheet;
  const asked: Array<Record<string, unknown>> = [];
  const answering = (answer: (slug: string, body: Record<string, unknown>) => { status: number; body: unknown }) => async (body: Record<string, unknown>) => { asked.push(body); return answer(String(body.slug), body); };
  const made = (slug: string, body: Record<string, unknown>) => ({ status: 201, body: { data: { id: brandId, slug, name: body.name } } });
  const refusal = (code: string, status = 409) => ({ status, body: { error: code } });
  const slugs = () => asked.map(body => body.slug);
  const refused = (work: () => Promise<unknown>, code: string) => assert.rejects(work, (error: unknown) => error instanceof OnboardingActionError && error.code === code);

  // Two brands already have the name's slug and the next one: the third is this brand's.
  const taken = new Set(["synthetic-fryers", "synthetic-fryers-2"]);
  assert.deepEqual(await createOnboardingBrand(id, sheet, answering((slug, body) => taken.has(slug) ? refusal("duplicate_brand") : made(slug, body))),
    { brand_id: brandId, slug: "synthetic-fryers-3", name: "Synthetic Fryers" });
  assert.deepEqual(slugs(), ["synthetic-fryers", "synthetic-fryers-2", "synthetic-fryers-3"]);
  // Every attempt is the same request under another slug, and the creation's own schema takes it.
  for (const body of asked) {
    const { onboarding_conversation_id: conversation, slug, ...rest } = body;
    const { onboarding_conversation_id: first, slug: firstSlug, ...firstRest } = asked[0]!;
    assert.deepEqual([conversation, rest], [first, firstRest]);
    assert.equal(createBrandSchema.safeParse(JSON.parse(JSON.stringify({ ...rest, slug }))).success, true, String(slug) + " / " + String(firstSlug));
  }

  // Asked again, the brand this conversation made under a later slug is found: the first slug is now another creation's.
  asked.length = 0;
  assert.equal((await createOnboardingBrand(id, sheet, answering((slug, body) => slug === "synthetic-fryers-2" ? made(slug, body) : refusal("idempotency_conflict")))).slug, "synthetic-fryers-2");
  assert.deepEqual(slugs(), ["synthetic-fryers", "synthetic-fryers-2"]);

  // A slug a person wrote is theirs: it is asked for once, and the clash is told.
  asked.length = 0;
  const own = applyBrandOnboardingSheetChangesV1(sheet, "person", [{ key: "slug", value: "synthetic-fryers" }], 2).sheet;
  await refused(() => createOnboardingBrand(id, own, answering(() => refusal("duplicate_brand"))), "brand_duplicate_brand");
  assert.deepEqual(slugs(), ["synthetic-fryers"]);

  // It does not try forever, and it tries again for nothing but a slug that is taken.
  asked.length = 0;
  await refused(() => createOnboardingBrand(id, sheet, answering(() => refusal("duplicate_brand"))), "brand_duplicate_brand");
  assert.equal(asked.length, ONBOARDING_SLUG_ATTEMPTS);
  asked.length = 0;
  await refused(() => createOnboardingBrand(id, sheet, answering(() => refusal("validation_error", 422))), "brand_validation_error");
  assert.equal(asked.length, 1);

  // A long name's slug keeps its limit with the number at its end.
  asked.length = 0;
  const long = applyBrandOnboardingSheetChangesV1(sheet, "person", [{ key: "name", value: "Synthetic " + "fryers ".repeat(20) }], 3).sheet;
  const second = await createOnboardingBrand(id, long, answering((slug, body) => asked.length === 1 ? refusal("duplicate_brand") : made(slug, body)));
  assert.ok(second.slug.length <= 80 && /[a-z0-9]-2$/u.test(second.slug) && !second.slug.includes("--"), second.slug);
});

test("a collision in the requested organization stops the real creation service and returns only a local link target", async t => {
  process.env.DATABASE_URL ??= "postgresql://localhost/unused";
  const { db, pool } = await import("../db");
  const { onboardingDeps, onboardingResponse } = await import("./onboarding-api");
  const person = { id: actor, userType: "noisia_internal", primaryRole: "noisia_admin", status: "active" } as Parameters<typeof onboardingDeps>[0];
  const sheet = applyBrandOnboardingSheetChangesV1({}, "person", [
    { key: "name", value: "Taller Nube" }, { key: "organization_name", value: "Grupo Ficticio" }
  ], 1).sheet;
  let attempts = 0, reads = 0, expectedOrganization = "grupo-ficticio";
  const duplicate = Object.assign(new Error("synthetic conflict"), { code: "23505", constraint: "brands_slug_unique" });
  // Avoid expanding the entire Drizzle schema when inferring the mockable keys.
  t.mock.method(db as Pick<typeof db, "transaction">, "transaction", async () => { attempts++; throw new Error("wrapped", { cause: duplicate }); });
  t.mock.method(pool, "query", async (_text: string, values: unknown[]) => {
    reads++;
    assert.deepEqual(values, [actor, id, null, expectedOrganization, "taller-nube"]);
    return { rows: [{ slug: "taller-nube" }] };
  });
  const response = await onboardingResponse(() => onboardingDeps(person).createBrand({ actor_user_id: actor, conversation_id: id, sheet }));
  assert.equal(response.status, 409);
  assert.deepEqual(await response.json(), { error: "brand_already_exists", existing_slug: "taller-nube" });
  assert.deepEqual([attempts, reads], [1, 1]);
  duplicate.constraint = "other_unique_constraint";
  const unrelated = await onboardingResponse(() => onboardingDeps(person).createBrand({ actor_user_id: actor, conversation_id: id, sheet }));
  assert.equal(unrelated.status, 409);
  assert.deepEqual(await unrelated.json(), { error: "brand_creation_conflict" });
  assert.deepEqual([attempts, reads], [2, 1]);
  duplicate.constraint = "brands_slug_unique";
  for (const [name, slug] of [["a".repeat(79) + " b", "a".repeat(79) + "-"], ["青空", "organizacion"]] as const) {
    expectedOrganization = slug;
    const updated = applyBrandOnboardingSheetChangesV1(sheet, "person", [{ key: "organization_name", value: name }], 2).sheet;
    const hit = await onboardingResponse(() => onboardingDeps(person).createBrand({ actor_user_id: actor, conversation_id: id, sheet: updated }));
    assert.deepEqual(await hit.json(), { error: "brand_already_exists", existing_slug: "taller-nube" });
  }
  assert.deepEqual([attempts, reads], [4, 3]);
});

test("managed onboarding asks one clue, never bills a replay, and falls back on outage", async () => {
  const { deps } = memory();
  let turns = 0;
  deps.respond = async (args, api) => {
    if (++turns > 1) throw Error("offline");
    await api.append({ ...args, idempotency_key: "agent-answer", events: [
      { kind: "message", author: "agent", payload: { text: "¿En qué país?" } }
    ] });
    return true;
  };
  const action = { actor_user_id: actor, conversation_id: id, idempotency_key: "send-first", action: { type: "message", text: "Ejemplo" } };
  for (let i = 0; i < 2; i++) {
    const answer = await sendOnboardingPersonAction(action, deps);
    assert.deepEqual(answer.events.map(e => e.kind), ["message", "message"]);
  }
  assert.equal(turns, 1);
  const fallback = await sendOnboardingPersonAction({ ...action, idempotency_key: "send-next" }, deps);
  assert.equal(fallback.events.at(-1)?.payload.form_id, "identity");
});

test("a continuation binds the server pause to one action and never accepts an amount",async()=>{
  const {deps}=memory(), step_id="step-"+"a".repeat(64);
  const actorScope={actor_user_id:actor,conversation_id:id};
  const request={...actorScope,idempotency_key:"one-click",action:{type:"continue_budget",step_id}};
  deps.continueBudget=async(args,api,step)=>{
    assert.equal(step,step_id);
    assert.equal(args.idempotency_key,"continue:"+step_id);
    await api.append({...actorScope,idempotency_key:"done-pause",events:[
      {author:"agent",kind:"step",payload:{step_id,tool:"prepare",state:"completed"}}
    ]});
    return true;
  };
  await assert.rejects(sendOnboardingPersonAction(request,deps));
  await deps.append({...actorScope,idempotency_key:"new-pause",events:[
    {author:"agent",kind:"step",payload:{step_id,tool:"prepare",state:"paused"}}
  ]});
  const result=await sendOnboardingPersonAction(request,deps);
  assert.equal(result.events.at(-1)?.payload.state,"completed");
  await assert.rejects(sendOnboardingPersonAction(request,deps));
});

test("the first brief of a brand starts from what the agent drafted on the conversation's sheet, as its proposals", async () => {
  const { briefDraftFromOnboardingSheet } = await import("../engagements/onboarding-draft");
  const { currentBriefTemplate } = await import("../engagements/brief");
  const { normalizeBrandBriefContentV1 } = await import("@noisia/db");
  const template = currentBriefTemplate("brand_study")!;
  const entry = (value: unknown, source: string, quote?: string) => ({ value, source, seq: 3, ...(quote ? { evidence: { quote } } : {}) });
  const sheet = {
    name: entry("Synthetic Fryers", "person"),
    "brief.decision": entry("Decide whether to open in a second city.", "agent", "open in a second city"),
    "brief.period": entry("last_12_months", "agent"),
    "brief.conversation_places": entry(["social", "reviews"], "agent"),
    "brief.business_question": entry("What holds people back?", "person"),
    // Not an option of its question, not a question of this template, Noisia's own section, and an empty answer: none is taken.
    "brief.study_subject": entry("everything", "agent"),
    "brief.not_a_question": entry("x", "agent"),
    "brief.methodology": entry("Triggers and barriers", "agent"),
    "brief.hypotheses": entry("  ", "agent")
  } as never;
  const drafted = briefDraftFromOnboardingSheet(template, sheet);
  assert.deepEqual(drafted, {
    answers: { decision: "Decide whether to open in a second city.", business_question: "What holds people back?", period: ["last_12_months"], conversation_places: ["social", "reviews"] },
    field_sources: { decision: { by: "agent", quote: "open in a second city" }, business_question: { by: "human" }, period: { by: "agent" }, conversation_places: { by: "agent" } }
  });
  // It is content the brief's own rules take as a first revision.
  const stored = normalizeBrandBriefContentV1(drafted!);
  assert.deepEqual(Object.keys(stored.answers).sort(), ["business_question", "conversation_places", "decision", "period"]);
  assert.deepEqual(stored.field_sources.decision, { by: "agent", quote: "open in a second city" });
  // A draft made for another kind of brief is not poured into this one, and a sheet with no brief answers gives nothing.
  assert.equal(briefDraftFromOnboardingSheet(template, { ...(sheet as object), "engagement.kind": entry("brand_report", "person") } as never), null);
  assert.equal(briefDraftFromOnboardingSheet(template, { name: entry("Synthetic Fryers", "person") } as never), null);
});

test("a turn that ends without words still tells the person what it kept", async () => {
  const { closingWithoutWords } = await import("./closing");
  const { teamProse } = await import("../agent-tools/conversation-prose");
  const person = { value: "Synthetic", source: "person", seq: 2 };
  const before = { name: person, "brief.company": { value: "Old", source: "agent", seq: 3 } };
  const agent = (seq: number) => ({ value: "x", source: "agent", seq });
  const both = { ...before, countries: agent(5), industry: agent(5), "brief.decision": agent(6), "brief.period": agent(6), "brief.markets": agent(6) };
  // Counts only what changed in the turn and is not the person's: three brief answers and two sheet values.
  assert.equal(closingWithoutWords("en-US", before, both),
    "I saved 3 answers for the brief from your message. They will appear as my proposals in the first brief you open for this brand. "
    + "I proposed 2 values for the brand sheet. Check them beside this chat.");
  assert.match(closingWithoutWords("es-MX", before, both), /^Guardé 3 respuestas del brief .* Propuse 2 datos para la ficha de la marca\./u);
  // Only the brief: it says the sheet was not proposed and how to get it. One answer is singular.
  const onlyBrief = closingWithoutWords("en-US", before, { ...before, "brief.decision": agent(6) });
  assert.match(onlyBrief, /^I saved 1 answer for the brief/u);
  assert.match(onlyBrief, /I did not propose values for the brand sheet/u);
  assert.match(closingWithoutWords("es-MX", before, { ...before, countries: agent(5) }), /^Propuse 1 dato para la ficha de la marca\./u);
  // Nothing kept is said as such, in both languages.
  assert.match(closingWithoutWords("en-US", before, before), /could not save anything/u);
  assert.match(closingWithoutWords("es-MX", before, before), /no pude guardar nada/u);
  // Every text it can produce passes the guard that dropped the agent's own closing.
  for (const locale of ["en-US", "es-MX"]) for (const after of [before, both, { ...before, "brief.decision": agent(6) }, { ...before, countries: agent(5) }]) {
    const text = closingWithoutWords(locale, before, after);
    assert.equal(teamProse(text), text);
  }
});

test("what the brief already says goes to the empty fields of the brand card, as a proposal from the person's notes", async () => {
  const { brandSheetFromBrief, countriesNamedIn } = await import("./sheet-from-brief");
  const { closingWithoutWords, copiedToSheet } = await import("./closing");
  const { applyBrandOnboardingSheetChangesV1 } = await import("@noisia/db");
  const agent = (value: string | string[], seq = 5) => ({ value, source: "agent" as const, seq });
  const brief = { name: { value: "Synthetic dairy", source: "person" as const, seq: 2 },
    "brief.markets": agent("México, con una planta en Tulancingo y tiendas en Pachuca; también Guatemala"),
    "brief.industry": agent("Alimentos y bebidas, lácteos y quesos"), "brief.competitors": agent("Lácteos El Mirador; Quesos Sierra Alta") };
  const changes = brandSheetFromBrief(brief);
  assert.deepEqual(changes.map(change => change.key), ["countries", "industry", "competitors"]);
  assert.deepEqual(changes[0]!.value, ["MX", "GT"]);
  assert.deepEqual(changes[2]!.value, ["Lácteos El Mirador", "Quesos Sierra Alta"]);
  // Each carries the person's own words as its evidence.
  assert.equal(changes[2]!.evidence?.quote, "Lácteos El Mirador; Quesos Sierra Alta");
  // Applied as a proposal from the call, it is what the fallback closing counts for the sheet.
  const applied = applyBrandOnboardingSheetChangesV1(brief, "call", changes, 9);
  assert.deepEqual(applied.applied, ["countries", "industry", "competitors"]);
  assert.match(closingWithoutWords("en-US", { name: brief.name }, applied.sheet), /I saved 3 answers for the brief .* I proposed 3 values for the brand sheet\./u);
  // The note names what it passed, so it stands beside an agent's closing that says it proposed none of them.
  assert.equal(copiedToSheet("es-MX", applied.applied), "También pasé de tus notas a la ficha de la marca: países, industria y competidores. Confirma o cambia en la tarjeta lo que haga falta.");
  assert.equal(copiedToSheet("en-US", ["competitors"]), "I also passed from your notes to the brand sheet: competitors. Confirm or change anything on the card.");
  assert.match(copiedToSheet("es-MX", ["countries", "industry"]), /: países e industria\./u);
  // A field with no name here is still counted, and one value is spoken of as one, as in the fallback closing.
  assert.equal(copiedToSheet("es-MX", ["description"]), "También pasé a la ficha de la marca 1 dato que ya venía en tus notas. Confírmalo o cámbialo en la tarjeta.");
  assert.equal(copiedToSheet("en-US", ["description"]), "I also passed 1 value from your notes to the brand sheet. Confirm or change it on the card.");
  assert.match(copiedToSheet("en-US", ["countries", "description"]), /passed 2 values from your notes to the brand sheet\. Confirm or change them/u);
  const one = { name: brief.name, "brief.markets": agent("México"), industry: agent("Lácteos") };
  assert.match(closingWithoutWords("es-MX", { name: brief.name }, one), /Guardé 1 respuesta del brief .* Aparecerá como propuesta mía .* Propuse 1 dato para la ficha de la marca\. Revísalo junto/u);
  assert.match(closingWithoutWords("en-US", { name: brief.name }, one), /I saved 1 answer for the brief .* It will appear as my proposal .* I proposed 1 value for the brand sheet\. Check it beside/u);
  // A field that already has a value is left alone, whoever put it there, and so is one a person emptied on purpose.
  assert.deepEqual(brandSheetFromBrief({ ...brief, countries: agent(["US"]), competitors: { value: [], source: "person", seq: 7 } }).map(change => change.key), ["industry"]);
  assert.deepEqual(brandSheetFromBrief({ ...brief, countries: { value: ["US"], source: "person", seq: 7 }, industry: agent("Retail"), competitors: agent(["A"]) }), []);
  // Nothing in the brief, nothing proposed; a market with no country in it proposes no country.
  assert.deepEqual(brandSheetFromBrief({ name: brief.name }), []);
  assert.deepEqual(brandSheetFromBrief({ "brief.markets": agent("Todo el norte y el Bajío") }), []);
  // Countries by name in either language, in the order named; a town that shares a country's name is not a country.
  assert.deepEqual(countriesNamedIn("United States, Reino Unido y Guinea Ecuatorial"), ["US", "GB", "GQ"]);
  assert.deepEqual(countriesNamedIn("Tiendas en Guadalupe y Granada, Nuevo León"), []);
  assert.deepEqual(countriesNamedIn("EE. UU. y Canadá"), ["US", "CA"]);
});

test("the brand's country is read from the person's notes when the brief leaves its markets open", async () => {
  const { brandSheetFromBrief } = await import("./sheet-from-brief");
  const { messageLanguage } = await import("./closing");
  const name = { value: "Synthetic honey", source: "person" as const, seq: 2 };
  const notes = "Notas de la llamada: producen y venden miel en México y Estados Unidos, con apiarios en Guanajuato y una tienda en León.";
  // No markets in the brief: the notes say where the brand is.
  const fromNotes = brandSheetFromBrief({ name }, "brand_study", ["Synthetic honey of Canada", notes]);
  assert.deepEqual(fromNotes.map(change => [change.key, change.value]), [["countries", ["MX", "US"]]]);
  assert.equal(fromNotes[0]!.evidence?.quote, notes);
  // The brief's own markets come first; a short message, like the brand's name, is never read for a country.
  const markets = { value: "Guatemala", source: "agent" as const, seq: 5 };
  assert.deepEqual(brandSheetFromBrief({ name, "brief.markets": markets }, "brand_study", [notes])[0]!.value, ["GT"]);
  assert.deepEqual(brandSheetFromBrief({ name }, "brand_study", ["Synthetic honey of Canada"]), []);
  // Markets that name no country fall back to the notes; a country the person already set stays.
  assert.deepEqual(brandSheetFromBrief({ name, "brief.markets": { ...markets, value: "Todo el Bajío" } }, "brand_study", [notes])[0]!.value, ["MX", "US"]);
  assert.deepEqual(brandSheetFromBrief({ name, countries: { value: ["CA"], source: "person", seq: 3 } }, "brand_study", [notes]), []);
  // The conversation's own notes follow the language the person writes in; without a signal, the screen's.
  assert.equal(messageLanguage(notes, "en-US"), "es-MX");
  assert.equal(messageLanguage("Call notes: they make and sell honey in Mexico and the United States, with a shop in the city.", "es-MX"), "en-US");
  assert.equal(messageLanguage("KFC", "es-MX"), "es-MX");
  assert.equal(messageLanguage(undefined, "en-US"), "en-US");
});
