import type { PoolClient } from "pg";
import type { Level, StyleScope } from "./style-layers";

export type Correction = { id: string; reason: string; slide: string; scope: "este_estudio" | "desde_ahora" };

// Only a live publication of this revision authorizes a harvest. Serialize retries for the same study.
export async function publishedCorrections(db: PoolClient, s: StyleScope, document: unknown, revisionId?: string) {
  if (!s.studyId || !s.workspaceId) throw Error("study_required");
  await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", ["study-harvest:" + s.studyId]);
  const publication = (
    await db.query<{ revision: number; published_at: string }>(
      `SELECT r.revision,p.published_at::text FROM study_example_publications p
     JOIN study_spec_revisions r ON r.id=p.spec_revision_id AND r.workspace_id=p.workspace_id
     WHERE p.workspace_id=$1 AND p.organization_id=$2 AND p.brand_id=$3 AND p.published_by=$4
       AND p.withdrawn_at IS NULL AND r.study_id=$5
       AND CASE WHEN $7::uuid IS NULL THEN r.document=$6::jsonb ELSE r.id=$7 END FOR SHARE OF p`,
      [s.workspaceId, s.organizationId, s.brandId, s.actorId, s.studyId, JSON.stringify(document), revisionId],
    )
  ).rows[0];
  if (!publication) return [];
  return (
    await db.query<Correction>(
      `SELECT c.id,c.reason,c.slide,c.scope FROM study_corrections c
     WHERE c.workspace_id=$1 AND c.study_id=$2 AND c.revision<=$3 AND c.created_at<=$4
       AND NOT EXISTS (SELECT FROM study_rule_proposals p WHERE p.study_id=c.study_id
         AND p.corrections @> jsonb_build_array(c.id))
     ORDER BY c.created_at,c.id`,
      [s.workspaceId, s.studyId, publication.revision, publication.published_at],
    )
  ).rows;
}

export async function extendProposal(db: PoolClient, study: string, id: string, origins: string[]) {
  // Keep the original text and human decision. Later publications can add evidence only.
  const result = await db.query(
    `UPDATE study_rule_proposals SET corrections=corrections || $3::jsonb
    WHERE study_id=$1 AND rule->>'id'=$2 AND jsonb_array_length(corrections)>0`,
    [study, id, JSON.stringify(origins)],
  );
  return !!result.rowCount;
}

type ProposalRow = {
  id: string;
  rule: unknown;
  study: string;
  brand: string;
  count: number;
  study_id: string;
  workspace_id: string;
  organization_id: string;
  brand_id: string;
  study_only: boolean;
};
export async function proposals(db: PoolClient, s: StyleScope, lockId?: string) {
  return (
    await db.query<ProposalRow>(
      `SELECT p.id,p.rule,p.study_id,st.name study,w.id workspace_id,w.organization_id,w.brand_id,b.name brand,
       jsonb_array_length(p.corrections) count, EXISTS (
         SELECT FROM study_corrections c WHERE c.workspace_id=w.id AND c.study_id=st.id
         AND c.scope='este_estudio' AND p.corrections ? c.id::text) study_only
     FROM study_rule_proposals p JOIN signal_studies st ON st.id=p.study_id
     JOIN signal_workspaces w ON w.id=st.workspace_id AND w.status='active'
     JOIN brands b ON b.id=w.brand_id AND b.organization_id=w.organization_id AND b.status='active'
     JOIN organizations o ON o.id=w.organization_id AND o.status='active'
     JOIN users u ON u.id=$1 AND u.status='active' AND u.user_type='noisia_internal' AND u.primary_role='noisia_admin'
     WHERE p.status='propuesta' AND ($2::uuid IS NULL OR (w.organization_id=$2 AND w.brand_id=$3))
       AND ($4::uuid IS NULL OR p.id=$4)
     ORDER BY p.created_at,p.id LIMIT 50 ` + (lockId ? "FOR UPDATE OF p FOR SHARE OF st,w,b,o,u" : ""),
      [s.actorId, s.organizationId, s.brandId, lockId],
    )
  ).rows;
}
export async function decideProposal(
  db: PoolClient,
  s: StyleScope,
  id: string,
  status: "aprobada" | "editada" | "descartada",
  approvedLayer?: string,
) {
  const result = await db.query(
    `UPDATE study_rule_proposals SET status=$2,decided_by=$3,
      rule=CASE WHEN $4::text IS NOT NULL AND jsonb_array_length(corrections)>0
             THEN jsonb_set(rule,'{layer}',to_jsonb($4::text)) ELSE rule END
    WHERE id=$1 AND status='propuesta' AND EXISTS(SELECT FROM users WHERE id=$3
      AND status='active' AND user_type='noisia_internal' AND primary_role='noisia_admin')`,
    [id, status, s.actorId, approvedLayer],
  );
  if (!result.rowCount) throw Error("theme_changed");
}

