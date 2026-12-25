import type { Pool } from "pg";
import { monidCountry, monidLanguage } from "./monid-labels";

type Candidate = {
  id: string;
  batch: string;
  language: string | null;
  country: string | null;
  text: string;
  evidence: Record<string, unknown> | null;
};

// Only the original owning batch identifies the provider. A later duplicate
// membership in a Monid import must not confer ownership of a manual mention.
export async function backfillMonidLabels(db: Pick<Pool, "query">, workspace: string, apply = false) {
  const report = { scanned: 0, changed: 0, written: 0, missingLanguage: 0, missingCountry: 0 };
  const batches=await db.query<{id:string}>(`
    SELECT id FROM import_batches WHERE workspace_id=$1 AND source_system='monid'
      AND provider_schema_version='monid-v1' AND status='completed' ORDER BY id`,[workspace]);
  for (const batch of batches.rows) {
    let after: string | null = null;
    for (;;) {
      // Page on the (import_batch_id,mention_id) index. Verify the owner even
      // for memberships that point at a duplicate in another source.
      const page: { rows: Candidate[] } = await db.query<Candidate>(`
        SELECT m.id,b.id batch,nullif(btrim(m.language),'') language,nullif(btrim(m.country),'') country,
               left(coalesce(nullif(m.text_raw,''),m.text_clean,m.title,''),4096) AS text,
               m.raw_metadata->'row' evidence
        FROM import_batches b JOIN signal_mention_import_memberships mm
          ON mm.import_batch_id=b.id AND mm.workspace_id=b.workspace_id
        JOIN LATERAL (
          SELECT * FROM mentions owned WHERE owned.id=mm.mention_id AND owned.source_file_id=b.id
            AND owned.workspace_id=b.workspace_id AND owned.data_source_id=b.data_source_id
            AND (nullif(btrim(owned.language),'') IS NULL OR nullif(btrim(owned.country),'') IS NULL)
          LIMIT 1
        ) m ON true
        WHERE b.workspace_id=$1 AND b.id=$2 AND b.source_system='monid' AND b.provider_schema_version='monid-v1'
          AND b.status='completed' AND mm.mention_id>coalesce($3::uuid,'00000000-0000-0000-0000-000000000000')
        ORDER BY mm.mention_id LIMIT 500`, [workspace,batch.id,after]);
      if (!page.rows.length) break;
      const changes = [];
      for (const row of page.rows) {
        after = row.id;
        report.scanned++;
        const source = row.evidence ?? {};
        const language = row.language ?? monidLanguage(source, row.text);
        const country = row.country ?? monidCountry(source);
        if (!language) report.missingLanguage++;
        if (!country) report.missingCountry++;
        if ((!language || row.language) && (!country || row.country)) continue;
        const brief = source["brief language"];
        const mismatch = !row.language && language && typeof brief === "string" && brief
          ? { language_mismatch: language !== brief.toLowerCase().split("-")[0] } : {};
        changes.push({ id: row.id, batch: row.batch, language, country, mismatch });
      }
      report.changed += changes.length;
      if (!apply || !changes.length) continue;
      // Recheck scope and missing values at write time. Keep raw evidence and
      // the hashed provider observations immutable. Each page commits independently.
      const result = await db.query(`
        UPDATE mentions m SET
          language=coalesce(nullif(btrim(m.language),''),v.language),
          country=coalesce(nullif(btrim(m.country),''),v.country),
          quality_flags=CASE WHEN nullif(btrim(m.language),'') IS NULL
            THEN coalesce(m.quality_flags,'{}'::jsonb)||v.mismatch ELSE m.quality_flags END,
          updated_at=now()
        FROM jsonb_to_recordset($2::jsonb) v(id uuid,batch uuid,language text,country text,mismatch jsonb)
        JOIN import_batches b ON b.id=v.batch AND b.workspace_id=$1 AND b.source_system='monid'
          AND b.provider_schema_version='monid-v1' AND b.status='completed'
        WHERE m.workspace_id=$1 AND m.id=v.id AND m.source_file_id=b.id AND m.data_source_id=b.data_source_id
          AND ((nullif(btrim(m.language),'') IS NULL AND v.language IS NOT NULL)
            OR (nullif(btrim(m.country),'') IS NULL AND v.country IS NOT NULL))`, [workspace, JSON.stringify(changes)]);
      report.written += result.rowCount ?? 0;
    }
  }
  return report;
}

// A review belongs to the place recorded alongside that review in its own
// purchase. Older place lists held only IDs and countries. Never infer the
// association by order, by a free-text search or from another workspace.
export async function backfillMonidReviews(db: Pick<Pool,"query">, workspace:string, apply=false) {
  const candidates = `WITH owned AS MATERIALIZED (
    SELECT m.id,m.raw_metadata#>>'{row,provider id}' review,b.connector_run_id run
    FROM import_batches b JOIN signal_connector_runs r ON r.workspace_id=b.workspace_id AND r.id=b.connector_run_id
    JOIN signal_connector_connections c ON c.workspace_id=r.workspace_id AND c.id=r.connection_id
    JOIN mentions m ON m.workspace_id=b.workspace_id AND m.data_source_id=b.data_source_id AND m.source_file_id=b.id
    WHERE b.workspace_id=$1 AND b.status='completed' AND b.source_system='monid' AND b.provider_schema_version='monid-v1'
      AND c.project_ref='maps' AND m.content_type IN ('post','review')
      AND nullif(btrim(m.raw_metadata#>>'{row,context}'),'') IS NULL
  ), evidence AS (
    SELECT p.run_id,entry->>'id' review,nullif(btrim(entry->>'context'),'') place
    FROM (SELECT DISTINCT run FROM owned) o JOIN signal_connector_pages p ON p.workspace_id=$1 AND p.run_id=o.run
    CROSS JOIN LATERAL jsonb_array_elements(p.source_archive->'rows') entry
    WHERE p.expires_at>now() AND entry->>'platform'='maps' AND entry->>'type'='review'
  ), recoverable AS (
    SELECT o.id,left(min(e.place),740) place FROM owned o JOIN evidence e ON e.run_id=o.run AND e.review=o.review
    GROUP BY o.id HAVING count(DISTINCT e.place)=1
  )`;
  const write = `, repaired AS (
    UPDATE mentions m SET content_type='review',title=r.place,
      raw_metadata=jsonb_set(jsonb_set(jsonb_set(m.raw_metadata,'{row,context}',to_jsonb(r.place)),
        '{row,specific type}','"review"'),'{content_type}','"review"')
    FROM recoverable r WHERE m.id=r.id AND m.workspace_id=$1
      AND nullif(btrim(m.raw_metadata#>>'{row,context}'),'') IS NULL RETURNING m.id
  )`;
  return (await db.query<{missing:number;recoverable:number;written:number}>(candidates+(apply?write:"")+`
    SELECT (SELECT count(*)::int FROM owned) missing,(SELECT count(*)::int FROM recoverable) recoverable,
      ${apply?"(SELECT count(*)::int FROM repaired)":"0"} written`,[workspace])).rows[0]!;
}
