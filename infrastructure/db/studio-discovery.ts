import type { Pool, QueryResultRow } from "pg";

type Reader = Pick<Pool, "query">;

export type RunRow = {
  artifact_id: string;
  packet_digest: string;
  discovery_run_digest: string;
  candidate_artifact_digest: string;
  packet_policy_version: string;
  packet_policy_digest: string;
  rights_digest: string;
  rights_valid_until: string | null;
  modeling_denominator: number;
  proposal_count: number;
  evidence_count: number;
  outlier_evidence_count: number;
  reference_seed: number;
  review_scope: string;
  registered_at: string;
  content: unknown;
  run_key: string;
};

export type DecisionRow = {
  id: string;
  proposal_artifact_id: string;
  proposal_key: string;
  decision_revision: number;
  state: "draft" | "finalized";
  internal_coherence: number | null;
  neighbor_distinction: number | null;
  human_nameability: number | null;
  strategic_utility: number | null;
  merge_needed: boolean | null;
  split_needed: boolean | null;
  convert_to_topic_contract_candidate: boolean | null;
  none_acceptable: boolean | null;
  notes: string | null;
  decision_digest: string;
  reviewed_at: string;
};

export type ProposalListRow = DecisionRow & {
  proposal_key: string;
  title: string;
  position: number;
  content: unknown;
  reviewed: boolean;
};

export type ProposalDetailRow = {
  packet_artifact_id: string;
  packet_digest: string;
  candidate_artifact_digest: string;
  rights_valid_until: string | null;
  discovery_run_digest: string;
  artifact_id: string;
  proposal_key: string;
  title: string;
  position: number;
  content: unknown;
  metadata: unknown;
};

export type EvidenceRow = {
  source_id: string;
  evidence_role: string;
  quote: string | null;
  locator: unknown;
  position: number;
};

export const RUN_SELECT_SQL = `
  SELECT packet.artifact_id::text,packet.packet_digest,packet.discovery_run_digest,
    packet.candidate_artifact_digest,packet.packet_policy_version,packet.packet_policy_digest,
    packet.rights_digest,packet.rights_valid_until::text,packet.modeling_denominator,
    packet.proposal_count,packet.evidence_count,packet.outlier_evidence_count,
    packet.reference_seed,packet.review_scope,packet.registered_at::text,artifact.content,
    'review-'||substr(packet.packet_digest,8,16) AS run_key
  FROM signal_topic_discovery_review_packets packet
  JOIN analysis_artifacts artifact ON artifact.id=packet.artifact_id AND artifact.workspace_id=packet.workspace_id
`;

export const LATEST_DECISIONS_CTE = `WITH latest AS (
  SELECT DISTINCT ON(decision.review_id,decision.proposal_artifact_id)
    decision.*,artifact.artifact_key AS proposal_key
  FROM signal_topic_discovery_review_decisions decision
  JOIN analysis_artifacts artifact ON artifact.id=decision.proposal_artifact_id AND artifact.workspace_id=decision.workspace_id
  JOIN signal_topic_discovery_reviews owner ON owner.id=decision.review_id AND owner.workspace_id=decision.workspace_id
  ORDER BY decision.review_id,decision.proposal_artifact_id,decision.decision_revision DESC
)`;

export const COMPLETE_DECISION_SQL = `latest.internal_coherence IS NOT NULL
  AND latest.neighbor_distinction IS NOT NULL AND latest.human_nameability IS NOT NULL
  AND latest.strategic_utility IS NOT NULL AND latest.merge_needed IS NOT NULL
  AND latest.split_needed IS NOT NULL
  AND latest.convert_to_topic_contract_candidate IS NOT NULL
  AND latest.none_acceptable IS NOT NULL`;

export function readDiscoveryRuns(pool: Reader, workspaceId: string) {
  return pool.query<RunRow>(`${RUN_SELECT_SQL}
    WHERE packet.workspace_id=$1::uuid
    ORDER BY packet.registered_at DESC,packet.artifact_id DESC`, [workspaceId]);
}

export function readDiscoveryProgress(pool: Reader, workspaceId: string, reviewId: string) {
  return pool.query<{
      reviewed: number;
      candidate: number;
      merge: number;
      split: number;
      none_acceptable: number;
    }>(`${LATEST_DECISIONS_CTE}
      SELECT
        count(*) FILTER(WHERE ${COMPLETE_DECISION_SQL})::int AS reviewed,
        count(*) FILTER(WHERE convert_to_topic_contract_candidate=true)::int AS candidate,
        count(*) FILTER(WHERE merge_needed=true)::int AS merge,
        count(*) FILTER(WHERE split_needed=true)::int AS split,
        count(*) FILTER(WHERE none_acceptable=true)::int AS none_acceptable
      FROM latest WHERE review_id=$1::uuid AND workspace_id=$2::uuid`, [reviewId, workspaceId]);
}

