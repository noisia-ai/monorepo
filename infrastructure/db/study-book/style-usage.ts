import { signalContinuedCeilingMicroUsdV1, SIGNAL_SPEND_CEILING_MAX_MICRO_USD_V1 } from "../signal-spend-ceiling";
import type { PoolClient } from "pg";
import { latestCandidate, savedPhoto } from "./style-assets";
import { attemptPrefix, scenePurchaseLimit } from "./style-history";
import { styleTransaction, type Store, type StyleScope } from "./style-layers";

export type Call = {
  kind: "configuration" | "image" | "review" | "logo";
  model: string;
  scene?: string;
  version?: { hash: string; spec: unknown };
  rejectedCandidate?: string;
  reserve: number;
  cap: number;
  pending?: Record<string, unknown>;
};
export type Billing = {
  reserve: (call: Call) => Promise<string>;
  settle: (id: string, spent: number | null) => Promise<void>;
};
async function receipt(
  db: PoolClient,
  s: StyleScope,
  id: string,
  model: string,
  estimate: number,
  spent: number | null,
  paused: boolean,
) {
  await db.query(
    `INSERT INTO noisia_usage_events(source_digest,session_digest,feature,profile,model,actor_id,
    organization_id,brand_id,workspace_id,estimated_cents,actual_cents,paused)
    VALUES(sha256(convert_to('style:'||$1::text,'UTF8')),sha256(convert_to('style:'||$2::text,'UTF8')),
      'estudios','estudio',$3,$4,$5,$6,$7,$8::numeric/10000,$9::numeric/10000,$10)
    ON CONFLICT(source_digest) DO NOTHING`,
    [id, s.studyId ?? id, model, s.actorId, s.organizationId, s.brandId, s.workspaceId, estimate, spent, paused],
  );
}
// Keep requests (including an already paid image awaiting review) and all amounts off the client.
const pendingScope = `actor_id=$1 AND organization_id IS NOT DISTINCT FROM $2 AND brand_id IS NOT DISTINCT FROM $3
  AND paused AND resumed_at IS NULL`;
