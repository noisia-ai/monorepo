import { parseSignalWorkspaceEngineFailureCauseV1, type SignalWorkspaceEngineFailureCauseV1 } from "@noisia/db";

// A stage that knows why it stopped says so on the error it throws, and the job that stops the run reads it there.
// The error itself is not changed: its message, and so the code the run is stopped under, stay what they were.
const carried = new WeakMap<object, SignalWorkspaceEngineFailureCauseV1>();

/** Put the cause on the error. A cause that is not one the run's summary would keep is not put at all. */
export function carryWorkspaceEngineFailureCauseV1<T>(error: T, cause: unknown): T {
  const parsed = parseSignalWorkspaceEngineFailureCauseV1(cause);
  if (parsed && error && typeof error === "object") carried.set(error, parsed);
  return error;
}
export function workspaceEngineFailureCauseV1(error: unknown): SignalWorkspaceEngineFailureCauseV1 | null {
  return error && typeof error === "object" ? carried.get(error) ?? null : null;
}
