import type { PoolClient } from "pg";
import { authorized } from "../study-revisions";
import { businessFeature } from "../noisia-features";
import { scoped, deny, type StudyScope, type Database } from "./data-scope";
import { digest } from "./data-refs";

export type Scope = StudyScope & { study: string };
export type Revision = { id: string; revision: number; document: unknown };
export function transaction<T>(database: Database, s: Scope, work: (client: PoolClient) => Promise<T>) {
  if (!s.team || !s.study) deny();
  return scoped(
    database,
    s,
    async (client) => {
      if (!(await authorized(client, s, true)) || !(await businessFeature(client, "studies", s.organization)))
        deny();
      await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", ["composition:" + s.study]);
      return work(client);
    },
    true,
  );
}
export async function latest(db: PoolClient, s: Scope, revision?: number) {
  return (
    await db.query<Revision>(
      `SELECT id,revision,document FROM study_spec_revisions
    WHERE workspace_id=$1 AND study_id=$2 AND ($3::int IS NULL OR revision=$3)
    ORDER BY revision DESC LIMIT 1`,
      [s.workspace, s.study, revision ?? null],
    )
  ).rows[0];
}
export type Save = {
  base: number;
  key: string;
  reason: string;
  origin: "persona" | "turno";
  input: unknown;
  document: unknown;
};
export function revisionStore(database: Database, s: Scope) {
  const identity = (key: string) => digest([s.workspace, s.study, s.actor, key]);
  async function existing(db: PoolClient, key: string, input: unknown) {
    const row = (
      await db.query<Revision & { request_digest: string }>(
        `SELECT id,revision,document,request_digest
      FROM study_spec_revisions WHERE workspace_id=$1 AND study_id=$2 AND editor=$3 AND turn_key=$4`,
        [s.workspace, s.study, s.actor, identity(key)],
      )
    ).rows[0];
    if (row && row.request_digest !== digest(input)) throw Error("turno_distinto");
    return row;
  }
  return {
    read: (revision?: number) => transaction(database, s, (db) => latest(db, s, revision)),
    replay: (key: string, input: unknown) => transaction(database, s, (db) => existing(db, key, input)),
    save: (v: Save) =>
      transaction(database, s, async (db) => {
        const prior = await existing(db, v.key, v.input);
        if (prior) return prior;
        const head = await latest(db, s);
        if ((head?.revision ?? 0) !== v.base) throw Error("revision_cambio");
        return (
          await db.query<Revision>(
            `INSERT INTO study_spec_revisions
        (workspace_id,study_id,revision,parent,editor,origin,turn_key,request_digest,reason,document)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id,revision,document`,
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
            ],
          )
        ).rows[0]!;
      }),
  };
}
