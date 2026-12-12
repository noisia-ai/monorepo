import type { Pool, PoolClient } from "pg";
import { SIGNAL_STUDY_STANCE_DEFAULT_V1, SIGNAL_STUDY_STANCE_KINDS_V1, type SignalStudyStanceKindV1 } from "@noisia/query-engine";
import { SignalLabelingError } from "./signal-labeling-runs";
import { signalListeningInternalsV1 as shared } from "./signal-listening-configuration";

/**
 * Whether a brand's subject is consumed or is a matter people take a position on (migration 0308). One row per brand,
 * beside its study policy and not in it: a revision of that policy is the revision of the brand's lexicon, and saying
 * how a brand is talked about must not leave behind what was counted with the lexicon.
 */
type Queryable = Pick<PoolClient, "query">;
type Access = { database: Pool; workspace_id: string; actor_user_id: string };
export type SignalStudyStanceV1 = { workspace_id: string; stance_kind: SignalStudyStanceKindV1;
  /** Who said so: an agent reading the brief, or a person. Null: nobody did, and the brand is read as every brand was. */
  provenance: "agent" | "human" | null; set_by_user_id: string | null; updated_at: string | null };
function fail(code: string, status = 409): never { throw new SignalLabelingError(code, status); }

/** The stance of a brand. A brand nobody set is `consumption`. For code that has already checked who asks. */
export async function readSignalStudyStanceV1(client: Queryable, workspace_id: string): Promise<SignalStudyStanceV1> {
  const row = (await client.query<{ stance_kind: SignalStudyStanceKindV1; provenance: "agent" | "human"; set_by_user_id: string; updated_at: string }>(
    "SELECT stance_kind,provenance,set_by_user_id::text set_by_user_id,updated_at::text updated_at FROM signal_study_stances WHERE workspace_id=$1", [workspace_id])).rows[0];
  return row ? { workspace_id, ...row } : { workspace_id, stance_kind: SIGNAL_STUDY_STANCE_DEFAULT_V1, provenance: null, set_by_user_id: null, updated_at: null };
}
export async function getSignalStudyStanceV1(args: Access): Promise<SignalStudyStanceV1> {
  return shared.transaction(args.database, async client => { await shared.authorize(client, args, "view"); return readSignalStudyStanceV1(client, args.workspace_id); });
}
/** An agent's proposal never replaces what a person set: the row is written unless a person wrote it and an agent asks. */
export const SIGNAL_STUDY_STANCE_WRITE_SQL_V1 = `INSERT INTO signal_study_stances AS kept(workspace_id,stance_kind,provenance,set_by_user_id)
  VALUES($1,$2,$3,$4) ON CONFLICT(workspace_id) DO UPDATE SET stance_kind=EXCLUDED.stance_kind,provenance=EXCLUDED.provenance,
    set_by_user_id=EXCLUDED.set_by_user_id,updated_at=clock_timestamp()
  WHERE NOT (kept.provenance='human' AND EXCLUDED.provenance='agent') RETURNING 1`;
/**
 * Sets the stance of a brand. A person's choice stays when an agent proposes another one later: `kept` then says so and
 * nothing is written. It changes how the next study of the brand asks for direction; nothing already counted moves.
 */
export async function setSignalStudyStanceV1(args: Access & { stance_kind: SignalStudyStanceKindV1; provenance: "agent" | "human" }) {
  if (!SIGNAL_STUDY_STANCE_KINDS_V1.includes(args.stance_kind) || !["agent", "human"].includes(args.provenance)) fail("study_stance_invalid", 422);
  return shared.transaction(args.database, async client => {
    await shared.lock(client, args.workspace_id);
    await shared.authorize(client, args, "edit");
    const written = (await client.query(SIGNAL_STUDY_STANCE_WRITE_SQL_V1, [args.workspace_id, args.stance_kind, args.provenance, args.actor_user_id])).rows.length === 1;
    return { ...await readSignalStudyStanceV1(client, args.workspace_id), kept: !written };
  });
}
