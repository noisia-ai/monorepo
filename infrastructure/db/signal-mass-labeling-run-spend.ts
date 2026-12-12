import type { PoolClient } from "pg";
import { readSignalLabelingRunExposureV1 } from "./signal-labeling-runs";

/**
 * What a run of the mass labeling has spent, for the status the screen reads.
 * - Paused: read every time, because it moves each time the run goes on.
 * - Finished (completed, and past its first 1,000 roots): read once and kept. Every call of a finished run is settled,
 *   so the sum no longer moves, and adding it up reads every call of the run: seconds for a real brand, on a status
 *   the screen asks for on every visit.
 * - Anything else (waiting, running, failed, or only its first roots done): nothing is said.
 */
const finished = new Map<string, number>();
const KEPT = 256;

export async function readMassLabelingRunSpendV1(
  client: PoolClient,
  run: { id: string; status: string; smoke_root_limit: number | null },
  paused: boolean,
  read: (client: PoolClient, runId: string) => Promise<string> = readSignalLabelingRunExposureV1,
): Promise<number | null> {
  if (paused) return Number(await read(client, run.id));
  if (run.status !== "completed" || run.smoke_root_limit !== null) return null;
  const kept = finished.get(run.id);
  if (kept !== undefined) return kept;
  const spent = Number(await read(client, run.id));
  if (finished.size >= KEPT) finished.delete(finished.keys().next().value!);
  finished.set(run.id, spent);
  return spent;
}
