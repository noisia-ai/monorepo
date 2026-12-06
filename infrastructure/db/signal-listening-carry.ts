import type { Pool } from "pg";
import { SignalLabelingError } from "./signal-labeling-runs";
import { signalListeningInternalsV1 as shared } from "./signal-listening-configuration";

/**
 * A brand's answers follow its mentions to a new map.
 *
 * An answer is kept for a mention under the digest the mention has on the map it was asked on, and that digest carries
 * the map's own. So when a new load makes a new map, every mention gets a new digest, and no answer is recognised any
 * more: not even the ones about who speaks or where, which have nothing to do with the map, on mentions whose text did
 * not change. This hands those answers over: for every mention that both maps hold with the same text (the same
 * mention, the same chunk of it), the answers it has under the old map's digest are put under the new map's.
 *
 * Nothing is asked and nothing is invented. A question is recognised by its own wording, so an answer handed over is
 * the answer to the same question about the same text. What the new map asks that the old one never did (a new topic)
 * has no answer to hand over and is asked as usual. An answer is one row per question and mention: handing it over
 * moves it, so the old map no longer reads it, exactly as it would not after the mention was asked again.
 */

type Database = Pick<Pool, "connect" | "query">;
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu;
function fail(code: string, status = 409): never { throw new SignalLabelingError(code, status); }

export type SignalListeningCarryV1 = { contract_version: "signal-listening-carry-v1"; from_map_id: string; to_map_id: string;
  /** Mentions both maps hold, and how many of them have the same text on both. */
  roots_in_both: number; roots_with_the_same_text: number;
  /** Answers put under the new map's digest. Zero when it was already done: handing over twice changes nothing. */
  answers_carried: number };

/**
 * Hands over to the map the brand listens on today (its selection) the answers its mentions have on `from_map_id`. Only
 * while nothing is being asked: a pass or a loop in flight is writing answers of its own.
 */
export async function carrySignalListeningAnswersV1(args: { database: Database; workspace_id: string; actor_user_id: string; from_map_id: string; page?: number }): Promise<SignalListeningCarryV1> {
  const page = args.page ?? 2000;
  if (!uuid.test(args.from_map_id) || !Number.isSafeInteger(page) || page < 1) fail("listening_request_invalid", 422);
  return shared.transaction(args.database, async client => {
    // The lock every request of a pass or a loop takes: none starts while the answers are being handed over.
    await shared.lock(client, args.workspace_id);
    await shared.authorize(client, args, "process");
    const target = await shared.population(client, args.workspace_id);
    if (!target) fail("listening_population_required");
    if (target.map_id === args.from_map_id) fail("listening_request_invalid", 422);
    const from = (await client.query<{ last: number | null }>("SELECT max(ordinal)::int last FROM signal_mass_labeling_items WHERE workspace_id=$1 AND map_id=$2",
      [args.workspace_id, args.from_map_id])).rows[0]?.last ?? null;
    if (from === null) fail("listening_map_required", 404);
    if ((await client.query(`SELECT 1 FROM signal_listening_runs WHERE workspace_id=$1 AND status IN('queued','running')
      UNION ALL SELECT 1 FROM signal_listening_cycles WHERE workspace_id=$1 AND status IN('queued','running') LIMIT 1`, [args.workspace_id])).rows.length) fail("listening_run_active");
    const both = (await client.query<{ roots: number; same: number }>(`SELECT count(*)::int roots,
        (count(*) FILTER (WHERE fresh.root_fingerprint=old.root_fingerprint AND fresh.chunk_sha256=old.chunk_sha256))::int same
      FROM signal_mass_labeling_items old JOIN signal_mass_labeling_items fresh ON fresh.workspace_id=old.workspace_id AND fresh.map_id=$3 AND fresh.root_id=old.root_id
      WHERE old.workspace_id=$1 AND old.map_id=$2`, [args.workspace_id, args.from_map_id, target.map_id])).rows[0]!;
    let answers_carried = 0;
    // In pages of the old map's mentions: one statement over every answer of a real brand does not fit in the timeout.
    for (let at = 0; at < from; at += page) {
      answers_carried += (await client.query(`UPDATE signal_listening_answers answer SET input_sha=decode(substr(fresh.input_digest,8),'hex')
        FROM signal_mass_labeling_items old JOIN signal_mass_labeling_items fresh ON fresh.workspace_id=old.workspace_id AND fresh.map_id=$3 AND fresh.root_id=old.root_id
          AND fresh.root_fingerprint=old.root_fingerprint AND fresh.chunk_sha256=old.chunk_sha256
        WHERE old.workspace_id=$1 AND old.map_id=$2 AND old.ordinal>$4 AND old.ordinal<=$5
          AND answer.workspace_id=$1 AND answer.root_id=old.root_id AND answer.input_sha=decode(substr(old.input_digest,8),'hex')`,
        [args.workspace_id, args.from_map_id, target.map_id, at, at + page])).rowCount ?? 0;
    }
    return { contract_version: "signal-listening-carry-v1" as const, from_map_id: args.from_map_id, to_map_id: target.map_id,
      roots_in_both: both.roots, roots_with_the_same_text: both.same, answers_carried };
  });
}
