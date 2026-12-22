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
  const busy = `SELECT 1 FROM signal_listening_runs WHERE workspace_id=$1 AND status IN('queued','running')
      UNION ALL SELECT 1 FROM signal_listening_cycles WHERE workspace_id=$1 AND status IN('queued','running') LIMIT 1`;
  // Who asks is checked once, in a transaction of its own that ends at once: the check holds the row of the person who
  // asks, and holding it for as long as the answers take would leave that person's screens waiting.
  const start = await shared.transaction(args.database, async client => {
    await shared.lock(client, args.workspace_id);
    await shared.authorize(client, args, "process");
    const target = await shared.population(client, args.workspace_id);
    if (!target) fail("listening_population_required");
    if (target.map_id === args.from_map_id) fail("listening_request_invalid", 422);
    const last = (await client.query<{ last: number | null }>("SELECT max(ordinal)::int last FROM signal_mass_labeling_items WHERE workspace_id=$1 AND map_id=$2",
      [args.workspace_id, args.from_map_id])).rows[0]?.last ?? null;
    if (last === null) fail("listening_map_required", 404);
    if ((await client.query(busy, [args.workspace_id])).rows.length) fail("listening_run_active");
    const both = (await client.query<{ roots: number; same: number; changed: number }>(`SELECT count(*)::int roots,
        (count(*) FILTER (WHERE fresh.root_fingerprint=old.root_fingerprint AND fresh.chunk_sha256=old.chunk_sha256))::int same,
        count(*) FILTER (WHERE fresh.root_fingerprint=old.root_fingerprint AND fresh.chunk_sha256=old.chunk_sha256
          AND fresh.input_digest<>old.input_digest)::int changed
      FROM signal_mass_labeling_items old JOIN signal_mass_labeling_items fresh ON fresh.workspace_id=old.workspace_id AND fresh.map_id=$3 AND fresh.root_id=old.root_id
      WHERE old.workspace_id=$1 AND old.map_id=$2`, [args.workspace_id, args.from_map_id, target.map_id])).rows[0]!;
    return { to_map_id: target.map_id, last, both };
  });
  let answers_carried = 0;
  // In pages of the old map's mentions, each in a short transaction of its own: one statement over every answer of a
  // real brand does not fit in the timeout, and one long transaction would hold everything it touched until the end.
  // Every page takes the lock the requests of a pass or a loop take, and looks again: if one was asked for in between,
  // or the brand now listens on another map, it stops there. What was handed over stays, and running it again goes on.
  for (let at = 0; start.both.changed !== 0 && at < start.last; at += page) {
    answers_carried += await shared.transaction(args.database, async client => {
      await shared.lock(client, args.workspace_id);
      if ((await client.query(busy, [args.workspace_id])).rows.length) fail("listening_run_active");
      if ((await shared.population(client, args.workspace_id))?.map_id !== start.to_map_id) fail("listening_population_changed");
      return (await client.query(`UPDATE signal_listening_answers answer SET input_sha=decode(substr(fresh.input_digest,8),'hex')
        FROM signal_mass_labeling_items old JOIN signal_mass_labeling_items fresh ON fresh.workspace_id=old.workspace_id AND fresh.map_id=$3 AND fresh.root_id=old.root_id
          AND fresh.root_fingerprint=old.root_fingerprint AND fresh.chunk_sha256=old.chunk_sha256
        WHERE old.workspace_id=$1 AND old.map_id=$2 AND old.ordinal>$4 AND old.ordinal<=$5
          AND fresh.input_digest<>old.input_digest AND answer.workspace_id=$1 AND answer.root_id=old.root_id AND answer.input_sha=decode(substr(old.input_digest,8),'hex')`,
        [args.workspace_id, args.from_map_id, start.to_map_id, at, at + page])).rowCount ?? 0;
    });
  }
  return { contract_version: "signal-listening-carry-v1" as const, from_map_id: args.from_map_id, to_map_id: start.to_map_id,
    roots_in_both: start.both.roots, roots_with_the_same_text: start.both.same, answers_carried };
}

