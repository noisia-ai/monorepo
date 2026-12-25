import { teamReader, clientFields } from "@/lib/data-os/client-reader";
import { z } from "zod";

import { loadSignalWorkspaceContextForManagement } from "@/app/api/data-os/_lib/load";
import { loadSignalWorkspaceContextForImport } from "@/app/api/data-os/_lib/load-import";
import {
  discardSignalAcquisitionPlanDraftV1,
  loadSignalAcquisitionPlanProductV1,
  reconcileSignalAcquisitionPlanDraftV1,
  withSignalAcquisitionTransactionV1
} from "@/lib/data-os/signal-acquisition-plan";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const reconcile = z.object({
  expected_current_version: z.number().int().positive().nullable(),
  expected_brand_os_revision: z.number().int().positive().nullable()
}).strict();

const discard = z.object({
  action: z.literal("discard"),
  expected_draft_version: z.number().int().positive(),
  expected_draft_revision: z.number().int().nonnegative(),
  expected_draft_digest: z.string().regex(/^sha256:[0-9a-f]{64}$/),
}).strict();

export async function GET(_request: Request,context: { params: Promise<{ workspaceId: string }> }) {
  const loaded = await loadSignalWorkspaceContextForImport((await context.params).workspaceId);
  if ("response" in loaded) return loaded.response;
  if (new URL(_request.url).searchParams.has("view")) return Response.json({ error: "invalid_view" }, { status: 422 });
  try {
    const result = await loadSignalAcquisitionPlanProductV1({
      workspace: loaded.workspace,actor: loaded.session.appUser,access: "manual-import"
    });
    return Response.json(clientFields("GET acquisition-plan", {...result,content_revisions_enabled:process.env.NOISIA_MFP_ENABLED === "true"}, teamReader(_request, loaded.session.appUser, loaded.workspace.id)),{ headers: privateHeaders() });
  } catch { return rejected("acquisition_plan_unavailable"); }
}

export async function POST(request: Request,context: { params: Promise<{ workspaceId: string }> }) {
  const loaded = await managed(await context.params);
  if ("response" in loaded) return loaded.response;
  const key = idempotencyKey(request);
  if (!key) return missingKey();
  const parsed = z.union([reconcile,discard]).safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return invalid(parsed.error.flatten());
  const command = parsed.data;
  try {
    const result = await withSignalAcquisitionTransactionV1(async (queryable) => {
      const scope = { queryable,workspace: loaded.workspace,actor: loaded.session.appUser,idempotencyKey: key };
      if ("action" in command) return discardSignalAcquisitionPlanDraftV1({
        ...scope, expectedDraftVersion: command.expected_draft_version,
        expectedDraftRevision: command.expected_draft_revision, expectedDraftDigest: command.expected_draft_digest,
      });
      return reconcileSignalAcquisitionPlanDraftV1({ ...scope,
        expectedCurrentVersion: command.expected_current_version,
        expectedBrandOsRevision: command.expected_brand_os_revision });
    });
    return Response.json(result,{ headers: privateHeaders() });
  } catch { return rejected("action" in command ? "acquisition_plan_discard_rejected" : "acquisition_plan_reconcile_rejected"); }
}

async function managed(params: { workspaceId: string }) {
  const loaded = await loadSignalWorkspaceContextForManagement(params.workspaceId);
  if ("response" in loaded) return loaded;
  if (loaded.session.appUser.userType!=="noisia_internal") return {
    response: Response.json({ error: "forbidden",message: "Acquisition management requires an internal operator." },{ status: 403 })
  } as const;
  return loaded;
}
function privateHeaders() { return { "Cache-Control": "private, no-store" }; }
function idempotencyKey(request: Request) { const key=request.headers.get("Idempotency-Key")?.trim()??"";return key.length>=8&&key.length<=500?key:null; }
function missingKey(){return Response.json({error:"idempotency_key_required",message:"Idempotency-Key is required."},{status:400,headers:privateHeaders()});}
function invalid(details:unknown){return Response.json({error:"invalid_acquisition_command",message:"The acquisition command is invalid.",details},{status:422,headers:privateHeaders()});}
function rejected(code:string){return Response.json({error:code,message:"The acquisition operation could not be applied to the current workspace state."},{status:409,headers:privateHeaders()});}
