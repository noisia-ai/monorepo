import { teamReader, clientFields } from "@/lib/data-os/client-reader";
import { signalReaderResponse } from "@/lib/data-os/signal-reader-payload";
import { operationResponse } from "@/lib/api/operation-view";
import { signalTopicCommandSchemaV1 } from "@noisia/query-engine";
import { z } from "zod";
import { loadNativeTopicSelectionV1, selectNativeTopicSignalV1 } from "@/lib/data-os/signal-workspace-topics-native";
import { loadSignalWorkspaceContextForTopics,
  topicError, topicResponse } from "../../_lib";
import { loadTopicCommandContext, setSignalTopicLifecycleProductV1,
  startSignalTopicCatalogExecutionProductV1 } from "@/lib/data-os/signal-topics-management";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const selectionSchema = z.object({ action: z.literal("select_signal"), selected: z.boolean(),
  expected_selection_revision: z.number().int().nonnegative(), expected_definition_revision: z.number().int().positive(),
  expected_definition_digest: z.string().regex(/^sha256:[0-9a-f]{64}$/), generation_id: z.string().uuid().nullable(),
  idempotency_key: z.string().min(8).max(200) }).strict();

export async function GET(request: Request, context: { params: Promise<{ workspaceId: string; termKey: string }> }) {
  const { workspaceId, termKey } = await context.params;
  const loaded = await loadSignalWorkspaceContextForTopics(workspaceId);
  if ("response" in loaded) return loaded.response;
  if (new URL(request.url).searchParams.has("view")) return Response.json({ error: "invalid_view" }, { status: 422 });
  const key = new URL(request.url).searchParams.get("idempotency_key") ?? undefined;
  if (key !== undefined && (key.length < 8 || key.length > 200)) return topicResponse({ error: "topic_command_invalid" }, 422);
  try { return signalReaderResponse(request, loaded, "GET topics/[termKey]/commands", await loadNativeTopicSelectionV1({ workspace_id: workspaceId, actor_user_id: loaded.session.appUser.id, timezone: loaded.workspace.timezone }, termKey, key)); }
  catch (error) { return topicError(error, "topic_selection_unavailable"); }
}

export async function POST(request: Request, context: { params: Promise<{ workspaceId: string; termKey: string }> }) {
  const { workspaceId, termKey } = await context.params;
  const loaded = await loadSignalWorkspaceContextForTopics(workspaceId);
  if ("response" in loaded) return loaded.response;
  if (new URL(request.url).searchParams.has("view")) return Response.json({ error: "invalid_view" }, { status: 422 });
  let command, reference: unknown;
  try {
    const body = await request.json();
    if (body?.action === "select_signal") {
      const input = selectionSchema.parse(body);
      if (request.headers.get("Idempotency-Key") !== input.idempotency_key) return topicResponse({ error: "topic_command_invalid" }, 422);
      try {
        const selection = { selected: input.selected, expected_selection_revision: input.expected_selection_revision,
          expected_definition_revision: input.expected_definition_revision, expected_definition_digest: input.expected_definition_digest,
          generation_id: input.generation_id, idempotency_key: input.idempotency_key };
        return signalReaderResponse(request, loaded, "POST topics/[termKey]/commands", await selectNativeTopicSignalV1({ workspace_id: workspaceId,
          actor_user_id: loaded.session.appUser.id, timezone: loaded.workspace.timezone }, termKey, selection));
      } catch (error) { return topicError(error, "topic_selection_rejected"); }
    }
    if ("embedding_cost_cap_micro_usd" in body) throw new Error("topic_command_invalid");
    reference = body.embedding_reference;
    delete body.embedding_reference;
    command = signalTopicCommandSchemaV1.parse(body);
  }
  catch { return topicResponse({ error: "topic_command_invalid", message: "The topic command is invalid." }, 422); }
  try {
    const { management: latest, limit } = await loadTopicCommandContext({
      workspace: loaded.workspace,
      actor: loaded.session.appUser
    });
    if (!latest.topics.some((topic) => topic.term_key === termKey)) {
      return topicResponse({ error: "topic_not_found", message: "The topic is not available." }, 404);
    }
    if (command.action === "archive" || command.action === "restore") {
      return signalReaderResponse(request, loaded, "POST topics/[termKey]/commands", await setSignalTopicLifecycleProductV1({
        workspace: loaded.workspace, actor: loaded.session.appUser,
        idempotencyKey: command.idempotency_key, termKey,
        lifecycle: command.action === "archive" ? "archived" : "draft",
        expectedDefinitionRevision: command.expected_definition_revision,
        expectedDefinitionDigest: command.expected_definition_digest
      }));
    }
    const intent = command.action === "follow"
      || (command.action === "retry" && latest?.execution?.intent === "publish")
      ? "publish"
      : "search";
    const topic = latest.topics.find((item) => item.term_key === termKey)!;
    const retriesArchivedReplacement = command.action === "retry" && topic.lifecycle === "archived"
      && latest.active_profile_id !== null && latest.profile?.id !== latest.active_profile_id;
    const publishWhenReady = command.action === "retry" && intent === "search"
      ? latest.execution?.publish_when_ready === true || retriesArchivedReplacement
      : undefined;
    const paid = intent === "search" && latest.embedding_preflight.requires_paid_call;
    if (paid && (!latest.embedding_reference || reference !== latest.embedding_reference)) {
      return topicResponse({ error: "topic_embedding_preflight_failed" }, 409);
    }
    return operationResponse(clientFields("POST topics/[termKey]/commands", await startSignalTopicCatalogExecutionProductV1({
      workspace: loaded.workspace, actor: loaded.session.appUser,
      idempotencyKey: command.idempotency_key, intent,
      publishWhenReady,
      embeddingCostCapMicroUsd: paid ? limit : undefined
    }), teamReader(request, loaded.session.appUser, loaded.workspace.id)), 202);
  } catch (error) {
    return topicError(error, "topic_command_rejected");
  }
}
