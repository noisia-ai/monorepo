import { check, digest } from "./contract";

// The thread is computed on the server from the actor, capabilities, brand,
// workspace and uploaded bytes. A delayed click must never fund a later pause.
export function studyContinuation(
  thread: string,
  pausedAt: string | undefined,
  request: { key: string; resume?: boolean; continuation?: string },
) {
  check(request.resume && pausedAt && request.continuation === digest([thread, pausedAt]), "revision_cambio");
  return digest(["resume", thread, pausedAt]);
}

export function questionContinuation(
  key: string,
  message: string,
  pausedAt: string | undefined,
  attempts?: Record<string, { hash?: string }>,
) {
  check(
    pausedAt && pausedAt === digest(key) && attempts?.[pausedAt]?.hash === digest(message),
    "revision_cambio",
  );
}
