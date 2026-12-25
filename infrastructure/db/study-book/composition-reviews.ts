import { randomUUID } from "node:crypto";
import { latest, transaction, type Scope } from "./composition-revisions";
import type { Database } from "./data-scope";

type Batch = { revision: number; signature: string; batch: number };
export type Claim = Batch & { reserved: number; cap: number; retryAfter?: string };
export type ReviewRecord = { findings: unknown; dismissed_by: string | null };
// Only an array is a completed review. A failed attempt records a closed
// diagnostic in the same JSONB column without clearing earlier blockers.
const failures = ["review_parse", "review_schema", "review_ids", "review_stop", "review_transport"] as const;
export type ReviewFailure = { failure: (typeof failures)[number] };

// Pre-P5 retries could leave multiple leases for a single batch. Count each
// confirmed charge, plus one outstanding hold per logical batch, regardless of age.
export const EDITION_BATCH = 1_000_000;
function charges(filter = "") {
  return `SELECT reserved,actual FROM study_agent_reviews
  WHERE study_id=$1 AND workspace_id=$2 ${filter} AND actual IS NOT NULL
  UNION ALL
  SELECT max(reserved) AS reserved,NULL::bigint AS actual FROM study_agent_reviews
  WHERE study_id=$1 AND workspace_id=$2 ${filter} AND actual IS NULL
  GROUP BY CASE WHEN batch=1000000 THEN signature ELSE split_part(signature,':',1) END,batch,(split_part(signature,':',2)='retry')`;
}
export const reviewCharges = charges();

