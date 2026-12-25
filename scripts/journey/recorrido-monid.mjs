import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { setSourceLimit } from "../../infrastructure/db/source-authority.ts";
import { startMentionConnectors } from "../../services/workers/src/workers/mention-connectors.ts";
import { monidConnector } from "../../services/workers/src/providers/monid.ts";
import { classify, extend } from "./engine.mjs";

// Some recipes can only filter locally. Give those requests the same page
// across months, including posts on both sides of the requested interval.
function posts(input, windows, run) {
  const term = input.query.toLowerCase().replace(/^#/, "");
  const net = input.project;
  const initial = term.startsWith("demo");
  const id = initial ? "brand" : term;
  return windows.flatMap(({ from, until }, month) => {
    const n =
      term === "grocerycerca"
        ? month
          ? 1
          : 5
        : term === "groceryoferta"
          ? 4
          : initial
            ? month
              ? 1
              : 3
            : term === "grocery"
              ? !month && net === "tiktok"
                ? 2
                : 1
              : 0;
    return Array.from({ length: n }, (_, i) => {
      const ref = [net, month, id, i].join("-");
      const positive = (i + month + (net === "x" ? 1 : 0)) % 2 === 0;
      const motive = month === 1 ? "price" : (i + month + (initial ? 1 : 0)) % 2 ? "delivery" : "service";
      const tag = net === "tiktok" && !month ? (initial ? " #grocerycerca" : term === "grocery" ? " #groceryoferta" : "") : "";
      return {
        id: ref,
        language: "es",
        url: "https://posts.example.invalid/" + run + "/" + ref,
        text:
          "Demo " +
          run +
          " Grocery " +
          motive +
          " " +
          ref +
          " " +
          (positive ? "arrived early so I will order again" : "left me waiting so I stopped ordering") +
          tag,
        createdAt:
          Date.parse(from) + Math.round(((Date.parse(until) - Date.parse(from)) * (i + 1)) / (n + 1)),
      };
    });
  });
}

// Only the transport is simulated. Each concurrent fetch owns its input.
async function capture(key, recording, check) {
  assert.equal(new URL(process.env.REDIS_URL).hostname, "127.0.0.1");
  process.env.NOISIA_CONNECTOR_QUEUE_NAMESPACE = randomUUID();
  const monid = {
    ...monidConnector(key),
    async fetch(input) {
      return monidConnector(key, {
        async send({ init }) {
          assert.equal(init.method, "POST");
          assert.equal(input.filters.comments, undefined);
          return Response.json({
            runId: randomUUID(),
            cost: { value: "0.00038" },
            output: { data: recording(input) },
          });
        },
        sleep: async () => {},
      }).fetch(input);
    },
  };
  const worker = startMentionConnectors({ monid, dispatchMs: 150, sourceMs: 500, scheduleMs: 1500 });
  assert.ok(worker);
  try {
    await check();
  } finally {
    await worker.close();
  }
}

async function waitForRuns(db, scope, ready, pausing = false) {
  const deadline = Date.now() + 150_000;
  let rows;
  do {
    rows = await runs(db, scope, pausing);
    if (ready(rows)) return rows;
    await delay(150);
  } while (Date.now() < deadline);
  assert.fail("Connector timeout " + JSON.stringify(rows.map((r) => [r.step?.term, r.status, r.reason])));
}

async function runs(db, scope, pausing = false) {
  const { rows } = await db.query(
    `SELECT id,status,reason,source_step step,source_summary summary,daily_grant
    FROM signal_connector_runs WHERE workspace_id=$1 ORDER BY created_at`,
    [scope.workspace],
  );
  assert.deepEqual(
    rows.filter(
      (r) =>
        ["failed", "reconciliation_required"].includes(r.status) ||
        (!pausing && r.status === "paused_budget"),
    ),
    [],
  );
  return rows;
}
const done = (r) => ["accepted", "empty", "partial"].includes(r.status);
async function count(db, scope) {
  return (
    await db.query(
      `SELECT count(*)::int n FROM mentions WHERE workspace_id=$1 AND canonical_mention_id=id AND inclusion_status='included'`,
      [scope.workspace],
    )
  ).rows[0].n;
}

export async function history(db, scope, key, windows, dir, log, run, team, base) {
  Object.assign(process.env, {
    NOISIA_CONNECTOR_TRAFFIC_ENABLED: "true",
    NOISIA_CONNECTORS_ENABLED: "true",
    NOISIA_AGENT_SOURCES_ENABLED: "true",
  });
  // Four networks, two approved keywords each, plus the discovered #grocerycerca
  // after the first review. Rejected co-occurrence probes are additional jobs.
  const channels = 4;
  const acceptedTerms = channels * 2 + 1;
  // No live suggestion may run before the first category projection. The five
  // results of the adopted trial now enter the next incremental pass.
  const initialPosts = 17;
  const expected = [initialPosts, initialPosts + 5 + acceptedTerms, initialPosts + 5 + 2 * acceptedTerms];
  const version = await setSourceLimit(db, scope.actor, scope.organization, scope.organization, 1);
  assert.ok(version);
  for (const [month, window] of windows.entries()) {
    await capture(
      key,
      (input) => posts(input, windows, run),
      async () => {
        if (!month) {
          const paused = await waitForRuns(
            db,
            scope,
            (rows) => rows.length === channels && rows.every((r) => r.status === "paused_budget"),
            true,
          );
          assert.ok(paused.every((r) => r.reason === "source_limit"));
          assert.equal(await count(db, scope), 0);
          assert.ok(await setSourceLimit(db, scope.actor, scope.organization, version, 50000000));
          await team.visit(base + "/sources/searches", "Searches", "03-paused");
          const [reply] = await Promise.all([
            team.page.waitForResponse(
              (r) => r.request().method() === "POST" && r.url().endsWith("/acquisition-plan/sources"),
            ),
            team.press(team.button("Continue")),
          ]);
          assert.equal(reply.status(), 200);
          await team.button("Continue").waitFor({ state: "hidden" });
          const resumed = await runs(db, scope);
          assert.deepEqual(new Set(resumed.map((r) => r.id)), new Set(paused.map((r) => r.id)));
          log("4 tope y Continuar");
        }
        await waitForRuns(db, scope, (rows) => {
          const batch = rows.filter((r) => r.step.from === window.from);
          const accepted = batch.filter((r) => r.status === "accepted");
          // Additional probes can finish in the next turn. They must not
          // delay the cut until the following month is already importing.
          return (
            accepted.length === (month ? acceptedTerms : channels*2) && batch.filter((r) => r.step.probe !== "candidate").every(done)
          );
        });
      },
    );
    const n = await count(db, scope);
    assert.equal(n, expected[month]);
    const before = expected[month - 1] ?? 0;
    if (!month) {
      assert.equal((await runs(db,scope)).some(r=>r.step.probe==="candidate"),false);
      await classify(db, scope, n, dir, true);
      // The simulated topic cycle does not run the category-focus provider.
      // Supply its recorded labels only on this disposable first map.
      const tagged=await db.query(`UPDATE signal_studio_roots SET category_focus='about'
        WHERE workspace_id=$1 AND metrics AND evidence AND text_valid`,[scope.workspace]);
      assert.equal(tagged.rowCount,n);
    } else await extend(db, scope, before, n, { grow: month === 1, orphanCount:acceptedTerms });
    log("5 clasificación " + before + " → " + n);
  }
  const rows = await runs(db, scope);
  const probe = (term) => rows.find((r) => r.step.probe === "candidate" && r.step.term === term);
  assert.equal(probe("#grocerycerca").summary.fresh, 5);
  assert.equal(probe("#grocerycerca").status, "accepted");
  assert.equal(probe("#groceryoferta").summary.fresh, 4);
  assert.equal(probe("#groceryoferta").reason, "sample_rejected");
  const { state } = (
    await db.query("SELECT state FROM signal_source_plans WHERE workspace_id=$1", [scope.workspace])
  ).rows[0];
  const terms = state.channels.find((c) => c.network === "tiktok").versions.at(-1).terms;
  assert.ok(terms.includes("#grocerycerca") && !terms.includes("#groceryoferta"));
  assert.equal(rows.filter((r) => r.step.term === "#grocerycerca" && r.status === "accepted").length, 3);
}

export async function daily(db, scope, key, team, admin, base, run, log) {
  const path = base + "/settings/operations";
  async function overview(label, expected) {
    await admin.page.bringToFront();
    await admin.visit(base + "/listening", "Overview", label);
    const text = await admin.main.innerText();
    assert.match(text, /Last 30 days/);
    assert.ok(text.includes("Mentions\n" + expected + "\n"), "unexpected 30-day count");
    await admin.verify();
  }
  await overview("08-before", 34);
  await team.visit(path, "Operations", "08-settings");
  const control = team.page.getByRole("switch", { name: "Fetch new mentions" });
  assert.equal(await control.isChecked(), false);
  const [reply] = await Promise.all([
    team.page.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname === path),
    team.press(control.locator("..").locator(".ui-switch__track")),
  ]);
  assert.equal(reply.status(), 200);
  assert.equal(await reply.finished(), null);
  await team.visit(path, "Operations", "08-daily");
  assert.equal(await control.isChecked(), true);
  await team.main.getByText("Daily", { exact: true }).first().waitFor();
  const active = await db.query(
    `SELECT g.id FROM signal_ingestion_changes g JOIN signal_connector_connections c
    ON c.daily_grant=g.id AND c.workspace_id=g.workspace_id WHERE g.workspace_id=$1 AND g.enabled AND g.actor_id=$2`,
    [scope.workspace, scope.actor],
  );
  assert.equal(active.rowCount, 4);
  const terms = [];
  const record = (i) => {
    assert.ok(Math.abs(Date.parse(i.until) - Date.parse(i.from) - 86400000) < 15 * 60000);
    terms.push(i.query);
    const id = "next-" + i.project;
    return [
      {
        id,
        text: "Demo " + run + " Grocery next day delivery " + i.project,
        language: "en",
        createdAt: Date.now() - 3600000,
        url: "https://posts.example.invalid/" + run + "/" + id,
      },
    ];
  };
  await capture(key, record, async () => {
    const scheduled = await waitForRuns(db, scope, (rows) => rows.filter((r) => r.daily_grant).length === 4);
    admin.denied.push(...scheduled.filter((r) => r.daily_grant).map((r) => r.id));
    await waitForRuns(db, scope, (rows) =>
      rows.filter((r) => r.daily_grant).every((r) => r.status === "accepted"),
    );
  });
  assert.ok(terms.includes("#grocerycerca") && !terms.includes("#groceryoferta"));
  const received = (await runs(db, scope)).filter((r) => r.daily_grant);
  assert.equal(received.length, 4);
  assert.ok(received.every((r) => r.status === "accepted"));
  assert.equal(await count(db, scope), 56);
  await extend(db, scope, 52, 56);
  const fresh = await db.query(
    `SELECT count(*)::int n,count(DISTINCT m.url)::int urls
    FROM signal_topic_facts t JOIN mentions m ON m.workspace_id=t.workspace_id AND m.id=t.root_id
    WHERE t.workspace_id=$1 AND m.text_clean LIKE '%next day delivery%'`,
    [scope.workspace],
  );
  assert.deepEqual(fresh.rows, [{ n: 4, urls: 4 }]);
  await admin.visit(path, "404", "08-no-operations");
  await overview("08-overview", 38);
  log("8 ingesta diaria, 56 menciones");
}

