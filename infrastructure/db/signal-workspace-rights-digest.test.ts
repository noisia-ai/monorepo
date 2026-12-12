import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { SIGNAL_WORKSPACE_RIGHTS_DIGEST_SQL_V1 } from "./signal-workspace-topics-serving";

/**
 * The digest of the sources a reader may see today. Every page of a map computes it on every visit, and whatever is
 * kept for a map is served only under the digest it was written with. Measured on four real brands: it is the digest
 * their kept views carry, and it is read in about a tenth of a second.
 */
const sql = SIGNAL_WORKSPACE_RIGHTS_DIGEST_SQL_V1.replace(/\s+/gu, " "), source = readFileSync(new URL("./signal-workspace-topics-serving.ts", import.meta.url), "utf8");

test("the rights of a workspace are read from its sources, their licences and their retention, and from no mention", () => {
  assert.ok(sql.startsWith("WITH received_imports AS MATERIALIZED ( SELECT batch.id,batch.data_source_id FROM import_batches batch "));
  assert.equal((sql.match(/AS MATERIALIZED/gu) ?? []).length, 2, "the imports received and the ones a reader may see, and nothing else");
  assert.ok(sql.includes("), authorized_imports AS MATERIALIZED ("));
  for (const table of ["import_batches", "data_sources", "signal_provenance_policy_bindings", "signal_licensing_policies", "signal_licensing_policy_usages", "signal_retention_policies"]) {
    assert.ok(sql.includes(table), table);
  }
  for (const never of [" mentions", "mass_mentions", "signal_mention_import_memberships", "signal_mass_labeling_", "root_rights", "received_roots"]) assert.equal(sql.includes(never), false, never);
  assert.deepEqual([...new Set(sql.match(/\$\d+/gu))], ["$1"], "one parameter: the workspace");
  assert.ok(sql.endsWith("FROM authorized_imports"));
  assert.ok(sql.includes("jsonb_build_array(id,data_source_id,metrics,evidence)::text,'' ORDER BY id"));
});

test("it is the population's own rule, taken from its statement, not written a second time", () => {
  // The two parts are cut out of the statement every count of a map is made with.
  assert.match(source, /const population = populationSql\(true\), from = population\.indexOf\("received_imports AS MATERIALIZED \("\), to = population\.indexOf\("\), root_rights AS MATERIALIZED \("\);/u);
  assert.match(source, /return `WITH \$\{population\.slice\(from, to \+ 1\)\}/u);
  assert.match(source, /if \(from < 0 \|\| to < from\) throw new Error\("workspace_rights_statement_unavailable"\);/u);
  // Whoever needs the digest reads it with this statement and the workspace alone.
  assert.match(source, /client\.query<\{digest:string\}>\(SIGNAL_WORKSPACE_RIGHTS_DIGEST_SQL_V1, \[args\.workspace_id\]\)/u);
  assert.equal(/populationSql\(true\)\}\s+SELECT 'sha256:'/u.test(source), false, "the digest is no longer read through the whole population statement");
});

test("a licence, a binding or a retention that ends is compared with the hour, so the digest moves the moment it ends", () => {
  // A binding and a licence in force now.
  assert.ok(sql.includes("candidate.status='active' AND candidate.effective_from<=now() AND (candidate.effective_to IS NULL OR candidate.effective_to>now())"));
  assert.ok(sql.includes("license.status='active' AND license.effective_from<=now() AND (license.effective_to IS NULL OR license.effective_to>now())"));
  // A retention in force now: one kept until a moment is over at that moment, whatever the day.
  assert.ok(sql.includes("retention.status='active' AND retention.retention_state='allowed' AND retention.effective_from<=now() AND (retention.effective_to IS NULL OR retention.effective_to>now())"));
  assert.ok(sql.includes("(retention.retention_mode='indefinite' OR retention.retention_mode='until' AND retention.retain_until>now())"));
  // Nothing in it is rounded to a day.
  assert.equal(/current_date|date_trunc|::date/u.test(sql), false);
});
