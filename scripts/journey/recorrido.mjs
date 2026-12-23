import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { join } from "node:path";
import { actor, grantClients } from "./actors.mjs";
import { session, onboarding, brief } from "./browser.mjs";
import { sourceActor } from "../../infrastructure/db/source-authority.ts";

const networks = ["tiktok", "x", "instagram", "facebook"];
async function account(db) {
  const key = randomUUID();
  await db.query(
    `INSERT INTO signal_connector_accounts(provider,account_key,credential_fingerprint,active,
    cycle_start,cycle_end,request_limit,delivery_limit,byte_limit,window_limit,parallelism,page_micro_usd,
    tranche_micro_usd,tariff_revision) VALUES('monid',$1,$2,true,now()-interval '1 week',now()+interval '1 week',
    500,100000,1000000000,500,2,1000,1000000,1)`,
    [key, createHash("sha256").update(key).digest("hex")],
  );
  return key;
}
export async function recorrido(db, browser, origin, dir, output, owner) {
  const run = owner === "team" ? "abaccede" : "abfacade";
  const pair = browser.browserType().name() + "-" + owner;
  const start = Date.now();
  const log = (message) => console.log(pair, Math.round((Date.now() - start) / 1000) + "s", message);
  const sessions = [];
  async function open(role, width = 1440) {
    const who = await session(browser, origin, width, role, run, join(output, pair));
    sessions.push(who);
    return who;
  }
  const key = await account(db);
  try {
    await actor(db, run, "team");
    const team = await open("team");
    const slug = await onboarding(team, run, db);
    const scope = await grantClients(db, run, slug);
    const base = "/brands/" + slug;
    log("1 alta");
    const admin = await open("admin");
    async function prepareManual() {
      await team.visit(base + "/sources/imports", "Imports", "01-manual");
      const category = team.page.locator("#import-category");
      await category.waitFor();
      if (await category.isEditable()) await category.fill("Grocery");
      await team.press(team.button("Continue to upload"));
      await team.button("Import").first().waitFor();
    }
    if (owner === "team") await prepareManual();
    // A human acquisition plan precedes the team's approval. Fuentes itself
    // can only have a source plan after an approved revision exists.
    const prior = await db.query(
      `SELECT (SELECT count(*)::int FROM signal_acquisition_plans
         WHERE workspace_id=$1 AND status='current' AND created_by_user_id=$2) AS human,
       (SELECT count(*)::int FROM signal_source_plans WHERE workspace_id=$1) AS automatic`,
      [scope.workspace, scope.actor],
    );
    assert.deepEqual(prior.rows, [{ human: owner === "team" ? 1 : 0, automatic: 0 }]);
    // Set only the approval clock in this disposable database. The server and
    // scheduler agree on today, so PostgreSQL can still reject future receipts.
    await db.query(`CREATE FUNCTION journey_yesterday() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN NEW.approved_at:=NEW.approved_at-interval '24 hours'; RETURN NEW; END $$;
      CREATE TRIGGER journey_approval BEFORE UPDATE OF approved_at ON brand_engagements
      FOR EACH ROW WHEN (OLD.approved_at IS NULL AND NEW.approved_at IS NOT NULL)
      EXECUTE FUNCTION journey_yesterday()`);
    let engagement;
    try {
      ({ engagement } = await brief(owner === "team" ? team : admin, base, run, true));
    } finally {
      await db.query("DROP TRIGGER journey_approval ON brand_engagements; DROP FUNCTION journey_yesterday()");
    }
    const {
      rows: [approval],
    } = await db.query(
      `SELECT r.answers, u.primary_role, jsonb_array_length(b.messages) turns,
      p.state,p.actor_id FROM brand_engagements e JOIN brand_engagement_brief_revisions r
      ON r.engagement_id=e.id AND r.revision=e.approved_revision JOIN brief_chat_sessions b ON b.engagement_id=e.id
      JOIN users u ON u.id=b.actor_id LEFT JOIN signal_source_plans p ON p.revision_id=r.id
      WHERE e.id=$1 AND e.status='approved' AND e.brand_id=$2 AND e.approved_by_user_id=b.actor_id`,
      [engagement, scope.brand],
    );
    assert.equal(approval.turns, 6);
    assert.equal(approval.primary_role, owner === "team" ? "noisia_admin" : "client_admin");
    assert.deepEqual(new Set(approval.answers.networks), new Set(networks));
    assert.deepEqual(approval.answers.history_months, ["m3"]);
    assert.deepEqual(approval.answers.comments, ["no"]);
    assert.equal(approval.answers.keywords, "Demo " + run + "\nGrocery");
    log("2 brief");
    assert.equal(approval.actor_id, sourceActor);
    assert.deepEqual(new Set(approval.state.channels.map((c) => c.network)), new Set(networks));
    assert.equal(approval.state.windows.length, 3);
    for (const [i, w] of approval.state.windows.entries()) {
      assert.equal(Date.parse(w.until) - Date.parse(w.from), 30 * 86400000);
      if (i) assert.equal(w.until, approval.state.windows[i - 1].from);
    }
    const queued = await db.query(
      `SELECT c.project_ref FROM signal_connector_runs r
      JOIN signal_connector_connections c ON c.id=r.connection_id AND c.workspace_id=r.workspace_id
      WHERE r.workspace_id=$1 AND r.status='queued' AND r.actor_id=$2 AND r.from_at=$3 AND r.until_at=$4`,
      [scope.workspace, sourceActor, approval.state.windows[0].from, approval.state.windows[0].until],
    );
    assert.deepEqual(queued.rows.map((r) => r.project_ref).sort(), [...networks].sort());
    log("3 aprobación");
    const { history, daily, evidence } = await import("./recorrido-monid.mjs");
    await history(db, scope, key, approval.state.windows, dir, log, run, team, base);
    if (owner === "admin") {
      // In the reverse order, configure uploads only once the approved
      // Monid history is complete. The daily job below must use all four targets.
      const targets = async () => (await db.query(
        `SELECT c.project_ref FROM signal_acquisition_plans p
         JOIN signal_acquisition_query_versions q ON q.plan_id=p.id AND q.workspace_id=p.workspace_id
         JOIN signal_connector_connections c ON c.query_id=q.id AND c.workspace_id=p.workspace_id
         WHERE p.workspace_id=$1 AND p.status='current' AND q.status='current'
           AND q.provider_key='monid' AND c.active AND c.coverage_verified ORDER BY c.project_ref`,
        [scope.workspace],
      )).rows.map(row => row.project_ref);
      assert.deepEqual(await targets(), [...networks].sort());
      await prepareManual();
      assert.deepEqual(await targets(), [...networks].sort());
    }
    await evidence(db, team, scope, base, run, log);
    const phone = await open("reader", 390);
    const internal = await db.query(
      `SELECT id,'labeling' kind FROM signal_labeling_runs WHERE workspace_id=$1
      UNION SELECT id,'listening' kind FROM signal_listening_runs WHERE workspace_id=$1
      UNION SELECT id,'connector' kind FROM signal_connector_runs WHERE workspace_id=$1
      UNION SELECT id,'workspace_embedding' kind FROM signal_workspace_embedding_runs WHERE workspace_id=$1`,
      [scope.workspace],
    );
    assert.deepEqual(
      new Set(internal.rows.map((r) => r.kind)),
      new Set(["labeling", "listening", "connector", "workspace_embedding"]),
    );
    for (const client of [admin, phone]) {
      client.denied.push(key, sourceActor, ...internal.rows.map((r) => r.id));
      await client.visit(base + "/sources/searches", "404", "04-private");
      await client.verify();
    }
    const { study } = await import("./recorrido-estudio.mjs");
    await study(db, team, admin, phone, scope, base, run, log);
    await daily(db, scope, key, team, admin, base, run, log);
  } finally {
    await Promise.all(sessions.map((s) => s.context.close()));
    await db.query("UPDATE signal_connector_accounts SET active=false WHERE account_key=$1", [key]);
  }
}
