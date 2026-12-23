import type { Pool } from "pg";

type Reader = Pick<Pool, "query">;

export function readMutationWorkspaces(pool: Reader, args: { brandId: string }) {
  return pool.query<{ workspace_id: string }>(`
      SELECT id::text AS workspace_id
      FROM signal_workspaces
      WHERE brand_id=$1::uuid AND status='active'
    `, [args.brandId]);
}

export function readContextHead(pool: Reader, args: { workspaceId: string }) {
  return pool.query<{ generation_id: string }>(`
      SELECT id::text AS generation_id
      FROM signal_semantic_context_generations
      WHERE workspace_id=$1::uuid
      ORDER BY generation_version DESC
      LIMIT 1
    `, [args.workspaceId]);
}

export function readProposalHint(pool: Reader, brand_id: string) {
  return pool.query<{ hint: string | null }>(
      "SELECT COALESCE(NULLIF(btrim(split_part(industry_sub, ',', 1)), ''), NULLIF(btrim(industry), '')) AS hint FROM brands WHERE id=$1::uuid",
      [brand_id]);
}

export function readProposalName(pool: Reader, brand_id: string) {
  return pool.query<{ name: string }>(
      "SELECT COALESCE(display_name, name) AS name FROM brands WHERE id=$1::uuid", [brand_id]);
}

export function readProposalWorkspace(pool: Reader, brand_id: string) {
  return pool.query<{ id: string }>(
      `SELECT workspace.id::text FROM signal_workspaces workspace JOIN brands brand
         ON brand.id = workspace.brand_id AND brand.organization_id = workspace.organization_id
       WHERE workspace.brand_id=$1::uuid AND workspace.status='active' ORDER BY workspace.created_at DESC LIMIT 1`, [brand_id]);
}

export function readProposalQuestions(pool: Reader, workspace_id: string) {
  return pool.query<{ key: string }>(
      `SELECT question->>'key' AS key FROM (
         SELECT configuration FROM signal_listening_configurations WHERE workspace_id=$1::uuid ORDER BY revision DESC LIMIT 1
       ) latest CROSS JOIN LATERAL jsonb_array_elements(COALESCE(latest.configuration->'questions', '[]'::jsonb)) question`,
      [workspace_id]);
}

export function readProposalTopics(pool: Reader, workspace_id: string, candidates: string[]) {
  return pool.query<{ topic_key: string }>(
      "SELECT DISTINCT topic_key FROM signal_mass_labeling_topics WHERE workspace_id=$1::uuid AND topic_key = ANY($2::text[])",
      [workspace_id, candidates]);
}
