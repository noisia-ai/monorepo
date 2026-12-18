import { prepareTaxonomyPacketStoreV1, readTaxonomyInsightsStoreV1 } from "@noisia/db/signal-taxonomy-insights";
import { pool } from "@/lib/db";
import type { SignalOperationalReadScopeV1 } from "./signal-operational-read-scope";
import { requireOperationalCorpus, type ResolvedSignalWorkspace } from "./signal-workspace";

export async function prepareSignalTaxonomyInsightPacketV1(workspace: ResolvedSignalWorkspace) {
  return prepareTaxonomyPacketStoreV1(pool, requireOperationalCorpus(workspace), workspace);
}

export async function loadSignalTaxonomyInsightsV1(workspaceId: string, options: {
  includeInternalContextRefs?: boolean;
  readScope: SignalOperationalReadScopeV1;
}) {
  const scope = options.readScope;
  if (scope.workspace.id !== workspaceId || !(scope.visibleSource === "governed_population" ? scope.population : scope.legacyCorpus))
    throw Error("taxonomy_scope_unavailable");
  return readTaxonomyInsightsStoreV1(pool, workspaceId, options);
}
