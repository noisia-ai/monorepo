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
    return await storage.put({
      ...input.attempt,
      file,
      size_bytes: bytes.length,
      media_type: "application/json",
      sha256: "sha256:" + createHash("sha256").update(bytes).digest("hex"),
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
