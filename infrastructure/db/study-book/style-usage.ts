import type { PoolClient } from "pg";
import { styleTransaction, type Store, type StyleScope } from "./style-layers";

export type Call = {
  kind: "configuration" | "image" | "review" | "logo";
  model: string;
  scene?: string;
  reserve: number;
  cap: number;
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
export function billing(pool: Store, s: StyleScope): Billing {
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
          const [totals] = (
            await db.query(
              `SELECT sum(coalesce(spent,reserved)) total,
          count(*) FILTER (WHERE kind=$3) attempts, count(*) FILTER (WHERE kind=$3 AND scene=$4) takes FROM study_style_calls WHERE
          (study_id=$1 OR ($1::uuid IS NULL AND study_id IS NULL AND actor_id=$2 AND created_at>=date_trunc('day',now())))`,
              [s.studyId, s.actorId, kind, scene],
            )
          ).rows;
          if (
            Number(totals.total) + reserve > cap ||
            (kind === "image" && (Number(totals.attempts) >= 15 || Number(totals.takes) >= 2)) ||
            (kind === "logo" && Number(totals.attempts) >= 40)
          ) {
            await receipt(db, s, crypto.randomUUID(), model, reserve, 0, true);
            return null;
          }
          return (
            await db.query<{ id: string }>(
              `INSERT INTO study_style_calls(actor_id,study_id,kind,model,scene,reserved)
          VALUES($1,$2,$3,$4,$5,$6) RETURNING id`,
              [s.actorId, s.studyId, kind, model, scene, reserve],
            )
          ).rows[0]!.id;
        },
        true,
      );
      if (!id) throw Error("cap");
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
