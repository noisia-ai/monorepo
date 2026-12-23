import assert from "node:assert/strict";
import test from "node:test";
import type { Pool, PoolClient } from "pg";

import { onboardingJournal, drainOnboardingDeletions } from "../onboarding-agent";
import { pgClientOnDrizzleV1 } from "../brand-common";
import { createBrandEngagementWithClientV1,reviewManagedBrief, countClientBriefProposals } from "../brand-engagements";
import {
  appendBrandOnboardingEventsV1, BrandOnboardingError, closeBrandOnboardingConversationV1, linkBrandOnboardingConversationWithClientV1,
  listOpenBrandOnboardingConversationsV1, openBrandOnboardingConversationV1, readBrandOnboardingConversationV1, saveBrandOnboardingFormDraftV1
} from "../brand-onboarding-conversations";
import { createProcessingPolicyIdentitiesV1 } from "./signal-processing-policy.fixture";

/** Each "transaction" of the code under test becomes a savepoint on the test's connection. */
function nested(scoped: PoolClient): Pick<Pool, "connect"> {
  let depth = 0;
  const client = {
    query: async (text: unknown, values?: unknown[]) => {
      if (text === "BEGIN") return scoped.query(`SAVEPOINT brand_onboarding_${++depth}`);
      if (text === "COMMIT") return scoped.query(`RELEASE SAVEPOINT brand_onboarding_${depth--}`);
      if (text === "ROLLBACK") return depth > 0 ? scoped.query(`ROLLBACK TO SAVEPOINT brand_onboarding_${depth--}`) : undefined;
      return scoped.query(text as string, values as unknown[]);
    },
    release: () => undefined
  };
  return { connect: (async () => client) as unknown as Pool["connect"] };
}

const rejects = (work: Promise<unknown>, code: string, status: number) => assert.rejects(work, (error: unknown) =>
  error instanceof BrandOnboardingError && error.code === code && error.status === status, code);
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u;
const PG = { skip: process.env.NOISIA_R18_PG_TEST !== "true" && process.env.NOISIA_MFP_PG_CI !== "true", timeout: 120_000 };