/**
 * The same hand-over, done by a worker without anybody asking, once per map.
 *
 * A map that extends another owes it until it is recorded in `signal_listening_carries`. Two moments pay it. When the
 * extended map becomes the one the brand is served from, so what the screens say is left to ask is only what the load
 * brought. And when any pass starts on that map (`during_run_id`), whoever asked for it and however: a pass that
 * started before the hand-over would ask again, and pay again, for every mention that already had an answer.
 *
 * It asks nothing and writes no answer of its own: it moves the brand's answers from the digests of the maps this one
 * was extended from, nearest first, to this map's. There is no person behind it, so no rights are read; it only ever
 * moves answers between maps of the same brand.
 *
 * `busy`: something else is asking the listening; a pass on the map before reads the answers this would move. The next
 * turn looks again. During a pass on this very map nothing else can be asking, and that pass is not counted.
 * `moved`: the brand is no longer served from this map (only looked at outside a pass).
 * `not_ready`: the table that keeps what was done is not there yet. In none of the three is anything handed over for
 * good, and a pass must not go on as if it had been.
 */
export type SignalListeningCarryEnsuredV1 = { status: "not_needed" | "done_before" | "carried" | "busy" | "moved" | "not_ready"; answers_carried: number };
const ANCESTORS = `WITH RECURSIVE line AS (
    SELECT map.extends_map_id id,1 depth FROM signal_mass_labeling_maps map WHERE map.workspace_id=$1 AND map.id=$2 AND map.extends_map_id IS NOT NULL
    UNION ALL SELECT map.extends_map_id,line.depth+1 FROM line JOIN signal_mass_labeling_maps map ON map.workspace_id=$1 AND map.id=line.id
      WHERE map.extends_map_id IS NOT NULL AND line.depth<16)
  SELECT line.id,(SELECT max(old.ordinal)::int FROM signal_mass_labeling_items old
    JOIN signal_mass_labeling_items fresh ON fresh.workspace_id=old.workspace_id AND fresh.map_id=$2 AND fresh.root_id=old.root_id
      AND fresh.root_fingerprint=old.root_fingerprint AND fresh.chunk_sha256=old.chunk_sha256 AND fresh.input_digest<>old.input_digest
    WHERE old.workspace_id=$1 AND old.map_id=line.id) last FROM line ORDER BY depth`;
const OTHERS_ASKING = `SELECT 1 FROM signal_listening_runs WHERE workspace_id=$1 AND status IN('queued','running') AND ($2::uuid IS NULL OR id<>$2::uuid)
  UNION ALL SELECT 1 FROM signal_listening_cycles WHERE workspace_id=$1 AND status IN('queued','running') AND $2::uuid IS NULL LIMIT 1`;
export async function ensureSignalListeningAnswersCarriedV1(args: { database: Database; workspace_id: string; map_id: string;
  /** The pass that is about to start on this map. It is the one asking, so it is not what the hand-over waits for. */
  during_run_id?: string; page?: number }): Promise<SignalListeningCarryEnsuredV1> {
  const page = args.page ?? 2000, during = args.during_run_id ?? null;
  if (!uuid.test(args.workspace_id) || !uuid.test(args.map_id) || during !== null && !uuid.test(during) || !Number.isSafeInteger(page) || page < 1) fail("listening_request_invalid", 422);
  // A map that extends nothing owes nothing, whatever else is there.
  if (!(await args.database.query<{ extended: boolean }>("SELECT extends_map_id IS NOT NULL extended FROM signal_mass_labeling_maps WHERE workspace_id=$1 AND id=$2",
    [args.workspace_id, args.map_id])).rows[0]?.extended) return { status: "not_needed", answers_carried: 0 };
  // Deployed before its migration: there is nowhere to keep that it was done. Whoever asks decides what to do meanwhile.
  if (!(await args.database.query<{ ready: boolean }>("SELECT to_regclass('signal_listening_carries') IS NOT NULL ready")).rows[0]?.ready) return { status: "not_ready", answers_carried: 0 };
  if ((await args.database.query("SELECT 1 FROM signal_listening_carries WHERE workspace_id=$1 AND map_id=$2", [args.workspace_id, args.map_id])).rows.length)
    return { status: "done_before", answers_carried: 0 };
  const ancestors = (await args.database.query<{ id: string; last: number | null }>(ANCESTORS, [args.workspace_id, args.map_id])).rows;
  let answers_carried = 0;
  for (const ancestor of ancestors) {
    // In pages of the older map's mentions, each in a short transaction that takes the lock a request of a pass takes
    // and looks again, as the hand-over a person asks for does.
    for (let at = 0; at < (ancestor.last ?? 0); at += page) {
      const moved = await shared.transaction(args.database, async client => {
        await shared.lock(client, args.workspace_id);
        if ((await client.query(OTHERS_ASKING, [args.workspace_id, during])).rows.length) return "busy" as const;
        if (during === null && (await shared.population(client, args.workspace_id))?.map_id !== args.map_id) return "moved" as const;
        return (await client.query(`UPDATE signal_listening_answers answer SET input_sha=decode(substr(fresh.input_digest,8),'hex')
          FROM signal_mass_labeling_items old JOIN signal_mass_labeling_items fresh ON fresh.workspace_id=old.workspace_id AND fresh.map_id=$3 AND fresh.root_id=old.root_id
            AND fresh.root_fingerprint=old.root_fingerprint AND fresh.chunk_sha256=old.chunk_sha256 AND fresh.input_digest<>old.input_digest
          WHERE old.workspace_id=$1 AND old.map_id=$2 AND old.ordinal>$4 AND old.ordinal<=$5
            AND answer.workspace_id=$1 AND answer.root_id=old.root_id AND answer.input_sha=decode(substr(old.input_digest,8),'hex')`,
          [args.workspace_id, ancestor.id, args.map_id, at, at + page])).rowCount ?? 0;
      });
      // What was handed over stays; nothing is recorded, so the next look goes on from there.
      if (typeof moved === "string") return { status: moved, answers_carried };
      answers_carried += moved;
    }
  }
  await args.database.query(`INSERT INTO signal_listening_carries(workspace_id,map_id,answers_carried) VALUES($1,$2,$3) ON CONFLICT (workspace_id,map_id) DO NOTHING`,
    [args.workspace_id, args.map_id, answers_carried]);
  return { status: "carried", answers_carried };
}

