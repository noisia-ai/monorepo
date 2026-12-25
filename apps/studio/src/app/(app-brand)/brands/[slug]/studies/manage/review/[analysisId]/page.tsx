import type { BrandSearch } from "@/lib/auth/app-guards";
import {strategicReviewCorpus} from "@noisia/db";
import {canOpenStudyReview} from "@/lib/data/admin-report-states";
import {pool} from "@/lib/db";
import {notFound} from "next/navigation";
import {requireBrandSection} from "@/lib/auth/app-guards";
import {appBrandPath} from "@/lib/navigation/app-navigation";
import {getAdminBrandWorkspace} from "@/lib/data/admin-workspace";
import TbAnalysisReviewPage from "@/components/team-pages/StudyReview";

export const dynamic = "force-dynamic";

export default async function Review({searchParams, params}:{searchParams: BrandSearch; params:Promise<{slug:string;analysisId:string}>}) {
  const {slug,analysisId}=await params;
  const {brand,session}=await requireBrandSection(slug, "deliverables-manage", searchParams, ["studies", "manage", "review", analysisId]);
  const workspace=await getAdminBrandWorkspace(session.appUser,brand.id);
  const report=workspace?.reports.find(item=>item.reportKey==="triggers-barriers");
  if (!report || report.latestRunId!==analysisId || !canOpenStudyReview(report.latestRunStatus)) notFound();
  const strategic=report.latestRunContractVersion==="signal-tb-strategic-v2";
  const corpusId=strategic ? workspace?.summary.workspaceId &&
    await strategicReviewCorpus(pool,workspace.summary.workspaceId,analysisId) : report.executionCorpusId;
  if(!corpusId) notFound();
  return <TbAnalysisReviewPage id={corpusId} analysisId={analysisId} brandId={brand.id}
    studiesHref={appBrandPath(slug,"deliverables")} back={appBrandPath(slug,"deliverables-manage")} strategic={strategic} />;
}
