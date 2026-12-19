import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";

test("an injected shared Worker pool handles idle errors and closes once", () => {
  const first = new URL("../db/client.ts?injected-first", import.meta.url).href;
  const second = new URL("../db/client.ts?injected-second", import.meta.url).href;
  const script = `
    import assert from 'node:assert/strict';
    import { EventEmitter } from 'node:events';
    const injected = new EventEmitter();
    let closes = 0;
    injected.end = async () => { assert.equal(++closes, 1, 'shared pool must close only once'); };
    globalThis.noisiaWorkerPgPool = injected;
    globalThis.noisiaWorkerNumericPgPool = injected;
    const first = await import(${JSON.stringify(first)});
    const second = await import(${JSON.stringify(second)});
    assert.equal(first.pool, injected);
    assert.equal(second.numericPool, injected);
    assert.equal(injected.listenerCount('error'), 1, 'module reevaluation must not duplicate observers');
    assert.doesNotThrow(() => injected.emit('error', new Error('private injected database URL')));
    await first.closeWorkerDatabasePoolsV1();
    assert.equal(closes, 1);
  `;
  const result = spawnSync(process.execPath, ["--import", "tsx", "--input-type=module", "--eval", script], {
    encoding: "utf8", timeout: 30_000,
    env: { ...process.env, NODE_ENV: "production", DATABASE_URL: "postgres://fixture:fixture@127.0.0.1:1/noisia_test", DATABASE_SSL: "false" }
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stderr, /idle_connection_error/u);
  assert.doesNotMatch(result.stderr, /private injected database URL/u);
});

test("production Worker evaluations reserve numeric capacity within the same total connection bound", () => {
  const first = new URL("../db/client.ts?production-pool-first", import.meta.url).href;
  const second = new URL("../db/client.ts?production-pool-second", import.meta.url).href;
  const script = `
    import assert from 'node:assert/strict';
    const first = await import(${JSON.stringify(first)});
    const second = await import(${JSON.stringify(second)});
    try {
      assert.equal(first.pool === second.pool, true, 'separate production module evaluations must reuse one pool');
      assert.equal(first.pool.options.max, 12);
      assert.equal(first.numericPool === second.numericPool, true);
      assert.notEqual(first.pool, first.numericPool);
      assert.equal(first.numericPool.options.max, 1);
      assert.equal(first.pool.options.max + first.numericPool.options.max, 13);
      assert.equal(first.pool.options.connectionTimeoutMillis, 10000);
      assert.equal(first.pool.options.idleTimeoutMillis, 10000);
      assert.equal(first.pool.options.statement_timeout, 600000);
      assert.equal(first.numericPool.options.statement_timeout, 600000);
      assert.equal(first.pool.listenerCount('error'), 1);
      assert.equal(first.numericPool.listenerCount('error'), 1);
      // Every new session is told the limit as its first statement, whatever the pooler did with the option; a session
      // that refuses it is logged and used as it is.
      for (const pool of [first.pool, first.numericPool]) {
        const sent = [];
        await pool.options.onConnect({ query: async sql => { sent.push(sql); } });
        assert.deepEqual(sent, ['SET statement_timeout=600000']);
        await pool.options.onConnect({ query: async () => { throw new Error('private database URL and SQL'); } });
      }
      // The size of the shared lane: twelve, or what the environment says when it is a number from 2 to 16.
      assert.deepEqual([undefined, '', '6', ' 2 ', '16', '1', '17', '4.5', 'many', '-3'].map(value => first.workerPoolMaxV1(value)), [12, 12, 6, 2, 16, 12, 12, 12, 12, 12]);
      for (const pool of [first.pool, first.numericPool]) {
        assert.doesNotThrow(() => pool.emit('error', Object.assign(new Error('private database URL and SQL'), {code:'ECONNRESET'})));
      }
    } finally {
      await first.closeWorkerDatabasePoolsV1();
    }
  `;
  const result = spawnSync(process.execPath, ["--import", "tsx", "--input-type=module", "--eval", script], {
    encoding: "utf8", timeout: 30_000,
    env: { ...process.env, NODE_ENV: "production", DATABASE_URL: "postgres://fixture:fixture@127.0.0.1:1/noisia_test", DATABASE_SSL: "false", NOISIA_WORKER_DB_POOL_MAX: "" }
  });
  assert.equal(result.status, 0, result.stderr);
  assert.doesNotMatch(result.stderr, /private database URL and SQL/u);
  assert.match(result.stderr, /\[worker-db:control\] statement_timeout_not_set/u);
  assert.match(result.stderr, /\[worker-db:numeric\] statement_timeout_not_set/u);
});

test("the environment sets the size of the shared lane, and the numeric lane keeps its one session", () => {
  const url = new URL("../db/client.ts?pool-from-environment", import.meta.url).href;
  const script = `
    import assert from 'node:assert/strict';
    const client = await import(${JSON.stringify(url)});
    try { assert.deepEqual([client.pool.options.max, client.numericPool.options.max], [6, 1]); } finally { await client.closeWorkerDatabasePoolsV1(); }
  `;
  const result = spawnSync(process.execPath, ["--import", "tsx", "--input-type=module", "--eval", script], {
    encoding: "utf8", timeout: 30_000,
    env: { ...process.env, NODE_ENV: "production", DATABASE_URL: "postgres://fixture:fixture@127.0.0.1:1/noisia_test", DATABASE_SSL: "false", NOISIA_WORKER_DB_POOL_MAX: "6" }
  });
  assert.equal(result.status, 0, result.stderr);
});
