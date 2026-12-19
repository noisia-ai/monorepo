import { cycleUsage } from "./cycle-usage.mjs";
import {flushUsage} from "../../services/workers/src/workers/usage.ts";
import { randomBytes } from "node:crypto";
import assert from "node:assert/strict";
import { join } from "node:path";
import { actor, grantClients } from "./actors.mjs";
import { session, onboarding, brief, readBrief, listening, online } from "./browser.mjs";
import { size, sources } from "./sources.mjs";
import { blockedEdition } from "./edition.mjs";
import { studyJourney } from "./study-chat.mjs";
import { guided } from "./guided.mjs";
import { classify, serve } from "./engine.mjs";

// HTML includes the embedded hydration stream. A separate full Flight request
// measures a navigation, not extra bytes to add to that same document.
async function checkPageWeights(request,base,log){
  const samples=[];
  for(const path of ["/sources/processing","/settings/topics","/listening/topics"]){
    for(const flight of [false,true]){
      const response=await request.get(base+path,{headers:flight?{RSC:"1"}:{Accept:"text/html"},maxRedirects:0});
      assert.equal(response.status(),200,path);
      assert.match(response.headers()["content-type"],flight?/^text\/x-component/:/^text\/html/);
      const body=await response.body();
      assert.ok(body.includes(path.includes("settings")?"Topics and interests":path.includes("listening")?"Topics":"Processing"),"expected the authorized page");
      const sample={path,kind:flight?"RSC":"HTML",bytes:body.length};
      samples.push(sample);
      log("PAGE_WEIGHT "+JSON.stringify(sample));
      await response.dispose();
    }
  }
  for(const sample of samples)assert.ok(sample.bytes<=150_000,JSON.stringify(sample));
}

