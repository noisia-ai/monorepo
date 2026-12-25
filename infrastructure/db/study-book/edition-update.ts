import { randomUUID } from "node:crypto";
import { continueSignalStudyV1, signalStudyContinuableV1 } from "../signal-study";
import type { PoolClient, Pool } from "pg";
import { NOISIA_TEAM_ROLES_SQL_V1 } from "../brand-common";
import { latest, requireIdle, transaction, type Scope } from "./composition-revisions";
import { authorizeStudyScope, deny, requireMap, type Database } from "./data-scope";
import { SIGNAL_STUDY_CEILING_MICRO_USD_V1 } from "../signal-spend-ceiling";

export type Change = { kind: "slide" | "story"; id: string; reason: string };
export type EditionStatus = {
  state: "available" | "running" | "ready" | "failed" | "replaced" | "blocked";
  revision: string;
  through: string;
  until: string;
  changes?: Change[];
};
type Row = {
  error_code: string | null;
  measurement_id: string;
  state: string;
  status: string;
  through: string;
  until: string;
  changes: Change[];
};
async function previous(db: PoolClient, s: Scope, base: number) {
  return (
    await db.query<Row>(
      `SELECT u.measurement_id,u.state,m.status,m.error_code,u.through_day::text AS through,
    u.until_day::text AS until,u.changes FROM study_edition_updates u
    JOIN signal_studies m ON m.id=u.measurement_id AND m.workspace_id=u.workspace_id
    WHERE u.workspace_id=$1 AND u.study_id=$2 AND u.base_revision=$3`,
      [s.workspace, s.study, base],
    )
  ).rows[0];
}

