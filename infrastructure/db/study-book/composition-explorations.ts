import { transaction, latest, requireIdle, type Scope } from "./composition-revisions";
import { digest } from "./data-refs";
import type { Database } from "./data-scope";
export function library(db: Database, s: Scope) {
  return {
    save: (key: string, name: string, spec: unknown, revision: number) =>
      transaction(db, s, async (client) => {
        await requireIdle(client, s);
        if ((await latest(client, s))?.revision !== revision) throw Error("revision_cambio");
        const result = await client.query(
          `INSERT INTO study_explorations AS e(workspace_id,brand_id,study_id,actor_id,turn_key,name,spec)
        VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(turn_key) DO UPDATE SET name=e.name
        WHERE e.spec=excluded.spec AND e.name=excluded.name RETURNING name`,
          [s.workspace, s.brand, s.study, s.actor, digest([s, key]), name, spec],
        );
        if (!result.rowCount) throw Error("turno_distinto");
      }),
    list: () =>
      transaction(
        db,
        s,
        async (client) =>
          (
            await client.query<{ name: string; spec: unknown }>(
              `SELECT DISTINCT ON(name) name,
      CASE WHEN study_id=$3 THEN spec ELSE NULL END AS spec FROM study_explorations
      WHERE workspace_id=$1 AND brand_id=$2 ORDER BY name,created_at DESC LIMIT 50`,
              [s.workspace, s.brand, s.study],
            )
          ).rows,
      ),
    note: (key: string, revision: number, slide: string, reason: string, reach: string) =>
      transaction(db, s, async (client) => {
        await requireIdle(client, s);
        if ((await latest(client, s))?.revision !== revision) throw Error("revision_cambio");
        await client.query(
          `INSERT INTO study_corrections(workspace_id,study_id,actor_id,turn_key,revision,slide,reason,scope)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(turn_key) DO NOTHING`,
          [s.workspace, s.study, s.actor, digest([s, key]), revision, slide, reason, reach],
        );
      }),
  };
}
