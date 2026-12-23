import { readInterestCandidate, readSelectionDigest } from "@noisia/db/studio-interests";
import { loadSignalWorkspaceCapabilitiesStoreV1, loadSignalWorkspaceClassificationStatusV1,
  loadSignalWorkspaceDefinedInterestSelectionV1, mutateSignalWorkspaceDefinedInterestSelectionV1,
  type SignalWorkspaceDefinedInterestSelectionCommandV1 } from "@noisia/db";
import { z } from "zod";

type Scope = { workspace_id: string; actor_user_id: string };
const hash = /^sha256:[a-f0-9]{64}$/u;
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/iu;
const commandSchema = z.object({ term_key: z.string().regex(/^[a-z0-9][a-z0-9._-]{0,119}$/),
  selected: z.boolean(), snapshot_id: z.string().uuid().nullable(),
  expected_snapshot_digest: z.string().regex(/^sha256:[a-f0-9]{64}$/).nullable(),
  generation_id: z.string().uuid(), taxonomy_term_id: z.string().uuid(),
  definition_digest: z.string().regex(/^sha256:[a-f0-9]{64}$/),
  definition_revision: z.number().int().positive(), expected_selection_revision: z.number().int().nonnegative() }).strict();
export function parseDefinedInterestSelectionCommandV1(value: unknown, routeTermKey: string): SignalWorkspaceDefinedInterestSelectionCommandV1 {
  const command = commandSchema.parse(value);
  if (command.term_key !== routeTermKey || (command.snapshot_id === null) !== (command.expected_snapshot_digest === null))
    throw Object.assign(new Error("defined_interest_selection_request_invalid"),
      { code: "defined_interest_selection_request_invalid", status: 422 });
  return command;
}
export type DefinedInterestSelectionCandidateV1 = {
  generation_id: string; taxonomy_term_id: string; definition_digest: string;
  definition_revision: number; approved_memberships: number; approved_decisions: number;
};

export function definedInterestSelectionViewV1(args: {
  scope: Scope; selection: Awaited<ReturnType<typeof loadSignalWorkspaceDefinedInterestSelectionV1>>;
  latest: Awaited<ReturnType<typeof loadSignalWorkspaceClassificationStatusV1>>;
  can_select_signal: boolean; candidate: DefinedInterestSelectionCandidateV1 | null;
}) {
  const { scope, selection, latest, candidate } = args;
  if (selection.workspace_id !== scope.workspace_id) throw new Error("defined_interest_selection_scope_mismatch");
  const ready = Boolean(latest.latest_complete?.is_current && latest.latest_complete.status === "ready" && candidate
    && candidate.generation_id === latest.latest_complete.generation_id
    && (candidate.approved_decisions === 0 || candidate.approved_memberships > 0));
  return { ...selection, latest_run: latest.latest_run ? {
    status: latest.latest_run.status, complete: latest.latest_run.complete, is_current: latest.latest_run.is_current
  } : null, ready, can_select: args.can_select_signal && ready,
    candidate: ready ? candidate : null };
}

/** Read a single defined interest; a score or unfinished run never enables selection. */
export async function loadDefinedInterestSelectionProductV1(scope: Scope, termKey: string, idempotencyKey?: string) {
  const { pool } = await import("@/lib/db");
  const [selection, latest, capabilities] = await Promise.all([
    loadSignalWorkspaceDefinedInterestSelectionV1({ database: pool, ...scope, term_key: termKey,
      ...(idempotencyKey ? { idempotency_key: idempotencyKey } : {}) }),
    loadSignalWorkspaceClassificationStatusV1({ database: pool, ...scope, interest_term_key: termKey }),
    loadSignalWorkspaceCapabilitiesStoreV1({ queryable: pool, ...scope })
  ]);
  let candidate: DefinedInterestSelectionCandidateV1 | null = null;
  const generationId = latest.latest_complete?.is_current && latest.latest_complete.status === "ready"
    ? latest.latest_complete.generation_id : null;
  if (generationId && uuid.test(generationId)) {
    const result = await readInterestCandidate(pool, scope, generationId, termKey);
    const row = result.rows[0];
    if (row && uuid.test(row.taxonomy_term_id) && hash.test(row.definition_digest)
      && Number.isSafeInteger(row.definition_revision) && row.definition_revision > 0) {
      candidate = { generation_id: generationId, taxonomy_term_id: row.taxonomy_term_id,
        definition_digest: row.definition_digest, definition_revision: row.definition_revision,
        approved_memberships: Number(row.approved_memberships), approved_decisions: Number(row.approved_decisions) };
    }
  }
  let selectionSnapshotDigest: string | null = null;
  if (selection.selection?.snapshot_id) {
    const row = (await readSelectionDigest(pool, scope.workspace_id, selection.selection.snapshot_id)).rows[0];
    if (row && hash.test(row.snapshot_digest)) selectionSnapshotDigest = row.snapshot_digest;
  }
  return { ...definedInterestSelectionViewV1({ scope, selection, latest,
    can_select_signal: capabilities.can_select_signal, candidate }), selection_snapshot_digest: selectionSnapshotDigest };
}

export async function mutateDefinedInterestSelectionProductV1(scope: Scope, command: SignalWorkspaceDefinedInterestSelectionCommandV1,
  idempotencyKey: string) {
  const { pool } = await import("@/lib/db");
  return mutateSignalWorkspaceDefinedInterestSelectionV1({ database: pool, ...scope,
    command, idempotency_key: idempotencyKey });
}
