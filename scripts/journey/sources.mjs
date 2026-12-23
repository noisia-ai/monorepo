import assert from "node:assert/strict";
import { randomUUID, randomBytes } from "node:crypto";
import * as connector from "../../infrastructure/db/signal-connectors.ts";
import { refreshStudioMap } from "../../infrastructure/db/signal-workspace-topics-serving.ts";
import { actor } from "./actors.mjs";
import { studyJournal } from "../../infrastructure/db/study-agent.ts";
import { until } from "./browser.mjs";

export const size = 20;
function rows(run, source, day) {
  const manual = source === "file";
  return Array.from({ length: size }, (_, i) => ({
    id: run + source + i,
    platform: manual ? "instagram" : "facebook",
    type: "post",
    published: day + "T12:" + String(i).padStart(2, "0") + ":00Z",
    url: "https://posts.example.invalid/" + source + "/" + run + "/" + i,
    text: (manual ? "Rival " : "Demo ") + run + (i % 2 ? " delivery" : " service") + " observation " + i +
      (i % 2 ? (i < 14 ? " arrived early so I will order again" : " arrived late so I stopped ordering")
       : (i < 6 ? " answered quickly so I will order again" : " left me waiting so I stopped ordering")),
  }));
}

async function capture(db, scope, run, day) {
  const { workspace, organization, brand } = scope;
  process.env.NOISIA_CONNECTOR_TRAFFIC_ENABLED = "true";
  const status = async () => (await connector.connectorStatus(db, scope)).slots;
  const plan = await status();
  assert.deepEqual(plan.map((s) => s.slot_key.split("-")[0]).sort(), ["category", "competitor", "primary"]);
  const primary = plan.find((s) => s.slot_key === "primary-brand");
  const account = randomUUID();
  // Local credential metadata only. There is no API key and no Enterprise plan.
  await db.query(
    `INSERT INTO signal_connector_accounts(id,provider,account_key,credential_fingerprint,active,
    cycle_start,cycle_end,request_limit,delivery_limit,byte_limit,window_limit,parallelism,page_micro_usd,
    tranche_micro_usd,tariff_revision) VALUES($1,'sentione',$2,$3,true,now()-interval '1 day',now()+interval '1 day',
    100,100,10000000,100,2,1,1,1)`,
    [account, randomUUID(), randomBytes(32).toString("hex")],
  );
  const bound = await db.query(
    `INSERT INTO signal_connector_connections(workspace_id,organization_id,brand_id,account_id,data_source_id,
    query_id,binding_id,rights_hash,project_ref,coverage_verified,active,expires_at,revision)
    SELECT $1,$2,$3,$4,q.data_source_id,q.id,p.id,p.definition_hash,'123',true,true,now()+interval '1 day',1
    FROM signal_acquisition_query_versions q JOIN signal_provenance_policy_bindings p ON p.workspace_id=q.workspace_id
    AND p.data_source_id=q.data_source_id AND p.status='active' AND p.import_batch_id IS NULL
    WHERE q.workspace_id=$1 AND q.id=$5`,
    [workspace, organization, brand, account, primary.id],
  );
  assert.equal(bound.rowCount, 1);
  const offer = (await status()).find((s) => s.id === primary.id).quote;
  assert.ok(offer);
  const id = await connector.connectorCommand(db, scope, {
    key: randomUUID(),
    query: primary.id,
    mode: "incremental",
    quote: offer.quote,
  });
  const adapter = {
    provider: "sentione",
    format: "sentione-listen-v2",
    adapter: "listen-search-v2",
    syntax: "lql-v2",
    parallel: 2,
    maxRows: 50,
    maxBytes: 30000,
    count: false,
    days: 7,
    supports: (input) => input.format === primary.format,
    fetch: async (input) => {
      assert.equal(input.enterprise, false);
      assert.equal(input.query, primary.query);
      const data = rows(run, "api", day);
      assert.ok(
        data.every(
          (r) =>
            Date.parse(r.published) >= Date.parse(input.publishedFrom) &&
            Date.parse(r.published) < Date.parse(input.publishedUntil),
        ),
      );
      return { rows: data, bytes: Buffer.byteLength(JSON.stringify(data)), cursor: null, delivered: data.length };
    },
  };
  const job = (await connector.dueConnectors(db)).find((x) => x.id === id);
  assert.ok(job);
  const held = await connector.reserveConnector(db, job, new Map([[adapter.format, adapter]]));
  assert.ok(held);
  await connector.settleConnector(db, held, { page: await adapter.fetch(held.input) });
  await until(async () => {
    await connector.dueConnectors(db);
    return (await status()).some((s) => s.run === id && s.records === size && s.status === "accepted");
  }, "API import unfinished");
}

