import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { plan, release, target } from "./plan.mjs";
import { bootstrap } from "./admin.mjs";
import { compare } from "./site.mjs";
import { rehearse } from "./restore.mjs";
import { smoke } from "./smoke.mjs";

const commit = "a".repeat(40);
const env = { RELEASE_TARGET: target, RELEASE_SHA: commit, develop: commit, RELEASE_APPLIED_THROUGH: "0310",
  RELEASE_PROJECT_ID: randomUUID(), RELEASE_ENVIRONMENT_ID: randomUUID(), RAILWAY_TOKEN: randomUUID() };
const input = plan(commit, ["0310_baseline.sql"]);
const execute = { execute: true, target };
test("planning never deploys, pending migrations sort and collisions fail", async () => {
  const pending = plan(commit, ["0312_later.sql", "0310_base.sql", "0311_next.sql"]);
  assert.deepEqual(pending.migrationsByAuditor, ["0311_next.sql", "0312_later.sql"]);
  assert.throws(() => plan(commit, ["0310_base.sql", "0311_first.sql", "0311_second.sql"]));
  assert.equal(await release(pending, {}, {}, assert.fail), pending);
  let calls = 0;
  for (const [spec, args, config] of [[pending, execute, env], [input, { execute: true }, env],
    [input, { ...execute, target: "wrong" }, env], [input, execute, { ...env, develop: "other" }],
    [input, execute, { ...env, RELEASE_ENVIRONMENT_ID: "" }], [input, execute, { ...env, RELEASE_TARGET: "other" }]]) {
    await assert.rejects(release(spec, args, config, () => calls++));
  }
  assert.equal(calls, 0);
});
test("both services deploy the pinned revision in order and a failure stops the sequence", async () => {
  const calls = [];
  await release(input, execute, env, (service, revision) => calls.push([service, revision]));
  assert.deepEqual(calls, [["workers-uat", commit], ["studio-uat", commit]]);
  let attempts = 0;
  await assert.rejects(release(input, execute, env, () => { attempts++; throw new Error(); }));
  assert.equal(attempts, 1);
});
test("bounded bootstrap rolls back on a closed account or a missing closure receipt", async () => {
  const identity = { INITIAL_ADMIN_EMAIL: "Owner@example.invalid", INITIAL_ADMIN_SUBJECT: randomUUID(), KINDE_ISSUER_URL: "https://issuer.invalid/" };
  for (const [changed, receipt] of [[0, 1], [1, 0], [1, 1]]) {
    const calls = [];
    const client = { async query(sql, params) {
      calls.push(sql);
      if (params) {
        assert.deepEqual(params, ["https://issuer.invalid", identity.INITIAL_ADMIN_SUBJECT, "owner@example.invalid"]);
        return { rowCount: changed };
      }
      return { rowCount: receipt };
    } };
    if (changed && receipt) await bootstrap(client, identity);
    else await assert.rejects(bootstrap(client, identity));
    assert.equal(calls.at(-1), changed && receipt ? "COMMIT" : "ROLLBACK");
  }
});
test("site preservation includes removed routes and dependency changes", () => {
  const before = { routes: ["/", "/article"], root: "site", tree: "one" };
  assert.equal(compare(before, before).preserved, true);
  assert.equal(compare(before, { ...before, tree: "two" }).preserved, false);
  assert.equal(compare(before, { ...before, routes: ["/", "/new"] }).removed, 1);
});
const brand = randomUUID(), workspace = randomUUID(), id = randomUUID(), organization = randomUUID();
const origin = "https://studio.invalid", local = "http://127.0.0.1:3001";
const study = { id, status: "completed", output: { motives: [] } };
function fixture(calls, complete = true) {
  const root = "/api/data-os/signal/" + workspace;
  const pages = new Map([
    ["/api/brands", { data: { id: brand }, signal_workspace: { id: workspace } }],
    [root, { workspace: { workspace_id: workspace, status: "active", subject: { type: "brand", id: brand } } }],
    [root + "/sources", { workspace_id: workspace, sources: [{}] }],
    [root + "/listening", { configuration: { questions: [{}] } }],
    [root + "/topics-narratives/page?view=all_conversations", { overview: { workspace_id: workspace } }],
    [root + "/topics-narratives/monitoring?view=all_conversations", { workspace_id: workspace }],
    [root + "/studies", { studies: complete ? [study] : [] }],
    [root + "/studies/" + id, { studies: [study] }]
  ]);
  return async (address, options) => {
    assert.equal(options.redirect, "error");
    calls.push(options.method);
    const url = new URL(address);
    return Response.json(pages.get(url.pathname + url.search));
  };
}
test("no-spend smoke reads one fixture and checks the completed deliverable", async () => {
  const calls = [];
  assert.equal((await smoke(origin, "synthetic", { brand, workspace }, fixture(calls))).length, 6);
  assert.deepEqual(calls, Array(7).fill("GET"));
  await assert.rejects(smoke(origin, "synthetic", { brand, workspace }, fixture([], false)));
  await assert.rejects(smoke(origin, "synthetic", { brand: randomUUID(), workspace }, fixture([])));
});
test("only the synthetic loopback transport may create a brand", async () => {
  const calls = [];
  await assert.rejects(smoke(origin, "synthetic", { create: true, organization }, fixture(calls)));
  assert.equal(calls.length, 0);
  await smoke(local, "synthetic", { create: true, organization }, fixture(calls));
  assert.deepEqual(calls, ["POST", ...Array(7).fill("GET")]);
});
test("restore refuses a remote host, alternate Docker context or nonempty database", () => {
  const config = { GITHUB_ACTIONS: "true", NOISIA_MFP_PG_CI: "true", GITHUB_REPOSITORY: "noisia-ai/monorepo",
    DATABASE_URL: "postgresql://127.0.0.1:5432/noisia_mfp_ci" };
  let calls = 0;
  for (const invalid of [{}, { ...config, DATABASE_URL: "postgresql://remote.invalid:5432/noisia_mfp_ci" },
    { ...config, DOCKER_CONTEXT: "other" }]) assert.throws(() => rehearse(invalid, () => calls++));
  assert.equal(calls, 0);
  const responses = ["0123456789ab", "noisia_mfp_ci", "", "1"];
  assert.throws(() => rehearse(config, () => responses[calls++]));
  assert.equal(calls, 4);
});

test("a successful restore still requires matching catalog and table counts", () => {
  const env = { GITHUB_ACTIONS: "true", NOISIA_MFP_PG_CI: "true", GITHUB_REPOSITORY: "noisia-ai/monorepo",
    DATABASE_URL: "postgresql://127.0.0.1:5432/noisia_mfp_ci" };
  function simulate(schema, counts, reference) {
    const replies = ["0123456789ab", "noisia_mfp_ci", "", "0", "1", "", "", "",
      "column|1|first", schema, "original", reference ? "reparsed" : "original",
      ...(reference ? ["", "", "", "", reference] : []), "public|fixture|2", counts];
    return rehearse(env, () => replies.shift());
  }
  assert.equal(simulate("column|1|first", "public|fixture|2"), 1);
  assert.equal(simulate("column|1|first", "public|fixture|2", "reparsed"), 1);
  assert.throws(() => simulate("column|1|first", "public|fixture|2", "different"));
  assert.throws(() => simulate("column|1|second", "public|fixture|2"));
  assert.throws(() => simulate("column|1|first", "public|fixture|1"));
});
