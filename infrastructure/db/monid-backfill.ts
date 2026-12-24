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
  let after: string | null = null;
  for (;;) {
    const page: { rows: Candidate[] } = await db.query<Candidate>(`
      SELECT m.id,b.id batch,nullif(btrim(m.language),'') language,nullif(btrim(m.country),'') country,
             left(coalesce(nullif(m.text_raw,''),m.text_clean,m.title,''),4096) AS text,
             m.raw_metadata->'row' evidence
      FROM mentions m JOIN import_batches b
        ON b.id=m.source_file_id AND b.workspace_id=m.workspace_id AND b.data_source_id=m.data_source_id
      WHERE m.workspace_id=$1 AND b.source_system='monid' AND b.provider_schema_version='monid-v1'
        AND b.status='completed' AND ($2::uuid IS NULL OR m.id>$2)
        AND (nullif(btrim(m.language),'') IS NULL OR nullif(btrim(m.country),'') IS NULL)
      ORDER BY m.id LIMIT 500`, [workspace, after]);
    if (!page.rows.length) return report;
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
