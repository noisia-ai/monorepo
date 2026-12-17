import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { approvedSourceContext, pendingSourceApproval, sourceApprovalForDisplay } from "../agent-sources";
import type { Pool, PoolClient } from "pg";

import {
  approveBrandEngagementBriefV1, archiveBrandEngagementV1, BrandEngagementError, createBrandEngagementV1,
  linkStudyToBrandEngagementV1, listBrandEngagementsV1, loadBrandEngagementV1, saveBrandEngagementBriefV1
} from "../brand-engagements";
import { createProcessingPolicyIdentitiesV1 } from "./signal-processing-policy.fixture";

/**
 * Lets the functions under test open "their own" transaction on the test's
 * connection: each becomes a savepoint, so the invented rows are visible to
 * them and everything is rolled back at the end.
 */
function nested(scoped: PoolClient): Pick<Pool, "connect"> {
  let depth = 0;
  const client = {
    query: async (text: unknown, values?: unknown[]) => {
      if (text === "BEGIN") return scoped.query(`SAVEPOINT brand_engagement_${++depth}`);
      if (text === "COMMIT") return scoped.query(`RELEASE SAVEPOINT brand_engagement_${depth--}`);
      if (text === "ROLLBACK") return depth > 0 ? scoped.query(`ROLLBACK TO SAVEPOINT brand_engagement_${depth--}`) : undefined;
      return scoped.query(text as string, values as unknown[]);
    },
    release: () => undefined
  };
  return { connect: (async () => client) as unknown as Pool["connect"] };
}

const rejects = (work: Promise<unknown>, code: string, status: number) => assert.rejects(work, (error: unknown) =>
  error instanceof BrandEngagementError && error.code === code && error.status === status, code);