test("a conversation is its opener's until it has a brand; its log only grows, and what a person wrote on the sheet stays", PG, async () => {
  // Never a shared database: only a disposable PostgreSQL on this machine.
  assert.ok(["127.0.0.1", "localhost"].includes(new URL(process.env.DATABASE_URL ?? "postgresql://unset").hostname),
    "this test only runs against a local disposable PostgreSQL");
  const { openDatabase } = await import(new URL("../../../scripts/dev-corpus/guard.mjs", import.meta.url).href);
  const pool: Pool = await openDatabase(), scoped = await pool.connect();
  try {
    await scoped.query("BEGIN");
    const ids = await createProcessingPolicyIdentitiesV1({ database: pool, scoped });
    const database = nested(scoped);
    const opener = ids.actors.internal;
    const colleague = "00000000-0000-4000-8000-0000000000d7";
    await scoped.query(`INSERT INTO users(id,email,full_name,user_type,primary_role,organization_id,status)
      VALUES($1,'onboarding-colleague@example.test','Synthetic colleague','noisia_internal','insights_manager',NULL,'active')`, [colleague]);
    // A statement the database must refuse, without losing the rest of the test's transaction.
    const refused = async (statement: string, values: unknown[], message: RegExp) => {
      await scoped.query("SAVEPOINT refused_statement");
      await assert.rejects(scoped.query(statement, values), message);
      await scoped.query("ROLLBACK TO SAVEPOINT refused_statement");
    };

    const pre = await openBrandOnboardingConversationV1({ database, actor_user_id: opener, locale: "en-US" });
    const journal = onboardingJournal(scoped, { conversation: pre.id, owner: opener });
    await assert.rejects(onboardingJournal(scoped, { conversation: pre.id, owner: colleague }).read());
    const { revision } = await journal.read();
    await journal.save(revision, { attempts: {} }, "remote-test");
    await assert.rejects(journal.save(revision, {}, null));
    await closeBrandOnboardingConversationV1({ database, actor_user_id: opener, conversation_id: pre.id, outcome: "discarded" });
    await assert.rejects(journal.read());
    const removed: string[] = [];
    await drainOnboardingDeletions(scoped, async () => { throw Error("network"); });
    await scoped.query("UPDATE onboarding_agent_deletions SET due_at=now() WHERE remote_id='remote-test'");
    for (let i=0; i<2; i++) await drainOnboardingDeletions(scoped, async remote => { removed.push(remote); });
    assert.deepEqual(removed, ["remote-test"]);

    // Only the team opens one, in a language the product has.
    for (const client of [ids.actors.firstAdmin, ids.actors.viewer, ids.actors.suspended])
      await rejects(openBrandOnboardingConversationV1({ database, actor_user_id: client, locale: "en-US" }), "onboarding_forbidden", 403);
    await rejects(openBrandOnboardingConversationV1({ database, actor_user_id: opener, locale: "fr-FR" }), "onboarding_locale_invalid", 422);
    const opened = await openBrandOnboardingConversationV1({ database, actor_user_id: opener, locale: "es-MX" });
    assert.deepEqual([opened.status, opened.brand_id, opened.engagement_id, opened.last_seq, opened.sheet, opened.form_drafts, opened.closed_at],
      ["open", null, null, 0, {}, {}, null]);
    assert.match(opened.created_at, ISO);
    const id = opened.id;

    // Before it has a brand, nobody else reads it or writes in it; it answers like one that does not exist.
    await rejects(readBrandOnboardingConversationV1({ database, actor_user_id: colleague, conversation_id: id }), "onboarding_not_found", 404);
    await rejects(appendBrandOnboardingEventsV1({ database, actor_user_id: colleague, conversation_id: id, events: [{ author: "person", kind: "message", payload: { text: "hi" } }] }),
      "onboarding_not_found", 404);
    await rejects(readBrandOnboardingConversationV1({ database, actor_user_id: ids.actors.firstAdmin, conversation_id: id }), "onboarding_forbidden", 403);
    await rejects(readBrandOnboardingConversationV1({ database, actor_user_id: opener, conversation_id: "not-a-uuid" }), "onboarding_not_found", 404);

    // One request writes its events in order, and the call's proposals go onto the sheet.
    const first = await appendBrandOnboardingEventsV1({ database, actor_user_id: opener, conversation_id: id, idempotency_key: "request-0001",
      events: [
        { author: "person", kind: "attachment", payload: { attachment_id: "a1", state: "ready", file_name: "call.pdf" } },
        { author: "agent", kind: "step", payload: { step_id: "s1", tool: "read_call", state: "completed", cost_micro_usd: 98_000 } },
        { author: "agent", kind: "form", payload: { form_id: "identity", fields: ["name", "countries", "industry"] } }],
      sheet: { source: "call", changes: [{ key: "name", value: "Synthetic Air Fryers", evidence: { quote: "we are Synthetic Air Fryers" } }, { key: "countries", value: ["MX"] }] } });
    assert.deepEqual(first.events.map(item => [item.seq, item.author, item.kind]), [[1, "person", "attachment"], [2, "agent", "step"], [3, "agent", "form"], [4, "agent", "sheet"]]);
    assert.deepEqual(first.events[3]!.payload, { source: "call", applied: ["name", "countries"], skipped: [] });
    assert.deepEqual([first.replayed, first.form_already_sent, first.conversation.last_seq, first.sheet.applied], [false, false, 4, ["name", "countries"]]);
    assert.deepEqual(first.conversation.sheet.name, { value: "Synthetic Air Fryers", source: "call", evidence: { quote: "we are Synthetic Air Fryers" }, seq: 4 });
    for (const item of first.events) assert.match(item.created_at, ISO);

    // The same request sent again writes nothing and says so.
    const again = await appendBrandOnboardingEventsV1({ database, actor_user_id: opener, conversation_id: id, idempotency_key: "request-0001",
      events: [{ author: "person", kind: "message", payload: { text: "a retry of the same request" } }] });
    assert.deepEqual([again.replayed, again.events, again.conversation.last_seq], [true, [], 4]);

    // What is being typed into a form is kept without being an event, and sending the form clears it.
    const typing = await saveBrandOnboardingFormDraftV1({ database, actor_user_id: opener, conversation_id: id, form_id: "identity", values: { name: "Synthetic Fry" } });
    assert.deepEqual([typing.form_drafts, typing.last_seq], [{ identity: { name: "Synthetic Fry" } }, 4]);
    await rejects(saveBrandOnboardingFormDraftV1({ database, actor_user_id: colleague, conversation_id: id, form_id: "identity", values: {} }), "onboarding_not_found", 404);
    await rejects(saveBrandOnboardingFormDraftV1({ database, actor_user_id: opener, conversation_id: id, form_id: "Identity!", values: {} }), "onboarding_form_draft_invalid", 422);
    const sent = await appendBrandOnboardingEventsV1({ database, actor_user_id: opener, conversation_id: id, idempotency_key: "request-0002",
      events: [{ author: "person", kind: "form_sent", payload: { form_id: "identity" } }],
      sheet: { source: "person", changes: [{ key: "name", value: "Synthetic Fryers" }, { key: "industry", value: null }] } });
    assert.deepEqual(sent.events.map(item => [item.seq, item.author, item.kind]), [[5, "person", "form_sent"], [6, "person", "sheet"]]);
    assert.deepEqual([sent.conversation.form_drafts, sent.conversation.sheet.name], [{}, { value: "Synthetic Fryers", source: "person", seq: 6 }]);

    // A second tab sending the same form, under another key, writes nothing: the form was already sent.
    const secondTab = await appendBrandOnboardingEventsV1({ database, actor_user_id: opener, conversation_id: id, idempotency_key: "request-0003",
      events: [{ author: "person", kind: "form_sent", payload: { form_id: "identity" } }], sheet: { source: "person", changes: [{ key: "name", value: "From the other tab" }] } });
    assert.deepEqual([secondTab.form_already_sent, secondTab.events, secondTab.conversation.last_seq, secondTab.conversation.sheet.name!.value], [true, [], 6, "Synthetic Fryers"]);

    // Research proposes later: what the person wrote stays, the field they emptied stays empty, the rest improves.
    const research = await appendBrandOnboardingEventsV1({ database, actor_user_id: opener, conversation_id: id,
      events: [{ author: "agent", kind: "step", payload: { step_id: "s2", tool: "research_brand", state: "completed" } }],
      sheet: { source: "research", changes: [{ key: "name", value: "Another name" }, { key: "industry", value: "Appliances" },
        { key: "competitors", value: ["One", "Two"], evidence: { url: "https://example.test/source" } }] } });
    assert.deepEqual(research.sheet, { applied: ["competitors"], skipped: [{ key: "name", reason: "person_value_kept" }, { key: "industry", reason: "person_value_kept" }] });
    assert.deepEqual([research.conversation.sheet.name!.value, research.conversation.sheet.industry!.value, research.conversation.sheet.competitors!.source], ["Synthetic Fryers", null, "research"]);

    // An event that is not well formed writes nothing at all.
    await rejects(appendBrandOnboardingEventsV1({ database, actor_user_id: opener, conversation_id: id,
      events: [{ author: "person", kind: "message", payload: { text: "kept?" } }, { author: "person", kind: "step", payload: { step_id: "s3", tool: "x", state: "started" } }] }),
      "onboarding_event_invalid", 422);
    await rejects(appendBrandOnboardingEventsV1({ database, actor_user_id: opener, conversation_id: id, events: [] }), "onboarding_event_invalid", 422);

    // The page reads from the start, or only what is new.
    const whole = await readBrandOnboardingConversationV1({ database, actor_user_id: opener, conversation_id: id });
    assert.deepEqual([whole.events.map(item => item.seq), whole.more, whole.conversation.last_seq], [[1, 2, 3, 4, 5, 6, 7, 8], false, 8]);
    const news = await readBrandOnboardingConversationV1({ database, actor_user_id: opener, conversation_id: id, after_seq: 6 });
    assert.deepEqual(news.events.map(item => [item.seq, item.kind]), [[7, "step"], [8, "sheet"]]);
    assert.deepEqual((await listOpenBrandOnboardingConversationsV1({ database, actor_user_id: opener })).map(item => [item.id, item.name, item.brand_id]), [[id, "Synthetic Fryers", null]]);
    assert.deepEqual(await listOpenBrandOnboardingConversationsV1({ database, actor_user_id: colleague }), []);

    // The log is append-only in the database itself, in order, and neither table can be emptied.
    await refused("UPDATE brand_onboarding_events SET payload='{}'::jsonb WHERE conversation_id=$1 AND seq=1", [id], /brand_onboarding_event_immutable/u);
    await refused("DELETE FROM brand_onboarding_events WHERE conversation_id=$1", [id], /brand_onboarding_event_immutable/u);
    await refused("INSERT INTO brand_onboarding_events(conversation_id,seq,author,kind,payload) VALUES($1,42,'agent','message','{\"text\":\"skips ahead\"}')", [id], /brand_onboarding_event_out_of_order/u);
    await refused("INSERT INTO brand_onboarding_events(conversation_id,seq,author,kind,payload) VALUES($1,9,'person','message','{\"text\":\"no person named\"}')", [id], /violates check constraint/u);
    await refused("DELETE FROM brand_onboarding_conversations WHERE id=$1", [id], /brand_onboarding_conversation_immutable/u);
    await refused("UPDATE brand_onboarding_conversations SET opened_by_user_id=$2 WHERE id=$1", [id, colleague], /brand_onboarding_conversation_immutable/u);
    await refused("UPDATE brand_onboarding_conversations SET last_seq=0 WHERE id=$1", [id], /brand_onboarding_conversation_immutable/u);
    await refused("TRUNCATE brand_onboarding_events", [], /brand_onboarding_event_immutable/u);

    // It cannot end well without its brand, and only its opener ties it, once, to one brand.
    await rejects(closeBrandOnboardingConversationV1({ database, actor_user_id: opener, conversation_id: id, outcome: "completed" }), "onboarding_brand_missing", 409);
    await rejects(linkBrandOnboardingConversationWithClientV1(scoped, { actor_user_id: colleague, conversation_id: id, brand_id: ids.first.brand_id }), "onboarding_not_found", 404);
    const linked = await linkBrandOnboardingConversationWithClientV1(scoped, { actor_user_id: opener, conversation_id: id, brand_id: ids.first.brand_id });
    assert.deepEqual([linked.brand_id, linked.engagement_id, linked.status], [ids.first.brand_id, null, "open"]);
    await rejects(linkBrandOnboardingConversationWithClientV1(scoped, { actor_user_id: opener, conversation_id: id, brand_id: ids.second.brand_id }), "onboarding_not_found", 404);
    await refused("UPDATE brand_onboarding_conversations SET brand_id=$2 WHERE id=$1", [id, ids.second.brand_id], /brand_onboarding_conversation_immutable/u);

    // With a brand, the team reads it there; a client never does; only its opener still writes.
    assert.equal((await readBrandOnboardingConversationV1({ database, actor_user_id: colleague, conversation_id: id })).conversation.brand_id, ids.first.brand_id);
    await rejects(readBrandOnboardingConversationV1({ database, actor_user_id: ids.actors.firstAdmin, conversation_id: id }), "onboarding_forbidden", 403);
    await rejects(appendBrandOnboardingEventsV1({ database, actor_user_id: colleague, conversation_id: id, events: [{ author: "person", kind: "message", payload: { text: "hi" } }] }),
      "onboarding_not_found", 404);

    // Closed, it stays as it was: nothing more is written, in the code or in the database.
    const closed = await closeBrandOnboardingConversationV1({ database, actor_user_id: opener, conversation_id: id, outcome: "completed" });
    assert.equal(closed.status, "completed");
    assert.match(closed.closed_at!, ISO);
    await rejects(appendBrandOnboardingEventsV1({ database, actor_user_id: opener, conversation_id: id, events: [{ author: "person", kind: "message", payload: { text: "late" } }] }), "onboarding_closed", 409);
    await rejects(saveBrandOnboardingFormDraftV1({ database, actor_user_id: opener, conversation_id: id, form_id: "identity", values: {} }), "onboarding_closed", 409);
    await rejects(closeBrandOnboardingConversationV1({ database, actor_user_id: opener, conversation_id: id, outcome: "discarded" }), "onboarding_closed", 409);
    await refused("UPDATE brand_onboarding_conversations SET status='open', closed_at=NULL WHERE id=$1", [id], /brand_onboarding_conversation_immutable/u);
    await refused("INSERT INTO brand_onboarding_events(conversation_id,seq,author,kind,payload) VALUES($1,9,'agent','message','{\"text\":\"after closing\"}')", [id], /brand_onboarding_event_out_of_order/u);
    assert.deepEqual((await readBrandOnboardingConversationV1({ database, actor_user_id: colleague, conversation_id: id })).events.length, 8);
    assert.deepEqual(await listOpenBrandOnboardingConversationsV1({ database, actor_user_id: opener }), []);

    // One left without a brand is discarded, removing nothing.
    const left = await openBrandOnboardingConversationV1({ database, actor_user_id: opener, locale: "en-US" });
    assert.equal((await closeBrandOnboardingConversationV1({ database, actor_user_id: opener, conversation_id: left.id, outcome: "discarded" })).status, "discarded");
    assert.equal((await scoped.query("SELECT count(*)::int AS kept FROM brand_onboarding_conversations WHERE id=ANY($1::uuid[])", [[id, left.id]])).rows[0].kept, 2);
  } finally {
    await scoped.query("ROLLBACK").catch(() => undefined);
    scoped.release();
    await pool.end();
  }
});

