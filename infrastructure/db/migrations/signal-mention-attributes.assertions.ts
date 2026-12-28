import assert from "node:assert/strict";
import type { Pool, PoolClient } from "pg";
import { SIGNAL_CATEGORY_FOCUS_RULE_V1, signalCategoryFocusActivationDigestV1, signalCategoryFocusQuestionV1, signalCategoryFocusStateV1 } from "@noisia/query-engine";
import { ensureSignalListeningQuestionsV1 } from "../signal-listening";
import { readSignalMentionAttributesV1, resolveSignalMentionAttributeSourcesV1, signalMentionAttributeParamsV1, signalMentionAttributesSqlV1 } from "../signal-mention-attributes";
import { findSignalMentionAttributesBehindV1, loadSignalMentionAttributeStateV1, refreshSignalMentionAttributesV1, signalMentionKeptFilterJoinSqlV1,
  type SignalMentionKeptFiltersV1 } from "../signal-mention-attributes-store";

type Query = (sql: string, values?: unknown[]) => Promise<{ rows: any[]; rowCount?: number | null }>;
const KEPT = "SELECT root_id,country,country_source,category_focus,category_focus_probability FROM signal_map_attributes_v1 WHERE map_id=$2::uuid";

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
      if(map_id===fixture.extension_map_id) {
        // Isolate the second statement's transition set in this rollback fixture.
        await query("DELETE FROM signal_root_changes WHERE workspace_id=$1 AND kind='fact'",[workspace_id]);
      }
      const done = await refreshSignalMentionAttributesV1({ database, workspace_id, map_id });
      const stored=await query("SELECT count(*)::int n FROM signal_mass_labeling_root_attributes WHERE workspace_id=$1 AND map_id=$2",[workspace_id,map_id]);
      assert.deepEqual([done.map_id, done.mentions, done.written], [map_id, roots, stored.rows[0]!.n]);
      assert.equal(done.written,map_id===fixture.extension_map_id?1:roots,"the extension only writes the new root");
      if(map_id===fixture.extension_map_id) {
        const changed=await query(`SELECT root_id FROM signal_root_changes WHERE workspace_id=$1 AND kind='fact'
          ORDER BY root_id`,[workspace_id]);
        const diff=await query(`SELECT child.root_id FROM signal_map_attributes_v1 child
          LEFT JOIN signal_map_attributes_v1 parent ON parent.workspace_id=child.workspace_id
            AND parent.map_id=$2 AND parent.root_id=child.root_id
          WHERE child.workspace_id=$1 AND child.map_id=$3 AND
            (parent.root_id IS NULL OR (child.country,child.country_source,child.category_focus,child.category_focus_probability)
              IS DISTINCT FROM (parent.country,parent.country_source,parent.category_focus,parent.category_focus_probability))
          ORDER BY child.root_id`,[workspace_id,fixture.served_map_id,map_id]);
        assert.ok(diff.rows.length>0 && diff.rows.length<roots);
        assert.deepEqual(changed.rows,diff.rows,"inheriting the same attributes does not invalidate the whole map");
      }
      // Every mention of the map, once.
      const kept = (await query("SELECT count(*)::int n,count(DISTINCT root_id)::int roots FROM signal_map_attributes_v1 WHERE workspace_id=$1 AND map_id=$2", [workspace_id, map_id])).rows[0]!;
      assert.deepEqual([kept.n, kept.roots], [roots, roots]);
      // And what is kept is what the reader says, mention by mention: neither holds a row the other does not.
      const sources = await resolveSignalMentionAttributeSourcesV1(scoped, { workspace_id, map_id });
      const differ = (await query(`WITH fresh AS (${signalMentionAttributesSqlV1()}), kept AS (${KEPT})
        SELECT (SELECT count(*) FROM (SELECT * FROM fresh EXCEPT SELECT * FROM kept) missing)::int missing,
          (SELECT count(*) FROM (SELECT * FROM kept EXCEPT SELECT * FROM fresh) extra)::int extra`, signalMentionAttributeParamsV1(sources))).rows[0]!;
      assert.deepEqual([differ.missing, differ.extra], [0, 0]);
      const some = (await query("SELECT root_id::text root_id FROM signal_mass_labeling_items WHERE workspace_id=$1 AND map_id=$2 ORDER BY ordinal LIMIT 3", [workspace_id, map_id])).rows.map(row => row.root_id as string);
      assert.deepEqual(await readSignalMentionAttributesV1(scoped, sources, some), (await query(`SELECT root_id::text root_id,country,country_source,category_focus,category_focus_probability
        FROM signal_map_attributes_v1 WHERE workspace_id=$1 AND map_id=$2 AND root_id=ANY($3::uuid[]) ORDER BY root_id`, [workspace_id, map_id, some])).rows);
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
      const elsewhere = (await query("SELECT count(*)::int n FROM signal_map_attributes_v1 WHERE map_id=$1 AND country='MX' AND category_focus<>'passing'", [map_id])).rows[0]!.n as number;
      assert.deepEqual([await shown(), await shown({ category_focus: ["about", "passing", "other_sense", "undetermined"] }), await shown({ category_focus: ["passing"] }),
        await shown({ countries: ["MX"] }), await shown({ countries: ["MX"], category_focus: ["passing"] })], [roots - 1, roots, 1, elsewhere, 1]);
      await query("ROLLBACK TO SAVEPOINT mention_attributes_passing"); await query("RELEASE SAVEPOINT mention_attributes_passing");
      // A stored value that is not one of the rule's is refused.
      await query("SAVEPOINT mention_attributes_invalid");
      await assert.rejects(query("UPDATE signal_mass_labeling_root_attributes SET category_focus='maybe' WHERE map_id=$1", [map_id]), /violates check constraint/u);
      await query("ROLLBACK TO SAVEPOINT mention_attributes_invalid"); await query("RELEASE SAVEPOINT mention_attributes_invalid");
    }
    // With answers about the category and a line turned on, what is kept follows the line, and the table accepts it.
    await assertSignalMentionAttributesFollowLinesV1({ database, scoped, query, workspace_id, map_id: fixture.served_map_id });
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

