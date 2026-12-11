import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readSignalStudyStanceV1, setSignalStudyStanceV1, SIGNAL_STUDY_STANCE_WRITE_SQL_V1 } from "./signal-study-stance";

const workspace = "00000000-0000-4000-8000-000000000002";

test("a brand nobody set is talked about by consumers; a set one says who set it", async () => {
  const none = { query: async () => ({ rows: [] }) } as never;
  assert.deepEqual(await readSignalStudyStanceV1(none, workspace), { workspace_id: workspace, stance_kind: "consumption", provenance: null, set_by_user_id: null, updated_at: null });
  const row = { stance_kind: "position", provenance: "human", set_by_user_id: "u1", updated_at: "2026-12-11 23:00:00+00" };
  const calls: Array<{ sql: string; params: unknown[] }> = [];
  const set = { query: async (sql: string, params: unknown[]) => { calls.push({ sql, params }); return { rows: [row] }; } } as never;
  assert.deepEqual(await readSignalStudyStanceV1(set, workspace), { workspace_id: workspace, ...row });
  assert.match(calls[0]!.sql, /FROM signal_study_stances WHERE workspace_id=\$1$/u);
  assert.deepEqual(calls[0]!.params, [workspace]);
});

test("what a person set is not replaced by an agent, and only the two stances exist", async () => {
  const sql = SIGNAL_STUDY_STANCE_WRITE_SQL_V1.replace(/\s+/gu, " ");
  assert.match(sql, /ON CONFLICT\(workspace_id\) DO UPDATE SET stance_kind=EXCLUDED\.stance_kind,provenance=EXCLUDED\.provenance, set_by_user_id=EXCLUDED\.set_by_user_id,updated_at=clock_timestamp\(\) WHERE NOT \(kept\.provenance='human' AND EXCLUDED\.provenance='agent'\) RETURNING 1$/u);
  const access = { database: { connect: async () => assert.fail("refused before the database is asked") } as never, workspace_id: workspace, actor_user_id: "u1" };
  await assert.rejects(setSignalStudyStanceV1({ ...access, stance_kind: "neutral" as never, provenance: "human" }), /study_stance_invalid/u);
  await assert.rejects(setSignalStudyStanceV1({ ...access, stance_kind: "position", provenance: "system" as never }), /study_stance_invalid/u);
  // The table refuses the same things, and a brand has one row.
  const table = readFileSync(new URL("./migrations/0308_signal_study_stances.sql", import.meta.url), "utf8");
  assert.match(table, /workspace_id uuid PRIMARY KEY REFERENCES signal_workspaces\(id\)/u);
  assert.match(table, /stance_kind text NOT NULL CHECK\(stance_kind IN\('consumption','position'\)\)/u);
  assert.match(table, /provenance text NOT NULL CHECK\(provenance IN\('agent','human'\)\)/u);
  const statements = table.replace(/--.*$/gmu, "");
  assert.equal(/\b(DROP|DELETE|TRUNCATE|UPDATE)\b/u.test(statements), false, "additive: one new table and nothing else");
  assert.deepEqual(statements.match(/ALTER TABLE[^;]*;/gu), ["ALTER TABLE signal_study_stances ENABLE ROW LEVEL SECURITY;"], "the only change to a table is closing the new one");
  // Closed: nobody reads or writes it through the public API.
  assert.match(statements, /REVOKE ALL ON TABLE signal_study_stances FROM PUBLIC;/u);
  assert.match(statements, /ARRAY\['anon','authenticated'\][\s\S]*REVOKE ALL ON TABLE signal_study_stances FROM %I/u);
});
