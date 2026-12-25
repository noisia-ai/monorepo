import { randomUUID } from "node:crypto";
import { businessFeature } from "../noisia-features";
import { authorized } from "../study-revisions";
import { studioMap } from "../signal-workspace-topics-serving";
import { cancelStudyInTransaction, continueSignalStudyV1, signalStudyContinuableV1 } from "../signal-study";
import type { PoolClient, Pool } from "pg";
import { NOISIA_TEAM_ROLES_SQL_V1 } from "../brand-common";
import { latest, requireIdle, transaction, type Scope } from "./composition-revisions";
import { authorizeStudyScope, deny, requireMap, type Database } from "./data-scope";
import { SIGNAL_STUDY_CEILING_MICRO_USD_V1 } from "../signal-spend-ceiling";

export type Change = { kind: "slide" | "story"; id: string; reason: string };
export type EditionStatus = {
  state: "available" | "running" | "ready" | "failed" | "replaced" | "takeover";
  measurement?: string;
  reason?: "market" | "measurement" | "editing" | "license" | "ceiling";
  revision: string;
  through: string;
  until: string;
  changes?: Change[];
};
type Row = {
  actor_id: string;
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
      `SELECT u.actor_id,u.measurement_id,u.state,m.status,m.error_code,u.through_day::text AS through,
    u.until_day::text AS until,u.changes FROM study_edition_updates u
    JOIN signal_studies m ON m.id=u.measurement_id AND m.workspace_id=u.workspace_id
    WHERE u.workspace_id=$1 AND u.study_id=$2 AND u.base_revision=$3 AND u.state<>'obsolete'`,
      [s.workspace, s.study, base],
    )
  ).rows[0];
}

