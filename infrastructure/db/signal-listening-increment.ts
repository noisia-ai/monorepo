import type { PoolClient } from "pg";
import type { SignalListeningConfigurationV1 } from "@noisia/query-engine";

type Queryable = Pick<PoolClient,"query">;
type Context = { questionSet?: string; workspace: string; map: string; revision: number; configuration: SignalListeningConfigurationV1 };

// Extension puts new and changed roots first. Only a proven complete pass
// on its direct parent can bound the scan. Older installations, a different
// question set, missing receipts or a large correction use the full reader.
export async function listeningIncrement(db: Queryable, ctx: Context) {
  if (!(await db.query("SELECT to_regclass('signal_root_changes') IS NOT NULL installed")).rows[0]?.installed) return;
  const proof = (await db.query<{prefix:number; snapshot:string}>(`
    SELECT (m.extension->>'new')::int+(m.extension->>'changed')::int prefix,
      r.input_snapshot::text snapshot
    FROM signal_mass_labeling_maps m
    JOIN signal_listening_runs r ON r.workspace_id=m.workspace_id AND r.plan->>'map_id'=m.extends_map_id::text
    JOIN signal_listening_configurations c ON c.workspace_id=r.workspace_id AND c.id::text=r.plan->>'configuration_id'
    WHERE m.workspace_id=$1 AND m.id=$2 AND r.kind='listening' AND r.status='completed'
      AND ($5::text IS NULL OR r.receipt->>'question_set'=$5)
      AND r.input_snapshot IS NOT NULL AND r.receipt->>'category_focus'='all_roots_v1'
      AND r.receipt#>>'{stream,roots_failed}'='0' AND r.plan->>'category_focus'='all_roots_v1'
      AND r.plan->>'lexicon_revision'=$3 AND c.configuration=$4::jsonb
      AND (m.extension->>'new')::int+(m.extension->>'changed')::int+(m.extension->>'copied')::int=m.root_count
    ORDER BY r.completed_at DESC LIMIT 1`,[ctx.workspace,ctx.map,String(ctx.revision),JSON.stringify(ctx.configuration),ctx.questionSet??null])).rows[0];
  if (!proof || proof.prefix < 0) return;
  const changed = (await db.query<{ordinal:number}>(`SELECT item.ordinal
    FROM signal_root_changes d JOIN signal_map_items_v1 item
      ON item.workspace_id=d.workspace_id AND item.root_id=d.root_id AND item.map_id=$2
    WHERE d.workspace_id=$1 AND d.kind='input' AND d.writing_xid>=pg_snapshot_xmin($3::pg_snapshot)
      AND NOT pg_visible_in_snapshot(d.writing_xid,$3::pg_snapshot) AND item.ordinal>$4
    LIMIT 4097`,[ctx.workspace,ctx.map,proof.snapshot,proof.prefix])).rows;
  if (changed.length>4096) return;
  return { prefix:proof.prefix, changed:changed.map(row=>row.ordinal) };
}

export type ListeningIncrement = Awaited<ReturnType<typeof listeningIncrement>>;

// Separate index ranges. An OR across the two paths can read the whole
// inherited tail to discover that there is no next page.
export function listeningPageRange(fields: string, cut: ListeningIncrement, first: number) {
  const page = `SELECT ${fields} FROM signal_map_items_v1
    WHERE workspace_id=$1 AND map_id=$2 AND ordinal>$3`;
  // A positive prefix is always owned by the current map. Do not
  // expand all inherited ordinals to discover the end of that prefix.
  const fresh = `SELECT ${fields} FROM signal_mass_labeling_items
    WHERE workspace_id=$1 AND map_id=$2 AND ordinal>$3`;
  return cut ? `(${fresh} AND ordinal<=$${first} ORDER BY ordinal LIMIT $4)
    UNION ALL (${page} AND cardinality($${first+1}::int[])>0 AND ordinal=ANY($${first+1}::int[]) ORDER BY ordinal LIMIT $4)
    ORDER BY ordinal LIMIT $4` : `${page} ORDER BY ordinal LIMIT $4`;
}
