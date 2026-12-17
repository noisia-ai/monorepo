import { check, digest } from "./contract";

// The thread is computed on the server from the actor, capabilities, brand,
// workspace and uploaded bytes. A delayed click must never fund a later pause.
export function studyContinuation(
  thread: string,
  pausedAt: string | undefined,
  request: { key: string; resume?: boolean; continuation?: string },
  attempts?: Record<string, { continuation?: boolean; final?: { estado: string } }>,
  active?: string,
) {
  check(request.resume && request.continuation, "revision_cambio");
  if (pausedAt && request.continuation === digest([thread, pausedAt]))
    return digest(["resume", thread, pausedAt]);

  // The CAS that reserves a continuation clears the pause. Only a persisted
  // reservation in this thread can recover it after a disconnect.
  const origin = Object.keys(attempts ?? {}).find(
    (id) => attempts?.[id]?.final?.estado === "pausa" && request.continuation === digest([thread, id]),
  );
  check(origin, "revision_cambio");
  const key = digest(["resume", thread, origin]);
  const turn = digest(key);
  const saved = attempts?.[turn];
  check(saved?.continuation && (saved.final || active === turn), "revision_cambio");
  check(!pausedAt || (pausedAt === turn && saved.final?.estado === "pausa"), "revision_cambio");
  return key;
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
