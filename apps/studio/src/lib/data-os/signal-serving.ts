import { readSignalReadiness } from "@noisia/db/studio-published-signal";
import { pool } from "@/lib/db";
import {
  REQUIRED_SIGNAL_DATA_REF_KEYS,
  SIGNAL_SERVING_CONTRACT_VERSION
} from "@/lib/signal/semantics";
import type { SignalServingReadiness } from "@/lib/data-os/signal-serving-assessment";

export {
  assessSignalServingReadiness,
  type SignalServingReadiness,
  type SignalServingReadinessAssessment,
  type SignalServingReadinessIssue
} from "@/lib/data-os/signal-serving-assessment";

export async function getSignalServingReadiness(args: {
  analysisId: string;
  snapshotId: string;
  outputId?: string | null;
  requireDataRefs?: boolean;
}): Promise<SignalServingReadiness> {
  const { counts, refRows } = await readSignalReadiness(pool, args);
  const present = Array.from(new Set(refRows.rows.map((row) => row.ref_key)));
  const missing = REQUIRED_SIGNAL_DATA_REF_KEYS.filter((key) => !present.includes(key));
  const refsEnforced = args.requireDataRefs ?? Boolean(args.outputId);
  const row = counts.rows[0];

  return {
    contractVersion: SIGNAL_SERVING_CONTRACT_VERSION,
    snapshotId: args.snapshotId,
    analysisId: args.analysisId,
    counts: {
      mentions: row?.mentions ?? 0,
      findings: row?.findings ?? 0,
      findingsWithEvidence: row?.findings_with_evidence ?? 0,
      synthesizedOpportunities: row?.synthesized_opportunities ?? 0,
      opportunities: row?.opportunities ?? 0,
      opportunitiesWithEvidence: row?.opportunities_with_evidence ?? 0,
      synthesizedActions: row?.synthesized_actions ?? 0,
      actions: row?.actions ?? 0,
      actionsWithEvidence: row?.actions_with_evidence ?? 0,
      citations: row?.citations ?? 0,
      citationLinks: row?.citation_links ?? 0,
      tags: row?.tags ?? 0,
      tagTerms: row?.tag_terms ?? 0,
      features: row?.features ?? 0,
      featureKeys: row?.feature_keys ?? 0,
      analysisArtifacts: row?.analysis_artifacts ?? 0,
      artifactsWithEvidenceGroups: row?.artifacts_with_evidence_groups ?? 0,
      findingArtifacts: row?.finding_artifacts ?? 0,
      findingArtifactsWithEvidence: row?.finding_artifacts_with_evidence ?? 0,
      artifactRelations: row?.artifact_relations ?? 0,
      structuredContextArtifacts: row?.structured_context_artifacts ?? 0,
      structuredContextSources: row?.structured_context_sources ?? 0
    },
    dataRefs: {
      required: REQUIRED_SIGNAL_DATA_REF_KEYS,
      present,
      missing,
      complete: missing.length === 0,
      enforced: refsEnforced
    }
  };
}
