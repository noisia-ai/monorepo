import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import type { Pool } from "pg";
import { studyJournal } from "../study-agent";
import { report } from "./composition-eval";
import { ledger } from "./composition-units";
import { digest } from "./data-refs";

test(
  "composition groups preserve the study cap, scoped metrics and the prior journal",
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
      SELECT $1,w,mp,cfg,1,'Synthetic study','{}','{"name":"Synthetic subject"}','{}','completed','published',1,'{}',now() FROM cuts WHERE slot=1`,
        [s.study],
      );
      const book = ledger(pool, s);
      const opts = {
        language: "es-MX" as const,
        thread: digest(s),
        mode: "tools" as const,
        version: 7,
        limits: { cap: 50000, turn: 20000 },
        next: () => ({ name: "plan", eta: 1, instruction: "synthetic" }),
      };
      const first = await book.claim({ ...opts, request: "start" });
      assert.ok(first);
      const journal = studyJournal(pool, s, first.thread);
      const profile = {
        requests: 3,
        read: 50000,
        write: 25000,
        peak: 30000,
        compactions: 0,
        cold: 1,
        coldAfterGap: 0,
      };
      await journal.save(
        "0",
        { attempts: { [digest(first.key)]: { contextProfile: profile } }, privateNote: "private-sentinel" },
        "demo-" + s.study,
      );
      await book.finish(first, "done", 10000, undefined, [], 240000);
      const action = {
        ...opts,
        request: "next" as const,
        expected: first.key,
        next: () => ({ name: "hallazgos", eta: 1, instruction: "summary", rotate: true }),
      };
      await assert.rejects(ledger(pool, { ...s, team: false }).claim(action));
      await assert.rejects(ledger(pool, { ...s, brand: randomUUID() }).claim(action));
      const winners = (await Promise.all([book.claim(action), book.claim(action)])).filter(Boolean);
      assert.equal(winners.length, 1);
      const next = winners[0]!;
      assert.notEqual(next.thread, first.thread);
      assert.equal(next.instruction, "summary");
      assert.equal(Number(next.reserved), 20000);
      assert.equal(Number(next.allowance), 50000);
      assert.equal((await studyJournal(pool, s, next.thread).read()).data, undefined);
      assert.equal((await journal.read()).revision, "1");
      const summary = await report(pool, s);
      assert.equal(summary.microUsd.includingHolds, 30000);
      assert.deepEqual(
        summary.units.map((u) => u.context),
        [profile, null],
      );
      assert.ok(!JSON.stringify(summary).includes("private-sentinel"));
      await book.finish(next, "paused", null, undefined, ["turno_pendiente"]);
      const resumed = await book.claim({ ...action, request: "continue", expected: next.key });
      assert.equal(resumed?.thread, next.thread);
      assert.equal(resumed?.key, next.key);
      assert.equal(resumed?.reserved, next.reserved);
    } finally {
      client.release();
      await pool.end();
    }
  },
);
