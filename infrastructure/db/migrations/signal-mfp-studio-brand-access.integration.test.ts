import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import type { Pool } from "pg";
import { createProcessingPolicyIdentitiesV1 } from "./signal-processing-policy.fixture";
import {
  findAppBrand, findAppBrandSlug, findLegacyWorkspace, findWorkspace,
  listAppBrandLinks, listWorkspaceOptions, readClientSettings
} from "../studio-brand-access";

test("Studio brand and workspace lookups preserve order and filter actors before returning rows", {
  skip: process.env.NOISIA_MFP_PG_CI !== "true"
}, async () => {
  const { openDatabase } = await import(new URL("../../../scripts/dev-corpus/guard.mjs", import.meta.url).href);
  const database: Pool = await openDatabase();
  const db = await database.connect();
  try {
    await db.query("BEGIN");
    // CI puts public before pg_temp. Resolve the synthetic relations only in this transaction.
    await db.query("SET LOCAL search_path = pg_temp, public, extensions");
    const { first, second, foreign, actors } = await createProcessingPolicyIdentitiesV1({ database, scoped: db });
    const id = actors.firstAdmin;
    const user = { id, organizationId: first.organization_id, userType: "client" };
    const slug = "processing-policy-" + first.brand_id;
    const own = { workspaceId: first.workspace_id, organizationId: user.organizationId };
    const row = await findWorkspace(db, own, id);
    assert.equal(row?.brand_id, first.brand_id);
    assert.deepEqual(await findWorkspace(db, { workspaceSlug: row!.slug, organizationId: null }, actors.internal), row && { ...row, has_brand_access: false });
    assert.deepEqual(await findWorkspace(db, { ...own, organizationId: null }, id), row);
    assert.equal((await findAppBrand(db, slug, id)).rows[0]?.workspace_id, first.workspace_id);
    assert.deepEqual((await findAppBrandSlug(db, first.brand_id, id)).rows, [{ slug }]);
    assert.deepEqual((await listWorkspaceOptions(db, user)).rows, [
      { id: first.workspace_id, slug: row!.slug, name: row!.subject_name, subject_type: "brand" }
    ]);
    assert.deepEqual((await listAppBrandLinks(db, user)).rows, [
      { slug, name: row!.subject_name, industry: null }
    ]);

    // Only the legacy output and its mapping are ephemeral. Use the migrated
    // column types without building a paid analysis or a published release.
    await db.query(`CREATE TEMP TABLE published_outputs (LIKE public.published_outputs INCLUDING DEFAULTS) ON COMMIT DROP;
      CREATE TEMP TABLE signal_workspace_corpora (LIKE public.signal_workspace_corpora INCLUDING DEFAULTS) ON COMMIT DROP`);
    const output = randomUUID(), corpus = randomUUID();
    await db.query(`INSERT INTO published_outputs(id,tb_analysis_id,study_corpus_id,brand_id,methodology_slug,title)
      VALUES ($1,$2,$3,$4,'synthetic','Synthetic')`, [output, randomUUID(), corpus, first.brand_id]);
    await db.query("INSERT INTO signal_workspace_corpora(workspace_id,study_corpus_id,role) VALUES ($1,$2,'legacy')", [first.workspace_id, corpus]);
    assert.equal((await findLegacyWorkspace(db, output, id))?.id, first.workspace_id);
    for (const other of [actors.secondAdmin, actors.foreignAdmin, actors.suspended, actors.noGrant]) {
      assert.deepEqual((await findAppBrand(db, slug, other)).rows, []);
      assert.deepEqual((await findAppBrandSlug(db, first.brand_id, other)).rows, []);
      assert.equal(await findWorkspace(db, own, other), undefined);
      assert.equal(await findLegacyWorkspace(db, output, other), undefined);
      const forged = { ...user, id: other, userType: "noisia_internal" };
      assert.ok(!(await listWorkspaceOptions(db, forged)).rows.some(x => x.id === first.workspace_id));
      assert.ok(!(await listAppBrandLinks(db, forged)).rows.some(x => x.slug === slug));
    }

    const workspace = { id: first.workspace_id, organizationId: first.organization_id,
      subject: { type: "brand" as const, id: first.brand_id } };
    for (const name of ["Zulu", "Alpha"]) {
      await db.query(`INSERT INTO data_sources(workspace_id,organization_id,brand_id,source_type,provider,connection_method,name,source_key,status)
        VALUES ($1,$2,$3,'social_listening','synthetic','manual',$4,$5,'active')`,
      [workspace.id, first.organization_id, first.brand_id, name, "source-sha256-" + (name === "Alpha" ? "a" : "b").repeat(64)]);
    }
    const [sources, profiles, report] = await readClientSettings(db, workspace);
    assert.deepEqual(sources.rows.map(x => x.name), ["Alpha", "Zulu"]);
    assert.deepEqual(profiles.rows, (await db.query(`SELECT kind,version FROM signal_taxonomy_profiles
      WHERE workspace_id=$1 AND status='active' ORDER BY kind,version DESC`, [workspace.id])).rows);
    assert.equal(report.rows.length, (await db.query(`SELECT 1 FROM signal_workspace_reports
      WHERE workspace_id=$1 AND report_key='triggers-barriers'`, [workspace.id])).rowCount);
    for (const mismatch of [{ organizationId: foreign.organization_id }, { subject: { ...workspace.subject, id: second.brand_id } }]) {
      for (const result of await readClientSettings(db, { ...workspace, ...mismatch })) assert.deepEqual(result.rows, []);
    }
    await db.query("INSERT INTO user_brand_access(user_id,brand_id,access_level) VALUES($1,$2,'read')", [id, second.brand_id]);
    assert.deepEqual((await listAppBrandLinks(db, user)).rows.map(x => x.slug),
      [slug, "processing-policy-" + second.brand_id].sort());
  } finally {
    await db.query("ROLLBACK");
    db.release();
    await database.end();
  }
});