test("an engagement keeps every revision of its brief and stays inside its brand", {
  // Runs wherever a disposable migrated PostgreSQL is offered: the CI job sets the second flag today.
  skip: process.env.NOISIA_R18_PG_TEST !== "true" && process.env.NOISIA_MFP_PG_CI !== "true", timeout: 120_000
}, async () => {
  // Never a shared database: only a disposable PostgreSQL on this machine.
  assert.ok(["127.0.0.1", "localhost"].includes(new URL(process.env.DATABASE_URL ?? "postgresql://unset").hostname),
    "this test only runs against a local disposable PostgreSQL");
  const { openDatabase } = await import(new URL("../../../scripts/dev-corpus/guard.mjs", import.meta.url).href);
  const pool: Pool = await openDatabase(), scoped = await pool.connect();
  try {
    await scoped.query("BEGIN");
    const ids = await createProcessingPolicyIdentitiesV1({ database: pool, scoped });
    const database = nested(scoped);
    const team = { database, brand_id: ids.first.brand_id, actor_user_id: ids.actors.internal };
    const template = { template_key: "brand_study", template_version: 1 };

    // Only an active member of the team writes or reads.
    for (const actor of [ids.actors.firstAdmin, ids.actors.viewer, ids.actors.suspended]) {
      await rejects(createBrandEngagementV1({ ...team, actor_user_id: actor, kind: "brand_study", title: "Air fryers", ...template }), "engagement_forbidden", 403);
      await rejects(listBrandEngagementsV1({ ...team, actor_user_id: actor }), "engagement_forbidden", 403);
    }
    await rejects(createBrandEngagementV1({ ...team, kind: "survey", title: "Air fryers", ...template }), "engagement_kind_invalid", 422);
    await rejects(createBrandEngagementV1({ ...team, kind: "brand_study", title: "  ", ...template }), "engagement_title_invalid", 422);

    const created = await createBrandEngagementV1({ ...team, kind: "brand_study", title: " Air fryers in Mexico ", ...template,
      answers: { business_question: "What makes people try an air fryer?" } });
    assert.equal(created.title, "Air fryers in Mexico");
    assert.equal(created.revision, 1);
    assert.equal(created.status, "draft");
    assert.equal(created.organization_id, ids.first.organization_id);
    const second = await createBrandEngagementV1({ ...team, kind: "brand_report", title: "Monthly report",
      template_key: "brand_report", template_version: 1 });
    assert.deepEqual((await listBrandEngagementsV1(team)).map(row => row.id).sort(), [created.id, second.id].sort());

    // The same brand of another client, and another brand of the same client, see nothing.
    for (const brand_id of [ids.second.brand_id, ids.foreign.brand_id]) {
      assert.deepEqual(await listBrandEngagementsV1({ ...team, brand_id }), []);
      await rejects(loadBrandEngagementV1({ ...team, brand_id, engagement_id: created.id }), "engagement_not_found", 404);
      await rejects(saveBrandEngagementBriefV1({ ...team, brand_id, engagement_id: created.id, expected_revision: 1, expected_title: "Air fryers in Mexico", ...template, answers: {} }),
        "engagement_not_found", 404);
    }

    // A save needs the revision it edited; a stale one writes nothing.
    const edit = { ...team, engagement_id: created.id, expected_title: "Air fryers in Mexico", ...template };
    await rejects(saveBrandEngagementBriefV1({ ...edit, expected_revision: 0, answers: { competitors: "Kitchen Co" } }), "engagement_revision_conflict", 409);
    const saved = await saveBrandEngagementBriefV1({ ...edit, expected_revision: 1, note: "after the workshop",
      answers: { business_question: "What makes people try an air fryer?", competitors: "Kitchen Co" },
      field_sources: { competitors: { by: "agent", quote: "we mostly lose to Kitchen Co", verified: true } } });
    assert.equal(saved.revision, 2);
    // The same content again adds no revision.
    const same = await saveBrandEngagementBriefV1({ ...edit, expected_revision: 2,
      answers: { competitors: "Kitchen Co", business_question: "What makes people try an air fryer?" },
      field_sources: { competitors: { by: "agent", quote: "we mostly lose to Kitchen Co", verified: true } } });
    assert.equal(same.revision, 2);

    const loaded = await loadBrandEngagementV1({ ...team, engagement_id: created.id });
    assert.deepEqual(loaded.revisions.map(revision => revision.revision), [2, 1]);
    assert.equal(loaded.revisions[0]!.note, "after the workshop");
    assert.equal(loaded.revisions[0]!.created_by?.id, ids.actors.internal);
    assert.deepEqual(loaded.revisions[0]!.field_sources, { competitors: { by: "agent", quote: "we mostly lose to Kitchen Co", verified: true } });
    assert.deepEqual(loaded.revisions[1]!.answers, { business_question: "What makes people try an air fryer?" });

    // A rename adds no revision, so the name is checked on its own: a form opened
    // before the rename cannot put the old name back, even if it only edits an answer.
    const renamed = await saveBrandEngagementBriefV1({ ...edit, expected_revision: 2, title: "Air fryers in Mexico, 2027",
      answers: { business_question: "What makes people try an air fryer?", competitors: "Kitchen Co" },
      field_sources: { competitors: { by: "agent", quote: "we mostly lose to Kitchen Co", verified: true } } });
    assert.equal(renamed.title, "Air fryers in Mexico, 2027");
    assert.equal(renamed.revision, 2);
    await rejects(saveBrandEngagementBriefV1({ ...edit, expected_revision: 2, answers: { competitors: "Fry House" } }), "engagement_revision_conflict", 409);
    await rejects(saveBrandEngagementBriefV1({ ...edit, expected_revision: 2, title: "Air fryers in Mexico", answers: { competitors: "Kitchen Co" } }),
      "engagement_revision_conflict", 409);
    await rejects(saveBrandEngagementBriefV1({ ...edit, expected_title: undefined, expected_revision: 2, answers: {} }), "engagement_title_invalid", 422);
    assert.equal((await loadBrandEngagementV1({ ...team, engagement_id: created.id })).engagement.title, "Air fryers in Mexico, 2027");
    edit.expected_title = "Air fryers in Mexico, 2027";

    // Only the revision on screen can be marked as good.
    await rejects(approveBrandEngagementBriefV1({ ...team, engagement_id: created.id, revision: 1 }), "engagement_revision_conflict", 409);
    const approved = await approveBrandEngagementBriefV1({ ...team, engagement_id: created.id, revision: 2 });
    assert.equal(approved.status, "approved");
    assert.equal(approved.approved_revision, 2);
    // The person who later sets up import rights may be a different operator.
    const operator = randomUUID(), conversation = randomUUID();
    await scoped.query(`INSERT INTO users(id,email,full_name,user_type,primary_role,organization_id,status)
      VALUES($1,$2,'Synthetic operator','noisia_internal','noisia_admin',$3,'active')`,
      [operator, operator+"@example.test", ids.first.organization_id]);
    await scoped.query(`INSERT INTO brand_os_profiles(organization_id,brand_id,name,status,version,metadata)
      VALUES($1,$2,'Synthetic','active',1,'{}')`,[ids.first.organization_id,team.brand_id]);
    await scoped.query(`INSERT INTO brand_onboarding_conversations(id,opened_by_user_id,brand_id,engagement_id,locale,linked_at)
      VALUES($1,$2,$3,$4,'en-US',now())`,[conversation,team.actor_user_id,team.brand_id,created.id]);
    await scoped.query("INSERT INTO onboarding_agent_sessions(conversation_id) VALUES($1)",[conversation]);
    const scope = { actor:operator,brand:team.brand_id,engagement:created.id,revision:2 };
    assert.deepEqual(await pendingSourceApproval(scoped,ids.first.workspace_id,operator),
      {brand_id:team.brand_id,engagement_id:created.id,revision:2});
    assert.equal((await approvedSourceContext(scoped,scope))?.workspace,ids.first.workspace_id);
    assert.equal(await pendingSourceApproval(scoped,ids.second.workspace_id,operator),undefined);
    assert.equal(await pendingSourceApproval(scoped,ids.first.workspace_id,ids.actors.firstAdmin),undefined);
    // A finished proposal is still visible, but it cannot be prepared twice.
    await scoped.query("UPDATE onboarding_agent_sessions SET journal=$2 WHERE conversation_id=$1",
      [conversation, {sourceClaim:2,preparedSources:{revision:2,pending:false}}]);
    assert.equal(await pendingSourceApproval(scoped,ids.first.workspace_id,operator),undefined);
    assert.equal(await approvedSourceContext(scoped,scope),null);
    assert.equal((await sourceApprovalForDisplay(scoped,ids.first.workspace_id,operator))?.ready,true);
    assert.equal((await approvedSourceContext(scoped,scope,"read"))?.locale,"en-US");
    assert.equal(await sourceApprovalForDisplay(scoped,ids.second.workspace_id,operator),undefined);
    assert.equal(await sourceApprovalForDisplay(scoped,ids.first.workspace_id,ids.actors.firstAdmin),undefined);
    await scoped.query("UPDATE onboarding_agent_sessions SET journal='{}' WHERE conversation_id=$1",[conversation]);
    await scoped.query("UPDATE users SET primary_role='analyst' WHERE id=$1",[operator]);
    assert.equal(await pendingSourceApproval(scoped,ids.first.workspace_id,operator),undefined);
    await assert.rejects(approvedSourceContext(scoped,scope), /source_access_denied/);
    // A later edit keeps the approval of the earlier revision.
    const edited = await saveBrandEngagementBriefV1({ ...edit, expected_revision: 2, answers: { competitors: "Kitchen Co, Fry House" } });
    assert.equal(edited.revision, 3);
    assert.equal(edited.approved_revision, 2);
    assert.equal(await approvedSourceContext(scoped,{...scope,actor:team.actor_user_id}),null);

    // A study is linked once, to a revision that exists, and only within the brand.
    // The study row is invented: building a real one needs a labeled map, so
    // its own foreign keys are relaxed for this single insert and no other.
    const study = "00000000-0000-4000-8000-0000000000a1";
    await scoped.query("SET LOCAL session_replication_role = replica");
    await scoped.query(
      `INSERT INTO signal_studies (id, workspace_id, base_map_id, configuration_id, lexicon_revision, name, methodology, subject, cut, cap_micro_usd)
       VALUES ($1, $2, gen_random_uuid(), gen_random_uuid(), 0, 'Synthetic study', '{}', '{}', '{}', 1)`, [study, ids.first.workspace_id]);
    await scoped.query("SET LOCAL session_replication_role = origin");
    const link = { ...team, engagement_id: created.id, study_id: study };
    await rejects(linkStudyToBrandEngagementV1({ ...link, brief_revision: 9 }), "engagement_revision_conflict", 409);
    await rejects(linkStudyToBrandEngagementV1({ ...link, brand_id: ids.foreign.brand_id, brief_revision: 2 }), "engagement_not_found", 404);
    // Through another brand of the same client the engagement does not exist either.
    await rejects(linkStudyToBrandEngagementV1({ ...team, brand_id: ids.second.brand_id, engagement_id: created.id, study_id: study, brief_revision: 2 }),
      "engagement_not_found", 404);
    assert.deepEqual(await linkStudyToBrandEngagementV1({ ...link, brief_revision: 2 }),
      { study_id: study, engagement_id: created.id, brief_revision: 2 });
    await linkStudyToBrandEngagementV1({ ...link, brief_revision: 2 });
    // The approval of a brief does not hold a study back: the latest revision and a draft are accepted too. Here they are
    // turned away only because this study is already tied to revision 2. A revision in between, which is neither the
    // approved one nor the latest, is not one a study starts from.
    await rejects(linkStudyToBrandEngagementV1({ ...link, brief_revision: 3 }), "engagement_study_already_linked", 409);
    await rejects(linkStudyToBrandEngagementV1({ ...link, engagement_id: second.id, brief_revision: 1 }), "engagement_study_already_linked", 409);
    await rejects(linkStudyToBrandEngagementV1({ ...link, brief_revision: 1 }), "engagement_revision_conflict", 409);
    // And a study that is already tied to one brief is not tied to another.
    const other = await createBrandEngagementV1({ ...team, kind: "brand_study", title: "Another approved brief", ...template });
    await approveBrandEngagementBriefV1({ ...team, engagement_id: other.id, revision: 1 });
    await rejects(linkStudyToBrandEngagementV1({ ...link, engagement_id: other.id, brief_revision: 1 }), "engagement_study_already_linked", 409);
    assert.deepEqual((await loadBrandEngagementV1({ ...team, engagement_id: created.id })).studies.map(row => row.study_id), [study]);
    await rejects(linkStudyToBrandEngagementV1({ ...team, engagement_id: created.id, study_id: "00000000-0000-4000-8000-00000000dead", brief_revision: 2 }),
      "engagement_study_not_found", 404);

    // An archived engagement is kept, listed last, and no longer edited.
    assert.equal((await archiveBrandEngagementV1({ ...team, engagement_id: second.id })).status, "archived");
    const listed = (await listBrandEngagementsV1(team)).map(row => row.id);
    assert.deepEqual([...listed.slice(0, -1)].sort(), [created.id, other.id].sort());
    assert.equal(listed.at(-1), second.id, "the archived one is listed last");
    await rejects(saveBrandEngagementBriefV1({ ...team, engagement_id: second.id, expected_revision: 1, expected_title: "Monthly report",
      template_key: "brand_report", template_version: 1, answers: { cadence: ["monthly"] } }), "engagement_archived", 409);
    // And it starts no study.
    await rejects(linkStudyToBrandEngagementV1({ ...link, engagement_id: second.id, brief_revision: 1 }), "engagement_archived", 409);

    // The database itself refuses what the code should never try.
    const refused = async (sql: string, values: unknown[], message: RegExp) => {
      await scoped.query("SAVEPOINT refused");
      await assert.rejects(scoped.query(sql, values), message, sql);
      await scoped.query("ROLLBACK TO SAVEPOINT refused");
    };
    // History is only added to.
    await refused("UPDATE brand_engagement_brief_revisions SET note='rewritten' WHERE engagement_id=$1 AND revision=1",
      [created.id], /brand_engagement_brief_revision_immutable/u);
    await refused("DELETE FROM brand_engagement_brief_revisions WHERE engagement_id=$1 AND revision=1",
      [created.id], /brand_engagement_brief_revision_immutable/u);
    await refused("TRUNCATE brand_engagement_brief_revisions CASCADE", [], /brand_engagement_brief_revision_immutable/u);
    // An approval names a revision that exists, and who gave it.
    await refused("UPDATE brand_engagements SET approved_revision=99 WHERE id=$1", [created.id], /brand_engagements_approved_revision_fk/u);
    await refused("UPDATE brand_engagements SET approved_by_user_id=NULL WHERE id=$1", [created.id], /violates check constraint/u);
    await refused("UPDATE brand_engagements SET status='approved' WHERE id=$1", [second.id], /violates check constraint/u);
    // A study of one brand cannot be tied to the engagement of another, even by a direct insert.
    const foreign = await createBrandEngagementV1({ ...team, brand_id: ids.second.brand_id, kind: "brand_study", title: "Other brand", ...template });
    await refused("INSERT INTO brand_engagement_studies (study_id, engagement_id, brief_revision) VALUES ($1,$2,1)",
      ["00000000-0000-4000-8000-0000000000a2", foreign.id], /brand_engagement_study_brand_mismatch|foreign key/u);
    await scoped.query("SET LOCAL session_replication_role = replica");
    await scoped.query(
      `INSERT INTO signal_studies (id, workspace_id, base_map_id, configuration_id, lexicon_revision, name, methodology, subject, cut, cap_micro_usd)
       VALUES ('00000000-0000-4000-8000-0000000000a2', $1, gen_random_uuid(), gen_random_uuid(), 0, 'Synthetic study 2', '{}', '{}', '{}', 1)`,
      [ids.first.workspace_id]);
    await scoped.query("SET LOCAL session_replication_role = origin");
    await refused("INSERT INTO brand_engagement_studies (study_id, engagement_id, brief_revision) VALUES ($1,$2,1)",
      ["00000000-0000-4000-8000-0000000000a2", foreign.id], /brand_engagement_study_brand_mismatch/u);
    await refused("UPDATE brand_engagement_studies SET engagement_id=$2, brief_revision=1 WHERE study_id=$1",
      [study, foreign.id], /brand_engagement_study_brand_mismatch/u);
    // The client of an engagement is always the client of its brand.
    assert.equal((await scoped.query<{ n: number }>(
      `SELECT count(*)::int n FROM information_schema.columns WHERE table_name='brand_engagements' AND column_name='organization_id'`)).rows[0]!.n, 0);
    assert.equal(foreign.organization_id, ids.second.organization_id);

    // Server-side only: no role of the public API can read the tables.
    const exposed = (await scoped.query<{ n: number }>(
      `SELECT count(*)::int n FROM information_schema.role_table_grants
       WHERE table_schema='public' AND table_name LIKE 'brand_engagement%' AND grantee IN ('PUBLIC','anon','authenticated')`)).rows[0]!.n;
    assert.equal(exposed, 0);
    const unprotected = (await scoped.query<{ n: number }>(
      `SELECT count(*)::int n FROM pg_class WHERE relnamespace='public'::regnamespace AND relkind='r'
         AND relname LIKE 'brand_engagement%' AND NOT relrowsecurity`)).rows[0]!.n;
    assert.equal(unprotected, 0);
  } finally {
    await scoped.query("ROLLBACK").catch(() => undefined);
    scoped.release();
    await pool.end();
  }
});


