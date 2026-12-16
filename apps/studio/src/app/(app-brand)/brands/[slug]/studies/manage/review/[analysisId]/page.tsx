import {pool} from "@/lib/db";
import {notFound} from "next/navigation";
import {requireBrandSection} from "@/lib/auth/app-guards";
import {appBrandPath} from "@/lib/navigation/app-navigation";
import {getAdminBrandWorkspace} from "@/lib/data/admin-workspace";
import TbAnalysisReviewPage from "@/components/team-pages/StudyReview";

export const dynamic = "force-dynamic";

export default async function Review({params}:{params:Promise<{slug:string;analysisId:string}>}) {
  const {slug,analysisId}=await params;
  const {brand,session}=await requireBrandSection(slug, "deliverables-manage");
  const workspace=await getAdminBrandWorkspace(session.appUser,brand.id);
  const report=workspace?.reports.find(item=>item.reportKey==="triggers-barriers");
  if (!report || report.latestRunId!==analysisId || report.latestRunStatus!=="needs_review") notFound();
  const strategic=report.latestRunContractVersion==="signal-tb-strategic-v2";
  const corpusId=strategic ? (await pool.query<{study_corpus_id:string}>(
    `SELECT analysis.study_corpus_id::text
     FROM tb_analyses analysis
     JOIN signal_strategic_run_controls control
       ON control.workspace_id=analysis.workspace_id
      AND control.tb_analysis_id=analysis.id AND control.snapshot_id=analysis.snapshot_id
     WHERE analysis.id=$1::uuid AND analysis.workspace_id=$2::uuid
       AND analysis.report_key='triggers-barriers'
       AND analysis.strategic_contract_version='signal-tb-strategic-v2'`,
    [analysisId,workspace?.summary.workspaceId])).rows[0]?.study_corpus_id : report.executionCorpusId;
  if(!corpusId) notFound();
  return <TbAnalysisReviewPage id={corpusId} analysisId={analysisId} brandId={brand.id}
    back={appBrandPath(slug,"deliverables-manage")} strategic={strategic} />;
}