export function readDiscoveryProposals(pool: Reader, workspaceId: string, packetId: string, reviewId: string, limit: number, position: number | null, filters: {
  status?: string | null; decision?: string | null; scope?: string | null;
  search?: string | null; size?: string | null; stability?: string | null;
}) {
  const params: unknown[] = [packetId, reviewId, limit + 1, position,
    filters.status ?? null, filters.decision ?? null, filters.scope ?? null,
    filters.search ?? null, filters.size ?? null, filters.stability ?? null, workspaceId];
  return pool.query<ProposalListRow>(`${LATEST_DECISIONS_CTE}
    SELECT artifact.artifact_key AS proposal_key,artifact.title,artifact.position,
      artifact.content,latest.internal_coherence,latest.neighbor_distinction,
      latest.human_nameability,latest.strategic_utility,latest.merge_needed,
      latest.split_needed,latest.convert_to_topic_contract_candidate,
      latest.none_acceptable,latest.notes,latest.reviewed_at::text,
      (${COMPLETE_DECISION_SQL}) AS reviewed
    FROM analysis_artifact_relations relation
    JOIN analysis_artifacts artifact ON artifact.id=relation.target_artifact_id
    JOIN signal_topic_discovery_reviews owner ON owner.id=$2 AND owner.workspace_id=$11
      AND owner.packet_artifact_id=relation.source_artifact_id
    LEFT JOIN latest ON latest.workspace_id=$11 AND latest.review_id=$2::uuid AND latest.proposal_artifact_id=artifact.id
    WHERE relation.source_artifact_id=$1::uuid AND relation.relation_type='contains_proposal'
      AND artifact.workspace_id=$11::uuid
      AND ($4::int IS NULL OR artifact.position>$4::int)
      AND ($5::text IS NULL OR ($5='reviewed' AND ${COMPLETE_DECISION_SQL})
        OR ($5='pending' AND NOT (${COMPLETE_DECISION_SQL})))
      AND ($6::text IS NULL
        OR ($6='topic_contract_candidate' AND latest.convert_to_topic_contract_candidate=true)
        OR ($6='merge' AND latest.merge_needed=true)
        OR ($6='split' AND latest.split_needed=true)
        OR ($6='none_acceptable' AND latest.none_acceptable=true))
      AND ($7::text IS NULL OR artifact.content->'distributions'->'scope' ? $7::text)
      AND ($8::text IS NULL OR concat_ws(' ',artifact.content->>'local_terms_text',
        artifact.content->>'local_phrases_text') ILIKE '%'||$8::text||'%')
      AND ($9::text IS NULL OR
        ($9='small' AND (artifact.content->>'cluster_member_count')::int<50)
        OR ($9='medium' AND (artifact.content->>'cluster_member_count')::int BETWEEN 50 AND 249)
        OR ($9='large' AND (artifact.content->>'cluster_member_count')::int>=250))
      AND ($10::text IS NULL OR
        ($10='low' AND COALESCE((artifact.content->>'stability_score')::numeric,0)<0.4)
        OR ($10='medium' AND COALESCE((artifact.content->>'stability_score')::numeric,0) BETWEEN 0.4 AND 0.69)
        OR ($10='high' AND COALESCE((artifact.content->>'stability_score')::numeric,0)>=0.7))
    ORDER BY artifact.position,artifact.artifact_key
    LIMIT $3::int`, params);
}

export function readDiscoveryDetail(pool: Reader, workspaceId: string, proposalKey: string) {
  return pool.query<ProposalDetailRow>(`
    SELECT packet.artifact_id::text AS packet_artifact_id,packet.packet_digest,
      packet.candidate_artifact_digest,packet.rights_valid_until::text,
      packet.discovery_run_digest,artifact.id::text AS artifact_id,
      artifact.artifact_key AS proposal_key,artifact.title,artifact.position,artifact.content,
      artifact.metadata
    FROM analysis_artifacts artifact
    JOIN analysis_artifact_relations relation
      ON relation.target_artifact_id=artifact.id AND relation.relation_type='contains_proposal'
    JOIN signal_topic_discovery_review_packets packet ON packet.artifact_id=relation.source_artifact_id
    WHERE packet.workspace_id=$1::uuid AND artifact.workspace_id=packet.workspace_id AND artifact.artifact_key=$2
  `, [workspaceId, proposalKey]);
}

