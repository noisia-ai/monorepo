import type { PoolClient } from "pg";
import { authorized } from "../study-revisions";
import { businessFeature } from "../noisia-features";
import { scoped, deny, type StudyScope, type Database } from "./data-scope";
import { digest } from "./data-refs";

export type Scope = StudyScope & { study: string };
export type Editorial = {
  degraded?: boolean;
  pending?: string[];
  authorship?: Record<string, "persona">;
  suggestions?: { name: string; input: unknown }[];
};
export type Revision = Editorial & {
  reason?: string;
  origin?: "persona" | "turno";
  id: string;
  revision: number;
  document: unknown;
};
export function transaction<T>(database: Database, s: Scope, work: (client: PoolClient) => Promise<T>) {
  if (!s.team || !s.study) deny();
  return scoped(
    database,
    s,
    async (client) => {
      if (!(await authorized(client, s, true)) || !(await businessFeature(client, "studies", s.organization))) deny();
      await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", ["composition:" + s.study]);
      return work(client);
    },
    true,
  );
}
export async function latest(db: PoolClient, s: Scope, revision?: number) {
  return (
    await db.query<Revision>(
      `SELECT id,revision,document,reason,origin,degraded,pending,authorship,suggestions FROM study_spec_revisions
    WHERE workspace_id=$1 AND study_id=$2 AND ($3::int IS NULL OR revision=$3)
    ORDER BY revision DESC LIMIT 1`,
      [s.workspace, s.study, revision ?? null],
    )
  ).rows[0];
}
export type Save = Editorial & {
  base: number;
  key: string;
  reason: string;
  origin: "persona" | "turno";
  input: unknown;
  document: unknown;
};
export function revisionStore(database: Database, s: Scope) {
  // A unit belongs to the study, even after an authorized team handoff.
  // Person/chat keys remain private to their editor.
  const automatic = (key: string) => /^unit:[a-f0-9]{64}$/.test(key);
  const identity = (key: string) => digest([s.workspace, s.study, automatic(key) ? "unit" : s.actor, key]);
  async function existing(db: PoolClient, key: string, input: unknown) {
    const row = (
      await db.query<Revision & { request_digest: string }>(
        `SELECT id,revision,document,reason,origin,degraded,pending,authorship,suggestions,request_digest
      FROM study_spec_revisions WHERE workspace_id=$1 AND study_id=$2 AND (editor=$3 OR ($5::boolean AND origin='turno')) AND turn_key=$4`,
        [s.workspace, s.study, s.actor, identity(key), automatic(key)],
      )
    ).rows[0];
    if (row && row.request_digest !== digest(input)) throw Error("turno_distinto");
    return row;
  }
  return {
    read: (revision?: number) => transaction(database, s, (db) => latest(db, s, revision)),
    replay: (key: string, input: unknown) => transaction(database, s, (db) => existing(db, key, input)),
    save: (v: Save, beforeInsert?: (db: PoolClient) => Promise<void>) =>
      transaction(database, s, async (db) => {
        const prior = await existing(db, v.key, v.input);
        if (prior) return prior;
        if (v.origin === "persona") await requireIdle(db, s);
        const head = await latest(db, s);
        if ((head?.revision ?? 0) !== v.base) throw Error("revision_cambio");
        await beforeInsert?.(db);
        return (
          await db.query<Revision>(
            `INSERT INTO study_spec_revisions
        (workspace_id,study_id,revision,parent,editor,origin,turn_key,request_digest,reason,document,degraded,pending,authorship,suggestions)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING id,revision,document,reason,origin,degraded,pending,authorship,suggestions`,
            [
              s.workspace,
              s.study,
              v.base + 1,
              v.base || null,
              s.actor,
              v.origin,
              identity(v.key),
              digest(v.input),
              v.reason,
              v.document,
              v.degraded ?? false,
              v.pending ?? [],
              v.authorship ?? {},
              JSON.stringify(v.suggestions ?? []),
            ],
          )
        ).rows[0]!;
      }),
  };
}

// Unit claims take this same study lock in transaction(). Check again after
// validation, since the unit may have started while the chat was rendering.
export async function requireIdle(db: PoolClient, s: Scope) {
  const active = await db.query(
    "SELECT FROM study_agent_units WHERE workspace_id=$1 AND study_id=$2 AND status='running' LIMIT 1",
    [s.workspace, s.study],
  );
  if (active.rowCount) throw Error("composicion_en_curso");
}

export function chatChanges(database: Database, s: Scope, before?: number) {
  if (!s.team || !s.study) deny();
  // A read on every poll: the same checks as transaction(), without the study lock
  // that unit claims and writes wait on.
  return scoped(database, s, async (db) => {
    if (!(await authorized(db, s, true, false)) || !(await businessFeature(db, "studies", s.organization))) deny();
    // One extra row tells the editor whether there is another page without counting the entire history.
    const { rows } = await db.query<{ revision: number; person: string; tool: string }>(
      `SELECT r.revision, u.full_name AS person, substr(r.reason, 6) AS tool
       FROM study_spec_revisions r JOIN users u ON u.id=r.editor
       WHERE r.workspace_id=$1 AND r.study_id=$2 AND r.origin='persona' AND r.reason LIKE 'chat:%'
         AND ($3::int IS NULL OR r.revision<$3)
       ORDER BY r.revision DESC LIMIT 21`,
      [s.workspace, s.study, before],
    );
    return { changes: rows.slice(0, 20), moreChanges: rows.length > 20 };
  });
}
