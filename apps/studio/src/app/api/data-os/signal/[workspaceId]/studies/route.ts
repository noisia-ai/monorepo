import { previewRequested } from "@/lib/navigation/listening-preview";
import { clientFields } from "@/lib/data-os/client-reader";
import { publishedStudyRows } from "@noisia/db/study-revisions";
import { teamStudyRead } from "@/lib/data-os/study-visibility";
import { availableStudies } from "@noisia/db/study-revisions";
import { canApproveAnalysis } from "@/lib/auth/roles";
import { featureEnabled } from "@/lib/business-features";
import { studyBookEstimate, SIGNAL_STUDY_AGENT_TEMPLATE_V1 as recipe } from "@noisia/query-engine";
import { brandBriefRevisionForStudyV1, linkStudyToBrandEngagementV1, loadBrandEngagementV1, readSignalStudiesV1, requestSignalStudyV1 } from "@noisia/db";
import { isSignalListeningEnabled, readsWholeListeningSetup } from "@/lib/data-os/signal-listening-api";
import { studyQuoteMarkets, studyBriefLanguage,teamStudies,finishedStudiesForClient, studyCreateInputSchemaV1 } from "@/lib/data-os/signal-study-api";
import { pool } from "@/lib/db";
import { loadSignalWorkspaceContextForTopics, topicError, topicResponse } from "../topics/_lib";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
type Context = { params: Promise<{ workspaceId: string }> };

async function access(context: Context) {
  const { workspaceId } = await context.params;
  if (!isSignalListeningEnabled()) return { response: topicResponse({ error: "listening_not_enabled" }, 404) } as const;
  const loaded = await loadSignalWorkspaceContextForTopics(workspaceId);
  if ("response" in loaded) return { response: loaded.response } as const;
  return {
    access: { database: pool, workspace_id: workspaceId, actor_user_id: loaded.session.appUser.id },
    editor: canApproveAnalysis(loaded.session.appUser.primaryRole),
    team: readsWholeListeningSetup(loaded.session.appUser),
    organization: loaded.workspace.organizationId,
    brandId: loaded.workspace.subject.type === "brand" ? loaded.workspace.subject.id : null
  } as const;
}

/** The studies of the brand, newest first, without their full result. */
export async function GET(request: Request, context: Context) {
  const resolved = await access(context);
  if ("response" in resolved) return resolved.response;
  if (new URL(request.url).searchParams.has("view")) return Response.json({ error: "invalid_view" }, { status: 422 });
  try {
    const team = teamStudyRead(request, resolved.access.workspace_id, resolved.team);
    const result = await readSignalStudiesV1({...resolved.access,include_language:team});
    if (!team) {
      result.studies = await publishedStudyRows(pool, {
        workspace: resolved.access.workspace_id, organization: resolved.organization, brand: resolved.brandId,
      }, result.studies);
      return topicResponse(clientFields("GET studies", finishedStudiesForClient(result.studies)));
    }
    // `latest` tells the page to keep reading while a study is still working.
    let book_quote = null;
    const guidedEnabled = await featureEnabled("studies",resolved.organization);
    if (result.can_run && guidedEnabled) {
      try { book_quote = studyBookEstimate(recipe,process.env); } catch { /* Keep existing studies readable. */ }
    }
    const visible=teamStudies(result);
    const {access,brandId,organization}=resolved;
    const editions=new Map(brandId && resolved.editor && result.last_completed ?
      (await availableStudies(pool,{workspace:access.workspace_id,brand:brandId,organization,actor:access.actor_user_id,team:true}))
        .map(entry=>[entry.id,entry.published?"published":"ready"] as const):[]);
    const studies=visible.studies.map(row=>({...row,edition:editions.get(row.id)}));
    return topicResponse({ ...visible, studies, default_language:result.default_language, guidedEnabled, book_available: !!book_quote,
      latest:visible.studies.find(study => study.status === "queued" || (study.status === "running" && study.step!=="plan_ready")) ?? null });
  }
  catch (error) { return topicError(error, "studies_unavailable"); }
}

