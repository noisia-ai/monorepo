import { loadSignalWorkspaceMentionAttributeOptionsV1 } from "@noisia/db";

import { allowImportedSignalFallbackV1 } from "@/lib/data-os/signal-imported-serving";
import { nativeMentionsErrorResponseV1 } from "@/lib/data-os/signal-workspace-mentions-native";
import { signalBrandCountryCodesV1 } from "@/components/signal-v2/signal-mention-attribute-choice";
import { pool } from "@/lib/db";
import { loadSignalWorkspaceContextForTopics, topicResponse } from "../../topics/_lib";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** What the country and relevance filters of the mention list can offer for this brand. Null when it has no map to read them from. */
export async function GET(_request: Request, context: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await context.params;
  const scoped = await loadSignalWorkspaceContextForTopics(workspaceId);
  if ("response" in scoped) {
    scoped.response?.headers.set("Cache-Control", "private, no-store");
    return scoped.response;
  }
  try {
    const options = await loadSignalWorkspaceMentionAttributeOptionsV1({ database: pool, workspace_id: scoped.workspace.id,
      actor_user_id: scoped.session.appUser.id, imported_fallback: allowImportedSignalFallbackV1(scoped.workspace) });
    // The brand's own markets, so the control can offer them first: a brand heard in a hundred countries is asked about
    // three. Read after the options, which is where the reader's right to this workspace is checked.
    const brand = options ? (await pool.query<{ countries: string[] | null }>(`SELECT brand.countries::text[] countries FROM signal_workspaces workspace
      JOIN brands brand ON brand.id=workspace.brand_id WHERE workspace.id=$1::uuid`, [scoped.workspace.id])).rows[0]?.countries ?? [] : [];
    return topicResponse({ options, brand_countries: signalBrandCountryCodesV1(brand) });
  } catch (error) { return nativeMentionsErrorResponseV1(error); }
}
