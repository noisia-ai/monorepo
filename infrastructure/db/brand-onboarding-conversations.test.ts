import assert from "node:assert/strict";
import { listOpenBrandOnboardingConversationsV1 } from "./brand-onboarding-conversations";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  applyBrandOnboardingSheetChangesV1, BRAND_ONBOARDING_MAX_SHEET_FIELDS_V1, BrandOnboardingError, brandOnboardingEventInputV1,
  readBrandOnboardingConversationV1, type BrandOnboardingSheetV1
} from "./brand-onboarding-conversations";

const refuses = (work: () => unknown, code: string) => assert.throws(work, (error: unknown) =>
  error instanceof BrandOnboardingError && error.code === code && error.status === 422, code);

test("what a person wrote on the sheet is never replaced by a proposal, and a person's change always applies", () => {
  let sheet: BrandOnboardingSheetV1 = {};
  // The call proposes; nobody has written anything yet.
  let result = applyBrandOnboardingSheetChangesV1(sheet, "call", [
    { key: "name", value: "Synthetic Air Fryers", evidence: { quote: "we are Synthetic Air Fryers" } },
    { key: "countries", value: ["MX", "CO"] }], 3);
  assert.deepEqual(result.applied, ["name", "countries"]);
  assert.deepEqual(result.sheet.name, { value: "Synthetic Air Fryers", source: "call", evidence: { quote: "we are Synthetic Air Fryers" }, seq: 3 });
  sheet = result.sheet;

  // The person corrects one value and empties another on purpose.
  result = applyBrandOnboardingSheetChangesV1(sheet, "person", [{ key: "name", value: "Synthetic Fryers" }, { key: "industry", value: null }], 5);
  assert.deepEqual(result.applied, ["name", "industry"]);
  assert.deepEqual(result.sheet.name, { value: "Synthetic Fryers", source: "person", seq: 5 });
  sheet = result.sheet;

  // Research and the agent come later: what the person wrote stays, even the field they left empty.
  for (const source of ["research", "agent", "call"] as const) {
    result = applyBrandOnboardingSheetChangesV1(sheet, source, [
      { key: "name", value: "Another name" }, { key: "industry", value: "Appliances" }, { key: "countries", value: ["MX"] }], 8);
    assert.deepEqual(result.skipped.filter(item => item.reason === "person_value_kept").map(item => item.key), ["name", "industry"]);
    assert.equal(result.sheet.name!.value, "Synthetic Fryers");
    assert.equal(result.sheet.industry!.value, null);
    // A value nobody wrote by hand is still the proposals' to improve.
    assert.deepEqual(result.sheet.countries, { value: ["MX"], source, seq: 8 });
  }
  // The person may change their own value again.
  assert.equal(applyBrandOnboardingSheetChangesV1(sheet, "person", [{ key: "name", value: "Final name" }], 9).sheet.name!.value, "Final name");
  // The sheet given is not changed in place.
  assert.equal(sheet.name!.value, "Synthetic Fryers");
});

test("a proposal that says what the sheet already says changes nothing", () => {
  const sheet = applyBrandOnboardingSheetChangesV1({}, "research", [{ key: "competitors", value: ["One", "Two"], evidence: { url: "https://example.test/a", title: "Catalogue" } }], 2).sheet;
  assert.equal(sheet.competitors?.evidence?.title, "Catalogue");
  const same = applyBrandOnboardingSheetChangesV1(sheet, "research", [{ key: "competitors", value: ["One", "Two"], evidence: { url: "https://example.test/a", title: "Catalogue" } }], 6);
  assert.deepEqual([same.applied, same.skipped], [[], [{ key: "competitors", reason: "unchanged" }]]);
  assert.equal(same.sheet.competitors!.seq, 2, "it keeps the event that first recorded it");
  // Another source, another value or other evidence is a change.
  assert.deepEqual(applyBrandOnboardingSheetChangesV1(sheet, "agent", [{ key: "competitors", value: ["One", "Two"] }], 6).applied, ["competitors"]);
  assert.deepEqual(applyBrandOnboardingSheetChangesV1(sheet, "research", [{ key: "competitors", value: ["One"] }], 6).applied, ["competitors"]);
});

