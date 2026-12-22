import assert from "node:assert/strict";

// The approved legacy analysis has no public output. Its action must still
// reach the same brand and let the operator open the finished study.
export async function checkStudyReviewLink(team, db, {brand, workspace}, base, study) {
 assert.equal(new URL(process.env.DATABASE_URL).pathname, "/journey_ci");
 const one=async (sql,values=[])=> (await db.query(sql,values)).rows[0]?.id;
 const method=await one("INSERT INTO methodologies(slug,name,version,status,manifest_yaml) VALUES('review-' || gen_random_uuid()::text,'Demo UI','1','active','{}') RETURNING id");
 const corpus=await one("INSERT INTO study_corpora(brand_id,methodology_id,methodology_version_at_creation,status,business_question,decision_to_inform) VALUES($1,$2,'1','active','¿Por qué vuelven los compradores?','Mejorar la experiencia de compra') RETURNING id",[brand,method]);
 const pop=await one("INSERT INTO signal_population_definitions(workspace_id,population_key,version,purpose,allowed_scopes,definition_hash) VALUES ($1,'review-ready',1,'analysis',ARRAY['primary_brand'],'sha256:'||repeat('6',64)) RETURNING id",[workspace]);
 await db.query("INSERT INTO signal_workspace_corpora(workspace_id,study_corpus_id,role) VALUES ($1,$2,'strategic') ON CONFLICT DO NOTHING",[workspace,corpus]);
 const snapshot=await one("INSERT INTO corpus_snapshots(study_corpus_id,label,kind,workspace_id,population_id,population_version,population_definition_hash,timezone,snapshot_digest,scope_frozen_at,mention_count,period_start,period_end,watermark_captured_at,source_watermark_digest) VALUES($1,'Demo','analysis',$2,$3,1,'sha256:'||repeat('6',64),'America/Mexico_City','sha256:'||repeat('7',64),now(),0,'2026-11-01','2026-11-30',now(),'sha256:'||repeat('4',64)) RETURNING id",[corpus,workspace,pop]);
 await db.query("INSERT INTO signal_workspace_reports(workspace_id,report_key,title) VALUES($1,'triggers-barriers','Demo') ON CONFLICT DO NOTHING",[workspace]);
 const analysis=await one(`INSERT INTO tb_analyses(study_corpus_id,snapshot_id,pipeline_version,methodology_version,status,workspace_id,report_key,strategic_contract_version,population_id,population_version,population_definition_hash,timezone,run_idempotency_key,snapshot_digest,scope_frozen_at,snapshot_mention_count,period_start,period_end)
 VALUES($1,$2,'1','1','approved_by_im',$3,'triggers-barriers','signal-tb-strategic-v1',$4,1,'sha256:'||repeat('6',64),'America/Mexico_City','sha256:'||repeat('5',64),'sha256:'||repeat('7',64),now(),0,'2026-11-01','2026-11-30') RETURNING id`,[corpus,snapshot,workspace,pop]);
 await team.visit(base + "/studies/manage/review/" + analysis, "Study review", "07-review");
 const link = team.main.getByRole("link", { name: "Studies", exact: true });
 assert.equal(await link.getAttribute("href"), base + "/studies");
 await team.press(link);
 await team.ready(base + "/studies", "Studies", "07-review-studies");
 const row = team.main.locator('a[href$="/studies/' + study + '"]');
 await team.press(row);
 await team.page.waitForURL(url => url.pathname === base + "/studies/" + study);
 await team.main.getByRole("heading", { name: "Delivery services", exact: true }).first().waitFor();
 await team.verify();
}
