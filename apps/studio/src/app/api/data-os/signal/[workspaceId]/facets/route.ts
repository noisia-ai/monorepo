import { readerViews, validReaderView, teamReader } from "@/lib/data-os/client-reader";
import { operationView } from "@/lib/api/operation-view";
import { signalReaderResponse } from "@/lib/data-os/signal-reader-payload";
import { loadSignalWorkspaceContextForTopics } from "../topics/_lib";
import {
  loadMentionFacetsAvailabilityV1,
  loadMentionFacetsStatusForActorV1,
  loadMentionFacetBrowserForActorV1,
  overrideMentionFacetsForActorV1,
  requestMentionFacetsForActorV1,
  confirmMentionFacetsForActorV1,
  SignalLabelingError,
} from "@/lib/data-os/signal-mention-facets";
import { z } from "zod";
import { loadSignalWorkspaceModuleContext } from "../../../_lib/load";
import { signalModuleServingEtagSeedV1 } from "@/lib/data-os/signal-module-serving-scope";
import {
  loadSignalFacetsV1,
  parseSignalApiFilterV1,
  signalBackendErrorResponse,
  signalJsonResponse,
} from "@/lib/data-os/signal-workspace-serving";

async function getServingFacets(
  request: Request,
  context: { params: Promise<{ workspaceId: string }> },
) {
  const { workspaceId } = await context.params;
  const loaded = await loadSignalWorkspaceModuleContext(
    workspaceId,
    "brand-monitoring",
    request,
  );
  if ("response" in loaded) return loaded.response;
  try {
    const filter = parseSignalApiFilterV1(
      new URL(request.url).searchParams,
      loaded.workspace.timezone,
    );
    const payload = await loadSignalFacetsV1({
      workspace: loaded.workspace,
      readScope: loaded.readScope,
      filter,
      isInternalUser: loaded.isInternalUser,
    });
    const servingScope =
      loaded.servingScope.rollout_mode === "governed"
        ? await loaded.finalizeServingScope(filter)
        : null;
    const etagSeed = `${payload.filters_hash}:${JSON.stringify(payload.facets)}`;
    return signalJsonResponse(
      request,
      servingScope ? { ...payload, serving_scope: servingScope } : payload,
      { contract: "GET facets",
        team: loaded.isInternalUser,
        etagSeed: signalModuleServingEtagSeedV1(etagSeed, servingScope),
        state: "fresh",
      },
    );
  } catch (error) {
    return signalBackendErrorResponse(error);
  }
}

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };
const requestSchema = z
  .object({
    idempotency_key: z.string(),
    budget_micro_usd: z.number().int().nonnegative().nullable().optional(),
    cap_micro_usd: z.number().int().nonnegative().nullable().optional(),
    full_recalculation: z.boolean().optional(),
  })
  .strict();
