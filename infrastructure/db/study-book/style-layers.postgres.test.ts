import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { billing } from "./style-usage";
import { layerRows, legacyLayers, legacyRevision, saveRevision, styleTransaction } from "./style-layers";

const port = Number(process.env.NOISIA_STYLE_THROWAWAY_PORT);
const sql = (file: string) => readFileSync(new URL("../migrations/" + file + ".sql", import.meta.url), "utf8");
test(
  "disposable PostgreSQL 17 imports both legacy scopes, guards revisions and restores by appending",
  { skip: !port },
  async () => {
    const pool = new pg.Pool({ host: "127.0.0.1", port, user: "postgres", database: "style_throwaway", ssl: false });
    const db = await pool.connect();
    const actorId = randomUUID(),
      organizationId = randomUUID(),
      brandId = randomUUID();
    const scope = { actorId, organizationId, brandId };
    try {
      await db.query("BEGIN");
      await db.query(`CREATE SCHEMA style_test;
      SET LOCAL search_path=style_test,pg_catalog;
      CREATE TABLE users(id uuid PRIMARY KEY,primary_role text,user_type text,status text);
      CREATE TABLE organizations(id uuid PRIMARY KEY,status text);
      CREATE TABLE brands(id uuid PRIMARY KEY,organization_id uuid);
      CREATE TABLE signal_studies(id uuid PRIMARY KEY);
      CREATE ROLE anon; CREATE ROLE authenticated;
      ALTER DEFAULT PRIVILEGES GRANT ALL ON TABLES TO anon,authenticated,PUBLIC;`);
      const legacy = sql("0337_study_agent_sessions"),
        catalog = sql("0338_study_agent_receipts");
      await db.query(legacy.slice(legacy.indexOf("CREATE TABLE study_theme_layers")).split("ALTER TABLE")[0]!);
      await db.query(catalog.slice(catalog.indexOf("ALTER TABLE study_theme_layers")).split(";")[0]!);
      await db.query("INSERT INTO users VALUES($1,'analyst','noisia_internal','active')", [actorId]);
      await db.query("INSERT INTO organizations VALUES($1,'active')", [organizationId]);
      await db.query("INSERT INTO brands VALUES($1,$2)", [brandId, organizationId]);
      await db.query(
        `INSERT INTO study_theme_layers(organization_id,brand_id,revision,settings) VALUES
      ($1,NULL,2,'{"logo":"faro","accent":"ink"}'),($1,$2,4,'{"icons":"delivery"}')`,
        [organizationId, brandId],
      );
      await db.query(sql("0391_study_style_layers"));
      await db.query(sql("0392_study_rule_proposals"));
      const rows = await layerRows(db, scope);
      assert.deepEqual(
        rows.map((r) => r.scope),
        ["noisia", "organization", "brand"],
      );
      assert.deepEqual(legacyLayers(rows), [
        { revision: 2, values: { logo: "faro", accent: "ink" } },
        { revision: 4, values: { icons: "delivery" } },
      ]);
      const original = rows[2]!;
      assert.equal(
        await saveRevision(db, scope, "brand", 4, () => ({ ...original, tokens: { firma: "Marca Sintética" } })),
        5,
      );
      await assert.rejects(
        saveRevision(db, scope, "brand", 4, () => original),
        /theme_changed/,
      );
      assert.equal(await saveRevision(db, scope, "brand", 5, () => original), 6);
      assert.deepEqual(
        (await layerRows(db, scope, true)).filter((l) => l.scope === "brand").map((r) => r.revision),
        [6, 5, 4],
      );
      assert.deepEqual((await layerRows(db, scope))[2]!.tokens, original.tokens);
      for (const invalid of [{}, { logo: "invalid" }, { accent: 1 }, { icons: "other" }, { rules: [] }])
        assert.throws(() => legacyRevision(rows, "brand", invalid), /invalid_theme/);
      const locked = [{ ...rows[1]!, locks: ["logo", "palette.series"] }, original];
      assert.throws(() => legacyRevision(locked, "brand", { logo: "noisia" }), /locked/);
      assert.throws(() => legacyRevision(locked, "brand", { accent: "ink" }), /locked/);
      const update = (latest: typeof rows) => legacyRevision(latest, "brand", { accent: "teal", logo: "faro" });
      assert.equal(await saveRevision(db, scope, "brand", 6, update), 7);
      await assert.rejects(saveRevision(db, scope, "brand", 6, update), /theme_changed/);
      assert.deepEqual((await layerRows(db, scope))[2]!.tokens, {
        icons: "delivery",
        accent: "teal",
        logo: "ninguno",
        firma: "",
        legacyLogo: "faro",
      });
      assert.deepEqual(
        (await db.query("SELECT revision, settings FROM study_theme_layers WHERE brand_id=$1", [brandId])).rows,
        [{ revision: 4, settings: { icons: "delivery" } }],
      );
      const tables = (
        await db.query(`SELECT relname,relrowsecurity,
      has_table_privilege('anon',oid,'SELECT,INSERT,UPDATE,DELETE') OR
      has_table_privilege('authenticated',oid,'SELECT,INSERT,UPDATE,DELETE') access
      FROM pg_class WHERE relnamespace='style_test'::regnamespace AND relkind='r'
      AND (relname LIKE 'study_style_%' OR relname LIKE 'study_rule_%' OR relname='brand_logo_assets')`)
      ).rows;
      assert.equal(tables.length, 6);
      for (const row of tables) assert.deepEqual([row.relrowsecurity, row.access], [true, false], row.relname);
      await db.query(sql("0342_usage_events").split("CREATE FUNCTION")[0]!);
      // Run the same transaction API on this fixture's connection, inside the outer rollback.
      const tx = {
        connect: async () => ({
          query: (q: string, args: unknown[]) =>
            db.query(
              (
                {
                  BEGIN: "SAVEPOINT nested",
                  COMMIT: "RELEASE SAVEPOINT nested",
                  ROLLBACK: "ROLLBACK TO SAVEPOINT nested",
                } as Record<string, string>
              )[q] ?? q,
              args,
            ),
          release: () => {},
        }),
      } as unknown as pg.Pool;
      const ledger = billing(tx, scope);
      const call = { kind: "configuration" as const, model: "synthetic", reserve: 300, cap: 400 };
      const first = await ledger.reserve(call);
      await ledger.settle(first, 150);
      await ledger.settle(first, 250);
      await assert.rejects(ledger.reserve(call), /cap/);
      const receipts = await db.query("SELECT actual_cents::float8,paused FROM noisia_usage_events ORDER BY paused");
      assert.deepEqual(receipts.rows, [
        { actual_cents: 0.015, paused: false },
        { actual_cents: 0, paused: true },
      ]);
      await db.query("UPDATE users SET status='suspended'");
      await assert.rejects(ledger.reserve(call), /study_forbidden/);
    } finally {
      await db.query("ROLLBACK");
      db.release();
      await pool.end();
    }
  },
);

test("client and cross-brand requests stop inside the transaction", async () => {
  for (const role of ["client", "analyst"]) {
    const sequence: string[] = [];
    const db = {
      query: async (text: string) => {
        sequence.push(text.split(" ")[0]!);
        return text.includes("FROM users") && role === "analyst"
          ? { rowCount: 1, rows: [{ primary_role: role }] }
          : { rowCount: 0, rows: [] };
      },
      release: () => {},
    };
    await assert.rejects(
      styleTransaction(
        { connect: async () => db } as unknown as pg.Pool,
        { actorId: "actor", organizationId: "agency", brandId: "other" },
        async () => assert.fail("access"),
      ),
      /study_forbidden/,
    );
    assert.equal(sequence.at(-1), "ROLLBACK");
  }
});
