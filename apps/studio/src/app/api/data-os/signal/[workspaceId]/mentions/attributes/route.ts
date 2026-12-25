import { signalReaderResponse, validReaderView } from "@/lib/data-os/signal-reader-payload";
import { loadSignalWorkspaceMentionAttributeOptionsV1 } from "@noisia/db";

import { allowImportedSignalFallbackV1 } from "@/lib/data-os/signal-imported-serving";
import { nativeMentionsErrorResponseV1 } from "@/lib/data-os/signal-workspace-mentions-native";
import { pool } from "@/lib/db";
import { loadSignalWorkspaceContextForTopics } from "../../topics/_lib";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** What the country and relevance filters of the mention list can offer for this brand. Null when it has no map to read them from. */
export async function GET(request: Request, context: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await context.params;
  const scoped = await loadSignalWorkspaceContextForTopics(workspaceId);
  if ("response" in scoped) {
    scoped.response?.headers.set("Cache-Control", "private, no-store");
    return scoped.response;
  }
  if (!validReaderView(request, "mentions/attributes")) return Response.json({ error: "invalid_view" }, { status: 422 });
  try {
    // The options carry the brand's own markets too: they are read with the rest, where the reader's right is checked.
    return signalReaderResponse(request, scoped, "GET mentions/attributes", { options: await loadSignalWorkspaceMentionAttributeOptionsV1({ database: pool, workspace_id: scoped.workspace.id,
      actor_user_id: scoped.session.appUser.id, imported_fallback: allowImportedSignalFallbackV1(scoped.workspace) }) });
  } catch (error) { return nativeMentionsErrorResponseV1(error); }
}
