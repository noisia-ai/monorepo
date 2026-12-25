import { canRestartStage, turnWaitMs, type TurnWait } from "./turn-recovery";
import { digest } from "./data-refs";
import { transaction, latest, type Scope } from "./composition-revisions";
import {authorizeStudyScope, requireMap,type Database } from "./data-scope";
import type { Pool, PoolClient } from "pg";
import { NOISIA_TEAM_ROLES_SQL_V1 } from "../brand-common";

export type NoEffect = {
  continuar_sin_efecto: "revision_cambio" | "sin_limites" | "requiere_reinicio" | "interrupcion_fallida";
};
export type Unit = Partial<NoEffect> & {
  key: string;
  name: string;
  attempt: number;
  actor_id: string;
  status: "running" | "done" | "approval" | "paused" | "failed";
  instruction: string;
  language: "es-MX" | "en-US";
  thread: string;
  profile_version?: number | null;
  sandbox_mode?: "tools" | "mount" | null;
  lease: string;
  pause_key: string | null;
  eta_seconds: number;
  revision: number;
  stale: boolean;
  reserved: string;
  actual: string | null;
  allowance: string;
  late: boolean;
  degraded?: boolean;
  pending?: string[];
  restartInMs?: number;
  reconcileOnly?: boolean;
  context_bytes?: string | number;
};
type Progress = Pick<Unit,"name"|"status"|"pending">;
export function terminalUnit(u: Progress) {
  return u.pending?.includes("mapa_reemplazado") || u.pending?.includes("acceso_denegado") || u.pending?.includes("estudio_incompleto") ||
    (u.name === "listo" && (u.pending?.includes("revision_incompleta") || u.pending?.includes("unidad_incompleta")));
}

// Count outcomes, never lease changes, budget pauses or journal reconciliation.
function exhausted(rows: Progress[], last: Progress) {
  const failed = (u: Progress) => u.name === last.name && u.status === "done" &&
    (u.pending?.includes("unidad_incompleta") || u.pending?.includes("proveedor_no_disponible"));
  return terminalUnit(last) || (failed(last) && rows.filter(failed).length >= 3);
}

// Older versions could skip exhausted chapters and record later stages.
// Only a successful replacement of that stage supersedes its last failure.
export function exhaustedStage(rows: Progress[]) {
  const settled = rows.filter(row => row.status === "done" || row.status === "failed");
  const latest = new Map(settled.map(row => [row.name,row]));
  return [...latest.values()].find(row => exhausted(settled,row));
}

export type RecoveryCursor = { interrupted: string; study: string };
type Interrupted = Scope & RecoveryCursor & {
  key: string;
  lease: string;
  language: Unit["language"];
  status: string;
  primaryRole: string;
  userType: string;
  organizationId: string | null;
};

// Discovery grants no rights. The ledger rechecks the actor, scope, feature,
// current head and lease under the study lock before anything can run.
export async function interruptedStudies(db: Pick<Pool, "query">, cursor?: RecoveryCursor) {
  const { rows } = await db.query<Interrupted>(`
    WITH latest AS (
      SELECT DISTINCT ON (study_id) study_id,workspace_id,actor_id,key,lease,language,revision,
        status,name,finished_at,heartbeat_at,pause_key,pending,instruction='review-publication' publication
      FROM study_agent_units
      ORDER BY study_id,started_at DESC,key DESC
    )
    SELECT interrupted.at_time::text interrupted, u.study_id study, u.workspace_id workspace, u.actor_id actor, w.brand_id brand,
      w.organization_id organization, true team, u.language,u.key,u.lease,
      a.status,a.primary_role "primaryRole",a.user_type "userType",a.organization_id "organizationId"
    FROM latest u
    CROSS JOIN LATERAL (SELECT CASE WHEN u.status='running' THEN u.heartbeat_at ELSE u.finished_at END at_time) interrupted
    JOIN users a ON a.id=u.actor_id AND a.status='active' AND a.user_type='noisia_internal'
      AND a.primary_role IN (${NOISIA_TEAM_ROLES_SQL_V1})
    JOIN signal_workspaces w ON w.id=u.workspace_id AND w.status='active'
    JOIN signal_studies s ON s.id=u.study_id AND s.workspace_id=w.id AND s.status='completed'
      AND s.step='published' AND s.output IS NOT NULL AND NOT s.receipt ? 'discarded'
    WHERE NOT u.publication
      AND ($1::timestamptz IS NULL OR (interrupted.at_time,u.study_id)<($1::timestamptz,$2::uuid))
      AND NOT u.pending && ARRAY['denegacion_confirmada','mapa_reemplazado','estudio_incompleto']
      AND (NOT 'acceso_denegado'=ANY(u.pending) OR (u.status='failed' AND 3>(
        SELECT count(*) FROM study_agent_units prev WHERE prev.study_id=u.study_id AND prev.name=u.name
          AND prev.revision=u.revision AND 'marca_actualizando'=ANY(prev.pending))))
      AND NOT (u.name='listo' AND u.pending && ARRAY['revision_incompleta','unidad_incompleta'])
      AND NOT (u.status='done' AND u.pending && ARRAY['unidad_incompleta','proveedor_no_disponible']
        AND 3 <= (SELECT count(*) FROM study_agent_units prev WHERE prev.study_id=u.study_id
          AND prev.name=u.name AND prev.status='done' AND prev.pending && ARRAY['unidad_incompleta','proveedor_no_disponible']))
      AND (
      (u.status='running' AND u.heartbeat_at < now()-interval '10 minutes') OR
      (u.finished_at < now()-interval '2 minutes' AND (
        (u.status='done' AND u.name<>'listo') OR u.status='failed' OR
        (u.status='paused' AND u.pause_key IS NULL AND cardinality(u.pending)>0)
      )))
    ORDER BY interrupted.at_time DESC,u.study_id DESC LIMIT 16`, [cursor?.interrupted ?? null,cursor?.study ?? null]);
  return rows;
}