test("the sheet only takes fields and values of the shapes it knows", () => {
  const change = (key: unknown, value: unknown, evidence?: unknown) => () =>
    applyBrandOnboardingSheetChangesV1({}, "agent", [{ key, value, evidence }] as never, 1);
  for (const key of ["Name", "1name", "", "a.b.c", "name-with-dash", "brief.", 7]) refuses(change(key, "x"), "onboarding_sheet_invalid");
  for (const key of ["name", "industry_sub", "brief.business_question"]) assert.deepEqual(change(key, "x")().applied, [key]);
  for (const value of [7, {}, [1], [""], "x".repeat(100_001), Array.from({ length: 101 }, () => "x")]) refuses(change("name", value), "onboarding_sheet_invalid");
  for (const value of ["", "text", [], ["a", "b"], true, false, null]) assert.deepEqual(change("name", value)().applied, ["name"]);
  for (const evidence of ["quote", { quote: "" }, { url: "ftp://example.test" }, { run_id: "not-a-uuid" }]) refuses(change("name", "x", evidence), "onboarding_sheet_invalid");
  assert.deepEqual(change("name", "x", { quote: "said so", unknown: "dropped" })().sheet.name!.evidence, { quote: "said so" });
  refuses(() => applyBrandOnboardingSheetChangesV1({}, "agent", [{ key: "name", value: "a" }, { key: "name", value: "b" }], 1), "onboarding_sheet_invalid");
  refuses(() => applyBrandOnboardingSheetChangesV1({}, "robot" as never, [{ key: "name", value: "a" }], 1), "onboarding_sheet_invalid");
  const many = Array.from({ length: BRAND_ONBOARDING_MAX_SHEET_FIELDS_V1 + 1 }, (_, index) => ({ key: `field_${index}`, value: "x" }));
  assert.throws(() => applyBrandOnboardingSheetChangesV1({}, "agent", many, 1), (error: unknown) => error instanceof BrandOnboardingError && error.code === "onboarding_sheet_too_large");
});

test("each kind of event is written by who may write it and says the least the page needs", () => {
  const ok = (author: string, kind: string, payload: Record<string, unknown>) => assert.deepEqual(brandOnboardingEventInputV1({ author, kind, payload }), { author, kind, payload });
  const no = (author: unknown, kind: unknown, payload: unknown) => refuses(() => brandOnboardingEventInputV1({ author, kind, payload }), "onboarding_event_invalid");

  ok("person", "message", { text: "Add this competitor" }); ok("agent", "message", { text: "Done." });
  no("system", "message", { text: "x" }); no("agent", "message", { text: "" }); no("agent", "message", {});

  ok("agent", "form", { form_id: "identity", fields: ["name", "countries", "brief.company"] }); ok("system", "form", { form_id: "identity", fields: ["name"], title: "Identity" });
  no("person", "form", { form_id: "identity", fields: ["name"] });
  no("agent", "form", { form_id: "identity", fields: [] }); no("agent", "form", { form_id: "identity", fields: ["name", "name"] });
  no("agent", "form", { form_id: "Identity!", fields: ["name"] }); no("agent", "form", { form_id: "identity", fields: ["<script>"] });

  ok("person", "form_sent", { form_id: "identity", values: { name: "Synthetic" } });
  no("agent", "form_sent", { form_id: "identity" }); no("person", "form_sent", {});

  ok("person", "attachment", { attachment_id: "a1", state: "uploading", file_name: "call.pdf" });
  ok("system", "attachment", { attachment_id: "a1", state: "ready", transcript_id: "00000000-0000-4000-8000-0000000000e1" });
  no("agent", "attachment", { attachment_id: "a1", state: "ready" }); no("person", "attachment", { attachment_id: "a1", state: "done" });
  no("person", "attachment", { attachment_id: "a1", state: "ready", transcript_id: "nope" });

  ok("agent", "step", { step_id: "s1", tool: "read_call", state: "started", estimated_micro_usd: 120_000 });
  ok("system", "step", { step_id: "s1", tool: "read_call", state: "completed", cost_micro_usd: 98_000, run_id: "00000000-0000-4000-8000-0000000000f1" });
  for (const state of ["progress", "failed", "unknown", "paused"]) ok("agent", "step", { step_id: "s1", tool: "read_call", state });
  no("person", "step", { step_id: "s1", tool: "read_call", state: "started" }); no("agent", "step", { step_id: "s1", tool: "read_call", state: "done" });
  no("agent", "step", { step_id: "s1", tool: "read_call", state: "completed", cost_micro_usd: -1 });
  no("agent", "step", { step_id: "s1", tool: "read_call", state: "completed", cost_micro_usd: 0.5 });
  no("agent", "step", { step_id: "s1", tool: "read_call", state: "completed", run_id: "nope" });

  // A change of the sheet is recorded by the function that applies it, never sent as an event.
  no("agent", "sheet", { applied: [] });
  no("robot", "message", { text: "x" }); no("agent", "note", { text: "x" }); no("agent", "message", "text"); no("agent", "message", ["x"]);
  no("agent", "message", { text: "x", blob: "y".repeat(262_144) });
  refuses(() => brandOnboardingEventInputV1(null), "onboarding_event_invalid");
});

