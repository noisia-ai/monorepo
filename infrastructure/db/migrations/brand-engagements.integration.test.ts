import assert from "node:assert/strict";
import test from "node:test";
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
      await rejects(saveBrandEngagementBriefV1({ ...team, brand_id, engagement_id: created.id, expected_revision: 1, ...template, answers: {} }),
        "engagement_not_found", 404);
    }

    // A save needs the revision it edited; a stale one writes nothing.
    const edit = { ...team, engagement_id: created.id, ...template };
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

    // Only the revision on screen can be marked as good.
    await rejects(approveBrandEngagementBriefV1({ ...team, engagement_id: created.id, revision: 1 }), "engagement_revision_conflict", 409);
    const approved = await approveBrandEngagementBriefV1({ ...team, engagement_id: created.id, revision: 2 });
    assert.equal(approved.status, "approved");
    assert.equal(approved.approved_revision, 2);
    // A later edit keeps the approval of the earlier revision.
    const edited = await saveBrandEngagementBriefV1({ ...edit, expected_revision: 2, answers: { competitors: "Kitchen Co, Fry House" } });
    assert.equal(edited.revision, 3);
    assert.equal(edited.approved_revision, 2);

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
    await rejects(linkStudyToBrandEngagementV1({ ...link, brief_revision: 3 }), "engagement_study_already_linked", 409);
    await rejects(linkStudyToBrandEngagementV1({ ...link, engagement_id: second.id, brief_revision: 1 }), "engagement_study_already_linked", 409);
    assert.deepEqual((await loadBrandEngagementV1({ ...team, engagement_id: created.id })).studies.map(row => row.study_id), [study]);
    await rejects(linkStudyToBrandEngagementV1({ ...team, engagement_id: created.id, study_id: "00000000-0000-4000-8000-00000000dead", brief_revision: 2 }),
      "engagement_study_not_found", 404);

    // An archived engagement is kept, listed last, and no longer edited.
    assert.equal((await archiveBrandEngagementV1({ ...team, engagement_id: second.id })).status, "archived");
    assert.deepEqual((await listBrandEngagementsV1(team)).map(row => row.id), [created.id, second.id]);
    await rejects(saveBrandEngagementBriefV1({ ...team, engagement_id: second.id, expected_revision: 1,
      template_key: "brand_report", template_version: 1, answers: { cadence: ["monthly"] } }), "engagement_archived", 409);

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