// An extension can have exactly the same roots (e.g. a change of rights).
// An import may also add older posts inside the period, even on the same day.
async function windowFor(db: PoolClient, s: Scope) {
  const ctx = await authorizeStudyScope(db, s);
  const base = await requireMap(db, s, ctx);
  if (base === ctx.currentMap) return;
  const row = (
    await db.query<{ through: string; until: string }>(
      `WITH dates AS (
    SELECT coalesce($5::date,max((r.published_at AT TIME ZONE $4)::date) FILTER (WHERE i.map_id=$2)) last_day,
      max((r.published_at AT TIME ZONE $4)::date) FILTER (WHERE i.map_id=$3) brand_day
    FROM signal_mass_labeling_items i JOIN signal_studio_roots r USING(workspace_id,root_id)
    WHERE i.workspace_id=$1 AND i.map_id IN ($2,$3) AND r.metrics AND r.llm
  ) SELECT last_day::text AS through,greatest(last_day,brand_day)::text AS until FROM dates
    WHERE last_day IS NOT NULL AND EXISTS (
      SELECT FROM signal_mass_labeling_items i JOIN signal_studio_roots r USING(workspace_id,root_id)
      WHERE i.workspace_id=$1 AND i.map_id=$3 AND r.metrics AND r.llm AND r.published_at IS NOT NULL
        AND ($6::date IS NULL OR r.published_at>=($6::date::timestamp AT TIME ZONE $4))
        AND NOT EXISTS(SELECT FROM signal_mass_labeling_items old
          WHERE old.workspace_id=$1 AND old.map_id=$2 AND old.root_id=i.root_id))`,
      [s.workspace, base, ctx.currentMap, ctx.timezone, ctx.end, ctx.start],
    )
  ).rows[0];
  if (row) return { ...row, map: ctx.currentMap, timezone: ctx.timezone, source: ctx.measurement ?? s.study };
}
export function editionStatus(pool: Database, s: Scope): Promise<EditionStatus | undefined> {
  return transaction(pool, s, async (db) => {
    const head = await latest(db, s);
    if (!head) return;
    const revision = head.id;
    const row = await previous(db, s, head.revision);
    if (row)
      return {
        revision,
        through: row.through,
        until: row.until,
        state:
          row.state === "failed"
            ? "failed"
            : row.status === "failed" || row.status === "canceled"
              ? signalStudyContinuableV1(row.status, row.error_code)
                ? "failed"
                : "blocked"
              : "running",
      };
    try {
      await requireMap(db, s, await authorizeStudyScope(db, s));
    } catch (error) {
      if (error instanceof Error && error.message === "mapa_reemplazado")
        return { revision, state: "replaced", through: "", until: "" };
      throw error;
    }
    const prior = (
      await db.query<Row>(
        `SELECT u.changes,u.through_day::text AS through,u.until_day::text AS until
      FROM study_edition_updates u WHERE workspace_id=$1 AND study_id=$2 AND state='ready'
        AND NOT EXISTS(SELECT FROM study_example_publications p JOIN study_spec_revisions r ON r.id=p.spec_revision_id
          WHERE p.workspace_id=u.workspace_id AND p.study_id=u.study_id AND p.withdrawn_at IS NULL AND r.revision>u.base_revision)
      ORDER BY base_revision DESC LIMIT 1`,
        [s.workspace, s.study],
      )
    ).rows[0];
    const window = await windowFor(db, s);
    if (window)
      return {
        revision,
        state: "available",
        through: window.through,
        until: window.until,
        changes: prior?.changes,
      };
    if (prior)
      return { revision, state: "ready", changes: prior.changes, through: prior.through, until: prior.until };
  });
}
export async function startEdition(pool: Pool, s: Scope, revision: string) {
  let retry = false;
  const measurement = await transaction(pool, s, async (db) => {
    const head = await latest(db, s);
    if (!head || head.id !== revision) throw Error("revision_cambio");
    await requireIdle(db, s);
    await requireMap(db, s, await authorizeStudyScope(db, s));
    await db.query(
      `UPDATE study_edition_updates SET state='obsolete',lease=NULL,lease_until=NULL
      WHERE workspace_id=$1 AND study_id=$2 AND base_revision<>$3 AND state IN ('editing','measuring')`,
      [s.workspace, s.study, head.revision],
    );
    const row = await previous(db, s, head.revision);
    if (row) {
      retry = !!signalStudyContinuableV1(row.status, row.error_code);
      if (row.state === "failed" && row.status === "completed")
        await db.query("UPDATE study_edition_updates SET state='measuring',actor_id=$2 WHERE measurement_id=$1", [
          row.measurement_id,
          s.actor,
        ]);
      return row.measurement_id;
    }
    const cut = await windowFor(db, s);
    if (!cut) return;
    const id = randomUUID();
    // The normal Signal worker leases this measurement. Start with the
    // confirmed questions but recompute membership, scope and evidence.
    const inserted = await db.query(
      `INSERT INTO signal_studies(id,workspace_id,base_map_id,configuration_id,lexicon_revision,
        name,methodology,subject,cut,cap_micro_usd,requested_by_user_id,receipt,state)
      SELECT $3,workspace_id,$4,configuration_id,lexicon_revision,name,methodology,subject,
        cut||jsonb_build_object('end_at',($5::date+1)::timestamp AT TIME ZONE $6),$7,$8,
        jsonb_build_object('edition_of',$9::uuid,'idempotency_key','edition:'||$3::uuid::text),
        jsonb_strip_nulls(jsonb_build_object('agent_plan',state->'agent_plan','net_done',true))
      FROM signal_studies WHERE workspace_id=$1 AND id=$2 AND status='completed' AND NOT receipt ? 'discarded'`,
      [
        s.workspace,
        cut.source,
        id,
        cut.map,
        cut.until,
        cut.timezone,
        SIGNAL_STUDY_CEILING_MICRO_USD_V1,
        s.actor,
        s.study,
      ],
    );
    if (!inserted.rowCount) deny();
    await db.query(
      `INSERT INTO signal_study_motives(study_id,motive_key,wording,layer,permission,layer_record,group_keys,centroid,question_id)
      SELECT $1,motive_key,wording,layer,permission,layer_record,group_keys,centroid,question_id FROM signal_study_motives WHERE study_id=$2`,
      [id, cut.source],
    );
    await db.query(
      `INSERT INTO study_edition_updates(workspace_id,study_id,base_revision,measurement_id,actor_id,through_day,until_day)
      VALUES($1,$2,$3,$4,$5,$6,$7)`,
      [s.workspace, s.study, head.revision, id, s.actor, cut.through, cut.until],
    );
    return id;
  });
  if (measurement && retry)
    await continueSignalStudyV1({
      database: pool,
      study_id: measurement,
      workspace_id: s.workspace,
      actor_user_id: s.actor,
    });
  return measurement;
}
export type EditionLease = { id: string; lease: string; base: number; until: string };
export function claimEdition(pool: Database, s: Scope) {
  return transaction(pool, s, async (db) => {
    const head = await latest(db, s);
    if (!head) return;
    await db.query(
      `UPDATE study_edition_updates SET state='obsolete',lease=NULL,lease_until=NULL
      WHERE workspace_id=$1 AND study_id=$2 AND base_revision<>$3 AND state IN ('editing','measuring')`,
      [s.workspace, s.study, head.revision],
    );
    return (
      await db.query<EditionLease>(
        `UPDATE study_edition_updates u SET state='editing',lease=gen_random_uuid(),
      lease_until=now()+interval '5 minutes' FROM signal_studies m
      WHERE u.workspace_id=$1 AND u.study_id=$2 AND u.actor_id=$3 AND u.base_revision=$4
        AND (u.state='measuring' OR (u.state='editing' AND u.lease_until<now()))
        AND m.workspace_id=u.workspace_id AND m.id=u.measurement_id AND m.status='completed' AND m.step='published'
      RETURNING u.measurement_id id,u.lease,u.base_revision base,u.until_day::text AS until`,
        [s.workspace, s.study, s.actor, head.revision],
      )
    ).rows[0];
  });
}
export async function pendingEditions(pool: Pool) {
  return (
    await pool.query<
      Scope & { language: "es-MX" | "en-US"; primaryRole: string }
    >(`SELECT u.workspace_id workspace,u.study_id study,
    w.organization_id organization,w.brand_id brand,u.actor_id actor,true team,a.primary_role "primaryRole",
    coalesce(m.cut->>'language','es-MX') AS language
    FROM study_edition_updates u JOIN signal_studies m ON m.id=u.measurement_id AND m.workspace_id=u.workspace_id
    JOIN signal_workspaces w ON w.id=u.workspace_id JOIN users a ON a.id=u.actor_id AND a.status='active' AND a.user_type='noisia_internal'
    WHERE w.status='active' AND a.primary_role IN (${NOISIA_TEAM_ROLES_SQL_V1})
      AND m.status='completed' AND (u.state='measuring' OR (u.state='editing' AND u.lease_until<now()))
    ORDER BY u.created_at LIMIT 8`)
  ).rows;
}