test("the migration keeps the log append-only, the conversation closed once closed, and both tables off the public API", () => {
  const sql = readFileSync(new URL("./migrations/0311_brand_onboarding_conversations.sql", import.meta.url), "utf8").replace(/--.*$/gmu, "");
  // Additive: it makes its two tables and alters or drops nothing that exists.
  assert.deepEqual([...sql.matchAll(/CREATE TABLE IF NOT EXISTS ([a-z_]+)/gu)].map(match => match[1]), ["brand_onboarding_conversations", "brand_onboarding_events"]);
  assert.doesNotMatch(sql, /DROP TABLE|DROP COLUMN|ALTER TABLE (?!brand_onboarding_)|DELETE FROM|(?:^|;)\s*TRUNCATE\b/imu);
  for (const table of ["brand_onboarding_conversations", "brand_onboarding_events"]) {
    assert.match(sql, new RegExp(`ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY`, "u"));
    assert.match(sql, new RegExp(`REVOKE ALL ON TABLE ${table} FROM PUBLIC`, "u"));
    assert.match(sql, new RegExp(`BEFORE TRUNCATE\\s+ON ${table}`, "u"), `${table} cannot be emptied`);
  }
  assert.match(sql, /brand_onboarding_events_guard BEFORE INSERT OR UPDATE OR DELETE/u);
  assert.match(sql, /IF TG_OP <> 'INSERT' THEN\s+RAISE EXCEPTION 'brand_onboarding_event_immutable'/u);
  assert.match(sql, /conversation\.status = 'open' AND conversation\.last_seq \+ 1 = NEW\.seq/u, "events are written in order into an open conversation");
  assert.match(sql, /IF OLD\.status <> 'open'/u, "a closed conversation is not written again");
  assert.match(sql, /CHECK \(\(author = 'person'\) = \(actor_user_id IS NOT NULL\)\)/u);
  assert.match(sql, /brand_onboarding_events_form_sent[\s\S]+WHERE kind = 'form_sent'/u, "a form is sent once");
});

test("the reader projects historical step receipts before returning paged events", async () => {
  const id = "00000000-0000-4000-8000-000000000001", now = new Date();
  const payload = { tool: "read_call", state: "completed", estimated_micro_usd: 95000, cost_micro_usd: 84000 };
  const client = {
    release() {},
    async query(sql: string) {
      if (sql.includes("FROM users")) return { rows: [{}] };
      if (sql.includes("FROM brand_onboarding_conversations")) return { rows: [{ id, created_at: now, updated_at: now, closed_at: null }] };
      if (sql.includes("FROM brand_onboarding_events")) return { rows: [{ seq: 5, kind: "step", payload, created_at: now }] };
      return { rows: [] };
    }
  };
  const database = { connect: async () => client } as unknown as Parameters<typeof readBrandOnboardingConversationV1>[0]["database"];
  const page = await readBrandOnboardingConversationV1({ database, actor_user_id: id, conversation_id: id, after_seq: 4 });
  assert.deepEqual(page.events[0]?.payload, { tool: "read_call", state: "completed" });
  assert.doesNotMatch(JSON.stringify(page), /micro_usd|95000|84000/);
  assert.equal(payload.cost_micro_usd, 84000);
});

test("the open list uses the first public name only when no brand name is known", async () => {
  const now = new Date(), id = "00000000-0000-4000-8000-000000000001";
  const client = {
    release() {},
    async query(sql: string) {
      if (sql.includes("FROM users")) return { rows: [{}] };
      if (!sql.includes("FROM brand_onboarding_conversations")) return { rows: [] };
      return { rows: [{ name: "Edited", first_name: "Initial" }, { first_name: "Blue Hills" }, { first_name: "Notes: private@example.test" }]
        .map(item => ({ ...item, id, created_at: now, updated_at: now })) };
    }
  };
  const database = { connect: async () => client } as unknown as Parameters<typeof listOpenBrandOnboardingConversationsV1>[0]["database"];
  const list = await listOpenBrandOnboardingConversationsV1({ database, actor_user_id: id });
  assert.deepEqual(list.map(item => item.name), ["Edited", "Blue Hills", null]);
  assert.doesNotMatch(JSON.stringify(list), /Notes|Initial/);
});