export function spendingPause(unit: Unit) {
  return unit.status === "paused" && (!!unit.pause_key || !unit.pending?.length);
}

export type Budget = { cap: number; turn: number };
export function allocation(rows: Unit[], limits: Budget, extend = false, thread?: string) {
  const { turn, cap } = limits;
  const spent = rows.reduce((n, u) => n + Number(u.actual ?? u.reserved), 0);
  const allowance = Math.max(cap, ...rows.map((u) => Number(u.allowance))) + (extend ? cap : 0);
  if (![turn, cap, spent, allowance].every((v) => Number.isSafeInteger(v) && v >= 0) || !turn || !cap)
    throw Error("budget_invalid");
  // Reserve a conservative context margin (one token per byte at 15 micro USD).
  // It is a hold, never a grant to exceed the configured provider turn limit.
  // All charges and unresolved holds count across sessions. Only history
  // accessible in this session contributes to the context margin.
  const context = rows.reduce((n, r) => n + (thread && r.thread !== thread ? 0 : Number(r.context_bytes ?? 0)), 0);
  const estimate = turn + Math.ceil((context * 15) / 10000) * 10000;
  if (!Number.isSafeInteger(estimate) || estimate < turn) throw Error("budget_invalid");
  return { allowance, amount: Math.max(0, Math.floor(Math.min(estimate, allowance - spent) / 10000) * 10000) };
}
async function history(db: PoolClient, s: Scope) {
  const { rows } = await db.query<Unit>(
    `SELECT *, heartbeat_at < clock_timestamp()-interval '10 minutes' stale,
    clock_timestamp()+eta_seconds*interval '1 second'>min(started_at) OVER()+interval '3 hours' late
    FROM study_agent_units WHERE study_id=$1 AND workspace_id=$2 ORDER BY started_at,key`,
    [s.study, s.workspace],
  );
  // The read and the locked claim use the same deadline. Only project the
  // remaining delay to the team, never the journal or its remote identifiers.
  const last = rows.at(-1);
  // Rows settled by an older Studio can already be over the limit.
  const stopped = exhaustedStage(rows);
  if (stopped && last && (last.status === "done" || last.status === "failed")) {
    last.status = "failed";
    if (!terminalUnit(last)) last.pending = ["estudio_incompleto", ...(stopped.pending ?? [])];
  }
  if (last?.status === "paused" && last.pending?.includes("turno_pendiente")) {
    const result = await db.query<{ wait: TurnWait | null; now_ms: string }>(
      `SELECT journal->'turnWait' AS wait, floor(extract(epoch FROM clock_timestamp())*1000)::bigint AS now_ms
       FROM study_agent_sessions
       WHERE workspace_id=$1 AND organization_id=$2 AND brand_id=$3 AND actor_id=$4
         AND thread=$5 AND feature='studies'`,
      [s.workspace, s.organization, s.brand, last.actor_id, last.thread],
    );
    const wait = result.rows[0]?.wait;
    if (wait?.key === digest(last.key) && Number.isSafeInteger(wait.since)) {
      const remaining = wait.since + turnWaitMs - Number(result.rows[0]!.now_ms);
      if (remaining > 0) last.restartInMs = remaining;
      else last.pending = last.pending.map(reason => reason === "turno_pendiente" ? "turno_agotado" : reason);
    }
  }
  return rows;
}
// Never accept a session id from the browser, including after an operator handoff.
async function compositionSession(db: PoolClient, s: Scope, last: Unit) {
  return (await db.query<{ remote_id: string | null; journal: unknown }>(
    `SELECT remote_id, journal FROM study_agent_sessions
     WHERE workspace_id=$1 AND organization_id=$2 AND brand_id=$3 AND actor_id=$4
       AND thread=$5 AND feature='studies'`,
    [s.workspace, s.organization, s.brand, last.actor_id, last.thread],
  )).rows[0];
}

