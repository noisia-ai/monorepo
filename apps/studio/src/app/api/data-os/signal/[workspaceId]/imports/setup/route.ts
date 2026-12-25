import { teamReader, clientFields } from "@/lib/data-os/client-reader";
import { after } from "next/server";
import { loadSignalWorkspaceContextForImport } from "@/app/api/data-os/_lib/load-import";
import { validateWorkspaceManualImportSetupInputV1 } from "@/lib/data-os/workspace-manual-import-contract";
import {
  loadWorkspaceManualImportSetupProductV1,
  prepareWorkspaceManualImportInTransactionV1,
  WorkspaceManualImportSetupError
} from "@/lib/data-os/workspace-manual-import-setup";

export const runtime = "nodejs";
export const maxDuration = 60;
const headers = { "Cache-Control": "private, no-store" };

export async function GET(_request: Request, context: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await context.params;
  const loaded = await loadSignalWorkspaceContextForImport(workspaceId);
  if ("response" in loaded) return loaded.response;
  if (new URL(_request.url).searchParams.has("view")) return Response.json({ error: "invalid_view" }, { status: 422 });
  try {
    return Response.json(clientFields("GET imports/setup", await loadWorkspaceManualImportSetupProductV1({
      workspace: loaded.workspace, actor: loaded.session.appUser, access: "manual-import" }), teamReader(_request, loaded.session.appUser, loaded.workspace.id)), { headers });
  } catch { return rejected("manual_import_setup_unavailable", 503); }
}

export async function POST(request: Request, context: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await context.params;
  const loaded = await loadSignalWorkspaceContextForImport(workspaceId);
  if ("response" in loaded) return loaded.response;
  if (new URL(request.url).searchParams.has("view")) return Response.json({ error: "invalid_view" }, { status: 422 });
  const idempotencyKey = request.headers.get("Idempotency-Key")?.trim() ?? "";
  if (idempotencyKey.length < 8 || idempotencyKey.length > 500) return rejected("idempotency_key_required", 400);
  let input;
  try { input = validateWorkspaceManualImportSetupInputV1(await request.json()); }
  catch { return rejected("invalid_manual_import_setup", 422); }
  try {
    const setup=await prepareWorkspaceManualImportInTransactionV1({
      workspace: loaded.workspace, actor: loaded.session.appUser, access: "manual-import", idempotencyKey, input
    });
    // Rights can arrive after approval. Check the current operator’s process grant again under lock.
    if (loaded.session.appUser.userType==="noisia_internal" && process.env.NOISIA_AGENT_SOURCES_ENABLED==="true") {
      const actor=loaded.session.appUser.id;
      after(async () => {
      try {
        const {sourcesEnabled,prepareApprovedSources,proposeApprovedSources}=await import("@/lib/agent-tools/approved-sources");
        if(sourcesEnabled()){
          const {pool}=await import("@/lib/db");
          const {pendingSourceApproval,retryApprovedSourcesV1}=await import("@noisia/db");
          const pending=await pendingSourceApproval(pool,workspaceId,actor);
          if(pending) await retryApprovedSourcesV1({...pending,database:pool,actor_user_id:actor,prepareSources:prepareApprovedSources,proposeSources:proposal=>proposeApprovedSources(proposal)});
        }
      } catch { console.warn("approved_source_preparation_pending"); }
      });
    }
    return Response.json(clientFields("POST imports/setup", setup, teamReader(request, loaded.session.appUser, loaded.workspace.id)),{headers});
  } catch (error) {
    if (error instanceof WorkspaceManualImportSetupError) {
      // What still blocks the plan is told in its own codes: the screen words them, and they carry no private data.
      return Response.json({ error: error.code, ...(error.blockers.length ? { blockers: [...new Set(error.blockers.map(blocker => blocker.split(":")[0]!))] } : {}) },
        { status: error.status, headers });
    }
    if (error instanceof Error && error.message.startsWith("Idempotency-Key")) return rejected("idempotency_conflict", 409);
    if (error instanceof Error && /unauthorized/u.test(error.message)) return rejected("forbidden", 403);
    return rejected("manual_import_setup_rejected", 409);
  }
}

function rejected(error: string, status: number) { return Response.json({ error }, { status, headers }); }
