import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";

import { brandCreationRequestDigestV1 } from "./brand-creation-idempotency";
import {
  brandCreationConversationV1, brandCreationIntakeErrorResponse, brandCreationIntakeV1, findBrandCreationIntakeV1, linkBrandCreationConversationV1, pgClientOnDrizzle,
  writeBrandCreationIntakeV1
} from "./brand-creation-intake";
import { createBrandSchema } from "../validation/brand";

const team = { id: "11111111-1111-4111-8111-111111111111", primaryRole: "noisia_admin", userType: "noisia_internal" };
const client = { id: "22222222-2222-4222-8222-222222222222", primaryRole: "client_admin", userType: "client" };
const RUN = "33333333-3333-4333-8333-333333333333", TRANSCRIPT = "44444444-4444-4444-8444-444444444444";
const untouched = { connect: (async () => { throw new Error("the database must not be reached"); }) as never };

const body = {
  organization_name: "Casa Ejemplo", slug: "freidora-uno", name: "Freidora Uno", industry: "Freidoras de aire", countries: ["MX"],
  preparation: { idempotency_key: "55555555-5555-4555-8555-555555555555" }
};
const engagement = { kind: "brand_study", title: "Relanzamiento de la Uno",
  answers: { business_question: "Qué empuja a comprar la primera freidora de aire.", period: ["last_12_months"], competitors: "Kitchen Co y Fry House" } };

/** A database that only knows the two reads the intake check makes. */
function databaseWithRun(run: Record<string, unknown> | null) {
  const queries: string[] = [];
  const pgClient = {
    query: async (text: string) => {
      queries.push(text);
      if (text.includes("FROM users")) return { rows: [{ primary_role: "noisia_admin" }] };
      if (text.includes("FROM brand_intake_agent_runs")) return { rows: run ? [{ created_at: new Date(0), completed_at: new Date(0), ...run }] : [] };
      return { rows: [] };
    },
    release: () => undefined
  };
  return { database: { connect: (async () => pgClient) as never }, queries };
}
const storedRun = {
  id: RUN, kind: "transcript_to_intake", status: "completed", brand_id: null, engagement_id: null, transcript_id: TRANSCRIPT,
  result: { kind: "brand_study", proposal: { brand: [], brief: [
    { field: "business_question", value: "Qué empuja a comprar la primera freidora de aire.", quote: "qué empuja a alguien en México a comprar su primera freidora de aire", verified: true },
    { field: "period", value: ["last_12_months"], quote: "Los últimos doce meses", verified: true },
    { field: "competitors", value: "Kitchen Co, Fry House y Crisp Works", quote: "Sobre todo contra Kitchen Co y Fry House", verified: true },
    { field: "methodology", value: "Triggers & Barriers", quote: "usaremos Triggers & Barriers", verified: false }
  ] } }
};

test("a creation without an intake never reaches the engagement, the transcript or the receipts", async () => {
  for (const raw of [undefined, null]) {
    assert.deepEqual(await brandCreationIntakeV1({ actor: team, database: untouched, raw }), { intake: null });
    assert.deepEqual(await brandCreationIntakeV1({ actor: client, database: untouched, raw }), { intake: null });
  }
});

test("the request a brand is created with is the same with and without an intake", () => {
  const plain = createBrandSchema.parse(body), withIntake = createBrandSchema.parse({ ...body, intake: { engagement } });
  // The intake is not part of what the brand is, so it is not part of its idempotency either.
  assert.deepEqual(withIntake, plain);
  const organization = "66666666-6666-4666-8666-666666666666";
  assert.equal(brandCreationRequestDigestV1(organization, withIntake), brandCreationRequestDigestV1(organization, plain));
});

