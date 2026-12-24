import type { Pool } from "pg";
import { interruptedStudies, ledger, spendingPause, type Unit } from "@noisia/db/study-book/composition-units";
import { revisionStore } from "@noisia/db/study-book/composition-revisions";
import { canRestartStage } from "@noisia/db/study-book/turn-recovery";
import { composerEnabled } from "./catalog";
import { scope } from "./compose";
import { afterUnit, context, drive, previewRecovery, type Start } from "./units";

export function recoveryStart(last: Unit, expectedHead?: string): Start | undefined {
  if (last.instruction === "review-publication" || spendingPause(last) ||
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

export async function sweepStudyUnits(db: Pool, run = drive, cursor?: string) {
  if (!composerEnabled()) return;
  const candidates = await interruptedStudies(db, cursor);
  for (const row of candidates) {
    await afterUnit(async () => {
      const { actor, status, userType, primaryRole, organizationId } = row;
      const ctx = context(db, row, { id: actor, status, userType, primaryRole, organizationId }, row.language);
      const s = scope(ctx);
      const book = ledger(db, s);
      const last = (await book.state()).at(-1);
      if (!last || last.key !== row.key || last.lease !== row.lease || last.actor_id !== actor) return;
      const head = last.status === "paused" ? await revisionStore(db, s).read() : undefined;
      const action = recoveryStart((await previewRecovery(book, last))!, head?.id);
      if (action) await run(db, ctx, action);
    });
  }
  return candidates.at(-1)?.study;
}

// One timer per Studio process. A slow study cannot delay discovery of other
// orphans. Concurrent replicas still compete for the same locked DB lease.
export function startStudyRecovery(db: Pool) {
  let scanning = false;
  let cursor: string | undefined;
  const active = new Set<string>();
  const tick = () => {
    if (scanning || active.size >= 2) return;
    scanning = true;
    void afterUnit(async () => {
      cursor = await sweepStudyUnits(db, async (pool, ctx, action) => {
        const id = ctx.scope.studyId!;
        if (active.has(id) || active.size >= 2) return;
        active.add(id);
        void afterUnit(() => drive(pool, ctx, action)).finally(() => active.delete(id));
      }, cursor);
    }).finally(() => { scanning = false; });
  };
  tick();
  return setInterval(tick, 60_000).unref();
}
