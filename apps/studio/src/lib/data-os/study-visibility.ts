import type { Pool } from "pg";
import { previewRequested } from "../navigation/listening-preview";

export function teamStudyRead(request: Request, workspace: string, team: boolean) {
  return team && !previewRequested(request, workspace);
}

// Called only after the workspace guard and the actor-scoped study read.
// Completion is independent from publication. Both editors can issue an
// edition and withdrawing either one immediately removes it from the list.
export async function publishedStudyRows<T extends { id: string; status: string }>(
  db: Pick<Pool, "query">,
  scope: { workspace: string; organization: string; brand: string | null },
  studies: readonly T[],
) {
  const candidates = studies.filter(row => row.status === "completed");
  if (!scope.brand || !candidates.length) return [];
  const result = await db.query<{ study: string }>(
    `SELECT COALESCE(spec.study_id, legacy.study_id) AS study
       FROM study_example_publications p
       LEFT JOIN study_spec_revisions spec ON spec.id=p.spec_revision_id AND spec.workspace_id=p.workspace_id
       LEFT JOIN study_revisions legacy ON legacy.id=p.revision_id AND legacy.workspace_id=p.workspace_id
      WHERE p.workspace_id=$1 AND p.organization_id=$2 AND p.brand_id=$3 AND p.withdrawn_at IS NULL
        AND COALESCE(spec.study_id, legacy.study_id)=ANY($4::uuid[])`,
    [scope.workspace, scope.organization, scope.brand, candidates.map(row => row.id)]
  );
  const ids = new Set(result.rows.map(row => row.study));
  return candidates.filter(row => ids.has(row.id));
}
