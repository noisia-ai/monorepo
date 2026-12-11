import assert from "node:assert/strict";
import type { Pool, PoolClient } from "pg";
import { readSignalMentionAttributesV1, resolveSignalMentionAttributeSourcesV1, signalMentionAttributeParamsV1, signalMentionAttributesSqlV1 } from "../signal-mention-attributes";
import { findSignalMentionAttributesBehindV1, loadSignalMentionAttributeStateV1, refreshSignalMentionAttributesV1, signalMentionKeptFilterJoinSqlV1,
  type SignalMentionKeptFiltersV1 } from "../signal-mention-attributes-store";

type Query = (sql: string, values?: unknown[]) => Promise<{ rows: any[]; rowCount?: number | null }>;
const KEPT = "SELECT root_id,country,country_source,category_focus,category_focus_probability FROM signal_mass_labeling_root_attributes WHERE map_id=$2::uuid";

/**
 * On the migrated schema: the country and the label kept for each mention of a map are the ones the reader says, every
 * mention is kept once, a second refresh writes nothing, and the worker finds the map the brand is served from and the
 * extension that will be served next. Inside a savepoint that is rolled back.
 */
export async function assertSignalMentionAttributesKeptV1(fixture: { database: Pool; scoped: PoolClient; query: Query; workspace_id: string;
  /** The map the brand is served from, and the one that extends it and is not served yet. */
  served_map_id: string; extension_map_id: string }) {
  const { database, scoped, query, workspace_id } = fixture, maps = [fixture.served_map_id, fixture.extension_map_id];
  await query("SAVEPOINT mention_attributes");
  try {
    for (const map_id of maps) {
      const roots = (await query("SELECT count(*)::int n FROM signal_mass_labeling_items WHERE workspace_id=$1 AND map_id=$2", [workspace_id, map_id])).rows[0]!.n as number;
      assert.ok(roots > 0);
      assert.equal(await loadSignalMentionAttributeStateV1(scoped, { workspace_id, map_id }), null, "nothing is kept before the first refresh");
      // What a page that lists the mentions of the map counts through the filter: the mentions of the map, joined as
      // the map of themes joins them.
      const shown = async (filters?: SignalMentionKeptFiltersV1) => (await query(`SELECT count(*)::int n FROM signal_mass_labeling_items member
        ${signalMentionKeptFilterJoinSqlV1({ map: "$2", root: "member.root_id" }, filters)} WHERE member.workspace_id=$1 AND member.map_id=$2`, [workspace_id, map_id])).rows[0]!.n as number;
      // A map with nothing kept yet: every mention is without a label and without a country, so the default leaves
      // nothing out and no page is empty before the first refresh.
      assert.deepEqual([await shown(), await shown({ countries: [""] }), await shown({ category_focus: ["passing", "other_sense"] }), await shown({ countries: ["MX"] })],
        [roots, roots, 0, 0]);
      const done = await refreshSignalMentionAttributesV1({ database, workspace_id, map_id });
      assert.deepEqual([done.map_id, done.mentions, done.written], [map_id, roots, roots]);
      // Every mention of the map, once.
      const kept = (await query("SELECT count(*)::int n,count(DISTINCT root_id)::int roots FROM signal_mass_labeling_root_attributes WHERE workspace_id=$1 AND map_id=$2", [workspace_id, map_id])).rows[0]!;
      assert.deepEqual([kept.n, kept.roots], [roots, roots]);
      // And what is kept is what the reader says, mention by mention: neither holds a row the other does not.
      const sources = await resolveSignalMentionAttributeSourcesV1(scoped, { workspace_id, map_id });
      const differ = (await query(`WITH fresh AS (${signalMentionAttributesSqlV1()}), kept AS (${KEPT})
        SELECT (SELECT count(*) FROM (SELECT * FROM fresh EXCEPT SELECT * FROM kept) missing)::int missing,
          (SELECT count(*) FROM (SELECT * FROM kept EXCEPT SELECT * FROM fresh) extra)::int extra`, signalMentionAttributeParamsV1(sources))).rows[0]!;
      assert.deepEqual([differ.missing, differ.extra], [0, 0]);
      const some = (await query("SELECT root_id::text root_id FROM signal_mass_labeling_items WHERE workspace_id=$1 AND map_id=$2 ORDER BY ordinal LIMIT 3", [workspace_id, map_id])).rows.map(row => row.root_id as string);
      assert.deepEqual(await readSignalMentionAttributesV1(scoped, sources, some), (await query(`SELECT root_id::text root_id,country,country_source,category_focus,category_focus_probability
        FROM signal_mass_labeling_root_attributes WHERE workspace_id=$1 AND map_id=$2 AND root_id=ANY($3::uuid[]) ORDER BY root_id`, [workspace_id, map_id, some])).rows);
      // What a screen reads of it: one row, with the counts the controls offer.
      const state = await loadSignalMentionAttributeStateV1(scoped, { workspace_id, map_id });
      assert.ok(state);
      assert.deepEqual([state.map_id, state.mentions, state.countries.reduce((sum, country) => sum + country.mentions, 0), typeof state.current],
        [map_id, roots, roots, "boolean"]);
      assert.equal(Object.values(state.category_focus).reduce((sum, count) => sum + count, 0), roots);
      assert.equal(Object.values(state.country_sources).reduce((sum, count) => sum + count, 0), roots);
      // Nothing changed: a second refresh writes no mention again.
      assert.equal((await refreshSignalMentionAttributesV1({ database, workspace_id, map_id })).written, 0);
      // One mention that names the category in passing: the default leaves it out, asking for every label brings it
      // back, and asking for that label gives it alone. Its country filters it the same way.
      await query("SAVEPOINT mention_attributes_passing");
      const passing = (await query(`UPDATE signal_mass_labeling_root_attributes SET category_focus='passing',category_focus_probability=0.9,country='MX',country_source='provider'
        WHERE map_id=$1 AND root_id=(SELECT root_id FROM signal_mass_labeling_root_attributes WHERE map_id=$1 ORDER BY root_id LIMIT 1) RETURNING root_id`, [map_id])).rows.length;
      assert.equal(passing, 1);
      const elsewhere = (await query("SELECT count(*)::int n FROM signal_mass_labeling_root_attributes WHERE map_id=$1 AND country='MX' AND category_focus<>'passing'", [map_id])).rows[0]!.n as number;
      assert.deepEqual([await shown(), await shown({ category_focus: ["about", "passing", "other_sense", "undetermined"] }), await shown({ category_focus: ["passing"] }),
        await shown({ countries: ["MX"] }), await shown({ countries: ["MX"], category_focus: ["passing"] })], [roots - 1, roots, 1, elsewhere, 1]);
      await query("ROLLBACK TO SAVEPOINT mention_attributes_passing"); await query("RELEASE SAVEPOINT mention_attributes_passing");
      // A stored value that is not one of the rule's is refused.
      await query("SAVEPOINT mention_attributes_invalid");
      await assert.rejects(query("UPDATE signal_mass_labeling_root_attributes SET category_focus='maybe' WHERE map_id=$1", [map_id]), /violates check constraint/u);
      await query("ROLLBACK TO SAVEPOINT mention_attributes_invalid"); await query("RELEASE SAVEPOINT mention_attributes_invalid");
    }
    // The worker's search: with nothing kept, the map the brand is served from and its extension are both behind.
    await query("DELETE FROM signal_mass_labeling_attribute_states WHERE map_id=ANY($1::uuid[])", [maps]);
    const behind: string[] = [];
    for (;;) {
      const next = await findSignalMentionAttributesBehindV1(scoped, behind);
      if (!next) break;
      behind.push(next.map_id);
    }
    assert.ok(maps.every(map_id => behind.includes(map_id)), "the served map and the extension that will be served next");
  } finally { await query("ROLLBACK TO SAVEPOINT mention_attributes"); await query("RELEASE SAVEPOINT mention_attributes"); }
}
