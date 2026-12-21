import { createHash } from "node:crypto";
import { scoped, deny, type Database, type StudyScope } from "./data-scope";

export type Entry = {
  ref_id: string; kind: "dato" | "cita"; tool: string; tool_version: number;
  params: Record<string,unknown>; snapshot: unknown; internal: Record<string,unknown>;
  base: unknown; digest: string; created_by_turn?: string;
};
export function canonical(value: unknown): string {
  return JSON.stringify(value, (_,v) => !v || typeof v !== "object" || Array.isArray(v) ? v :
    Object.fromEntries(Object.keys(v).sort().map(k => [k,v[k]])));
}
export function digest(value: unknown) { return createHash("sha256").update(canonical(value)).digest("hex"); }
function scopeKey(s: StudyScope) {
  return [s.workspace,s.brand,s.study ?? null,s.study ? "study" : "brand"];
}
const scopeSql = `workspace_id=$1 AND brand_id=$2 AND study_id IS NOT DISTINCT FROM $3::uuid
  AND scope=$4 AND coalesce(study_id,brand_id)=coalesce($3::uuid,$2::uuid)`;

// The packet and its verified quotes commit together. The loser of a concurrent
// insert sees the winner in the next statement under READ COMMITTED.
export async function putRef(database: Database,s: StudyScope,entry: Entry | Entry[]) {
  return scoped(database,s,async db => {
    const entries = Array.isArray(entry) ? [...entry].sort((a,b)=>a.ref_id.localeCompare(b.ref_id)) : [entry];
    for (const e of entries) {
      const key = [...scopeKey(s),e.ref_id];
      const saved = await db.query(`INSERT INTO study_refs
        (workspace_id,brand_id,study_id,scope,ref_id,kind,tool,tool_version,params,snapshot,internal,base,digest,created_by_user,created_by_turn)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) ON CONFLICT DO NOTHING`,
        [...key,e.kind,e.tool,e.tool_version,canonical(e.params),e.snapshot,e.internal,e.base,e.digest,
          e.created_by_turn ? null : s.actor,e.created_by_turn ?? null]);
      if (!saved.rowCount && !(await db.query(`SELECT FROM study_refs WHERE ${scopeSql} AND ref_id=$5
        AND digest=$6 AND tool=$7 AND tool_version=$8 AND params=$9::jsonb`,
        [...key,e.digest,e.tool,e.tool_version,canonical(e.params)])).rowCount) throw Error("referencia_cambiada");
    }
  },true);
}

async function read<T>(database: Database,s: StudyScope,ids: string[],fields: string) {
  return scoped(database,s,async db => {
    if (ids.length>1000 || ids.some(id=>!/^[qc]_[a-f0-9]{12}$/.test(id))) deny();
    const rows = (await db.query(`SELECT ${fields} FROM study_refs WHERE ${scopeSql} AND ref_id=ANY($5::text[])`,
      [...scopeKey(s),ids])).rows;
    if (rows.length!==new Set(ids).size) deny();
    return rows as T[];
  });
}
const inputs = "ref_id,kind,tool,tool_version,params";
export const getRefs = (db: Database,s: StudyScope,ids: string[]) =>
  read<Entry>(db,s,ids,inputs+",snapshot,internal,base,digest");
export const rerunInputs = (db: Database,s: StudyScope,ids: string[]) =>
  read<Pick<Entry,"ref_id"|"kind"|"tool"|"tool_version"|"params">>(db,s,ids,inputs);
