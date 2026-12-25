import { teamReader, clientFields } from "@/lib/data-os/client-reader";
import { z } from "zod";

import {
  SIGNAL_MONTHLY_INSIGHT_MAX_BUDGET_USD,
  SIGNAL_MONTHLY_INSIGHT_MODEL_VERSION,
  SIGNAL_MONTHLY_INSIGHT_PROMPT_VERSION,
  SIGNAL_MONTHLY_INSIGHT_METRIC_GROUP_KEY,
  signalFiltersHashV1,
  signalMonthlyInsightIdempotencyKeyV1,
  type SignalMonthlyInsightJobDataV1
} from "@noisia/query-engine";
import { forbidden, unauthorized, validationError } from "@/lib/api/responses";
import { readMonthlyInsightRun } from "@noisia/db/monthly-insight-run";
import { canManageCorpus, isInternalRole } from "@/lib/auth/roles";
import { getAuthenticatedAppUser } from "@/lib/auth/session";
import { pool } from "@/lib/db";
import { getSignalOutputForUser } from "@/lib/data/signal";
import { resolveLegacyOutputSignalWorkspaceForUser } from "@/lib/data-os/signal-workspace";
import { enqueueSignalMonthlyInsights } from "@/lib/queue/data-os";
import { prepareSignalMonthlyInsightPacketV1 } from "@/lib/signal-v2/brand-monitoring";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const requestSchema = z.object({
  budget_cap_usd: z.number().positive().max(SIGNAL_MONTHLY_INSIGHT_MAX_BUDGET_USD).default(2)
});

export async function GET(
  _request: Request,
  context: { params: Promise<{ outputId: string }> }
) {
  const access = await resolveAccess(context);
  if ("response" in access) return access.response;
  if (new URL(_request.url).searchParams.has("view")) return Response.json({ error: "invalid_view" }, { status: 422 });
  const latest = await readMonthlyInsightRun(pool, access.workspace.id, SIGNAL_MONTHLY_INSIGHT_METRIC_GROUP_KEY);
  const team = isInternalRole(access.session.appUser.primaryRole);
  return Response.json(
    clientFields("GET signal-v2/[outputId]/monthly-insights", { ok: true, run: latest && (team ? latest : { status: latest.status }) }, teamReader(_request, access.session.appUser)),
    { headers: { "Cache-Control": "private, no-store" } }
  );
}

export async function POST(
  request: Request,
  context: { params: Promise<{ outputId: string }> }
) {
  const access = await resolveAccess(context, true);
  if ("response" in access) return access.response;
  const parsed = requestSchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return validationError(parsed.error);

  try {
    const packet = await prepareSignalMonthlyInsightPacketV1(access.workspace);
    const filter = {
      contract_version: "signal-backend-v1" as const,
      date_range: { start: packet.window.start, end: packet.window.end },
      timezone: packet.timezone,
      granularity: "day" as const,
      dimensions: {}
    };
    const filtersHash = signalFiltersHashV1(filter);
    const dataWatermarkHash = packet.candidate_hash;
    const idempotencyKey = signalMonthlyInsightIdempotencyKeyV1({
      workspace_id: packet.workspace_id,
      study_corpus_id: packet.study_corpus_id,
      filters_hash: filtersHash,
      data_watermark_hash: dataWatermarkHash,
      candidate_hash: packet.candidate_hash,
      prompt_version: SIGNAL_MONTHLY_INSIGHT_PROMPT_VERSION,
      model_version: SIGNAL_MONTHLY_INSIGHT_MODEL_VERSION
    });
    const data: SignalMonthlyInsightJobDataV1 = {
      contract_version: "signal-monthly-insight-job-v1",
      output_id: access.outputId,
      requested_by_user_id: access.session.appUser.id,
      packet,
      filters_hash: filtersHash,
      data_watermark_hash: dataWatermarkHash,
      idempotency_key: idempotencyKey,
      budget_cap_usd: parsed.data.budget_cap_usd,
      prompt_version: SIGNAL_MONTHLY_INSIGHT_PROMPT_VERSION,
      model_version: SIGNAL_MONTHLY_INSIGHT_MODEL_VERSION
    };
    const existing = await readMonthlyInsightRun(pool, access.workspace.id, SIGNAL_MONTHLY_INSIGHT_METRIC_GROUP_KEY, idempotencyKey);
    if (existing?.status === "completed") {
      return Response.json({ ok: true, reused: true, run: existing });
    }
    const job = await enqueueSignalMonthlyInsights(
      data,
      idempotencyKey.replaceAll(":", "-")
    );
    return Response.json({
      ok: true,
      reused: false,
      job_id: String(job.id),
      run: existing ?? {
        status: "queued",
        window: packet.window
      }
    }, { status: 202 });
  } catch {
    return Response.json({
      error: "monthly_insights_failed",
      message: "Unable to queue monthly insights."
    }, { status: 500 });
  }
}

async function resolveAccess(
  context: { params: Promise<{ outputId: string }> },
  requireManagement = false
) {
  const session = await getAuthenticatedAppUser();
  if (!session) return { response: unauthorized() } as const;
  if (requireManagement && !canManageCorpus(session.appUser.primaryRole)) {
    return { response: forbidden() } as const;
  }
  const { outputId } = await context.params;
  const output = await getSignalOutputForUser(session.appUser, outputId);
  if (!output) {
    return {
      response: Response.json(
        { error: "not_found", message: "Signal output not found." },
        { status: 404 }
      )
    } as const;
  }
  const workspace = await resolveLegacyOutputSignalWorkspaceForUser(session.appUser, outputId);
  if (!workspace) {
    return {
      response: Response.json(
        { error: "workspace_not_found", message: "Signal workspace is not mapped." },
        { status: 404 }
      )
    } as const;
  }
  return { session, outputId, workspace } as const;
}
