import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { createServer } from "node:net";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { chromium, webkit } from "playwright";
import { build, start } from "./studio.mjs";
import { storage } from "./storage.mjs";
import { imports } from "./imports.mjs";
import { checkAcceptance } from "./acceptance.mjs";
import { connect } from "./actors.mjs";
import { latestMigration, verifyMigrationCut } from "../release/backup.mjs";

// Match stories-perf on runners without a GPU. Every WebKit launch in
// this process (including the shared reader) inherits the same backend.
if (process.platform === "linux" && (process.env.CI === "true" || !existsSync("/dev/dri"))) {
  process.env.WEBKIT_SKIA_ENABLE_CPU_RENDERING = "1";
  console.log("WebKit using Skia CPU rendering");
}

const dir = resolve(process.argv[2]);
assert.equal(new URL(process.env.DATABASE_URL).pathname, "/journey_ci");
assert.match(dir.slice(resolve(".data").length), /^\/test-studio-[a-zA-Z0-9]{8}$/);
const output = join(process.env.RUNNER_TEMP || resolve(".data"), "journey-screens");
const db = connect();
const {readFileSync} = await import("node:fs");
assert.deepEqual((await db.query(readFileSync("scripts/release/verify-public-schema.sql","utf8"))).rows, [],
  "public privileges after all migrations");
// Use the real disposable schema before any fixture is added. No storage or hosted target.
await verifyMigrationCut(db, latestMigration);
const { server, origin } = await storage();
process.env.SUPABASE_URL = origin;
process.env.SUPABASE_SERVICE_ROLE_KEY = randomUUID();
// Refuse off-machine browser connections without intercepting local streams.
const deny = createServer((socket) => socket.destroy()).listen(0, "127.0.0.1");
await once(deny, "listening");
const proxy = { server: "http://127.0.0.1:" + deny.address().port, bypass: "127.0.0.1" };
let app, stop;
try {
  await build(dir);
  const listener = createServer().listen(0, "127.0.0.1");
  await once(listener, "listening");
  const { port } = listener.address();
  await new Promise((done) => listener.close(done));
  const full = ["chromium", "webkit"].includes(process.env.JOURNEY_MODE);
  app = await start(dir, port, full);
  stop = await imports();
  if (full) {
    const { recorrido } = await import("./recorrido.mjs");
    const engine = process.env.JOURNEY_MODE === "chromium" ? chromium : webkit;
    const browser = await engine.launch({ proxy });
    try {
      for (const owner of ["team", "admin"])
        await recorrido(db, browser, "http://127.0.0.1:" + port, dir, output, owner);
    } finally {
      await browser.close();
    }
  } else {
    const { journey } = await import("./journey.mjs");
    // The real outbox and refresh queues are shared within this disposable server.
    // Each pair gets a newly onboarded brand and all three actors, in sequence.
    for (const engine of [chromium, webkit]) {
      for (const width of [1440, 390]) {
        const browser = await engine.launch({ proxy });
        try {
          const sample = await journey(db, browser, "http://127.0.0.1:" + port, width, dir, output);
          if (engine === chromium && width === 1440) {
            await checkAcceptance(db);
            // Use the same build with the composer enabled, without changing the
            // legacy authoring flow for any of the four browser/device pairs.
            const { checkStories } = await import("./stories.mjs");
            await checkStories(db, sample, dir, output, proxy);
          }
        } finally {
          await browser.close();
        }
      }
    }
  }
} finally {
  app?.kill("SIGTERM");
  deny.close();
  server.close();
  await Promise.all([stop?.(), db.end()]);
}