// Leave every correction on its own study. Combine approved evidence by
// the destination layer and rule, never by phrase alone across customers.
export async function ruleEvidence(db: PoolClient, s: StyleScope) {
  const rows = await db.query<{ layer: string; rule: string; total: number }>(
    `SELECT p.rule->>'layer' layer,p.rule->>'id' rule,
      count(DISTINCT c.id)::int total
    FROM study_rule_proposals p JOIN signal_studies st ON st.id=p.study_id
    JOIN signal_workspaces w ON w.id=st.workspace_id
    JOIN study_corrections c ON c.workspace_id=w.id AND c.study_id=st.id AND p.corrections ? c.id::text
    WHERE p.status IN ('aprobada','editada') AND (
      ($1::uuid IS NULL AND p.rule->>'layer'='noisia') OR
      (w.organization_id=$1 AND (p.rule->>'layer'='organizacion' OR
        (w.brand_id=$2 AND p.rule->>'layer'='marca'))))
    GROUP BY 1,2`,
    [s.organizationId, s.brandId],
  );
  return rows.rows;
}

export type ReviewLayer = {
  scope: Level;
  organization_id: string | null;
  brand_id: string | null;
  study_id: string | null;
  name: string | null;
  locks: string[];
  rules: unknown[];
  inactive: string[];
};

// A token-only revision must not reset the 90-day clock. Join hits only to the
// same rule definition in the same lineage, including changes of check parameters.
export async function quarterlyLayers(db: PoolClient) {
  return (
    await db.query<ReviewLayer>(`WITH history AS (
    SELECT scope,organization_id,brand_id,study_id,r.rule,min(l.created_at) since,max(h.last_hit) last_hit
    FROM study_style_layers l CROSS JOIN LATERAL jsonb_array_elements(l.rules) r(rule)
    LEFT JOIN study_rule_hits h ON h.layer_id=l.id AND h.rule_id=r.rule->>'id'
    GROUP BY scope,organization_id,brand_id,study_id,r.rule
  ), current_layers AS (
    SELECT DISTINCT ON (scope,organization_id,brand_id,study_id) *
    FROM study_style_layers ORDER BY scope,organization_id,brand_id,study_id,revision DESC
  )
  SELECT l.scope,l.organization_id,l.brand_id,l.study_id,l.rules,l.locks,
    coalesce(st.name,b.name,o.display_name,o.legal_name) name,
    ARRAY(SELECT h.rule->>'id' FROM history h WHERE h.scope=l.scope
       AND (h.organization_id,h.brand_id,h.study_id) IS NOT DISTINCT FROM (l.organization_id,l.brand_id,l.study_id)
       AND EXISTS(SELECT FROM jsonb_array_elements(l.rules) r WHERE r=h.rule) AND greatest(h.since,h.last_hit)<=now()-interval '90 days') inactive
  FROM current_layers l LEFT JOIN organizations o ON o.id=l.organization_id
  LEFT JOIN brands b ON b.id=l.brand_id LEFT JOIN signal_studies st ON st.id=l.study_id
  ORDER BY array_position(ARRAY['noisia','organization','brand','study'],l.scope),l.id`)
  ).rows;
}
