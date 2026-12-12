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
import { ONBOARDING_SCRIPT_FORMS, onboardingScriptNext } from "./script";
import { onboardingSheetChanges, onboardingSheetValue } from "./sheet-values";

const actor = "00000000-0000-4000-8000-0000000000a1", id = "00000000-0000-4000-8000-0000000000c1";
const at = "2026-12-12T12:00:00.000Z";

/**
 * A conversation kept in memory with the rules of the real one that matter here: events in order, a request written
 * once, a form sent once, and the sheet changed only through the function that keeps what a person wrote.
 */
function memory(start: Partial<BrandOnboardingConversationV1> = {}, pageSize = 500) {
  let conversation: BrandOnboardingConversationV1 = { id, opened_by_user_id: actor, brand_id: null, engagement_id: null, locale: "es-MX", status: "open", sheet: {},
    form_drafts: {}, last_seq: 0, created_at: at, updated_at: at, closed_at: null, ...start };
  const events: BrandOnboardingEventV1[] = [], keys = new Set<string>(), calls: Array<Parameters<OnboardingDeps["append"]>[0]> = [];
  const deps: OnboardingDeps = {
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
  return { deps, events, calls, set: (change: Partial<BrandOnboardingConversationV1>) => { conversation = { ...conversation, ...change }; }, get conversation() { return conversation; } };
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
  assert.deepEqual([value("countries", ["ZZ"]), value("countries", "MX"), value("countries", [])], [{ issue: "option_invalid" }, { issue: "invalid" }, { value: null }]);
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
  assert.deepEqual(step, { type: "step", seq: 3, step_id: "s1", tool: "read_call", state: "completed", notes: ["text extracted", "quotes checked"], estimated_micro_usd: 120_000,
    cost_micro_usd: 98_000, run_id: null, started_at: "2026-12-12T12:00:03.000Z", updated_at: "2026-12-12T12:00:05.000Z" });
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

test("the script asks for one card at a time, in order, and for what needs the brand only once it exists", () => {
  // Its cards only name fields of the catalog, and between them they ask for everything of identity and of context.
  const known = new Set(ONBOARDING_BRAND_FIELDS.map(field => field.key));
  for (const form of ONBOARDING_SCRIPT_FORMS) for (const key of form.fields) assert.ok(known.has(key), `${form.form_id}: ${key}`);
  assert.deepEqual(ONBOARDING_SCRIPT_FORMS.flatMap(form => form.fields).sort(), ONBOARDING_BRAND_FIELDS.filter(field => field.step !== "sheet").map(field => field.key).sort());

  const open = { brand_id: null, status: "open" as const };
  const asked = (form_id: string, state: "pending" | "sent") => ({ type: "form" as const, seq: 1, form_id, fields: [], state, sent_seq: state === "sent" ? 2 : null, at });
  const view = (...items: ReturnType<typeof asked>[]) => ({ ...emptyOnboardingView(), items });
  const first = onboardingScriptNext(open, view());
  assert.deepEqual(first.map(event => [event.author, event.kind, event.payload.form_id]), [["system", "form", "identity"]]);
  assert.deepEqual(brandOnboardingEventInputV1(first[0]), first[0], "what it asks for is an event the log takes");
  assert.deepEqual(onboardingScriptNext(open, view(asked("identity", "pending"))), [], "while a card waits, nothing else is asked");
  assert.deepEqual(onboardingScriptNext(open, view(asked("identity", "sent"))), [], "the context is asked once the brand exists");
  assert.deepEqual(onboardingScriptNext({ brand_id: "b", status: "open" }, view(asked("identity", "sent"))).map(event => event.payload.form_id), ["context"]);
  assert.deepEqual(onboardingScriptNext({ brand_id: "b", status: "open" }, view(asked("identity", "sent"), asked("context", "sent"))), []);
  assert.deepEqual(onboardingScriptNext({ brand_id: null, status: "discarded" }, view()), [], "a closed conversation is asked nothing");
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

  // Sent: the form, the person's values on the sheet, and nothing more until the brand exists.
  const sent = await send(store, "request-0004", { type: "form", form_id: "identity", values: { name: " Synthetic Fryers ", countries: ["mx"], industry: "" } });
  assert.deepEqual(sent.events.map(event => [event.seq, event.author, event.kind]), [[2, "person", "form_sent"], [3, "person", "sheet"]]);
  assert.deepEqual(sent.events[0]!.payload, { form_id: "identity", fields: ["name", "countries", "industry"] });
  assert.deepEqual([sent.conversation.sheet.name, sent.conversation.sheet.industry?.value], [{ value: "Synthetic Fryers", source: "person", seq: 3 }, null]);
  assert.deepEqual([sent.replayed, sent.form_already_sent], [false, false]);
  // The person's events never carry another author, whatever the body says.
  assert.ok(store.calls.every(call => call.events.every(event => (event as { author: string }).author !== "agent")));

  // The same form from another tab writes nothing and says so.
  const secondTab = await send(store, "request-0005", { type: "form", form_id: "identity", values: { name: "From the other tab" } });
  assert.deepEqual([secondTab.form_already_sent, secondTab.events, store.conversation.sheet.name!.value, store.events.length], [true, [], "Synthetic Fryers", 3]);

  // The same request again writes nothing.
  const retry = await send(store, "request-0006", { type: "sheet", values: { display_name: "Fryers" } });
  assert.deepEqual(retry.events.map(event => event.kind), ["sheet"]);
  const again = await send(store, "request-0006", { type: "sheet", values: { display_name: "Fryers" } });
  assert.deepEqual([again.replayed, again.events, store.events.length], [true, [], 4]);

  // A correction on the sheet takes any field of the catalog, and only those.
  await refuses(send(store, "request-0007", { type: "sheet", values: { nope: "x" } }), "onboarding_values_invalid", 422);
  await refuses(send(store, "request-0008", { type: "sheet", values: {} }), "onboarding_values_invalid", 422);
  // A message is the person's words.
  const said = await send(store, "request-0009", { type: "message", text: "  Add a competitor later  " });
  assert.deepEqual(said.events.map(event => [event.author, event.kind, event.payload.text]), [["person", "message", "Add a competitor later"]]);
  for (const action of [{ type: "message", text: " " }, { type: "message", text: "x".repeat(4_001) }, { type: "step" }, { type: "agent_message", text: "hi" }, null, "form"])
    await assert.rejects(send(store, "request-0010", action), (error: unknown) => error instanceof OnboardingActionError && error.status === 422);

  // Once the brand exists, the next thing a person does brings the next card.
  store.set({ brand_id: "00000000-0000-4000-8000-0000000000b1" });
  const next = await send(store, "request-0011", { type: "sheet", values: { industry: "Appliances" } });
  assert.deepEqual(next.events.map(event => [event.author, event.kind, event.payload.form_id ?? null]), [["person", "sheet", null], ["system", "form", "context"]]);

  // A closed conversation takes nothing.
  store.set({ status: "completed" });
  await refuses(send(store, "request-0012", { type: "message", text: "late" }), "onboarding_closed", 409);
});

test("a long conversation is read whole, page by page", async () => {
  const store = memory({}, 2);
  for (let index = 0; index < 5; index += 1)
    await store.deps.append({ actor_user_id: actor, conversation_id: id, events: [{ author: "person", kind: "message", payload: { text: `message ${index}` } }] });
  const whole = await readWholeOnboardingConversation({ actor_user_id: actor, conversation_id: id }, store.deps);
  assert.deepEqual([whole.view.items.length, whole.view.last_seq, whole.conversation.last_seq], [5, 5, 5]);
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
      const reach = [handler.indexOf("database: pool"), handler.indexOf("onboardingDeps()")].filter(index => index >= 0);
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