test("open titles prefer brand, sheet, identity draft and finally the first personal message", PG, async () => {
  const { openDatabase } = await import(new URL("../../../scripts/dev-corpus/guard.mjs", import.meta.url).href);
  const pool: Pool = await openDatabase(), scoped = await pool.connect();
  try {
    await scoped.query("BEGIN");
    const ids = await createProcessingPolicyIdentitiesV1({ database: pool, scoped });
    const author = { database: nested(scoped), actor_user_id: ids.actors.internal };
    const { id } = await openBrandOnboardingConversationV1({ ...author, locale: "en-US" });
    const scope = { ...author, conversation_id: id };
    const title = async () => (await listOpenBrandOnboardingConversationsV1(author)).find(row => row.id === id)?.name;
    await appendBrandOnboardingEventsV1({ ...scope, events: [
      { author: "person", kind: "message", payload: { text: "First example" } },
      { author: "person", kind: "message", payload: { text: "Later example" } }
    ] });
    assert.equal(await title(), "First example");
    await saveBrandOnboardingFormDraftV1({ ...scope, form_id: "identity", values: { name: "Example draft" } });
    assert.equal(await title(), "Example draft");
    await appendBrandOnboardingEventsV1({ ...scope,
      events: [{ author: "person", kind: "message", payload: { text: "Update" } }],
      sheet: { source: "person", changes: [{ key: "name", value: "Example sheet" }] }
    });
    assert.equal(await title(), "Example sheet");
    const brand_id = ids.first.brand_id;
    await linkBrandOnboardingConversationWithClientV1(scoped, { ...scope, brand_id });
    const brand = (await scoped.query("SELECT name FROM brands WHERE id=$1", [brand_id])).rows[0].name;
    assert.equal(await title(), brand);
    const closed = await closeBrandOnboardingConversationV1({ ...scope, outcome: "discarded" });
    assert.deepEqual(closed.form_drafts, {});
    assert.equal(await title(), undefined);
    await rejects(closeBrandOnboardingConversationV1({ ...scope, outcome: "discarded" }), "onboarding_closed", 409);
  } finally {
    await scoped.query("ROLLBACK").catch(() => undefined);
    scoped.release();
    await pool.end();
  }
});

