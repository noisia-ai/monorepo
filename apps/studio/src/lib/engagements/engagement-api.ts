import { BrandCallTranscriptError, BrandClientAccessError, BrandEngagementError, BrandIntakeAgentError, SignalLabelingError } from "@noisia/db";

import { AnthropicCallError, anthropicErrorStatus } from "@/lib/anthropic/messages";
import { clientFields } from "../data-os/client-reader";
import type { ClientContract } from "../data-os/client-contracts";
import { forbidden, unauthorized } from "@/lib/api/responses";
import { getAuthenticatedAppUser } from "@/lib/auth/session";
import { BrandOsProposalError } from "@/lib/engagements/brand-os-proposal-service";
import { briefAnswerIssues, currentBriefTemplate,briefTemplateFor } from "@/lib/engagements/brief";
import { TranscriptIntakeError } from "@/lib/engagements/transcript-intake-service";
import { TranscriptStorageError } from "@/lib/engagements/transcript-storage";
import { TranscriptUploadError } from "@/lib/engagements/transcript-upload-service";
import { appSessionAudience } from "@/lib/navigation/app-navigation";

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu;

/**
 * Who is calling an engagement route. Only the Noisia team gets through; the
 * database functions check the same thing again on their side.
 */
export async function engagementActor(params: Promise<{ id: string; engagementId?: string }>) {
  const session = await getAuthenticatedAppUser();
  if (!session) return { response: unauthorized("/brands") } as const;
  if (appSessionAudience(session.appUser) !== "team") return { response: forbidden() } as const;
  const { id, engagementId } = await params;
  if (!UUID.test(id) || (engagementId !== undefined && !UUID.test(engagementId))) return { response: notFound() } as const;
  return { actor: { brand_id: id.toLowerCase(), actor_user_id: session.appUser.id }, engagementId: engagementId?.toLowerCase() } as const;
}

/**
 * Who is calling a route of a call transcript. A transcript is uploaded before
 * its brand exists, so there is no brand to check here: only the Noisia team
 * gets through, and the database decides whose transcript it is.
 */
export async function transcriptActor(params?: Promise<{ transcriptId: string }>) {
  const session = await getAuthenticatedAppUser();
  if (!session) return { response: unauthorized("/brands") } as const;
  if (appSessionAudience(session.appUser) !== "team") return { response: forbidden() } as const;
  const transcriptId = params ? (await params).transcriptId : undefined;
  if (transcriptId !== undefined && !UUID.test(transcriptId)) return { response: notFound() } as const;
  return { actor: { actor_user_id: session.appUser.id }, transcriptId: transcriptId?.toLowerCase() } as const;
}

export function notFound() {
  return Response.json({ error: "not_found" }, { status: 404 });
}

/** The current template of a kind and the answers checked against it, or the response that refuses them. */
export function checkedBrief(kind: unknown, answers: unknown, version?:number) {
  const template = typeof kind === "string" ? (version?briefTemplateFor(kind,version):currentBriefTemplate(kind)) : null;
  if (!template) return { response: Response.json({ error: "engagement_kind_invalid" }, { status: 422 }) } as const;
  const issues = briefAnswerIssues(template, answers ?? {});
  if (issues.length > 0) {
    return { response: Response.json({ error: "engagement_brief_invalid", details: { fields: issues } }, { status: 422 }) } as const;
  }
  return { template } as const;
}

/** Runs the work; a refusal of the engagement, the transcript, the receipts, the listening setup or the provider comes back as its response instead of the value. */
export async function engagementValue<T>(work: () => Promise<T>) {
  try {
    return { value: await work() } as const;
  } catch (error) {
    if (error instanceof BrandEngagementError || error instanceof BrandIntakeAgentError || error instanceof SignalLabelingError
      || error instanceof BrandOsProposalError || error instanceof BrandCallTranscriptError || error instanceof TranscriptIntakeError
      || error instanceof TranscriptStorageError || error instanceof TranscriptUploadError || error instanceof BrandClientAccessError) {
      return { response: Response.json({ error: error.code }, { status: error.status }) } as const;
    }
    if (error instanceof AnthropicCallError) {
      // The key is a matter of configuration, not of the request; everything else is the provider's.
      return { response: Response.json({ error: error.code }, { status: anthropicErrorStatus(error) }) } as const;
    }
    throw error;
  }
}

/** The same, answered as JSON. */
export async function engagementResponse<T>(work: () => Promise<T>, status = 200, contract?: ClientContract) {
  const result = await engagementValue(work);
  if ("response" in result) return result.response;
  const payload = { data: result.value };
  return Response.json(contract ? clientFields(contract, payload) : payload, { status, headers: { "Cache-Control": "private, no-store" } });
}

export async function jsonBody(request: Request): Promise<Record<string, unknown>> {
  const body = await request.json().catch(() => null);
  return body && typeof body === "object" && !Array.isArray(body) ? body as Record<string, unknown> : {};
}
