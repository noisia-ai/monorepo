import { pendingEditions } from "@noisia/db/study-book/edition-update";
import { runEdition } from "./edition-update";
import type { Pool } from "pg";
import { interruptedStudies, ledger, spendingPause, terminalUnit, type RecoveryCursor, type Unit } from "@noisia/db/study-book/composition-units";
import { prepareRecoveryMap } from "@noisia/db/study-book/composition-map";
import { revisionStore } from "@noisia/db/study-book/composition-revisions";
import { canRestartStage } from "@noisia/db/study-book/turn-recovery";
import { composerEnabled } from "./catalog";
import { scope } from "./compose";
import { accessFailure, afterUnit, context, drive, previewRecovery, type Start } from "./units";

export function recoveryStart(last: Unit, expectedHead?: string): Start | undefined {
  if (terminalUnit(last) || last.instruction === "review-publication" || spendingPause(last) ||
      last.status === "approval" || (last.status === "done" && last.name === "listo") ||
      (last.status === "running" && !last.stale)) return;
  const stamp = { expected: last.key, recoveryLease: last.lease };
  if (last.status === "done" || last.status === "running") return { ...stamp, request: "wake" };
  // Reuse the same delivery and its hold while the journal is uncertain.
  // A confirmed failure or expired wait needs the locked interrupt path.
  if (canRestartStage(last.pending)) return { ...stamp, expectedHead, request: "restart" };
  return { ...stamp, expectedHead, request: "continue",
    ...(last.pending?.includes("turno_recuperado") ? { reconcileOnly: true } : {}) };
}

export async function sweepStudyUnits(db: Pool, run = drive, cursor?: RecoveryCursor, slots = 16) {
  if (!composerEnabled()) return;
  const candidates = await interruptedStudies(db, cursor);
  for (const row of candidates) {
    if (!slots) break;
    cursor = {study:row.study,interrupted:row.interrupted};
    await afterUnit(async () => {
      const { actor, status, userType, primaryRole, organizationId } = row;
      const ctx = context(db, row, { id: actor, status, userType, primaryRole, organizationId }, row.language);
      const s = scope(ctx);
      const book = ledger(db, s);
      let last = (await book.state()).at(-1);
      if (!last || last.key !== row.key || last.lease !== row.lease || last.actor_id !== actor) return;
      if(last.status==="failed" && last.pending?.includes("acceso_denegado")){
        last=await book.rescueProjection(last);
        if(!last)return;
      }
      const head = last.status === "paused" ? await revisionStore(db, s).read() : undefined;
      const action = recoveryStart((await previewRecovery(book, last))!, head?.id);
      if (!action) return;
      const code = last.pending?.find(p=>p==="unidad_incompleta" || p==="proveedor_no_disponible");
      console.warn("study_unit_recovery_pending", {code: code ?? action.request});
      // Reconciliation must still collect a receipt if the map has changed.
      try {
        if (!action.reconcileOnly && !await prepareRecoveryMap(db,s)) return;
        slots--;
        await run(db, ctx, action);
      } catch (error) {
        const code=accessFailure(error);
        if (code) await book.denyRecovery(last,code);
        throw error;
      }
    });
  }
  return candidates.length === 16 || !slots ? cursor : undefined;
}

// One timer per Studio process. A slow study cannot delay discovery of other
// orphans. Concurrent replicas still compete for the same locked DB lease.
export function startStudyRecovery(db: Pool) {
  let scanning = false;
  let cursor: RecoveryCursor | undefined;
  const active = new Set<string>();
  const tick = () => {
    if (scanning || active.size >= 2) return;
    scanning = true;
    void afterUnit(async () => {
      if(composerEnabled())await afterUnit(async()=>{
        for(const row of await pendingEditions(db)){
          if(active.size>=2)break;
          if(active.has(row.study))continue;
          const actor={id:row.actor,status:"active",userType:"noisia_internal",primaryRole:row.primaryRole,organizationId:null};
          active.add(row.study);
          void afterUnit(()=>runEdition(context(db,row,actor,row.language))).finally(()=>active.delete(row.study));
        }
      });
      cursor = await sweepStudyUnits(db, async (pool, ctx, action) => {
        const id = ctx.scope.studyId!;
        if (active.has(id) || active.size >= 2) return;
        active.add(id);
        void afterUnit(() => drive(pool, ctx, action)).finally(() => active.delete(id));
      }, cursor, 2-active.size);
    }).finally(() => { scanning = false; });
  };
  tick();
  return setInterval(tick, 60_000).unref();
}