// An extension can have exactly the same roots (e.g. a change of rights).
// An import may also add older posts inside the period, even on the same day.
async function windowFor(db: PoolClient, s: Scope, document: unknown) {
  const ctx = await authorizeStudyScope(db, s);
  const base = await requireMap(db, s, ctx);
  if (!ctx.currentMap || !(await studioMap(db, s.workspace, ctx.currentMap))) return;
  const keys = JSON.stringify(document).match(/[ac]_[0-9a-f]{12}/g) ?? [];
  const revoked =
    keys.length > 0 &&
    !!(
      await db.query(
        `SELECT FROM study_refs q
    LEFT JOIN signal_studio_roots r ON r.workspace_id=q.workspace_id AND r.root_id=(q.internal->q.ref_id->>'root')::uuid
    WHERE q.workspace_id=$1 AND q.brand_id=$2 AND q.study_id=$3 AND q.kind='cita'
    AND (q.ref_id=ANY($4::text[]) OR q.ref_id IN (SELECT metadata->>'capture' FROM study_style_assets
      WHERE study_id=$3 AND key=ANY($4::text[]))) AND (r.evidence AND r.metrics AND r.llm AND r.text_valid) IS NOT TRUE LIMIT 1`,
        [s.workspace, s.brand, s.study, keys],
      )
    ).rowCount;
  if (base === ctx.currentMap && !revoked) return;
  const row = (
    await db.query<{ through: string; until: string }>(
      `WITH dates AS (
    SELECT coalesce($5::date,max((r.published_at AT TIME ZONE $4)::date) FILTER (WHERE i.map_id=$2)) last_day,
      max((r.published_at AT TIME ZONE $4)::date) FILTER (WHERE i.map_id=$3) brand_day
    FROM signal_mass_labeling_items i JOIN signal_studio_roots r USING(workspace_id,root_id)
    WHERE i.workspace_id=$1 AND i.map_id IN ($2,$3) AND r.metrics AND r.llm
  ) SELECT last_day::text AS through,greatest(last_day,brand_day)::text AS until FROM dates
    WHERE last_day IS NOT NULL AND ($7 OR EXISTS (
      SELECT FROM signal_mass_labeling_items i JOIN signal_studio_roots r USING(workspace_id,root_id)
      WHERE i.workspace_id=$1 AND i.map_id=$3 AND r.metrics AND r.llm AND r.published_at IS NOT NULL
        AND ($6::date IS NULL OR r.published_at>=($6::date::timestamp AT TIME ZONE $4))
        AND NOT EXISTS(SELECT FROM signal_mass_labeling_items old
          WHERE old.workspace_id=$1 AND old.map_id=$2 AND old.root_id=i.root_id)))`,
      [s.workspace, base, ctx.currentMap, ctx.timezone, ctx.end, ctx.start, revoked],
    )
  ).rows[0];
  if (row)
    return {
      ...row,
      revoked,
      map: ctx.currentMap,
      timezone: ctx.timezone,
      source: ctx.measurement ?? s.study,
    };
}
export function editionStatus(pool: Database, s: Scope): Promise<EditionStatus | undefined> {
  return transaction<EditionStatus | undefined>(pool, s, async (db) => {
    const head = await latest(db, s);
    if (!head) return;
    const revision = head.id;
    const row = await previous(db, s, head.revision);
    if (row) {
      const orphan = !(await authorized(db, { ...s, actor: row.actor_id }, true, false));
      const failure = row.state === "failed" || ["failed", "canceled"].includes(row.status);
      return {
        revision,
        measurement: row.measurement_id,
        through: row.through,
        until: row.until,
        state: orphan ? "takeover" : failure ? "failed" : "running",
        reason: !failure
          ? undefined
          : row.status === "completed"
            ? "editing"
            : row.error_code === "study_market_mismatch"
              ? "market"
              : signalStudyContinuableV1(row.status, row.error_code) === "ceiling"
                ? "ceiling"
                : "measurement",
      };
    }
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
    const window = await windowFor(db, s, head.document);
    if (window)
      return {
        revision,
        state: "available",
        reason: window.revoked ? "license" : undefined,
        through: window.through,
        until: window.until,
        changes: prior?.changes,
      };
    if (prior)
      return { revision, state: "ready", changes: prior.changes, through: prior.through, until: prior.until };
  }).catch(() => undefined); // Optional notice. Reading the document has its own authorization.
}
export async function cancelEdition(pool: Pool, s: Scope, revision: string, id: string) {
  await transaction(pool, s, async (db) => {
    const head = await latest(db, s);
    if (!head || head.id !== revision) throw Error("revision_cambio");
    const changed = await db.query(
      `UPDATE study_edition_updates SET state='obsolete',lease=NULL,lease_until=NULL
      WHERE workspace_id=$1 AND study_id=$2 AND base_revision=$3 AND measurement_id=$4 AND state IN ('measuring','editing','failed')`,
      [s.workspace, s.study, head.revision, id],
    );
    if (!changed.rowCount) throw Error("revision_cambio");
    await cancelStudyInTransaction(db, { workspace_id: s.workspace, actor_user_id: s.actor, study_id: id });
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
      if (!retry && ["failed", "canceled"].includes(row.status)) {
        // A terminal measurement keeps its receipt. Recompute from the current map.
        await db.query(
          "UPDATE study_edition_updates SET state='obsolete',lease=NULL,lease_until=NULL WHERE measurement_id=$1",
          [row.measurement_id],
        );
      } else {
        if (row.state === "failed" || !(await authorized(db, { ...s, actor: row.actor_id }, true, false)))
          await db.query(
            `UPDATE study_edition_updates SET state='measuring',actor_id=$2,lease=NULL,lease_until=NULL
            WHERE measurement_id=$1`,
            [row.measurement_id, s.actor],
          );
        return row.measurement_id;
      }
    }
    const cut = await windowFor(db, s, head.document);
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
      VALUES($1,$2,$3,$4,$5,$6,$7)
      ON CONFLICT(workspace_id,study_id,base_revision) DO UPDATE SET measurement_id=excluded.measurement_id,
        actor_id=excluded.actor_id,through_day=excluded.through_day,until_day=excluded.until_day,state='measuring',created_at=clock_timestamp()
      WHERE study_edition_updates.state='obsolete'`,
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
  type Pending = Scope & { language: "es-MX" | "en-US"; primaryRole: string };
  const result: Pending[] = [];
  const db = await pool.connect();
  try {
    let cursor: string | null = null;
    while (result.length < 8) {
      const rows: Pending[] = (
        await db.query<Pending>(
          `SELECT u.workspace_id workspace,u.study_id study,
    w.organization_id organization,w.brand_id brand,u.actor_id actor,true team,a.primary_role "primaryRole",
    coalesce(m.cut->>'language','es-MX') AS language
    FROM study_edition_updates u JOIN signal_studies m ON m.id=u.measurement_id AND m.workspace_id=u.workspace_id
    JOIN signal_workspaces w ON w.id=u.workspace_id JOIN users a ON a.id=u.actor_id AND a.status='active' AND a.user_type='noisia_internal'
    WHERE w.status='active' AND a.primary_role IN (${NOISIA_TEAM_ROLES_SQL_V1})
      AND m.status='completed' AND (u.state='measuring' OR (u.state='editing' AND u.lease_until<now()))
    AND m.step='published' AND ($1::uuid IS NULL OR u.study_id>$1)
    ORDER BY u.study_id LIMIT 8`,
          [cursor],
        )
      ).rows;
      for (const row of rows) {
        if (
          (await authorized(db, row, true, false)) &&
          (await businessFeature(db, "studies", row.organization))
        )
          result.push(row);
        if (result.length === 8) break;
      }
      if (rows.length < 8) break;
      cursor = rows.at(-1)!.study;
    }
    return result;
  } finally {
    db.release();
  }
}
