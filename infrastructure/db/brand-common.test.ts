import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";

import { isoTimestampV1, NOISIA_TEAM_ROLES_SQL_V1, NOISIA_TEAM_ROLES_V1, pgClientOnDrizzleV1 } from "./brand-common";
import { BRAND_INTAKE_AGENT_SPENDER_ROLES_V1 } from "./brand-intake-agent-runs";

test("a moment is the same moment whether the connection gave a date or the text the database wrote", () => {
  const moment = "2026-12-04T19:00:00.123Z";
  assert.equal(isoTimestampV1(new Date(moment)), moment);
  // What a transaction opened by Drizzle hands over for a `timestamptz`.
  assert.equal(isoTimestampV1("2026-12-04 19:00:00.123456+00"), moment);
  assert.equal(isoTimestampV1("2026-12-04 13:00:00.123-06"), moment);
  assert.equal(isoTimestampV1("2026-12-05 00:30:00.123456+05:30"), moment);
  assert.equal(isoTimestampV1("2026-12-04 19:00:00+00"), "2026-12-04T19:00:00.000Z");
  assert.equal(isoTimestampV1(moment), moment);
  // What is not a moment is not turned into one in silence.
  assert.throws(() => isoTimestampV1("soon"), /timestamp_invalid/u);
  assert.throws(() => isoTimestampV1(new Date(Number.NaN)), /timestamp_invalid/u);
});

test("the three brand modules read the team from one list, and whoever may pay is on it", () => {
  for (const role of BRAND_INTAKE_AGENT_SPENDER_ROLES_V1) assert.ok((NOISIA_TEAM_ROLES_V1 as readonly string[]).includes(role), role);
  assert.equal(NOISIA_TEAM_ROLES_SQL_V1, "'noisia_admin','analyst','founder','admin','kam','insights_manager','ux_data_specialist'");
  // No client role, under any of its names, is on the team.
  for (const client of ["client_admin", "client_viewer", "brand_manager", "client_owner", "agency_insights"]) {
    assert.equal((NOISIA_TEAM_ROLES_V1 as readonly string[]).includes(client), false, client);
  }
  for (const file of ["brand-engagements.ts", "brand-call-transcripts.ts", "brand-intake-agent-runs.ts"]) {
    const source = readFileSync(new URL(`./${file}`, import.meta.url), "utf8");
    assert.match(source, /AND primary_role IN \(\$\{NOISIA_TEAM_ROLES_SQL_V1\}\)/u, file);
    // No list of roles of its own, which is how the one who paid was refused the engagement.
    assert.equal(/primary_role IN \('/u.test(source), false, file);
    // No moment is written by assuming the connection gave a date.
    assert.equal(source.includes(".toISOString()"), false, file);
  }
});

test("a function written for a plain connection binds every value when it runs on a Drizzle transaction", async () => {
  const sent: SQL[] = [];
  const client = pgClientOnDrizzleV1({ execute: async (query) => { sent.push(query); return { rows: [] }; } });
  await client.query("SELECT 1 FROM brands WHERE id=$1::uuid AND name=$2 AND id<>$1::uuid", ["b", "'; DROP TABLE brands; --"]);
  const built = new PgDialect().sqlToQuery(sent[0]!);
  assert.equal(built.sql, "SELECT 1 FROM brands WHERE id=$1::uuid AND name=$2 AND id<>$3::uuid");
  assert.deepEqual(built.params, ["b", "'; DROP TABLE brands; --", "b"]);
});
