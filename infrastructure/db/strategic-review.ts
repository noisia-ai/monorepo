import type { Pool } from "pg";

export async function strategicReviewCorpus(db: Pick<Pool, "query">, workspaceId: string, analysisId: string) {
  return (await db.query<{study_corpus_id:string}>(
    `SELECT analysis.study_corpus_id::text
     FROM tb_analyses analysis
     JOIN signal_strategic_run_controls control
       ON control.workspace_id=analysis.workspace_id
      AND control.tb_analysis_id=analysis.id AND control.snapshot_id=analysis.snapshot_id
     WHERE analysis.id=$1::uuid AND analysis.workspace_id=$2::uuid
       AND analysis.report_key='triggers-barriers'
       AND analysis.strategic_contract_version='signal-tb-strategic-v2'`,
    [analysisId,workspaceId])).rows[0]?.study_corpus_id;
}