/** The brands served from a map that still owes its hand-over, with nothing asking the listening. `$1` is how many.
 * A brand whose switch of automatic processing is off is left untouched: a pass a person asks on it still hands over. */
export const SIGNAL_LISTENING_CARRIES_OWED_SQL_V1 = `SELECT selection.workspace_id,selection.map_id FROM signal_mass_labeling_selections selection
  JOIN signal_mass_labeling_maps map ON map.workspace_id=selection.workspace_id AND map.id=selection.map_id
  WHERE map.extends_map_id IS NOT NULL
    AND NOT EXISTS(SELECT 1 FROM signal_listening_carries done WHERE done.workspace_id=selection.workspace_id AND done.map_id=selection.map_id)
    AND NOT EXISTS(SELECT 1 FROM signal_listening_runs run WHERE run.workspace_id=selection.workspace_id AND run.status IN('queued','running'))
    AND NOT EXISTS(SELECT 1 FROM signal_listening_cycles cycle WHERE cycle.workspace_id=selection.workspace_id AND cycle.status IN('queued','running'))
    AND NOT EXISTS(SELECT 1 FROM signal_automatic_processing_switches switch WHERE switch.workspace_id=selection.workspace_id AND NOT switch.enabled)
  ORDER BY selection.selected_at,selection.workspace_id LIMIT $1`;
/** A worker's turn: pays the hand-over of every served map that owes it. One brand that fails does not stop the rest. */
export async function carryOwedSignalListeningAnswersV1(args: { database: Database; limit?: number; page?: number;
  ensure?: typeof ensureSignalListeningAnswersCarriedV1 }): Promise<Array<{ workspace_id: string; map_id: string; status: SignalListeningCarryEnsuredV1["status"] | "failed"; answers_carried: number }>> {
  if (!(await args.database.query<{ ready: boolean }>("SELECT to_regclass('signal_listening_carries') IS NOT NULL ready")).rows[0]?.ready) return [];
  const owed = (await args.database.query<{ workspace_id: string; map_id: string }>(SIGNAL_LISTENING_CARRIES_OWED_SQL_V1, [Math.max(1, Math.min(32, args.limit ?? 4))])).rows;
  const done = [];
  for (const brand of owed) {
    const made = await (args.ensure ?? ensureSignalListeningAnswersCarriedV1)({ database: args.database, ...brand, ...(args.page ? { page: args.page } : {}) })
      .catch(() => ({ status: "failed" as const, answers_carried: 0 }));
    done.push({ ...brand, ...made });
  }
  return done;
}