export async function sources(team, db, scope, base, run) {
  const { visit, ready, press, main, button, page } = team;
  await visit(base + "/sources/imports", "Imports","03-paused");
  const paused=main.getByText(/Preparing sources from the approved brief is paused/);
  await paused.waitFor();
  const other = await actor(db,run+"-second","team");
  const source = (await db.query(`SELECT e.id engagement,e.approved_revision revision
    FROM brand_engagements e WHERE e.brand_id=$1 AND e.status='approved'`,[scope.brand])).rows[0];
  const contender = studyJournal(db, {...scope,actor:other,team:true,skill:"connectors",source}, "f".repeat(64));
  assert.equal((await contender.read()).data, undefined);
  await assert.rejects(contender.save("0", {}, null), /source_already_claimed/);
  const claimed=(await db.query("SELECT thread,remote_id FROM study_agent_sessions WHERE workspace_id=$1 AND feature='connectors'",[scope.workspace])).rows[0];
  const second=studyJournal(db,{...scope,actor:other,team:true,skill:"connectors",source},claimed.thread);
  const held=await second.read();
  assert.equal(held.data.paused,true);
  await second.save(held.revision,held.data,claimed.remote_id);
  await assert.rejects(second.save(held.revision,held.data,claimed.remote_id),/study_session_changed/);
  await db.query("UPDATE users SET primary_role='analyst' WHERE id=$1",[other]);
  await assert.rejects(second.read());
  await press(paused.getByRole("button",{name:"Continue",exact:true}));
  await until(async()=>{
    const result=await db.query(`SELECT FROM study_agent_sessions WHERE workspace_id=$1 AND feature='connectors' AND journal->>'paused' IS NULL AND journal->'tools' ? 'prepare'`,[scope.workspace]);
    return result.rowCount===1;
  },"expected the server to resume the same source proposal");
  await paused.waitFor({state:"detached"});
  await main.getByText("I prepared the source plan.",{exact:true}).waitFor();
  await team.snap("03-proposal");
  const reused=(await db.query("SELECT remote_id FROM study_agent_sessions WHERE workspace_id=$1 AND feature='connectors'",[scope.workspace])).rows;
  assert.deepEqual(reused,[{remote_id:claimed.remote_id}]);
  await visit(base + "/sources/searches", "Searches", "03-searches");
  for (const label of ["Demo "+run, "Rival " + run, "Retail"])
    await main.getByText(label).first().waitFor();
  assert.doesNotMatch(await main.innerText(),/\bVersion 1\b|0 collecting|0 waiting for files|\bspaces?\b/iu);
  // A shared source removes the channel column. Never restore a version
  // heading when the search rows no longer have a version cell.
  const tables = main.locator("table").filter({ hasText: "Rival " + run });
  await tables.first().waitFor();
  const headings = await tables.first().locator("thead th").allTextContents();
  assert.deepEqual(headings, headings.includes("Source")
    ? ["About", "Source", "Period", "Status"]
    : ["About", "Period", "Status"]);
  const overflow = await main.locator(".ui-form-grid--cards table").evaluateAll(nodes =>
    nodes.map(table => table.parentElement.scrollWidth - table.parentElement.clientWidth));
  assert.ok(overflow.length > 0 && overflow.every(px => px <= 1), "search tables fit their cards: " + overflow);
  await team.snap("03-searches-ready");
  const path = base + "/sources/imports";
  await visit(path, "Imports", "03-plan");
  await press(button("Continue to upload"));
  await main.getByText("Rival "+run,{exact:true}).first().waitFor();
  const day = new Date(Date.now() - 2 * 86400000).toISOString().slice(0, 10);
  // Manual setup responds before the optional plan transaction commits.
  await until(async () => (await connector.connectorStatus(db, scope)).slots.length === 3,
    "source preparation did not commit after setup", Date.now()+30000);
  await capture(db, scope, run, day);
  await visit(path, "Imports", "04-api");
  await main.getByText("I prepared the source plan.",{exact:true}).waitFor();
  await assert.rejects(second.read());
  await upload(team,path,day,run,run);
  await visit(path,"Imports","04-history");
  await main.getByRole("link",{name:"Continue to Processing"}).waitFor();
  await main.getByText("Demo "+run,{exact:true}).first().waitFor();
  assert.doesNotMatch(await main.innerText(),/0 failed attempts|0 duplicate attempts|Primary brand|counts describe received files/u);
  // Once the page remounts, the server receipt must replace the provisional
  // upload, with no duplicate row and no stale transfer badge.
  const imported = main.locator("tbody tr").filter({hasText: "synthetic.csv"});
  await imported.getByText("Done", {exact:true}).waitFor();
  assert.equal(await imported.count(), 1);
  await team.snap("04-next");
  const batches = await db.query(
    `SELECT status,record_count,duplicate_count,connector_run_id IS NOT NULL api,
    acquisition_slot_id slot FROM import_batches WHERE workspace_id=$1 ORDER BY api`,
    [scope.workspace],
  );
  assert.deepEqual(
    batches.rows.map((b) => [b.status, b.api, +b.record_count, +b.duplicate_count]),
    [
      ["completed", false, size, 0],
      ["completed", true, size, 0],
    ],
  );
  assert.notEqual(batches.rows[0].slot, batches.rows[1].slot);
  const received = await db.query("SELECT text_clean FROM mentions WHERE workspace_id=$1", [scope.workspace]);
  const expected = ["file", "api"]
    .flatMap((k) => rows(run, k, day))
    .map((r) => r.text)
    .sort();
  assert.deepEqual(received.rows.map((r) => r.text_clean).sort(), expected);
}