test("two people saving the same brief at once take turns, and only one of them wins", {
  skip: process.env.NOISIA_R18_PG_TEST !== "true" && process.env.NOISIA_MFP_PG_CI !== "true", timeout: 120_000
}, async () => {
  assert.ok(["127.0.0.1", "localhost"].includes(new URL(process.env.DATABASE_URL ?? "postgresql://unset").hostname),
    "this test only runs against a local disposable PostgreSQL");
  const { openDatabase } = await import(new URL("../../../scripts/dev-corpus/guard.mjs", import.meta.url).href);
  const pool: Pool = await openDatabase(), admin = await pool.connect();
  // Concurrent saves need rows other connections can see, so these are really
  // written and really removed. They are inserted with triggers off, so the
  // brand provisions nothing else and what is removed is exactly what was added.
  const suffix = Math.random().toString(16).slice(2, 10).padEnd(8, "0");
  const organization = `00000000-0000-4000-8000-0000${suffix}`, brand = `00000000-0000-4000-8001-0000${suffix}`,
    actor = `00000000-0000-4000-8002-0000${suffix}`;
  try {
    await admin.query("SET session_replication_role = replica");
    await admin.query("INSERT INTO organizations(id,slug,legal_name,status) VALUES($1,$2,'Synthetic brief concurrency client','active')",
      [organization, `brief-concurrency-${suffix}`]);
    await admin.query(
      "INSERT INTO brands(id,organization_id,slug,name,description,status) VALUES($1,$2,$3,'Synthetic brief concurrency brand','Invented test identity','active')",
      [brand, organization, `brief-concurrency-${suffix}`]);
    await admin.query(
      `INSERT INTO users(id,email,full_name,user_type,primary_role,organization_id,status)
       VALUES($1,$2,'Synthetic brief concurrency actor','noisia_internal','noisia_admin',NULL,'active')`, [actor, `${actor}@example.test`]);
    await admin.query("SET session_replication_role = origin");

    const team = { database: pool, brand_id: brand, actor_user_id: actor };
    const template = { template_key: "brand_study", template_version: 1 };
    const created = await createBrandEngagementV1({ ...team, kind: "brand_study", title: "Air fryers", ...template });
    const saves = await Promise.allSettled(["Kitchen Co", "Fry House", "Crisp Works"].map(competitors =>
      saveBrandEngagementBriefV1({ ...team, engagement_id: created.id, expected_revision: 1, expected_title: "Air fryers", ...template, answers: { competitors } })));
    const won = saves.filter(save => save.status === "fulfilled");
    const lost = saves.filter(save => save.status === "rejected") as PromiseRejectedResult[];
    assert.equal(won.length, 1, "exactly one of the three saves is written");
    assert.equal(lost.length, 2);
    for (const save of lost) {
      assert.ok(save.reason instanceof BrandEngagementError && save.reason.code === "engagement_revision_conflict", String(save.reason));
    }
    const loaded = await loadBrandEngagementV1({ ...team, engagement_id: created.id });
    assert.deepEqual(loaded.revisions.map(revision => revision.revision), [2, 1]);
    assert.equal(loaded.engagement.organization_id, organization);
  } finally {
    await admin.query("SET session_replication_role = replica");
    await admin.query("DELETE FROM brand_engagement_brief_revisions WHERE engagement_id IN (SELECT id FROM brand_engagements WHERE brand_id=$1)", [brand]);
    await admin.query("DELETE FROM brand_engagements WHERE brand_id=$1", [brand]);
    await admin.query("DELETE FROM brands WHERE id=$1", [brand]);
    await admin.query("DELETE FROM users WHERE id=$1", [actor]);
    await admin.query("DELETE FROM organizations WHERE id=$1", [organization]);
    await admin.query("SET session_replication_role = origin");
    admin.release();
    await pool.end();
  }
});
