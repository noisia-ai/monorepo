// The migrated-schema job discovers study-book database tests by data-*.postgres.test.ts.
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { revisionStore } from "./composition-revisions";
import { ledger } from "./composition-units";

test(
  "composition revisions, leases, pause and continuation on PostgreSQL",
  {
    skip: process.env.NOISIA_MFP_PG_CI !== "true" || process.env.GITHUB_ACTIONS !== "true",
    timeout: 180000,
  },
  async () => {
    const url = new URL(process.env.DATABASE_URL ?? "postgresql://unset");
    assert.ok(["127.0.0.1", "localhost"].includes(url.hostname));
    assert.equal(url.pathname, "/noisia_mfp_ci");
    const dev = new URL("../../../scripts/dev-corpus/", import.meta.url);
    const { openDatabase } = await import(new URL("guard.mjs", dev).href);
    const { populate } = await import(new URL("studio-classified-fixture.ts", dev).href);
    const pool: Pool = await openDatabase(),
      client = await pool.connect();
    try {
      const f = await populate(client, 0.002);
      const s = {
        brand: f.brand,
        organization: f.organization,
        actor: f.actor,
        workspace: f.workspace,
        study: randomUUID(),
        team: true,
      };
      await client.query(
        `INSERT INTO signal_studies(id,workspace_id,base_map_id,configuration_id,lexicon_revision,
      name,methodology,subject,cut,status,step,cap_micro_usd,output,completed_at)
      SELECT $1,w,mp,cfg,1,'Synthetic study','{}','{}','{}','completed','published',1,'{}',now() FROM cuts WHERE slot=1`,
        [s.study],
      );
      const store = revisionStore(pool, s);
      const request = {
        base: 0,
        document: { version: "study-agent-v1" },
        reason: "plan",
        origin: "turno" as const,
        key: "first",
        input: { op: "plan" },
      };
      const [a, b] = await Promise.all([store.save(request), store.save(request)]);
      assert.equal(a.id, b.id);
      await assert.rejects(store.save({ ...request, input: { op: "different" } }), /turno_distinto/);
      const writes = await Promise.allSettled(
        ["one", "two"].map((key) => store.save({ ...request, base: 1, key })),
      );
      assert.equal(writes.filter((v) => v.status === "fulfilled").length, 1);
      assert.equal((await store.read())?.revision, 2);
      await assert.rejects(
        client.query("UPDATE study_spec_revisions SET reason='changed' WHERE id=$1", [a.id]),
        /immutable/,
      );
      await assert.rejects(revisionStore(pool, { ...s, brand: randomUUID() }).read());
      const book = ledger(pool, s);
      const opts = {
        thread: "x",
        request: "start" as const,
        language: "es-MX" as const,
        limits: { cap: 20000, turn: 20000 },
        next: () => ({ eta: 1, name: "plan", instruction: "synthetic" }),
      };
      const winners = (await Promise.all([book.claim(opts), book.claim(opts)])).filter(Boolean);
      assert.equal(winners.length, 1);
      const u = winners[0]!;
      assert.equal(await book.claim({ ...opts, request: "wake", expected: u.key }), undefined);
      await client.query("UPDATE study_agent_units SET heartbeat_at=now()-interval '11 minutes' WHERE key=$1", [
        u.key,
      ]);
      const retry = (await book.claim({ ...opts, request: "wake", expected: u.key }))!;
      assert.equal(retry.key, u.key);
      await assert.rejects(book.heartbeat(u));
      await book.finish(retry, "paused", 20000, "paused");
      const resume = { ...opts, request: "continue" as const, expected: u.key };
      const v = (await book.claim(resume))!;
      assert.equal(v.attempt, 2);
      assert.equal(v.pause_key, "paused");
      assert.equal(Number(v.allowance), 40000);
      assert.equal(await book.claim(resume), undefined);
    } finally {
      client.release();
      await pool.end();
    }
  },
);