for (const timing of ["already delivered", "settled after linking"] as const) {
  test(`research usage ${timing} preserves its amount and delivery identity`, PG, async () => {
    const { openDatabase } = await import(new URL("../../../scripts/dev-corpus/guard.mjs", import.meta.url).href);
    const pool: Pool = await openDatabase(), scoped = await pool.connect();
    try {
      await scoped.query("BEGIN");
      const ids = await createProcessingPolicyIdentitiesV1({ database: pool, scoped });
      const actor_user_id = ids.actors.internal;
      const { id } = await openBrandOnboardingConversationV1({ database: nested(scoped), actor_user_id, locale: "en-US" });
      const journal = onboardingJournal(scoped, { conversation: id, owner: actor_user_id });
      const key = "research-" + id;
      await journal.save((await journal.read()).revision, {tools:{calls:{[key]:{}}}}, "test-" + id);
      const run = (await scoped.query(`INSERT INTO brand_intake_agent_runs
        (actor_user_id,kind,idempotency_key,request_digest,model,estimated_input_tokens,max_output_tokens,cap_micro_usd)
        VALUES ($1,'brand_research',$2,'sha256:'||repeat('a',64),'claude-sonnet-test',1,1,10000) RETURNING id`,
        [actor_user_id,key])).rows[0].id;
      const settle = () => scoped.query(`UPDATE brand_intake_agent_runs SET status='completed',
        input_tokens=1,output_tokens=1,cost_micro_usd=5000,result='{}',completed_at=now() WHERE id=$1`,[run]);
      const predicate = "session_digest=sha256(convert_to('brand_intake_agent_runs:'||$1::text,'UTF8'))";
      const delivered = timing === "already delivered";
      if (delivered) {
        await settle();
        await scoped.query(`UPDATE noisia_usage_events SET sent_at='2026-01-01T00:00:00Z' WHERE ${predicate}`,[run]);
      }
      await linkBrandOnboardingConversationWithClientV1(scoped, { conversation_id:id, actor_user_id, brand_id:ids.first.brand_id });
      if (!delivered) await settle();
      // An unscoped research receipt written later is not proof of a brand.
      // It remains unassigned. An already delivered event is never requeued.
      const events = await scoped.query(`SELECT brand_id, actual_cents::float8 AS amount, sent_at
        FROM noisia_usage_events WHERE ${predicate}`,[run]);
      assert.deepEqual(events.rows, [{ brand_id: delivered ? ids.first.brand_id : null, amount: 0.5,
        sent_at: delivered ? new Date("2026-01-01T00:00:00Z") : null }]);
    } finally {
      await scoped.query("ROLLBACK").catch(() => undefined);
      scoped.release();
      await pool.end();
    }
  });
}