/**
 * On the migrated schema, with answers of the question about the category and a line turned on: the mention that
 * leaves by the line is kept as «in passing» with its probability, the one labelled so under the line is kept as
 * `undetermined` with none (the table refuses a probability there: this is the write that failed on a real brand), and
 * turning the line off shows the first one again. The listening is an invented one (its own category, and a kind of
 * text nobody else has), so nothing the fixture already holds is read as a label. Inside a savepoint that is rolled back.
 */
export async function assertSignalMentionAttributesFollowLinesV1(fixture: { database: Pool; scoped: PoolClient; query: Query; workspace_id: string; map_id: string }) {
  const { database, scoped, query, workspace_id, map_id } = fixture;
  await query("SAVEPOINT mention_attributes_lines");
  try {
    const configuration = { model: "jev-1.13.0", category: "an invented category nobody else asks about", lexicon_terms: ["invented"], questions: [] };
    const kind = "invented_text", line = 0.9;
    // The mentions of a category are kept under a revision of the brand's study policy: its last one, or none (0).
    const revision = (await query("SELECT COALESCE(max(revision),0)::int revision FROM signal_mass_labeling_study_policies WHERE workspace_id=$1", [workspace_id])).rows[0]!.revision as number;
    const sourcesOf: typeof resolveSignalMentionAttributeSourcesV1 = (client, args) =>
      resolveSignalMentionAttributeSourcesV1(client, args, { compose: (async () => ({ configuration, policy_revision: revision })) as never });
    const question = signalCategoryFocusQuestionV1(configuration.model, configuration.category);
    const question_id = (await ensureSignalListeningQuestionsV1(scoped, workspace_id, configuration.model, [question])).get(question.question_digest)!;
    const run = (await query(`INSERT INTO signal_listening_runs(workspace_id,kind,plan,status,cap_micro_usd,completed_at)
      VALUES($1,'listening',$2::jsonb,'completed',1,clock_timestamp()) RETURNING id`, [workspace_id, JSON.stringify({ planner: "category_focus_v1", map_id })])).rows[0]!.id as string;
    // Three mentions of the map, read as the pass about the category reads them.
    const picked = (await query(`SELECT item.root_id::text root_id,COALESCE(NULLIF(mention.text_clean,''),NULLIF(mention.text_raw,''),item.text) text
      FROM signal_mass_labeling_items item JOIN mentions mention ON mention.id=item.root_id AND mention.workspace_id=item.workspace_id
      WHERE item.workspace_id=$1 AND item.map_id=$2 ORDER BY item.ordinal LIMIT 3`, [workspace_id, map_id])).rows as Array<{ root_id: string; text: string }>;
    assert.equal(picked.length, 3, "the map holds at least three mentions");
    const [about, leaves, under] = picked as [typeof picked[0], typeof picked[0], typeof picked[0]], roots = picked.map(row => row.root_id);
    await query("UPDATE mentions SET content_type=$3 WHERE workspace_id=$1 AND id=ANY($2::uuid[])", [workspace_id, roots, kind]);
    await query(`INSERT INTO signal_mass_labeling_category_matches(workspace_id,policy_revision,root_id,matched)
      SELECT $1,$2,root,true FROM unnest($3::uuid[]) root ON CONFLICT (workspace_id,policy_revision,root_id) DO UPDATE SET matched=true`, [workspace_id, revision, roots]);
    // The column `probability` is another number than the probability of the label chosen: the line reads the second.
    for (const [row, choice, chosen] of [[about, "about", 0.99], [leaves, "passing", 0.97], [under, "passing", 0.8]] as Array<[typeof about, string, number]>) {
      const read = signalCategoryFocusStateV1({ text: row.text, lexicon_terms: configuration.lexicon_terms });
      await query(`INSERT INTO signal_listening_answers(question_id,root_id,workspace_id,input_sha,probability,choice,probabilities,run_id)
        VALUES($1,$2,$3,decode($4,'hex'),0.5,$5,$6::jsonb,$7)`, [question_id, row.root_id, workspace_id, read.input_digest.slice(7), choice, JSON.stringify({ [choice]: chosen }), run]);
    }
    const share = (value: number) => ({ value, low: value, high: value });
    const exclusion = { [kind]: { line, evidence: { question_digest: question.question_digest, rule: { ...SIGNAL_CATEGORY_FOCUS_RULE_V1 }, model: configuration.model, measured_on: "2026-12-11",
      judged: 3, strata: { all: { judged: 3, weight: 1 } }, conservation: share(1), out_about: share(0), not_about_out: share(0.5) } } };
    await query("UPDATE signal_workspaces SET metadata=jsonb_set(COALESCE(metadata,'{}'::jsonb),'{category_focus}',$2::jsonb),updated_at=clock_timestamp() WHERE id=$1",
      [workspace_id, JSON.stringify({ contract_version: "signal-category-focus-activation-v1", exclusion, activated_at: new Date().toISOString(),
        activated_by: "00000000-0000-4000-8000-000000000000", activation_digest: signalCategoryFocusActivationDigestV1(exclusion as never) })]);
    // What the reader resolves: the line is applied to its kind, and one mention leaves by it.
    const sources = await sourcesOf(scoped, { workspace_id, map_id });
    assert.deepEqual([sources.focus_question_id, sources.focus_leaving, sources.focus_lines?.exclusion, sources.focus_lines?.exclusion_skipped],
      [question_id, [leaves.root_id], { [kind]: line }, {}]);
    const keptOf = async () => new Map((await query(`SELECT root_id::text root_id,category_focus,category_focus_probability FROM signal_map_attributes_v1
      WHERE map_id=$1 AND root_id=ANY($2::uuid[])`, [map_id, roots])).rows.map(row => [row.root_id as string, [row.category_focus, row.category_focus_probability]]));
    // The worker's own write, with this listening: accepted by the table, mention by mention as the rule says.
    const done = await refreshSignalMentionAttributesV1({ database, workspace_id, map_id, parts: { sources: sourcesOf } });
    assert.equal(done.map_id, map_id);
    const kept = await keptOf();
    assert.deepEqual([kept.get(about.root_id), kept.get(leaves.root_id), kept.get(under.root_id)], [["about", 0.99], ["passing", 0.97], ["undetermined", null]]);
    const state = await loadSignalMentionAttributeStateV1(scoped, { workspace_id, map_id });
    assert.ok(state);
    assert.deepEqual([state.category_focus.about, state.category_focus.passing, state.category_focus.other_sense, state.category_focus.undetermined, state.focus_asked],
      [1, 1, 0, state.mentions - 2, true]);
    // What a page counts by default leaves out exactly the mention that left by the line.
    const shown = async (filters?: SignalMentionKeptFiltersV1) => (await query(`SELECT count(*)::int n FROM signal_mass_labeling_items member
      ${signalMentionKeptFilterJoinSqlV1({ map: "$2", root: "member.root_id" }, filters)} WHERE member.workspace_id=$1 AND member.map_id=$2`, [workspace_id, map_id])).rows[0]!.n as number;
    assert.deepEqual([await shown(), await shown({ category_focus: ["passing"] })], [state.mentions - 1, 1]);
    // The line turned off: nothing leaves, and the mention is kept as undetermined, without its probability.
    await query("UPDATE signal_workspaces SET metadata=metadata - 'category_focus',updated_at=clock_timestamp() WHERE id=$1", [workspace_id]);
    const off = await refreshSignalMentionAttributesV1({ database, workspace_id, map_id, parts: { sources: sourcesOf } });
    assert.equal(off.written, 1, "only the mention that had left is written again");
    assert.deepEqual([(await keptOf()).get(leaves.root_id), await shown()], [["undetermined", null], state.mentions]);
  } finally { await query("ROLLBACK TO SAVEPOINT mention_attributes_lines"); await query("RELEASE SAVEPOINT mention_attributes_lines"); }
}