// Both sources permit evidence. Only the manual fixture supplies a verified
// country. The brief's market alone does not establish a post's country.
export async function evidence(db, team, scope, base, run, log) {
  const { page, visit, button, press } = team;
  const path = base + "/sources/imports";
  await visit(path, "Imports", "05-licensed");
  await button("Import").first().waitFor();
  await press(button("Import").first());
  const dialog = page.getByRole("dialog");
  await press(dialog.getByRole("combobox", { name: "Source", exact: true }));
  await press(page.getByRole("option", { name: "SentiOne exports", exact: true }));
  const day = new Date(Date.now() - 3 * 86400000).toISOString().slice(0, 10);
  const excerpts = Array.from({ length: 12 }, (_, i) =>
    [
      run + "-licensed-" + i,
      "Demo " +
        run +
        " Grocery " +
        (i % 2
          ? "delivery arrived early so I will order again"
          : "service left me waiting so I stopped ordering") +
        " at store " +
        i,
      day + "T12:" + String(i).padStart(2, "0") + ":00Z",
      "instagram",
      "https://licensed.example.invalid/" + run + "/" + i,
      "MX",
    ].join(","),
  );
  const csv = ["id,Content of posts,Created,Platform,Link to the source,Country", ...excerpts, ""].join("\n");
  await dialog
    .locator("input[type=file]")
    .setInputFiles({ name: "licensed.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
  await page.waitForFunction(
    (expected) =>
      ["period_start", "period_end"].every(
        (key) => document.querySelector('input[name="' + key + '"]')?.value === expected,
      ),
    day,
  );
  const [response] = await Promise.all([
    page.waitForResponse(
      (r) =>
        r.request().method() === "POST" &&
        /\/acquisition-plan\/imports\/[^/]+$/.test(new URL(r.url()).pathname),
    ),
    press(button("Import CSV")),
  ]);
  assert.equal(response.status(), 202);
  await dialog.getByText("12 mentions included", { exact: true }).waitFor({ timeout: 30000 });
  // Finish the upload interaction before leaving this document. The receipt
  // can render while the completion handler is still refreshing the route.
  await dialog.getByText("Done", { exact: true }).first().waitFor();
  await team.verify();
  await press(dialog.getByRole("button", { name: "Close", exact: true }).first());
  await dialog.waitFor({ state: "hidden" });
  await team.ready(path, "Imports", "05-licensed-complete");
  await extend(db, scope, 40, 52);
  log("5 fuente con licencia");
}
