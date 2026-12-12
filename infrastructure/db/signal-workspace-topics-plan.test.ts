import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/**
 * How the statement of a map is planned. It joins every mention of the map to several tables, and it is read with
 * index scans off, for Topics as for Monitoring. Measured on a real brand on an instance of 4 GB: the same answer,
 * field by field, for the default view, for a month and for every label; the statement alone takes about 5 s where it
 * took 11 to 12 s, and a whole visit about 2 to 4 s less of 15.
 */
const source = readFileSync(new URL("./signal-workspace-topics-serving.ts", import.meta.url), "utf8");
const body = (name: string) => { const from = source.indexOf(`async function ${name}`); return source.slice(from, source.indexOf("\n}\n", from) + 2); };

test("a read of a whole map turns index scans off for itself and leaves the setting as it found it", () => {
  const helper = body("withoutIndexScans<T>(");
  // Inside the page's transaction, for this read only.
  assert.match(helper, /const setting = \(await client\.query<\{ enable_indexscan: string \}>\("SHOW enable_indexscan"\)\)\.rows\[0\]!\.enable_indexscan;/u);
  assert.match(helper, /await client\.query\("SET LOCAL enable_indexscan=off"\);\s+try \{\s+const result = await read\(\);/u);
  // Whether the read ends well or not, the setting is the one it was: the next statement of the transaction is not planned by this one's rule.
  assert.equal((helper.match(/SELECT set_config\('enable_indexscan',\$1,true\)/gu) ?? []).length, 2);
  assert.match(helper, /\} catch \(error\) \{\s+await client\.query\("SELECT set_config\('enable_indexscan',\$1,true\)", \[setting\]\)\.catch\(\(\) => undefined\);\s+throw error;/u);
  // It is written once for the reads of the pages; the read of the period a brand's Monitoring opens on sets its own.
  assert.equal((source.match(/await client\.query\("SET LOCAL enable_indexscan=off"\);/gu) ?? []).length, 1);
});

test("Topics reads the statement of a map the way Monitoring reads its own, and a brand not served from a map as before", () => {
  assert.match(body("topicsWithin("), /return ctx\.mass_labeling \? withoutIndexScans\(client, \(\) => overview\(client, args, ctx\)\) : overview\(client, args, ctx\);/u);
  assert.match(body("monitoringWithin("), /if \(!ctx\.mass_labeling\) return overview\(client, args, ctx\);\s+return withoutIndexScans\(client, \(\) => overview\(client, args, ctx, true\)\);/u);
  // Every reader of the Topics statement goes through it: the page, the change of a filter, and the detail of a topic.
  assert.match(source, /if \(options\?\.surface !== "monitoring"\) return topicsWithin\(client, args, ctx\);/u);
  assert.equal((source.match(/const view = await topicsWithin\(client, args, ctx\);/gu) ?? []).length, 3);
  // The statement itself is called from nowhere else for a map.
  const direct = [...source.matchAll(/await overview\(client, args, ctx\)/gu)].length;
  assert.equal(direct, 1, "the one direct call left is the evidence of a brand that is not served from a map");
  assert.match(source, /const view = ctx\.mass_labeling \? await massEvidenceScope\(client,args,ctx\) : await overview\(client, args, ctx\);/u);
});
