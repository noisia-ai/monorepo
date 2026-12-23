import { NOISIA_TEAM_ROLES_SQL_V1 } from "./brand-common";
import type { Pool } from "pg";

type Reader = Pick<Pool, "query">;
type Actor = { actor: { id: string } };
type Proposal = { actor_user_id: string; brand_id: string; engagement_id: string };

// Reconciliation can follow an authorized client edit. Proposal inputs are team only.
const contextOwner = `
  JOIN brands b ON b.id = w.brand_id AND b.organization_id = w.organization_id
  JOIN users u ON u.id = $2 AND u.status = 'active'
  WHERE w.status = 'active' AND (
    (u.user_type = 'noisia_internal' AND u.primary_role IN (${NOISIA_TEAM_ROLES_SQL_V1}))
    OR (u.user_type = 'client' AND u.organization_id = b.organization_id AND EXISTS (
      SELECT 1 FROM user_brand_access access
      WHERE access.user_id = u.id AND access.brand_id = b.id AND access.revoked_at IS NULL
    ))
  )`;

export function readMutationWorkspaces(pool: Reader, args: Actor & { brandId: string }) {
  return pool.query<{ workspace_id: string }>(`
    SELECT w.id::text AS workspace_id FROM signal_workspaces w
    ${contextOwner} AND w.brand_id = $1
  `, [args.brandId, args.actor.id]);
}

export function readContextHead(pool: Reader, args: Actor & { workspaceId: string }) {
  return pool.query<{ generation_id: string }>(`
    SELECT generation.id::text AS generation_id
    FROM signal_semantic_context_generations generation
    JOIN signal_workspaces w ON w.id = generation.workspace_id
    ${contextOwner} AND w.id = $1
    ORDER BY generation_version DESC
    LIMIT 1
  `, [args.workspaceId, args.actor.id]);
}

const proposalOwner = `WITH authorized AS (
  SELECT b.* FROM brands b
  JOIN brand_engagements e ON e.brand_id=b.id AND e.id=$2
  JOIN users u ON u.id=$3 AND u.status='active' AND u.user_type='noisia_internal'
    AND u.primary_role IN (${NOISIA_TEAM_ROLES_SQL_V1})
  WHERE b.id=$1
)`;
const proposalWorkspace = `${proposalOwner}, owned AS (
  SELECT w.id, w.created_at FROM signal_workspaces w
  JOIN authorized b ON b.id=w.brand_id AND b.organization_id=w.organization_id
  WHERE w.status='active'
)`;

function keys(scope: Proposal) {
  return [scope.brand_id, scope.engagement_id, scope.actor_user_id];
}

export function readProposalHint(pool: Reader, scope: Proposal) {
  return pool.query<{ hint: string | null }>(`${proposalOwner}
    SELECT COALESCE(NULLIF(btrim(split_part(industry_sub, ',', 1)), ''), NULLIF(btrim(industry), '')) AS hint
    FROM authorized`, keys(scope));
}

export function readProposalName(pool: Reader, scope: Proposal) {
  return pool.query<{ name: string }>(`${proposalOwner}
    SELECT COALESCE(display_name, name) AS name FROM authorized`, keys(scope));
}

export function readProposalWorkspace(pool: Reader, scope: Proposal) {
  return pool.query<{ id: string }>(`${proposalWorkspace}
    SELECT id::text FROM owned ORDER BY created_at DESC LIMIT 1`, keys(scope));
}

export function readProposalQuestions(pool: Reader, scope: Proposal, workspaceId: string) {
  return pool.query<{ key: string }>(`${proposalWorkspace}
    SELECT question->>'key' AS key FROM (
      SELECT configuration FROM signal_listening_configurations
      WHERE workspace_id=$4 AND workspace_id IN (SELECT id FROM owned)
      ORDER BY revision DESC LIMIT 1
    ) latest CROSS JOIN LATERAL jsonb_array_elements(COALESCE(latest.configuration->'questions', '[]'::jsonb)) question`,
  [...keys(scope), workspaceId]);
}

export function readProposalTopics(pool: Reader, scope: Proposal, workspaceId: string, candidates: string[]) {
  return pool.query<{ topic_key: string }>(`${proposalWorkspace}
    SELECT DISTINCT topic_key FROM signal_mass_labeling_topics
    WHERE workspace_id=$4 AND workspace_id IN (SELECT id FROM owned) AND topic_key = ANY($5::text[])`,
  [...keys(scope), workspaceId, candidates]);
}