export async function journey(db, browser, origin, width, dir, output) {
  const run = "ab" + randomBytes(3).toString("hex");
  const pair = browser.browserType().name() + "-" + width;
  const log = (message) => console.log(pair, message);
  const actors = [];
  try {
    await actor(db, run, "team");
    for (const role of ["team", "admin", "reader"])
      actors.push(await session(browser, origin, width, role, run, join(output, pair)));
    const [team, ...clients] = actors;
    const slug = await onboarding(team, run, db);
    const base = "/brands/" + slug;
    const scope = await grantClients(db, run, slug);
    const memory=await db.query("SELECT FROM agent_brand_memory WHERE brand_id=$1 AND organization_id=$2 AND remote_id='brand-'||slot::text AND retired_at IS NULL",[scope.brand,scope.organization]);
    assert.equal(memory.rowCount,1,"one isolated memory created at onboarding");
    for (const client of clients) await client.visit("/new/brand", "404", "01-denied");
    // Model a lost response after a successful create. The next team session
    // must recover that same store, even before the retry lease expires.
    await db.query("UPDATE agent_brand_memory SET remote_id=NULL WHERE brand_id=$1",[scope.brand]);
    log("1 brand");
    const {links, engagement} = await brief(team, base, run);
    for (const client of clients) {
      await client.visit(base + "/briefs", "404", "02-private");
      await readBrief(client, links, run);
    }
    log("2 brief");
    await sources(team, db, scope, base, run);
    assert.equal((await db.query("SELECT FROM agent_brand_memory WHERE brand_id=$1 AND remote_id='brand-'||slot::text AND retired_at IS NULL",[scope.brand])).rowCount,1);
    for (const client of clients) {
      await client.visit(base + "/sources/searches", "404", "03-denied");
      await client.visit(base + "/sources/imports", "404", "04-denied");
    }
    log("3 searches + 4 imports");
    await classify(db, scope, 2 * size, dir);
    const ids = await db.query(
      `SELECT id FROM signal_labeling_runs WHERE workspace_id=$1
      UNION SELECT id FROM signal_listening_runs WHERE workspace_id=$1
      UNION SELECT id FROM signal_topic_catalog_executions WHERE workspace_id=$1
      UNION SELECT id FROM signal_workspace_embedding_runs WHERE workspace_id=$1`,
      [scope.workspace],
    );
    assert.ok(ids.rowCount >= 4);
    for (const client of clients) client.denied.push(...ids.rows.map((r) => r.id));
    await checkPageWeights(team.context.request,base,log);
    await team.visit(base+"/settings/topics","Topics and questions","05-topic-settings");
    const views=team.main.getByRole("tablist",{name:"Topic views"});
    for(const name of ["Archived","My topics"]){
      const tab=views.getByRole("tab",{name});
      await team.press(tab);
      assert.equal(await tab.getAttribute("aria-selected"),"true");
    }
    const registryReads = [];
    const track = request => {
      if (/\/(admin-mentions|governed-views)(?:\?|$)/u.test(request.url())) registryReads.push(request.url());
    };
    team.page.on("request", track);
    await team.visit(base + "/sources/processing", "Processing", "05-processing");
    const summary = team.main.locator("#corpus-readiness");
    await summary.getByText("Data received", { exact: true }).waitFor();
    team.page.off("request", track);
    assert.equal(registryReads.length, 0, "closed sections must not read the registry");
    assert.ok(
      (await summary.getByText(String(2 * size), { exact: true }).count()) >= 2,
      "expected matching rows and roots",
    );
    for (const client of clients) await client.visit(base + "/sources/processing", "404", "05-denied");
    log("5 map");
    for (const who of actors) {
      await listening(who, base, run, 2 * size, team);
      log("6 " + who.role);
    }
    const skills=(await db.query(`SELECT j.feature,u.user_type,j.remote_id,m.remote_id AS store FROM study_agent_sessions j
      JOIN users u ON u.id=j.actor_id JOIN agent_brand_memory m ON m.brand_id=j.brand_id AND m.retired_at IS NULL
      WHERE j.workspace_id=$1`,[scope.workspace])).rows;
    assert.ok(skills.some(v=>v.feature==="connectors"));
    assert.equal(skills.filter(v=>v.feature==="questions" && v.user_type==="client").length,2);
    assert.equal(skills.filter(v=>v.feature==="questions" && v.user_type==="noisia_internal").length,2);
    for(const skill of skills)assert.ok(skill.remote_id.startsWith(skill.user_type==="client"?"none-":skill.store+"-"));
    const study = await guided(db, team, base, engagement, run);
    for (const client of clients) client.denied.push(study.id, ...Object.values(study.state.runs));
    log("7 guided study");
    await blockedEdition(team,db,base,scope,study);
    // Study questions and answers invalidate the serving projection (0320).
    // Drain the real refresh queue as the worker does before checking rights.
    await serve(db, scope, 2 * size);
    await studyJourney(db,team,clients,scope,run,base);
    log("7 study by conversation");
    await online(team, clients, base, run, db, scope, study);
    for (const who of actors) await who.verify();
    log("7 study and withdrawal");
    for(const client of clients)await client.visit("/settings/noisia/usage","404","08-denied");
    await team.visit("/settings/noisia/usage","Usage","08-consumption");
    assert.match(await team.main.innerText(),/\$[0-9]/u);
    assert.equal(await team.main.getByText("Estimate",{exact:true}).count(),0);
    const measured=await db.query(`SELECT feature,profile,profile_version,actual_cents,estimated_cents,organization_id
      FROM noisia_usage_events WHERE brand_id=$1`,[scope.brand]);
    assert.ok(measured.rows.some(row=>row.profile==="alta" && row.organization_id===scope.organization && row.estimated_cents===null));
    assert.ok(measured.rows.every(row=>row.organization_id===scope.organization));
    assert.ok(measured.rows.some(row=>row.profile==="estudio" && row.profile_version>0 && row.actual_cents!==null));
    assert.ok(measured.rows.some(row=>row.feature==="redaccion"));
    const delivered=[];
    for(let i=0;i<100;i++){
      const previous=delivered.length;
      await flushUsage(db,{captureImmediate:async record=>{delivered.push(record);}});
      if(delivered.length===previous)break;
    }
    assert.ok(delivered.some(e=>e.event==="agent_spend" && e.properties.brand_id===scope.brand && e.properties.profile==="estudio"));
    assert.equal(delivered.length,new Set(delivered.map(e=>e.uuid)).size);
    assert.ok(!JSON.stringify(delivered).includes("@"));
    await cycleUsage(db,scope);
    log("8 private usage and simulated delivery");
    const tx=await db.connect();
    try{
      await tx.query("BEGIN");
      await tx.query("UPDATE brands SET status='archived' WHERE id=$1",[scope.brand]);
      assert.equal((await tx.query("SELECT FROM agent_brand_memory WHERE brand_id=$1 AND retired_at IS NOT NULL",[scope.brand])).rowCount,1);
    }finally{await tx.query("ROLLBACK");tx.release();}
  } catch (error) {
    for (const who of actors) {
      console.log(pair, who.role, new URL(who.page.url()).pathname, who.errors, [...who.pendingRequests.values()]);
      await who.snap("failure").catch(() => {});
    }
    throw error;
  } finally {
    await Promise.all(actors.map((who) => who.context.close()));
  }
}
