import { createHash } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ConnectorInput } from "@noisia/db";
import { readSignalLabelingReceiptV1 } from "../workers/signal-labeling-receipt-storage";
import {
  createWorkspaceEngineStorageV1,
  type WorkspaceEngineStorageV1,
} from "../workers/signal-workspace-engine-storage";

export async function persistOutput(
  input: ConnectorInput,
  output: unknown,
  storage = createWorkspaceEngineStorageV1(),
) {
  if (!input.attempt) throw Error("missing_attempt");
  const bytes = Buffer.from(JSON.stringify(output));
  const directory = await mkdtemp(join(tmpdir(), "monid-"));
  try {
    const file = join(directory, "output.json");
    await writeFile(file, bytes, { mode: 0o600 });
    const sha256 = "sha256:" + createHash("sha256").update(bytes).digest("hex");
    await input.trackOutput?.(sha256, bytes.length);
    return await storage.put({
      ...input.attempt,
      file,
      size_bytes: bytes.length,
      media_type: "application/json",
      sha256,
    });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

export async function recoverOutput(input: ConnectorInput, storage?: WorkspaceEngineStorageV1) {
  const stored = input.recovery?.stored;
  if (!input.attempt || !stored) throw Error("missing_recovery_object");
  const raw = await readSignalLabelingReceiptV1({
    storage: storage ?? createWorkspaceEngineStorageV1(),
    workspace_id: input.attempt.workspace_id,
    run_id: input.attempt.execution_id,
    storage_key: stored.storage_key,
    raw_sha256: stored.sha256,
    size_bytes: stored.size_bytes,
  });
  return JSON.parse(raw) as unknown;
}

export async function deleteSettledOutputs(db: Pick<import("pg").Pool, "query">, storage?: WorkspaceEngineStorageV1) {
  const due = await db.query(`WITH due AS (
    SELECT o.attempt_id,a.workspace_id FROM signal_monid_outputs o
    JOIN signal_connector_attempts a ON a.id=o.attempt_id
    JOIN signal_connector_runs r ON r.id=a.run_id
    JOIN signal_connector_connections c ON c.id=r.connection_id
    JOIN signal_provenance_policy_bindings b ON b.id=c.binding_id
    JOIN signal_retention_policies t ON t.id=b.retention_policy_id
    WHERE o.next_check<=now() AND (EXISTS(SELECT FROM signal_connector_receipts rc WHERE rc.attempt_id=o.attempt_id)
      OR least(o.expires_at,c.expires_at,b.effective_to,t.retain_until,t.effective_to)<=now())
    ORDER BY o.next_check LIMIT 32 FOR UPDATE OF o SKIP LOCKED)
    UPDATE signal_monid_outputs o SET next_check=now()+interval '5 minutes' FROM due d
      WHERE o.attempt_id=d.attempt_id RETURNING o.*,d.workspace_id`);
  for (const row of due.rows) {
    try {
      const target = storage ?? createWorkspaceEngineStorageV1();
      if (!target.deleteMonidOutput) throw Error("missing_cleanup");
      await target.deleteMonidOutput({
        workspace_id: row.workspace_id,
        execution_id: row.attempt_id,
        sha256: row.sha256,
        size_bytes: Number(row.size_bytes),
      });
      await db.query("DELETE FROM signal_monid_outputs WHERE attempt_id=$1", [row.attempt_id]);
    } catch {
      const failed = await db.query(
        `UPDATE signal_monid_outputs SET failures=least(failures+1,10),
           next_check=now()+least(interval '1 day',interval '5 minutes' * power(2,least(failures,9)))
         WHERE attempt_id=$1 RETURNING failures`,
        [row.attempt_id],
      );
      if (failed.rows[0]?.failures === 1) console.warn("[monid] output cleanup pending");
    }
  }
}