export function reviews(database: Database, s: Scope) {
  return {
    reserve: (v: Claim): Promise<ReviewRecord | { ticket: Claim }> =>
      transaction(database, s, async (db) => {
        const head = await latest(db, s);
        if (head?.revision !== v.revision) throw Error("revision_cambio");
        const edition = v.batch === EDITION_BATCH;
        const existing = (
          await db.query<ReviewRecord & { actual: string | null; signature: string }>(
            `SELECT findings,dismissed_by,actual,signature FROM study_agent_reviews
        WHERE study_id=$1 AND workspace_id=$2 AND split_part(signature,':',1)=$3 AND batch=$4 AND revision<=$5 AND ($4<>1000000 OR revision=$5)
        ORDER BY coalesce(jsonb_typeof(findings)='array',false) DESC,($4<>1000000 AND actual IS NULL) DESC,($4<>1000000 AND split_part(signature,':',2)='retry') DESC,revision DESC,created_at DESC LIMIT 1`,
            [s.study, s.workspace, v.signature, v.batch, v.revision],
          )
        ).rows[0];
        if (Array.isArray(existing?.findings))
          return { findings: existing.findings, dismissed_by: existing.dismissed_by };
        // A timeout cannot prove that the provider did not charge this request.
        // Review retries require the caller’s exact failed delivery. A manual
        // update can also resume a settled transport failure under its own cap.
        // Neither path takes over an active or unknown delivery.
        const retryAfter =
          v.retryAfter ??
          (edition &&
          existing?.actual === null &&
          (existing.findings as ReviewFailure | null)?.failure === "review_transport"
            ? existing.signature
            : undefined);
        if (
          retryAfter &&
          (!existing ||
            existing.signature !== retryAfter ||
            (!edition && existing.signature.includes(":retry:")) ||
            (existing.findings as ReviewFailure | null)?.failure !== "review_transport")
        )
          throw Error("review_unknown");
        if (existing?.actual === null && !retryAfter) throw Error("review_unknown");
        const ticket = { ...v, signature: v.signature + (retryAfter ? ":retry:" : ":") + randomUUID() };
        const budget = (
          await db.query(
            `SELECT (SELECT coalesce(sum(split_part(pause_key,':',2)::bigint),0) FROM study_agent_units
        WHERE study_id=$1 AND workspace_id=$2 AND status IN ('failed','done') AND pause_key ~ '^review:[0-9]+$') extra,
        coalesce(sum(coalesce(actual,reserved)),0) amount FROM (${charges(edition ? "AND batch=1000000 AND revision=$3" : "AND batch<>1000000")}) charges`,
            edition ? [s.study, s.workspace, v.revision] : [s.study, s.workspace],
          )
        ).rows[0];
        const allowance = v.cap + (edition ? 0 : Number(budget.extra));
        if (
          !Number.isSafeInteger(allowance) ||
          !Number.isSafeInteger(v.cap) ||
          v.cap < 1 ||
          Number(budget.amount) + v.reserved > allowance
        )
          throw Error("review_cap");
        await db.query(
          `INSERT INTO study_agent_reviews(workspace_id,study_id,revision,actor_id,batch,signature,reserved)
        VALUES($1,$2,$3,$4,$5,$6,$7)`,
          [s.workspace, s.study, v.revision, s.actor, v.batch, ticket.signature, v.reserved],
        );
        return { ticket };
      }),
    settle: (v: Claim, actual: number | null, findings: unknown[] | ReviewFailure) =>
      transaction(database, s, async (db) => {
        if (!Array.isArray(findings) && !failures.includes(findings.failure)) throw Error("review_invalid");
        const record = Array.isArray(findings) ? findings : { failure: findings.failure };
        const result = await db.query(
          `UPDATE study_agent_reviews SET actual=$7,findings=$8::jsonb
        WHERE workspace_id=$1 AND study_id=$2 AND revision=$3 AND actor_id=$4 AND batch=$5 AND signature=$6
        AND actual IS NULL AND findings IS NULL RETURNING reserved`,
          [s.workspace, s.study, v.revision, s.actor, v.batch, v.signature, actual, JSON.stringify(record)],
        );
        if (result.rowCount !== 1) throw Error("review_changed");
        const id = "review:" + s.study + ":" + v.revision + ":" + v.signature + ":" + v.batch;
        await db.query(
          `INSERT INTO noisia_usage_events(source_digest,session_digest,feature,profile,model,actor_id,
        organization_id,brand_id,workspace_id,estimated_cents,actual_cents,paused)
        VALUES(sha256(convert_to($1,'UTF8')),sha256(convert_to($2,'UTF8')),'estudios','estudio','claude-sonnet-4-6',
          $3,$4,$5,$6,$7::numeric/10000,$8::numeric/10000,false) ON CONFLICT(source_digest) DO NOTHING`,
          [
            id,
            "review:" + s.study,
            s.actor,
            s.organization,
            s.brand,
            s.workspace,
            result.rows[0].reserved,
            actual,
          ],
        );
      }),
    open: (revision: number) =>
      transaction(database, s, async (db) =>
        (
          await db.query<{ detail: string }>(
            `SELECT issue->>'detalle' AS detail
      FROM study_agent_reviews r CROSS JOIN LATERAL jsonb_array_elements(
        CASE WHEN jsonb_typeof(r.findings)='array' THEN r.findings ELSE '[]'::jsonb END) issue
      WHERE r.workspace_id=$1 AND r.study_id=$2 AND r.revision<=$3 AND issue->>'severidad'='alto' AND r.dismissed_by IS NULL
        AND NOT EXISTS(SELECT FROM study_agent_reviews newer WHERE newer.study_id=r.study_id
          AND newer.workspace_id=r.workspace_id AND newer.batch=r.batch AND jsonb_typeof(newer.findings)='array' AND newer.revision>r.revision AND newer.revision<=$3)`,
            [s.workspace, s.study, revision],
          )
        ).rows.map((r) => r.detail),
      ),
    dismiss: (revision: number, reason: string) =>
      transaction(database, s, async (db) => {
        const head = await latest(db, s);
        if (head?.revision !== revision || !reason.trim() || reason.length > 300)
          throw Error("revision_cambio");
        const changed = await db.query(
          `UPDATE study_agent_reviews r SET dismissed_by=u.id,dismissal=u.full_name||' · '||$4
        FROM users u WHERE u.id=$1 AND u.status='active' AND u.user_type='noisia_internal' AND length(trim(u.full_name))>0
        AND r.workspace_id=$2 AND r.study_id=$3 AND r.revision<=$5 AND r.dismissed_by IS NULL
        AND r.findings @> '[{"severidad":"alto"}]' AND NOT EXISTS(SELECT FROM study_agent_reviews newer
         WHERE newer.study_id=r.study_id AND newer.workspace_id=r.workspace_id AND newer.batch=r.batch AND jsonb_typeof(newer.findings)='array' AND newer.revision>r.revision AND newer.revision<=$5)`,
          [s.actor, s.workspace, s.study, reason, revision],
        );
        if (!changed.rowCount) throw Error("review_changed");
      }),
  };
}
