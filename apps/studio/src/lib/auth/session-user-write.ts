/**
 * Whether a visit has to write the person's row.
 *
 * Every request resolves the session, and it used to write the row each time
 * to stamp the last sign-in. A write waits for any lock on that row, and a
 * step that authorizes a person holds a shared lock on their row for as long
 * as its transaction lasts: while a long step ran, every screen of that person
 * waited behind it and failed. Reading does not wait. So the row is written
 * only when the write would change something: a first sign-in, a name that
 * changed, a state that a sign-in moves to active, or a last sign-in that is
 * no longer recent. The lock of the step stays as it is: it is what lets an
 * access be revoked in the middle of one.
 */
export const SESSION_USER_WRITE_INTERVAL_MS = 5 * 60_000;

export type SessionUserRowV1 = { fullName: string | null; status: string; lastLoginAt: Date | null };

export function sessionUserNeedsWriteV1(existing: SessionUserRowV1 | null | undefined, fullName: string | null, now: number = Date.now()): boolean {
  if (!existing) return true;
  // A sign-in leaves a suspended person suspended and moves any other state to active.
  if (existing.status !== "active" && existing.status !== "suspended") return true;
  if (existing.fullName !== fullName) return true;
  const last = existing.lastLoginAt?.getTime();
  return last === undefined || !Number.isFinite(last) || now - last >= SESSION_USER_WRITE_INTERVAL_MS || last > now;
}