function errorResponse(error: unknown) {
  if (error instanceof Error && error.message === "facets_forbidden") return Response.json({error:"facets_forbidden"},{status:403,headers});
  return Response.json(
    {
      error:
        error instanceof SignalLabelingError
          ? error.code
          : error instanceof Error && error.message === "population_read_busy" ? "population_read_busy" : "facets_unavailable",
    },
    {
      status: error instanceof SignalLabelingError ? error.status : 503,
      headers,
    },
  );
}
export async function GET(
  request: Request,
  context: { params: Promise<{ workspaceId: string }> },
) {
  const views = new URL(request.url).searchParams.getAll("view");
  if (!readerViews.facets.some(value => value === views[0]))
    return getServingFacets(request, context);
  const loaded = await loadSignalWorkspaceContextForTopics(
    (await context.params).workspaceId,
  );
  if ("response" in loaded) return loaded.response;
  if (!validReaderView(request, "facets"))
    return Response.json({ error: "facets_filter_invalid" }, { status: 400, headers });
  if (!teamReader(request, loaded.session.appUser, loaded.workspace.id))
    return Response.json({ error: "facets_forbidden" }, { status: 403, headers });
  try {
    const query = new URL(request.url).searchParams;
    if (query.get("view") === "mentions") {
      const parsed = z.object({ dimension: z.enum(["status","relevance","entities","salience","voice","act","spam_or_bot","language","asunto"]).optional(),
        value:z.string().max(200).optional(),root_id:z.string().uuid().optional(),cursor:z.string().uuid().optional(),limit:z.coerce.number().int().min(1).max(100).optional()
      }).safeParse(Object.fromEntries([...query].filter(([key]) => key !== "view")));
      if (!parsed.success) return Response.json({error:"facets_filter_invalid"},{status:400,headers});
      return Response.json(await loadMentionFacetBrowserForActorV1({workspace_id:loaded.workspace.id,
        actor_user_id:loaded.session.appUser.id,...parsed.data}, request.signal), { headers });
    }
    const status = await loadMentionFacetsStatusForActorV1({
        workspace_id: loaded.workspace.id,
        actor_user_id: loaded.session.appUser.id,
      }, request.signal);
    const availability = await loadMentionFacetsAvailabilityV1(loaded.workspace.id);
    const { latest } = status;
    return Response.json({
      contract_version: status.contract_version, counts: status.counts, pending: status.pending,
      entity_context_digest: status.entity_context_digest, stale_count: status.stale_count,
      affected_mode: status.affected_mode, enabled: availability.enabled, provider_available: availability.provider_available,
      latest: latest && { id: latest.id, status: latest.status, counts: latest.counts,
        waiting_full_confirmation: latest.waiting_full_confirmation, error_code: latest.error_code }
    }, { headers });
  } catch (error) { return errorResponse(error); }
}
export async function POST(
  request: Request,
  context: { params: Promise<{ workspaceId: string }> },
) {
  const loaded = await loadSignalWorkspaceContextForTopics(
    (await context.params).workspaceId,
  );
  if ("response" in loaded) return loaded.response;
  if (new URL(request.url).searchParams.has("view")) return Response.json({ error: "invalid_view" }, { status: 422 });
  const raw = await request.json().catch(() => null);
  const confirmation = z
    .object({
      confirm_run_id: z.string().uuid(),
      entity_context_digest: z.string().regex(/^sha256:[a-f0-9]{64}$/u),
    })
    .strict()
    .safeParse(raw);
  if (confirmation.success) {
    try {
      return signalReaderResponse(request, loaded, "POST facets", operationView(await confirmMentionFacetsForActorV1({
          workspace_id: loaded.workspace.id,
          actor_user_id: loaded.session.appUser.id,
          run_id: confirmation.data.confirm_run_id,
          entity_context_digest: confirmation.data.entity_context_digest,
        }))
      );
    } catch (error) {
      return errorResponse(error);
    }
  }
  const body = requestSchema.safeParse(raw);
  if (!body.success)
    return Response.json(
      { error: "facets_request_invalid" },
      { status: 400, headers },
    );
  try {
    return signalReaderResponse(request, loaded, "POST facets", operationView(await requestMentionFacetsForActorV1({
        workspace_id: loaded.workspace.id,
        actor_user_id: loaded.session.appUser.id,
        ...body.data,
      })),
      202
    );
  } catch (error) {
    return errorResponse(error);
  }
}

export async function PATCH(request: Request, context: {params:Promise<{workspaceId:string}>}) {
  const loaded = await loadSignalWorkspaceContextForTopics((await context.params).workspaceId);
  if ("response" in loaded) return loaded.response;
  if (new URL(request.url).searchParams.has("view")) return Response.json({ error: "invalid_view" }, { status: 422 });
  const body = z.object({overrides:z.array(z.object({root_id:z.string().uuid(),
    dimension:z.enum(["entities","unrelated_reason","voice","act","spam_or_bot","language","asunto"]),value:z.unknown()}).strict()).min(1).max(500)}).strict()
    .safeParse(await request.json().catch(()=>null));
  if (!body.success) return Response.json({error:"facets_override_invalid"},{status:400,headers});
  try { return signalReaderResponse(request, loaded, "PATCH facets", await overrideMentionFacetsForActorV1({workspace_id:loaded.workspace.id,
    actor_user_id:loaded.session.appUser.id,overrides:body.data.overrides.map(p=>({...p,value:p.value}))})); }
  catch(error) {
    const code = error instanceof Error ? error.message : "";
    if (code === "facets_forbidden") return Response.json({error:code},{status:403,headers});
    if (["facets_override_invalid","facets_override_contradiction","unknown_entity_id","entity_kind_mismatch","duplicate_entity_id","language_required"].includes(code)
      || error instanceof z.ZodError) return Response.json({error:"facets_override_invalid"},{status:422,headers});
    return errorResponse(error);
  }
}
