import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/**
 * The metrics of a question with options (how its answers are spread, crossed with the topics, month by month) read
 * the answers the question covers today once. They were read three times, once for each count. On a real brand of
 * 91,399 answered mentions the same answer, in the same order, took about 22 s where it had taken about 45 s.
 */
test("the answers of a question are read once and counted three ways, in the order each count always had", () => {
  const source = readFileSync(new URL("./signal-listening-configuration.ts", import.meta.url), "utf8");
  const reader = source.slice(source.indexOf("export async function readSignalListeningQuestionMetricsV1("), source.indexOf("async function questionIds(") > 0
    ? source.indexOf("\n}\n", source.indexOf("export async function readSignalListeningQuestionMetricsV1(")) : undefined);
  // One statement uses the answers of today, and it is the only one that reads them.
  assert.equal((reader.match(/WITH \$\{current\}/gu) ?? []).length, 1);
  assert.equal((reader.match(/current AS MATERIALIZED/gu) ?? []).length, 1);
  // Most answers first; whole topics kept or dropped, the largest fifteen; months in order.
  assert.match(reader, /jsonb_agg\(jsonb_build_object\('option',option,'roots',roots\) ORDER BY roots DESC,option\)/u);
  assert.match(reader, /jsonb_agg\(jsonb_build_object\('topic_key',topic_key,'option',option,'roots',roots\) ORDER BY roots DESC,topic_key,option\)/u);
  assert.match(reader, /jsonb_agg\(jsonb_build_object\('period',period,'option',option,'roots',roots\) ORDER BY period,option\)/u);
  assert.match(reader, /SELECT topic_key FROM crossed GROUP BY 1 ORDER BY sum\(roots\) DESC,1 LIMIT 15/u);
  // A question nobody answered gives three empty lists, not nothing.
  assert.equal((reader.match(/COALESCE\(jsonb_agg\(/gu) ?? []).length, 3);
  assert.equal((reader.match(/,'\[\]'::jsonb\) FROM (?:distribution|by_topic|trend)\)/gu) ?? []).length, 3);
});