function waitingForTurn(pending?: string[]) {
  return pending?.includes("entrega_incierta") || pending?.includes("turno_pendiente");
}
type Next = { rotate?: boolean; name: string; eta: number; instruction: string };
export function ledger(database: Database, s: Scope) {
  function scoped<T>(work: (db: PoolClient) => Promise<T>) {
    return transaction(database, s, work);
  }
  return {
    state: () => scoped((db) => history(db, s)),
    brandUpdating: () => scoped(async db => !!(await db.query(
      "SELECT FROM signal_studio_pending WHERE workspace_id=$1 AND NOT coverage LIMIT 1",[s.workspace],
    )).rowCount),
    // Older workers recorded projection lag as a terminal access denial.
    // Only release that legacy marker after rechecking scope, cut and lease.
    rescueProjection:(unit:Unit)=>scoped(async db=>{
      const rows=await history(db,s),last=rows.at(-1);
      if(!last || last.key!==unit.key || last.lease!==unit.lease || last.actor_id!==s.actor ||
        last.status!=="failed" || !last.pending?.includes("acceso_denegado") ||
        last.pending.some(p=>["mapa_reemplazado","estudio_incompleto","denegacion_confirmada"].includes(p)) ||
        rows.filter(r=>r.revision===last.revision && r.name===last.name && r.pending?.includes("marca_actualizando")).length>=3)return;
      await requireMap(db,s,await authorizeStudyScope(db,s));
      await db.query(`UPDATE study_agent_units SET pending=array_replace(pending,'acceso_denegado','marca_actualizando')
        WHERE study_id=$1 AND key=$2 AND lease=$3 AND actor_id=$4 AND status='failed'`,[s.study,last.key,last.lease,s.actor]);
      return (await history(db,s)).at(-1);
    }),
    denyRecovery: (unit: Unit, code: "acceso_denegado"|"mapa_reemplazado"="acceso_denegado") => scoped(async db => {
      const last = (await history(db,s)).at(-1);
      if (!last || last.key !== unit.key || last.lease !== unit.lease || last.actor_id !== s.actor ||
          terminalUnit(last) || (last.status === "done" && last.name === "listo") ||
          (last.status === "running" && !last.stale) ||
          spendingPause(last) || last.status === "approval" || last.instruction === "review-publication") return;
      await db.query(`UPDATE study_agent_units SET status='failed',degraded=true,
        pending=array_prepend($5::text,array_prepend('denegacion_confirmada',pending)),finished_at=clock_timestamp()
        WHERE study_id=$1 AND key=$2 AND lease=$3 AND actor_id=$4`,[s.study,last.key,last.lease,s.actor,code]);
    }),
    expiredJournal: (key: string) => scoped(async (db) => {
      const last = (await history(db, s)).at(-1);
      if (last?.key !== key || last.status !== "paused" || !last.pending?.includes("turno_agotado")) return;
      return (await compositionSession(db, s, last))?.journal;
    }),
    legacy: () =>
      scoped(
        async (db) =>
          !!(
            await db.query("SELECT FROM study_revisions WHERE workspace_id=$1 AND study_id=$2 LIMIT 1", [
              s.workspace,
              s.study,
            ])
          ).rowCount,
      ),
    // A change after composition may require fresh review. Continuing grants
    // just that review tranche. It neither calls Opus nor publishes on its own.
    pausePublication: (revision: number, tranche: number) =>
      scoped(async (db) => {
        if (!Number.isSafeInteger(tranche) || tranche < 1) throw Error("budget_invalid");
        const rows = await history(db, s),
          last = rows.at(-1);
        if (last?.status === "paused" && last.instruction === "review-publication" && last.revision === revision)
          return;
        if (
          !last ||
          last.status !== "done" ||
          last.name !== "listo" ||
          (await latest(db, s))?.revision !== revision
        )
          throw Error("revision_cambio");
        const attempt = last.attempt + 1;
        await db.query(
          `INSERT INTO study_agent_units(workspace_id,study_id,actor_id,name,attempt,key,
      status,revision,eta_seconds,reserved,actual,allowance,thread,instruction,pause_key,language,profile_version,sandbox_mode)
      VALUES($1,$2,$3,'listo',$4,$5,'paused',$6,0,0,0,$7,$8,'review-publication',$9,$10,$11,$12)`,
          [
            s.workspace,
            s.study,
            s.actor,
            attempt,
            "estudio:" + s.study + ":unidad:listo:" + attempt,
            revision,
            last.allowance,
            last.thread,
            "review:" + tranche,
            last.language,
            last.profile_version,
            last.sandbox_mode,
          ],
        );
      }),
    resumePublication: (expected: string) =>
      scoped(async (db) => {
        const last = (await history(db, s)).at(-1);
        if (
          !last ||
          last.key !== expected ||
          last.status !== "paused" ||
          last.instruction !== "review-publication"
        )
          throw Error("revision_cambio");
        await db.query("UPDATE study_agent_units SET status='done',finished_at=clock_timestamp() WHERE key=$1", [
          expected,
        ]);
      }),
    async claim(opts: {
      request: "start" | "wake" | "continue" | "restart" | "approve" | "next";
      expected?: string;
      expectedHead?: string;
      recoveryLease?: string;
      reconcileOnly?: boolean;
      interrupt?: (id: string) => Promise<void>;
      thread: string;
      version?: number;
      mode?: "tools" | "mount";
      language: Unit["language"];
      limits: Budget | null;
      next: (rows: Unit[], document: unknown, revision: number) => Next | undefined;
    }) {
      return scoped(async (db) => {
        const rows = await history(db, s),
          last = rows.at(-1);
        if (last?.instruction === "review-publication" || (last && terminalUnit(last))) return;
        if (opts.recoveryLease !== undefined && (
          !last || last.lease !== opts.recoveryLease || last.actor_id !== s.actor ||
          !opts.limits || spendingPause(last) || last.status === "approval" ||
          (last.status === "done" && last.name === "listo")
        )) return;
        if (last && last.language !== opts.language) throw Error("study_changed");
        const restart = opts.request === "restart";
        const stranded = last?.status === "paused" && canRestartStage(last.pending);
        const reconcile = opts.request === "continue" && opts.reconcileOnly && stranded &&
          last?.pending?.includes("turno_agotado");
        const unchanged = (continuar_sin_efecto: NoEffect["continuar_sin_efecto"]): Unit | undefined =>
          last && { ...last, continuar_sin_efecto };
        if (stranded && opts.request === "continue" && !reconcile) return unchanged("requiere_reinicio");
        if (restart !== !!stranded && !reconcile) return;
        if (opts.reconcileOnly && !reconcile) return unchanged("revision_cambio");
        // A restart has its own journal and provider session. Keep all old
        // receipts and uncertain holds in the study's allocation.
        let thread =
          restart && last ? digest([opts.thread, "restart", last.key]) : (last?.thread ?? opts.thread);
        const handoff = async () => {
          if (!last || thread !== last.thread || last.actor_id === s.actor) return;
          // Only transfer the composition session bound to the locked study, never a chat selected by the caller.
          await db.query(
            `UPDATE study_agent_sessions SET actor_id=$1, revision=revision+1,updated_at=now()
            WHERE workspace_id=$2 AND brand_id=$3 AND organization_id=$4 AND thread=$5
              AND actor_id=$6 AND feature='studies'`,
            [s.actor, s.workspace, s.brand, s.organization, thread, last.actor_id],
          );
        };
        if ((!last && opts.request !== "start") || (last && opts.request === "start")) return;
        if (last && opts.expected !== last.key) return;
        if (last?.status === "running") {
          if (!last.stale || opts.request !== "wake") return;
          if (!opts.limits) return unchanged("sin_limites");
          await handoff();
          const refreshed = await db.query<Unit>(
            `UPDATE study_agent_units SET actor_id=$3,lease=gen_random_uuid(), heartbeat_at=clock_timestamp()
            WHERE key=$1 AND lease=$2 RETURNING *`,
            [last.key, last.lease, s.actor],
          );
          return refreshed.rows[0];
        }
        const head = await latest(db, s);
        if (last?.status === "paused" && (restart || reconcile || waitingForTurn(last.pending))) {
          if (!restart && opts.request !== "continue") return;
          if (opts.expectedHead !== head?.id) return unchanged("revision_cambio");
          if (!restart && Number(last.reserved) <= 0) {
            // Never fund an uncertain delivery with a new reservation on Continue.
            return (await db.query<Unit>(
              `UPDATE study_agent_units SET pending=ARRAY['turno_sin_reserva']
               WHERE key=$1 AND lease=$2 AND status='paused' AND reserved=0 RETURNING *`,
              [last.key, last.lease],
            )).rows[0];
          }
          if (!opts.limits) return unchanged("sin_limites");
          if (!restart) {
            await handoff();
            // Continue a lost acknowledgement under its original lease budget
            // and key. Only the new lease holder can reconcile or resend it.
            const resumed = (await db.query<Unit>(
              `UPDATE study_agent_units SET status='running',actor_id=$3,lease=gen_random_uuid(),
                heartbeat_at=clock_timestamp(),finished_at=NULL,actual=NULL,pause_key=NULL,pending='{}',degraded=false
                WHERE key=$1 AND lease=$2 AND status='paused' RETURNING *`,
              [last.key,last.lease,s.actor],
            )).rows[0];
            if (resumed && reconcile) resumed.reconcileOnly = true;
            return resumed;
          }
        }
        if (last?.status === "approval") {
          if (opts.request !== "approve" || !head) return;
          // Recheck the action stamp inside the transaction, even for a new assistant revision.
          if (!opts.expectedHead || opts.expectedHead !== head.id) throw Error("revision_cambio");
          await db.query("UPDATE study_agent_units SET status='done',revision=$2 WHERE key=$1", [
            last.key,
            head.revision,
          ]);
          last.status = "done";
        } else if (last && (last.status === "paused" || last.status === "failed")) {
          if (opts.request !== "continue" && !restart) return;
        } else if (last && !["next", "wake"].includes(opts.request)) return;
        const next = opts.next(rows, head?.document, head?.revision ?? 0);
        if (!next || (restart && next.name !== last?.name)) return;
        // A disconnected provider keeps the full outstanding reservation. Never
        // splice a new instruction into that uncertain session.
        const rotate = !restart && next.rotate && last?.status === "done" &&
          (last.actual != null || last.pending?.includes("proveedor_no_disponible"));
        if (rotate) thread = digest([opts.thread, "group", last.key, next.name]);
        if (last && restart) {
          // Only the winning Restart can interrupt. The bounded callback must
          // succeed before we release the old stage or fund a new session.
          const remote = (await compositionSession(db, s, last))?.remote_id;
          if (remote) {
            if (!opts.interrupt) return unchanged("interrupcion_fallida");
            try {
              await opts.interrupt(remote);
            } catch {
              return unchanged("interrupcion_fallida");
            }
          }
        }
        if (last && (last.status === "paused" || last.status === "failed"))
          await db.query("UPDATE study_agent_units SET status='failed' WHERE key=$1", [last.key]);
        await handoff();
        const attempt = 1 + rows.filter((u) => u.name === next.name).length;
        const key = `estudio:${s.study}:unidad:${next.name}:${attempt}`;
        // A reviewer continuation grants only that review tranche. Never pass its marker to the composer.
        const reviewPause = last?.pause_key?.startsWith("review:");
        const extra =
          opts.limits !== null &&
          opts.request === "continue" &&
          opts.recoveryLease === undefined &&
          !reviewPause &&
          !allocation(rows, opts.limits, false, thread).amount;
        // 0390 requires a positive allowance. One micro-USD is below the minimum
        // cent and can never fund a turn. Keep any existing allowance unchanged.
        const { amount, allowance } = opts.limits
          ? allocation(rows, opts.limits, extra, thread)
          : { amount: 0, allowance: Number(last?.allowance ?? 1) };
        const status = amount ? "running" : "paused";
        const row = (
          await db.query<Unit>(
            `INSERT INTO study_agent_units(workspace_id,study_id,actor_id,name,attempt,key,
          status,revision,eta_seconds,reserved,allowance,thread,instruction,pause_key,language,profile_version,sandbox_mode,pending)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18) RETURNING *`,
            [
              s.workspace,
              s.study,
              s.actor,
              next.name,
              attempt,
              key,
              status,
              head?.revision ?? 0,
              next.eta,
              amount,
              allowance,
              thread,
              next.instruction,
              last?.status === "paused" && !restart && !reviewPause ? last.pause_key : null,
              opts.language,
              (restart || rotate ? opts.version : last?.profile_version ?? opts.version) ?? null,
              (restart || rotate ? opts.mode : last?.sandbox_mode ?? opts.mode) ?? null,
              opts.limits ? [] : ["presupuesto_invalido"],
            ],
          )
        ).rows[0];
        return row;
      });
    },
    heartbeat: (u: Unit) =>
      scoped(async (db) => {
        if (
          !(
            await db.query(
              `UPDATE study_agent_units SET heartbeat_at=clock_timestamp()
        WHERE key=$1 AND lease=$2 AND status='running' AND study_id=$3 AND actor_id=$4`,
              [u.key, u.lease, s.study, s.actor],
            )
          ).rowCount
        )
          throw Error("lease_changed");
      }),
    finish: (
      u: Unit,
      status: Unit["status"],
      actual: number | null,
      pause?: string,
      pending: string[] = [],
      contextBytes = 0,
      recovered?: (key: string) => number | null,
    ) =>
      scoped(async (db) => {
        const head = await latest(db, s);
        if(pending.includes("acceso_denegado"))pending=[...pending,"denegacion_confirmada"];
        if (terminalUnit({...u,status,pending})) status = "failed";
        else if (status === "done" && (pending.includes("unidad_incompleta") || pending.includes("proveedor_no_disponible"))) {
          const rows = await history(db,s);
          const settled = {...u,status,pending};
          if (exhausted([...rows,settled],settled)) {
            status = "failed";
            pending = ["estudio_incompleto",...pending];
          }
        }
        const result = await db.query(
          `UPDATE study_agent_units SET status=$3,actual=$4,revision=$5,pause_key=$6,pending=$9::text[],degraded=cardinality($9::text[])>0,context_bytes=$10,
        finished_at=clock_timestamp(),heartbeat_at=clock_timestamp() WHERE key=$1 AND lease=$2 AND status='running'
        AND study_id=$7 AND actor_id=$8`,
          [
            u.key,
            u.lease,
            status,
            actual,
            // Late receipts still need the original baseline for the saved-work check.
            status === "paused" && (waitingForTurn(pending) || pending.includes("turno_agotado"))
              ? u.revision : head?.revision ?? 0,
            pause ?? null,
            s.study,
            s.actor,
            pending,
            contextBytes,
          ],
        );
        if (!result.rowCount) throw Error("lease_changed");
        if (!recovered) return status;
        // A recovered reading was already receipted by the journal trigger.
        // Replace the matching unit hold without issuing a second debit.
        const held = await db.query<{ key: string }>(
          `SELECT key FROM study_agent_units
          WHERE workspace_id=$1 AND study_id=$2 AND thread=$3 AND key<>$4
          AND finished_at IS NOT NULL AND actual IS NULL AND reserved>0`,
          [s.workspace, s.study, u.thread, u.key],
        );
        for (const prior of held.rows) {
          const value = recovered(prior.key);
          if (value === null || !Number.isSafeInteger(value) || value < 0) continue;
          await db.query(
            `UPDATE study_agent_units SET actual=$2 WHERE key=$1 AND actual IS NULL
             AND workspace_id=$3 AND study_id=$4 AND thread=$5`,
            [prior.key, value, s.workspace, s.study, u.thread],
          );
        }
        return status;
      }),
    tables: () =>
      scoped(
        async (db) =>
          (
            await db.query<{ snapshot: unknown }>(
              `SELECT snapshot FROM study_refs
      WHERE study_id=$1 AND workspace_id=$2 AND brand_id=$3 AND scope='study' AND kind='dato' AND snapshot ? 'rows'
        AND octet_length(snapshot::text)<500000 ORDER BY ref_id LIMIT 16`,
              [s.study, s.workspace, s.brand],
            )
          ).rows,
      ),
  };
}
