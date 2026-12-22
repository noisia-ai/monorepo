import { openDatabase } from "../dev-corpus/guard.mjs";
import { readMentions } from "../../infrastructure/db/study-book/data-mentions";
import { mkdirSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";
import { checkRecentMillion, withSearchBudget } from "./recent";

async function main() {
  const [range, mode = "engagement"] = process.argv.slice(2);
  assert.ok(["year", "month", "recent"].includes(range!));
  assert.ok(["engagement", "fecha", "sparse"].includes(mode));
  assert.equal(process.env.NOISIA_MFP_PG_CI, "true");
  assert.equal(process.env.GITHUB_ACTIONS, "true");
  assert.equal(new URL(process.env.DATABASE_URL!).search, "");
  const pool = await openDatabase();
  try {
    const { w, org, brand, actor, study } = (await pool.query("TABLE study_search_fixture")).rows[0];
    const count = Number((await pool.query("SELECT count(*) c FROM mentions WHERE workspace_id=$1", [w])).rows[0].c);
    const s = { workspace: w, organization: org, brand, actor, study, team: true };

    const periodo = {
      from: range === "recent" ? "2026-12-02" : "2026-01-01",
      to: range === "month" ? "2026-01-31" : "2026-12-31",
    };
    const sparse = mode === "sparse";
    if (sparse) assert.ok(range === "year" && count >= 10000);
    const input = {
      texto: sparse ? '"10000"' : "rostizado",
      orden: mode === "fecha" ? ("fecha" as const) : ("engagement" as const),
      limite: 10,
      periodo,
    };
    mkdirSync(".data/study-search", { recursive: true });
    const file = ".data/study-search/" + mode + "-" + count + "-" + range;
    console.log(file, JSON.stringify(input));
    let memory = 0;
    let final: string = "",
      params: unknown[] = [],
      ms = 0;
    const db = {
      connect: async () => {
        const client = await pool.connect();
        return new Proxy(client, {
          get(target, key) {
            if (key !== "query") return Reflect.get(target, key);
            return async (sql: string, p: unknown[]) => {
              if (!sql.startsWith("WITH visible AS")) return target.query(sql, p);
              const { rows } = await target.query(
                "SELECT current_setting('work_mem') mem,current_setting('statement_timeout') timeout",
              );
              assert.equal(rows[0].timeout, "15s");
              assert.ok(["4MB", "16MB", "32MB"].includes(rows[0].mem));
              memory = parseInt(rows[0].mem);
              console.log("reader", rows[0]);
              final = sql;
              params = p;
              writeFileSync(file + ".query", JSON.stringify({ sql, params }));
              const start = performance.now();
              try {
                return await target.query(sql, p);
              } finally {
                ms = performance.now() - start;
              }
            };
          },
        });
      },
    };
    let checkBudget: (() => void) | undefined;
    const start = performance.now();
    try {
      const result = await readMentions(db, s, input);
      const requestMs = performance.now() - start;
      if (range === "recent" && mode === "engagement" && count === 1_000_000) {
        checkBudget = () =>
          checkRecentMillion(
            result.items.map((x) => x.interactions),
            requestMs,
          );
      }
      console.log(
        "request",
        Math.round(requestMs),
        "final",
        Math.round(ms),
        "count",
        result.items.length,
        result.items.map((x) => x.interactions).join(","),
      );

      if (sparse) {
        assert.equal(result.items.length, 1);
        assert.equal(result.items[0].interactions, 10000);
      } else {
        assert.equal(result.items.length, 10);
        assert.ok(
          result.items.every(
            (x) => x.text.toLowerCase().includes(input.texto) && x.date <= periodo.to && x.date >= periodo.from,
          ),
        );
      }
    } catch (e) {
      console.error("request", Math.round(performance.now() - start), "final", Math.round(ms), e);
      if (e.code !== "57014" || !final) throw e;
      process.exitCode = 1;
    }
    await withSearchBudget(async () => {
      assert.ok(final);
      const client = await pool.connect();
      try {
        await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
        await client.query(
          "SET LOCAL TIME ZONE 'UTC'; SET LOCAL search_path=public,extensions,pg_temp; SET LOCAL enable_nestloop=off; SET LOCAL jit=off; SET LOCAL statement_timeout='300s'",
        );
        if (memory) await client.query("SET LOCAL work_mem='" + memory + "MB'");
        const sql = "EXPLAIN (ANALYZE,BUFFERS,SETTINGS,TIMING OFF,FORMAT JSON) " + final;
        const report = (await client.query(sql, params)).rows[0]["QUERY PLAN"][0];
        writeFileSync(file + ".json", JSON.stringify(report, null, 2));
        console.log("EXPLAIN", report["Execution Time"], "temp blocks", report.Plan["Temp Written Blocks"]);
        await client.query("ROLLBACK");
      } finally {
        client.release();
      }
    }, checkBudget);
  } finally {
    await pool.end();
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