test("the service writes the intake only when there is one, and the operator script sends none", () => {
  const service = readFileSync(path.resolve(import.meta.dirname, "brand-creation-service.ts"), "utf8");
  assert.match(service, /const prepared = await brandCreationIntakeV1\(\{ actor, database: pool, raw: rawInput\.intake \}\);/u);
  assert.match(service, /if \(prepared\.intake\) \{\s+createdIntake = await writeBrandCreationIntakeV1\(tx, /u);
  assert.equal(service.match(/writeBrandCreationIntakeV1\(/gu)?.length, 1);
  // It is checked before the transaction opens, and written as the last thing inside it.
  assert.ok(service.indexOf("brandCreationIntakeV1({") < service.indexOf("await db.transaction(async (tx) =>"));
  assert.ok(service.indexOf("writeBrandCreationIntakeV1(tx,") > service.indexOf("snapshotHash: signalBrandOsCanonicalSnapshotHashV1("));
  // A replay of the same creation returns before that point, so it does not add a second engagement.
  const write = service.indexOf("writeBrandCreationIntakeV1(tx,");
  assert.equal(service.match(/replayed: true \};/gu)?.length, 2);
  assert.ok(service.lastIndexOf("replayed: true };") < write && write < service.indexOf("return { brand: createdBrand, signalWorkspace, replayed: false };"));
  const operator = readFileSync(path.resolve(import.meta.dirname, "../../../../../scripts/signal-operator/run.ts"), "utf8");
  assert.equal(/\bintake\b\s*:/u.test(operator), false);
});

test("a replayed creation writes nothing and still names the engagement the first one made", async () => {
  const service = readFileSync(path.resolve(import.meta.dirname, "brand-creation-service.ts"), "utf8");
  // After the transaction, only on a replay that carried an engagement, and before the steps that can fail after the commit.
  const lookup = service.indexOf("if (created.replayed && prepared.intake) {\n      createdIntake = await findBrandCreationIntakeV1(pool, ");
  assert.ok(lookup > service.indexOf("return { brand: createdBrand, signalWorkspace, replayed: false };"));
  assert.ok(lookup < service.indexOf("await provisionBrandContextPolicyAfterCreationV1({"));
  assert.equal(service.match(/findBrandCreationIntakeV1\(/gu)?.length, 1);

  const prepared = await brandCreationIntakeV1({ actor: team, database: untouched, raw: { engagement: { kind: "brand_study", title: "  Estudio de categoría ", answers: {} } } });
  assert.ok("intake" in prepared && prepared.intake);
  const asked: Array<{ text: string; values: unknown[] }> = [];
  const database = (rows: Array<{ engagement_id: string }>) => ({ query: async (text: string, values: unknown[]) => { asked.push({ text, values }); return { rows }; } });
  const scope = { actorUserId: team.id, brandId: "66666666-6666-4666-8666-666666666666", intake: prepared.intake };
  assert.deepEqual(await findBrandCreationIntakeV1(database([{ engagement_id: "77777777-7777-4777-8777-777777777777" }]), scope),
    { engagement_id: "77777777-7777-4777-8777-777777777777" });
  // It is found by what the request says it is, the oldest first: the one written with the brand. It reads and nothing else.
  assert.deepEqual(asked[0]!.values, [scope.brandId, team.id, "brand_study", "Estudio de categoría"]);
  assert.match(asked[0]!.text, /^SELECT id::text AS engagement_id FROM brand_engagements\s+WHERE brand_id=\$1::uuid AND created_by_user_id=\$2::uuid AND kind=\$3 AND btrim\(title\)=\$4 ORDER BY created_at, id LIMIT 1$/u);
  // A first creation that carried no engagement has none to name.
  assert.equal(await findBrandCreationIntakeV1(database([]), scope), null);
});

test("only the team opens an engagement with a brand, and the brief is checked against its template", async () => {
  const refusal = async (actor: typeof team, raw: unknown) => {
    const result = await brandCreationIntakeV1({ actor, database: untouched, raw });
    assert.ok("response" in result);
    return [result.response.status, (await result.response.json() as { error: string }).error];
  };
  assert.deepEqual(await refusal(client, { engagement }), [403, "forbidden"]);
  assert.deepEqual(await refusal(team, { engagement: { ...engagement, kind: "survey" } }), [422, "engagement_kind_invalid"]);
  assert.deepEqual(await refusal(team, { engagement: { ...engagement, title: "  " } }), [422, "engagement_title_invalid"]);
  assert.deepEqual(await refusal(team, { engagement: { ...engagement, answers: { cadence: ["monthly"] } } }), [422, "engagement_brief_invalid"]);
  assert.deepEqual(await refusal(team, { engagement: "x" }), [422, "brand_intake_invalid"]);
  // A reading without its call is not an intake, and neither is a call or a reading that is not an id.
  assert.deepEqual(await refusal(team, { engagement, run_id: RUN }), [422, "brand_intake_invalid"]);
  assert.deepEqual(await refusal(team, { engagement, run_id: "not-a-uuid", transcript_id: TRANSCRIPT }), [422, "brand_intake_invalid"]);
  assert.deepEqual(await refusal(team, { engagement, transcript_id: "not-a-uuid" }), [422, "brand_intake_invalid"]);
  assert.deepEqual(await refusal(team, { engagement, transcript_id: 42 }), [422, "brand_intake_invalid"]);
});

test("a call nobody asked the agent to read is still tied to the brand, and nothing in the brief is said to be the agent's", async () => {
  const prepared = await brandCreationIntakeV1({ actor: team, database: untouched, raw: {
    engagement: { kind: "brand_study", title: "Estudio de categoría", answers: {}, agent_fields: ["period"] }, transcript_id: TRANSCRIPT.toUpperCase()
  } });
  assert.ok("intake" in prepared && prepared.intake);
  assert.deepEqual([prepared.intake.transcript_id, prepared.intake.provenance, prepared.intake.field_sources], [TRANSCRIPT, "human", {}]);
});

test("a brief a person wrote is theirs", async () => {
  const result = await brandCreationIntakeV1({ actor: team, database: untouched, raw: { engagement } });
  assert.ok("intake" in result && result.intake);
  assert.deepEqual([result.intake.kind, result.intake.provenance, result.intake.field_sources, result.intake.transcript_id, result.intake.template],
    ["brand_study", "human", {}, null, { key: "brand_study", version: 1 }]);
});

test("which answers came from the agent is decided from the stored proposal, not from the request", async () => {
  const { database } = databaseWithRun(storedRun);
  const result = await brandCreationIntakeV1({ actor: team, database, raw: {
    transcript_id: TRANSCRIPT, run_id: RUN,
    // The request claims every field came from the agent, including one it never proposed with a passage.
    engagement: { ...engagement, answers: { ...engagement.answers, methodology: "Triggers & Barriers" },
      agent_fields: ["business_question", "period", "competitors", "methodology", "decision"] }
  } });
  assert.ok("intake" in result && result.intake);
  // Kept as the agent's: proposed, backed, and unchanged. The person rewrote the competitors, so that one is theirs.
  assert.deepEqual(Object.keys(result.intake.field_sources).sort(), ["business_question", "period"]);
  assert.deepEqual(result.intake.field_sources.period, { by: "agent", quote: "Los últimos doce meses", verified: true, run_id: RUN, transcript_id: TRANSCRIPT });
  assert.deepEqual([result.intake.provenance, result.intake.transcript_id], ["agent", TRANSCRIPT]);
  assert.equal(result.intake.answers.competitors, "Kitchen Co y Fry House");
});

test("a receipt of another transcript, of another kind of brief, or of someone else is not accepted", async () => {
  const refusal = async (run: Record<string, unknown> | null) => {
    const result = await brandCreationIntakeV1({ actor: team, database: databaseWithRun(run).database, raw: { engagement, transcript_id: TRANSCRIPT, run_id: RUN } });
    assert.ok("response" in result);
    return result.response.status;
  };
  assert.equal(await refusal(null), 404);
  assert.equal(await refusal({ ...storedRun, transcript_id: "77777777-7777-4777-8777-777777777777" }), 404);
  assert.equal(await refusal({ ...storedRun, status: "outcome_unknown", result: null }), 404);
  assert.equal(await refusal({ ...storedRun, kind: "brief_to_brand_os" }), 404);
  assert.equal(await refusal({ ...storedRun, result: { ...storedRun.result, kind: "brand_report" } }), 404);
});

test("the engagement functions run on the brand's own transaction, with every value bound and none written into the text", async () => {
  const executed: Array<{ params: unknown[]; sql: string }> = [];
  const dialect = new PgDialect();
  const tx = { execute: async (query: SQL) => { executed.push(dialect.sqlToQuery(query)); return { rows: [{ ok: true }], rowCount: 1 }; } };
  await pgClientOnDrizzle(tx).query("SELECT $1::uuid AS a, $2 AS b, $1::uuid AS c", ["id'; DROP TABLE brands; --", "b"]);
  assert.equal(executed[0]!.sql, "SELECT $1::uuid AS a, $2 AS b, $3::uuid AS c");
  assert.deepEqual(executed[0]!.params, ["id'; DROP TABLE brands; --", "b", "id'; DROP TABLE brands; --"]);
  await pgClientOnDrizzle(tx).query("SELECT 1");
  assert.deepEqual(executed[1], { sql: "SELECT 1", params: [] });
});

test("inside the transaction the engagement is created first and the transcript is then tied to the brand", async () => {
  const statements: string[] = [];
  const dialect = new PgDialect();
  const BRAND = "88888888-8888-4888-8888-888888888888", ENGAGEMENT = "99999999-9999-4999-8999-999999999999";
  const tx = { execute: async (query: SQL) => {
    const { sql } = dialect.sqlToQuery(query);
    statements.push(sql.replace(/\s+/gu, " ").trim().slice(0, 44));
    if (sql.includes("FROM users")) return { rows: [{ ok: true }] };
    if (sql.includes("FROM brands WHERE")) return { rows: [{ ok: 1 }] };
    if (sql.includes("INSERT INTO brand_engagements")) return { rows: [{ id: ENGAGEMENT }] };
    if (sql.includes("FROM brand_engagements engagement")) return { rows: [{ id: ENGAGEMENT, organization_id: "o", brand_id: BRAND, kind: "brand_study",
      title: "Relanzamiento de la Uno", status: "draft", approved_revision: null, approved_at: null, created_at: new Date(0), updated_at: new Date(0), revision: 1 }] };
    if (sql.includes("UPDATE brand_call_transcripts")) return { rows: [{ id: TRANSCRIPT, brand_id: BRAND, created_at: new Date(0) }] };
    return { rows: [], rowCount: 1 };
  } };
  const intake = { kind: "brand_study", title: "Relanzamiento de la Uno", answers: { period: ["last_12_months"] }, field_sources: {},
    provenance: "human" as const, template: { key: "brand_study", version: 1 }, transcript_id: TRANSCRIPT };
  assert.deepEqual(await writeBrandCreationIntakeV1(tx, { actorUserId: team.id, brandId: BRAND, intake }), { engagement_id: ENGAGEMENT });
  const order = ["INSERT INTO brand_engagements", "INSERT INTO brand_engagement_brief_revisions", "UPDATE brand_call_transcripts"]
    .map((needle) => statements.findIndex((statement) => statement.startsWith(needle.slice(0, 40))));
  assert.ok(order.every((index) => index >= 0) && order[0]! < order[1]! && order[1]! < order[2]!, JSON.stringify(statements));
  // Without a transcript nothing touches the transcript table.
  statements.length = 0;
  await writeBrandCreationIntakeV1(tx, { actorUserId: team.id, brandId: BRAND, intake: { ...intake, transcript_id: null } });
  assert.equal(statements.some((statement) => statement.includes("brand_call_transcripts")), false);
});

test("a creation that names an onboarding conversation ties it to the brand in the brand's transaction, and one that names none never reaches it", async () => {
  const CONVERSATION = "66666666-6666-4666-8666-666666666666", BRAND = "77777777-7777-4777-8777-777777777777", ENGAGEMENT = "88888888-8888-4888-8888-888888888888";
  // Without the key, nothing: every creation that exists today.
  assert.deepEqual([brandCreationConversationV1({ actor: team, raw: undefined }), brandCreationConversationV1({ actor: client, raw: null })], [{ conversation_id: null }, { conversation_id: null }]);
  assert.deepEqual(brandCreationConversationV1({ actor: team, raw: CONVERSATION.toUpperCase() }), { conversation_id: CONVERSATION });
  // Only the team creates a brand in a conversation, and the key is an id or it is refused.
  const refused = (result: ReturnType<typeof brandCreationConversationV1>) => "response" in result ? result.response.status : null;
  assert.equal(refused(brandCreationConversationV1({ actor: client, raw: CONVERSATION })), 403);
  for (const raw of ["nope", 7, {}, [CONVERSATION]]) assert.equal(refused(brandCreationConversationV1({ actor: team, raw })), 422);

  // Tied with one statement of the brand's own transaction: this person's, open, not tied yet.
  const dialect = new PgDialect(), statements: Array<{ sql: string; params: unknown[] }> = [];
  const tx = { execute: async (query: SQL) => { statements.push(dialect.sqlToQuery(query)); return { rows: [{ id: CONVERSATION, opened_by_user_id: team.id, brand_id: BRAND, engagement_id: ENGAGEMENT,
    locale: "en-US", status: "open", sheet: {}, form_drafts: {}, last_seq: 3, created_at: "2026-12-12 12:00:00.000000+00", updated_at: "2026-12-12 12:00:00.000000+00", closed_at: null }] }; } };
  await linkBrandCreationConversationV1(tx, { actorUserId: team.id, brandId: BRAND, conversationId: CONVERSATION, engagementId: ENGAGEMENT });
  assert.equal(statements.length, 1);
  assert.match(statements[0]!.sql, /UPDATE brand_onboarding_conversations SET brand_id=\$1::uuid, engagement_id=\$2::uuid[\s\S]+opened_by_user_id=\$4::uuid AND brand_id IS NULL AND status='open'/u);
  assert.deepEqual(statements[0]!.params, [BRAND, ENGAGEMENT, CONVERSATION, team.id]);
  // A conversation that cannot be tied undoes the creation, and is answered as itself.
  const none = { execute: async () => ({ rows: [] }) };
  const error = await linkBrandCreationConversationV1(none, { actorUserId: team.id, brandId: BRAND, conversationId: CONVERSATION, engagementId: null }).catch(caught => caught);
  const response = brandCreationIntakeErrorResponse(error);
  assert.deepEqual([response?.status, await response?.json()], [404, { error: "onboarding_not_found" }]);

  const service = readFileSync(path.resolve(import.meta.dirname, "brand-creation-service.ts"), "utf8");
  assert.match(service, /const onboarding = brandCreationConversationV1\(\{ actor, raw: rawInput\.onboarding_conversation_id \}\);\s+if \("response" in onboarding\) return onboarding\.response;/u);
  // Inside the transaction, after the engagement, and only on a first creation.
  const inside = service.slice(service.indexOf("createdIntake = await writeBrandCreationIntakeV1(tx"), service.indexOf("return { brand: createdBrand, signalWorkspace, replayed: false };"));
  assert.match(inside, /if \(onboarding\.conversation_id\) \{\s+await linkBrandCreationConversationV1\(tx,/u);
});
