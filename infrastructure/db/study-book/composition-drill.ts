import { createHash } from "node:crypto";
import type { PoolClient } from "pg";
import { authorized } from "../study-revisions";
import { businessFeature } from "../noisia-features";
import { studyReadLimits } from "../study-read-limits";
import { studyMapReady } from "./study-map";
import { readMentionCut } from "../signal-workspace-topics-serving";
import { focusLabels, voiceCut } from "./data-corpus";
import { answerCut } from "./data-study";
import type { Search } from "./data-mentions";
import type { Scope } from "./composition-revisions";
import { deny, type Database } from "./data-scope";
import type { Entry } from "./data-refs";

export type Grant = Scope & { revision: string; token?: string };
async function authorize(db: PoolClient, s: Grant) {
  if (!(await authorized(db, s, false, false)) || !(await businessFeature(db, "studies", s.organization))) deny();
  const row = (
    await db.query<{ timezone: string; map: string; measurement:string }>(
      `SELECT w.timezone,st.base_map_id map,st.id measurement
    FROM study_example_publications p JOIN study_spec_revisions r ON r.id=p.spec_revision_id AND r.workspace_id=p.workspace_id
    LEFT JOIN LATERAL (SELECT measurement_id FROM study_edition_updates u
      WHERE u.workspace_id=p.workspace_id AND u.study_id=r.study_id AND u.state='ready'
        AND u.base_revision<r.revision ORDER BY base_revision DESC LIMIT 1) edition ON true
    JOIN signal_studies st ON st.id=coalesce(edition.measurement_id,r.study_id) AND st.workspace_id=p.workspace_id
    JOIN signal_workspaces w ON w.id=p.workspace_id
    WHERE p.workspace_id=$1 AND p.brand_id=$2 AND p.organization_id=$3 AND r.study_id=$4 AND r.id=$5
      AND p.withdrawn_at IS NULL AND st.status='completed' AND NOT st.receipt ? 'discarded'
      AND ($6::boolean OR EXISTS(SELECT FROM study_example_links l
        JOIN user_brand_access a ON a.id=l.access_id AND a.user_id=l.recipient_id AND a.brand_id=p.brand_id
        WHERE l.publication_id=p.id AND l.digest=$7 AND l.recipient_id=$8 AND l.revoked_at IS NULL
          AND l.expires_at>clock_timestamp() AND a.revoked_at IS NULL AND a.granted_at=l.granted_at))`,
      [
        s.workspace,
        s.brand,
        s.organization,
        s.study,
        s.revision,
        s.team,
        createHash("sha256")
          .update(s.token ?? "")
          .digest("hex"),
        s.actor,
      ],
    )
  ).rows[0];
  if (!row) deny();
  return row;
}
export async function chartRows(pool: Database, s: Grant) {
  const db = await pool.connect();
  try {
    await db.query("BEGIN READ ONLY");
    await db.query(studyReadLimits);
    const { timezone } = await authorize(db, s);
    const rows = (
      await db.query<
        Pick<Entry, "internal" | "snapshot" | "ref_id" | "params" | "tool"> & { slide: string; block: string }
      >(
        `
      SELECT slide->>'id' slide,block->>'id' block,q.ref_id,q.snapshot,q.params,q.tool,q.internal
      FROM study_spec_revisions r CROSS JOIN LATERAL jsonb_array_elements(r.document#>'{page,slides}') slide
      CROSS JOIN LATERAL jsonb_array_elements(slide->'blocks') block
      JOIN study_refs q ON q.ref_id=block#>>'{chart,data,ref}' AND q.study_id=r.study_id
        AND q.workspace_id=r.workspace_id AND q.brand_id=$4 AND q.kind='dato' AND q.scope='study'
      WHERE r.id=$1 AND r.study_id=$2 AND r.workspace_id=$3 AND block->>'component'='chart'`,
        [s.revision, s.study, s.workspace, s.brand],
      )
    ).rows;
    await db.query("COMMIT");
    return { timezone, rows };
  } catch (e) {
    await db.query("ROLLBACK");
    throw e;
  } finally {
    db.release();
  }
}
export async function detail(pool: Database, s: Grant, timezone: string, f: Search) {
  const args:Parameters<typeof readMentionCut>[0] = {
    studyMap:async(db,current)=>{
      const auth=await authorize(db,s);
      if(!await studyMapReady(db,s.workspace,auth.map,current))deny();
      return auth.map;
    },
    database: pool,
    studyLimits: true,
    workspace_id: s.workspace,
    actor_user_id: s.actor,
    timezone,
    imported_fallback: true,
    with_attributes: true,
    date_from: f.periodo.from,
    date_to: f.periodo.to,
    platforms: f.red ? [f.red] : [],
    countries: f.pais ? [f.pais] : undefined,
    language: f.idioma,
    category_focus: focusLabels(f.foco),
    topic: f.topic,
    limit: 1,
  };
  const page = await readMentionCut(args);
  if (
    !page?.is_current ||
    !page.mention_attributes?.current ||
    !page.filters.category_focus ||
    page.workspace_id !== s.workspace
  )
    deny();
  let hits: { text: string; date: string; network: string; author?: string }[] | undefined;
  await readMentionCut(
    { ...args, expected_scope_digest: page.scope_digest },
    async (db, map, sql, params) => {
      const auth = await authorize(db, s);
      if (!map || auth.map !== map) deny();
      const bind = (v: unknown) => "$" + params.push(v);
      const voice = await voiceCut(db, s, map, f.voz, bind);
      const study = f.motive ? await answerCut(db, {...s,study:auth.measurement}, bind, true) : undefined;
      const rows = await db.query(
        `WITH visible AS (${sql})
      SELECT left(hit.body,2000) AS text,(m.published_at AT TIME ZONE ${bind(timezone)})::date::text AS date,
        hit.platform network ${s.team ? ",m.source_author_label AS author" : ""}
      FROM visible hit JOIN mentions m ON m.workspace_id=$1 AND m.id=hit.root_id AND m.id=m.canonical_mention_id
      JOIN signal_mass_labeling_items item ON item.workspace_id=$1 AND item.map_id=${bind(map)} AND item.root_id=hit.root_id
      JOIN signal_studio_roots r ON r.workspace_id=$1 AND r.root_id=item.root_id
      ${voice.join} ${study?.joins ?? ""}
      WHERE r.metrics AND r.llm AND r.evidence AND r.text_valid AND item.text=m.text_clean AND m.published_at IS NOT NULL
        AND ${voice.where} AND ${study?.where ?? "true"} ${f.motive ? "AND motive.motive_key=" + bind(f.motive) : ""}
      ORDER BY m.published_at DESC,hit.root_id LIMIT 20`,
        params,
      );
      hits = rows.rows;
    },
    page.search_order,
  );
  if (!hits) deny();
  return hits;
}