/** Creates a study with a spending cap. It runs on its own from there. */
export async function POST(request: Request, context: Context) {
  const resolved = await access(context);
  if ("response" in resolved) return resolved.response;
  if (previewRequested(request, (await context.params).workspaceId)) return Response.json({ error: "forbidden" }, { status: 403 });
  if (new URL(request.url).searchParams.has("view")) return Response.json({ error: "invalid_view" }, { status: 422 });
  if (!resolved.team) return topicResponse({ error: "studies_forbidden" }, 403);
  try {
    const { engagement, ...input } = studyCreateInputSchemaV1.parse(await request.json());
    // A study that names a brief is checked against it before the study exists:
    // the brief must be of this brand, the revision must exist, and only the team ties the two.
    const brief = engagement ? await briefOfStudy(resolved, engagement) : null;
    if (brief && "response" in brief) return brief.response;
    const {guided,book_estimate,...options}=input;
    if (guided && !await featureEnabled("studies",resolved.organization)) return topicResponse({error:"study_unavailable"},404);
    if (guided && (studyBookEstimate(recipe,process.env).total <= 0 || book_estimate !== undefined))
      return topicResponse({error:"study_quote_changed"},409);
    const ceiling=process.env.NOISIA_STUDY_CAP_MICRO_USD;
    const created = await requestSignalStudyV1({ ...resolved.access, ...options,
      language:options.language ?? brief?.language, quoteCountries: brief?.quoteCountries,
      ...(ceiling===undefined?{}:{cap_micro_usd:Number(ceiling)}),
      ...(guided ? {template:{...recipe,author:{...recipe.author,...(brief?.context?{brief:brief.context}:{})}}}:{} ) });
    const linked = brief ? await linkStudyToBrandEngagementV1({ ...brief.scope, study_id: created.study_id, brief_revision: brief.revision })
      .then(() => true, () => false) : null;
    // The study exists but is not tied to its brief. Answering as a server failure keeps the form's
    // attempt and its key: Retry sends the same request, the study is replayed, not created twice, and the link is tried again.
    if (linked === false) return topicResponse({ error: "engagement_link_failed", study_id: created.study_id }, 503);
    return topicResponse({ contract_version: "signal-study-created-v1", ...created, ...(linked === null ? {} : { engagement_linked: true }) }, 202);
  } catch (error) { return topicError(error, "study_rejected"); }
}

async function briefOfStudy(
  resolved: { access: { actor_user_id: string; database: typeof pool }; brandId: string | null },
  engagement: { id: string; revision: number }
) {
  if (!resolved.brandId) return { response: topicResponse({ error: "engagement_not_found" }, 404) } as const;
  const scope = { database: resolved.access.database, brand_id: resolved.brandId, actor_user_id: resolved.access.actor_user_id, engagement_id: engagement.id };
  const loaded = await loadBrandEngagementV1(scope);
  // The approval of the brief does not hold the study back. The revision has to be the approved one or the one on screen
  // now, and an archived brief starts nothing.
  const allowed = brandBriefRevisionForStudyV1(loaded.engagement, engagement.revision);
  if (allowed !== "ok") return { response: topicResponse({ error: allowed }, 409) } as const;
  const answers=loaded.revisions.find(row=>row.revision===engagement.revision)?.answers;
  const objective=String(answers?.decision??"").trim().slice(0,600);
  const questions=[answers?.business_question,answers?.research_question,answers?.recurring_questions]
    .flatMap(value=>typeof value==="string" && value.trim()?[value.trim().slice(0,400)]:[]);
  return { scope, revision: engagement.revision,language:studyBriefLanguage(answers),quoteCountries:studyQuoteMarkets(answers),context:questions.length?{objective:objective||questions[0],questions}:null } as const;
}