async function upload({page,press,ready,button},path,day,run,prefix){
  const slot=page.locator("summary").filter({hasText:"Rival "+run}).last();
  if(page.viewportSize().width===390){
    await slot.waitFor();
    if(!await slot.evaluate(el=>el.parentElement.open))await press(slot);
  }
  await press(button("Import").last());
  const dialog = page.getByRole("dialog");
  await dialog.getByText("Import into Rival " + run).waitFor();
  const csv = [
    "id,Content of posts,Created,Platform,Link to the source",
    ...rows(prefix, "file", day).map((r) => [r.id, r.text, r.published, r.platform, r.url].join(",")),
    "",
  ].join("\n");
  await dialog
    .locator("input[type=file]")
    .setInputFiles({ name: "synthetic.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
  await page.waitForFunction(expected => ["period_start","period_end"].every(
    key => document.querySelector(`input[name="${key}"]`)?.value === expected),day);
  const deadline = Date.now() + 10000;
  const [confirmation] = await Promise.all([
    page.waitForResponse(
      (res) =>
        res.request().method() === "POST" && /\/acquisition-plan\/imports\/[^/]+$/.test(new URL(res.url()).pathname),
    ),
    press(button("Import CSV")),
  ]);
  if (confirmation.status() !== 202) {
    const { error } = await confirmation.json().catch(() => ({}));
    const code = /^[a-z_]{1,64}$/.test(error ?? "") ? error : "unknown";
    assert.fail("CSV confirmation failed " + confirmation.status() + " " + code);
  }
  await dialog
    .getByText("Done",{exact:true})
    .first()
    .waitFor({ timeout: Math.max(1, deadline - Date.now()) });
  // Team receipts count the rows included from this file, independently of earlier uploads.
  await dialog.getByText(`${size} mentions included`, { exact: true }).waitFor({
    timeout: Math.max(1, deadline - Date.now()),
  });
  await ready(path, "Imports", "04-csv");
}

// Exercise the real import, then the part of a refresh where the old
// serving projection has gone away and the new registry is not ready.
export async function refreshAfterPublication(team,db,scope,base,run){
  const path=base+"/sources/imports";
  await team.visit(path,"Imports","07-more");
  await upload(team,path,new Date(Date.now()-86400000).toISOString().slice(0,10),run,run+"more");
  const count=await db.query("SELECT count(*)::int n FROM mentions WHERE workspace_id=$1",[scope.workspace]);
  assert.equal(count.rows[0].n,3*size);
  const client=await db.connect();
  try{
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ");
    await refreshStudioMap(client,scope.workspace,db);
    const maps=await client.query("SELECT FROM signal_studio_maps WHERE workspace_id=$1",[scope.workspace]);
    assert.equal(maps.rowCount,0);
    await client.query("COMMIT");
  }catch(error){await client.query("ROLLBACK");throw error;}
  finally{client.release();}
}