test("a conversation is tied to its brand and engagement through a real Drizzle transaction, as the creation of a brand does", PG, async () => {
  assert.ok(["127.0.0.1", "localhost"].includes(new URL(process.env.DATABASE_URL ?? "postgresql://unset").hostname),
    "this test only runs against a local disposable PostgreSQL");
  const { openDatabase } = await import(new URL("../../../scripts/dev-corpus/guard.mjs", import.meta.url).href);
  const { drizzle } = await import("drizzle-orm/node-postgres");
  const pool: Pool = await openDatabase(), scoped = await pool.connect();
  const undo = new Error("undo everything this test wrote");
  try {
    await drizzle(scoped).transaction(async (tx) => {
      const ids = await createProcessingPolicyIdentitiesV1({ database: pool, scoped });
      const database = nested(scoped), opener = ids.actors.internal;
      const opened = await openBrandOnboardingConversationV1({ database, actor_user_id: opener, locale: "en-US" });
      await appendBrandOnboardingEventsV1({ database, actor_user_id: opener, conversation_id: opened.id,
        events: [{ author: "person", kind: "message", payload: { text: "Create the brand" } }], sheet: { source: "person", changes: [{ key: "name", value: "Synthetic" }] } });

      const client = pgClientOnDrizzleV1(tx) as unknown as PoolClient;
      const engagement = await createBrandEngagementWithClientV1(client, {
        brand_id: ids.first.brand_id, actor_user_id: opener, kind: "brand_study", title: "Air fryers", template_key: "brand_study", template_version: 1, answers: {}
      });
      // An engagement of another brand is refused by the database: the conversation is of one brand.
      await scoped.query("SAVEPOINT foreign_engagement");
      // Drizzle wraps what the database said; the reason is in the error or in its cause.
      await assert.rejects(linkBrandOnboardingConversationWithClientV1(client, { actor_user_id: opener, conversation_id: opened.id, brand_id: ids.second.brand_id, engagement_id: engagement.id }),
        (error: unknown) => /brand_onboarding_conversation_brand_mismatch/u.test(`${(error as Error).message} ${((error as { cause?: Error }).cause)?.message ?? ""}`));
      await scoped.query("ROLLBACK TO SAVEPOINT foreign_engagement");

      // Inside this transaction a moment arrives as the text the database wrote; it is given back in one form.
      const linked = await linkBrandOnboardingConversationWithClientV1(client, { actor_user_id: opener, conversation_id: opened.id, brand_id: ids.first.brand_id, engagement_id: engagement.id });
      assert.deepEqual([linked.brand_id, linked.engagement_id, linked.last_seq, linked.sheet.name?.value], [ids.first.brand_id, engagement.id, 2, "Synthetic"]);
      assert.match(linked.created_at, ISO);
      assert.match(linked.updated_at, ISO);
      const journal=onboardingJournal(scoped,{conversation:opened.id,owner:opener});
      await journal.save("0",{tools:{suggestions:[]}},null);
      const saved=await reviewManagedBrief(database,opener,engagement.id,async scope=>{
        assert.equal(scope.revision,1);
        assert.equal(scope.workspace.id,ids.first.workspace_id);
        return {result:true,state:{tick:1},change:{field:"company",value:"Sample"}};
      });
      assert.equal(saved,true);
      await reviewManagedBrief(database,ids.actors.firstAdmin,engagement.id,async scope=>{
        assert.equal(scope.revision,2);
        assert.deepEqual(scope.state,{tick:1});
        assert.deepEqual(scope.answers,{});
        assert.deepEqual(scope.sources,{});
        assert.equal(scope.pending,null);
        return {result:true};
      });
      for(const actor of [ids.actors.suspended,ids.actors.foreignAdmin,ids.actors.secondAdmin,ids.actors.noGrant]){
        await assert.rejects(reviewManagedBrief(database,actor,engagement.id,async()=>({result:true})));
      }
      await assert.rejects(reviewManagedBrief(database,ids.actors.firstAdmin,engagement.id,
        async()=>({result:true,change:{field:"company",value:"No"}})));
      // A page load is a read, even while the review writer owns the journal.
      const count=(actor=opener,brand=ids.first.brand_id)=>countClientBriefProposals({
        query:((sql:string,values:unknown[])=>{
          assert.match(sql,/^\s*SELECT/i);
          assert.doesNotMatch(sql,/\bFOR\s+(UPDATE|SHARE|NO KEY UPDATE|KEY SHARE)\b/i);
          return scoped.query(sql,values);
        }) as PoolClient["query"]
      },actor,brand,engagement.id);
      assert.equal(await count(),0);
      await scoped.query(`UPDATE onboarding_agent_sessions SET journal=jsonb_set(journal,
        '{sharedBrief}','{"reviews":{"proposals":{"a":{"link":"signed"},"b":{"origen":"persona"}}}}')
        WHERE conversation_id=$1`,[opened.id]);
      assert.equal(await count(),1);
      assert.equal(await count(opener,ids.second.brand_id),0);
      for(const actor of [ids.actors.suspended,ids.actors.firstAdmin,ids.actors.foreignAdmin]){
        await assert.rejects(count(actor),{status:403});
      }
      await scoped.query(`UPDATE onboarding_agent_sessions SET journal=jsonb_set(journal,
        '{sharedBrief}','{"tick":1}') WHERE conversation_id=$1`,[opened.id]);
      await journal.save("2",{tools:{}},null);
      assert.deepEqual((await journal.read()).data,{tools:{},sharedBrief:{tick:1}});
      throw undo;
    }).catch(error => { if (error !== undo) throw error; });
  } finally {
    scoped.release();
    await pool.end();
  }
});