export function readDiscoveryExamples(pool: Reader, workspaceId: string, artifactId: string) {
  return pool.query<EvidenceRow>(`
      SELECT link.source_id::text,link.evidence_role,link.quote,link.locator,link.position
      FROM analysis_evidence_groups evidence_group
      JOIN analysis_evidence_links link ON link.evidence_group_id=evidence_group.id
      JOIN analysis_artifacts artifact ON artifact.id=evidence_group.artifact_id AND artifact.workspace_id=$2
      JOIN mentions root ON root.id=link.source_id AND root.workspace_id=artifact.workspace_id
        AND root.canonical_mention_id=root.id
      WHERE evidence_group.artifact_id=$1::uuid AND evidence_group.group_key='representatives'
      ORDER BY link.position,link.id LIMIT 8
    `, [artifactId, workspaceId]);
}

export function readDiscoveryHistory(pool: Reader, workspaceId: string, packetId: string) {
  return pool.query<{
    review_revision: number;
    event_kind: string;
    next_state: string;
    outcome: string | null;
    created_at: string;
  }>(`
    SELECT review.review_revision,event.event_kind,event.next_state,event.outcome,event.created_at::text
    FROM signal_topic_discovery_reviews review
    JOIN signal_topic_discovery_review_events event ON event.review_id=review.id AND event.workspace_id=review.workspace_id
    WHERE review.workspace_id=$1::uuid AND review.packet_artifact_id=$2::uuid
    ORDER BY review.review_revision,event.created_at,event.id
  `, [workspaceId, packetId]);
}

export function readDiscoveryOutliers(pool: Reader, workspaceId: string, packetId: string) {
  return pool.query<EvidenceRow>(`
      SELECT link.source_id::text,link.evidence_role,link.quote,link.locator,link.position
      FROM analysis_evidence_groups evidence_group
      JOIN analysis_evidence_links link ON link.evidence_group_id=evidence_group.id
      JOIN analysis_artifacts artifact ON artifact.id=evidence_group.artifact_id AND artifact.workspace_id=$2
      JOIN mentions root ON root.id=link.source_id AND root.workspace_id=artifact.workspace_id
        AND root.canonical_mention_id=root.id
      WHERE evidence_group.artifact_id=$1::uuid AND evidence_group.group_key='outlier-reservoir'
      ORDER BY link.position,link.id LIMIT 8
    `, [packetId, workspaceId]);
}

type ReviewReader = {
  query<T extends QueryResultRow>(text: string, values?: unknown[]): Promise<{ rows: T[] }>;
};

export type ReviewRow = {
  id: string;
  review_revision: number;
  state: "open" | "finalized" | "superseded";
  outcome: "candidate_preferred" | "none_acceptable" | "rerun_requested" | null;
};

export async function readCurrentReview(queryable: ReviewReader, workspaceId: string, packetArtifactId: string) {
  const result = await queryable.query<ReviewRow>(`
    SELECT review.id::text,review.review_revision,
      COALESCE(event.next_state,'open') AS state,event.outcome
    FROM signal_topic_discovery_reviews review
    LEFT JOIN LATERAL(
      SELECT next_state,outcome FROM signal_topic_discovery_review_events
      WHERE review_id=review.id AND workspace_id=review.workspace_id ORDER BY created_at DESC,id DESC LIMIT 1
    ) event ON true
    WHERE review.workspace_id=$1::uuid AND review.packet_artifact_id=$2::uuid
      AND NOT EXISTS(SELECT 1 FROM signal_topic_discovery_reviews newer
        WHERE newer.supersedes_review_id=review.id AND newer.workspace_id=review.workspace_id)
    ORDER BY review.review_revision DESC LIMIT 1
  `, [workspaceId, packetArtifactId]);
  return result.rows[0] ?? null;
}

export async function readLatestDecision(queryable: ReviewReader, workspaceId: string, reviewId: string, proposalArtifactId: string) {
  const result = await queryable.query<DecisionRow>(`${LATEST_DECISIONS_CTE}
    SELECT * FROM latest WHERE workspace_id=$1::uuid AND review_id=$2::uuid AND proposal_artifact_id=$3::uuid`,
    [workspaceId, reviewId, proposalArtifactId]);
  return result.rows[0] ?? null;
}
