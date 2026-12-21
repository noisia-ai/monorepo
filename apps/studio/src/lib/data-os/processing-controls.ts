import { resolveSignalWorkspaceForUser } from "@/lib/data-os/signal-workspace";
import { loadSignalTopicsManagementProductV1 } from "@/lib/data-os/signal-topics-management";
import { signalWorkspaceFeatureEnabledV1 } from "@noisia/db";
import { pool } from "@/lib/db";

export async function processingControls(actor: Parameters<typeof resolveSignalWorkspaceForUser>[0], workspaceId:string) {
  const scoped = await resolveSignalWorkspaceForUser(actor, { workspaceId: workspaceId });
  const [topics, massLabeling] = scoped ? await Promise.all([
    loadSignalTopicsManagementProductV1({ workspace: scoped, actor: actor }),
    signalWorkspaceFeatureEnabledV1({ queryable: pool, workspace_id: scoped.id, feature: "mass_labeling" }),
  ]) : [null, false];
  const showProcessing = Boolean(topics?.capabilities.can_view && topics.capabilities.can_request_processing && massLabeling);
  return {topics,showProcessing};
}