export async function pausedWork(db: PoolClient, s: StyleScope) {
  return (
    await db.query<{ id: string; layer: string; name: string | null }>(
      `SELECT c.id, coalesce(c.pending->>'layer','marca') layer,
      (SELECT st.name FROM signal_studies st WHERE st.id=c.study_id) name
      FROM study_style_calls c WHERE ${pendingScope} ORDER BY created_at DESC LIMIT 20`,
      [s.actorId, s.organizationId, s.brandId],
    )
  ).rows;
}
export async function readPause(db: PoolClient, s: StyleScope, id: string) {
  const [row] = (
    await db.query<{ study_id: string | null; kind: string; scene: string | null; pending: Record<string, unknown> }>(
      `SELECT study_id,kind,scene,pending FROM study_style_calls WHERE ${pendingScope} AND id=$4`,
      [s.actorId, s.organizationId, s.brandId, id],
    )
  ).rows;
  if (!row) throw Error("theme_changed");
  return row;
}
export function billing(pool: Store, s: StyleScope, resumeId?: string): Billing {
  return {
    async reserve(call) {
      const { kind, cap, reserve, scene, model } = call;
      if (![reserve, cap].every((v) => Number.isSafeInteger(v) && v >= 0) || (kind !== "logo" && !reserve))
        throw Error("invalid_price");
      const id = await styleTransaction(
        pool,
        s,
        async (db) => {
          await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
            "style-cost:" + (s.studyId ?? s.actorId),
          ]);
          // Store the version for reuse and coverage, but bill the limit against
          // the stable scene key, including pre-version and in-flight purchases.
          const version = kind === "image" ? call.version : undefined;
          const attemptKey = version ? JSON.stringify([scene, version.hash]) : scene;
          const [totals] = (
            await db.query(
              `SELECT sum(coalesce(spent,reserved)) total,max(continued_ceiling) ceiling,
          bool_or(kind='image' AND settled_at IS NULL AND (scene=$4 OR left(scene,length($5))=$5)) inflight,
          count(*) FILTER (WHERE kind=$3) attempts, count(*) FILTER (WHERE kind=$3 AND (
            scene=$4 OR left(scene, length($5))=$5
          )) takes FROM study_style_calls WHERE NOT paused AND
          (study_id=$1 OR ($1::uuid IS NULL AND study_id IS NULL AND actor_id=$2 AND created_at>=date_trunc('day',now())))`,
              [s.studyId, s.actorId, kind, scene, scene ? attemptPrefix(scene) : null],
            )
          ).rows;
          if (kind === "image" && scene) {
            if (totals.inflight) throw Error("scene_busy");
            // A charged version with no archived receipt may exist only in
            // object storage. Do not buy again while it awaits reconciliation.
            if (version && Number(totals.takes) > 0) {
              const missing = await db.query(
                `SELECT FROM study_style_calls c WHERE c.study_id=$1 AND c.kind='image' AND NOT c.paused
                  AND c.spent>0 AND left(c.scene,length($2))=$2 AND NOT EXISTS (
                    SELECT FROM study_style_assets a WHERE a.study_id=c.study_id AND a.kind='candidate'
                      AND (a.metadata->>'receipt'=c.id::text OR (
                        a.metadata->>'receipt' IS NULL AND a.mime='image/png'
                        AND c.scene='[' || to_json(a.metadata->>'scene')::text || ',' || to_json(a.metadata->>'sceneHash')::text || ']'
                        AND a.created_at>=c.created_at AND NOT EXISTS (
                          SELECT FROM study_style_calls newer WHERE newer.study_id=c.study_id AND newer.kind='image'
                          AND NOT newer.paused AND newer.scene=c.scene AND newer.created_at>c.created_at
                          AND newer.created_at<=a.created_at)))
                  ) LIMIT 1`,
                [s.studyId, attemptPrefix(scene)],
              );
              if (missing.rowCount) throw Error("archive_failed");
            }
            // The previous request may already have settled between the caller's
            // lookup and this lock. Only its own explicit visual retry may proceed.
            const paid = await latestCandidate(db, s, scene);
            if (paid && (paid.key !== call.rejectedCandidate || paid.reason !== "review_rejected"))
              throw Error("scene_busy");
            if (version && Number(totals.takes) < scenePurchaseLimit && (await savedPhoto(db, s, scene, version.hash)))
              throw Error("scene_busy");
          }
          const spent = Number(totals.total);
          const needed = spent + reserve;
          let ceiling = Math.max(cap, Number(totals.ceiling));
          // Count image reservations across turns and plan edits under the study lock.
          // Reviews, pauses and other scene keys do not spend an image attempt.
          const sceneLimit = kind === "image" && Number(totals.takes) >= scenePurchaseLimit;
          if (
            sceneLimit ||
            (kind === "image" && Number(totals.attempts) >= 15) ||
            (kind === "logo" && Number(totals.attempts) >= 40) ||
            needed > SIGNAL_SPEND_CEILING_MAX_MICRO_USD_V1
          ) {
            await receipt(db, s, crypto.randomUUID(), model, reserve, 0, true);
            return sceneLimit ? "scene_limit" : "limit";
          }
          if (resumeId) {
            const claim = await db.query(
              `UPDATE study_style_calls SET resumed_at=clock_timestamp(),pending=NULL
                WHERE ${pendingScope} AND id=$4 AND study_id IS NOT DISTINCT FROM $5 AND kind=$6
                  AND scene IS NOT DISTINCT FROM $7 RETURNING id`,
              [s.actorId, s.organizationId, s.brandId, resumeId, s.studyId, kind, scene],
            );
            if (!claim.rowCount) throw Error("theme_changed");
            if (needed > ceiling)
              ceiling = signalContinuedCeilingMicroUsdV1({
                spent_micro_usd: spent,
                estimated_micro_usd: reserve,
                remaining_micro_usd: reserve,
              });
          }
          if (needed > ceiling) {
            const existing = await db.query(
              `SELECT FROM study_style_calls WHERE ${pendingScope} AND study_id IS NOT DISTINCT FROM $4
               AND kind=$5 AND scene IS NOT DISTINCT FROM $6 AND pending=$7::jsonb`,
              [s.actorId, s.organizationId, s.brandId, s.studyId, kind, scene, JSON.stringify(call.pending ?? {})],
            );
            if (existing.rowCount) return null;
            const pause = crypto.randomUUID();
            await db.query(
              `INSERT INTO study_style_calls(id,actor_id,study_id,kind,model,scene,reserved,spent,
                settled_at,organization_id,brand_id,paused,pending)
              VALUES($1,$2,$3,$4,$5,$6,$7,0,clock_timestamp(),$8,$9,true,$10)`,
              [
                pause,
                s.actorId,
                s.studyId,
                kind,
                model,
                scene,
                reserve,
                s.organizationId,
                s.brandId,
                JSON.stringify(call.pending ?? {}),
              ],
            );
            await receipt(db, s, pause, model, reserve, 0, true);
            return null;
          }
          const row = await db.query<{ id: string }>(
            `INSERT INTO study_style_calls(actor_id,study_id,kind,model,scene,reserved,organization_id,brand_id,continued_ceiling)
             VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
            [
              s.actorId,
              s.studyId,
              kind,
              model,
              attemptKey,
              reserve,
              s.organizationId,
              s.brandId,
              resumeId && ceiling > cap ? ceiling : null,
            ],
          );
          return row.rows[0]!.id;
        },
        true,
      );
      if (!id) throw Error("cap");
      if (id === "limit" || id === "scene_limit") throw Error(id);
      resumeId = undefined;
      return id;
    },
    async settle(id, spent) {
      if (spent !== null && (!Number.isSafeInteger(spent) || spent < 0)) throw Error("invalid_price");
      // A role change after dispatch must not erase the expense. Settlement is tied to the reservation.
      const db = await pool.connect();
      try {
        await db.query("BEGIN");
        const [row] = (
          await db.query(
            `UPDATE study_style_calls SET spent=$2,settled_at=clock_timestamp() WHERE id=$1 AND actor_id=$3
          AND study_id IS NOT DISTINCT FROM $4 AND settled_at IS NULL RETURNING reserved,model`,
            [id, spent, s.actorId, s.studyId],
          )
        ).rows;
        if (row) await receipt(db, s, id, row.model, Number(row.reserved), spent, false);
        await db.query("COMMIT");
      } catch (error) {
        await db.query("ROLLBACK");
        throw error;
      } finally {
        db.release();
      }
    },
  };
}
