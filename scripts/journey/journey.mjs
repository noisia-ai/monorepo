import {proposalJourney} from "./proposal.mjs";
import {manualApproval} from "./brief-approval.mjs";
import {briefChat} from "../../infrastructure/db/brief-chat.ts";
import { cycleUsage } from "./cycle-usage.mjs";
import {flushUsage} from "../../services/workers/src/workers/usage.ts";
import { randomBytes } from "node:crypto";
import assert from "node:assert/strict";
import { join } from "node:path";
import { actor, grantClients } from "./actors.mjs";
import { boardsJourney } from "./boards.mjs";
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
    const adminId=await actor(db, run, "team");
    for (const role of ["team", "admin", "reader"])
      actors.push(await session(browser, origin, width, role, run, join(output, pair)));
    const [team, ...clients] = actors;
    const slug = await onboarding(team, run, db);
    const base = "/brands/" + slug;
    const scope = await grantClients(db, run, slug);
    const memory=await db.query("SELECT FROM agent_brand_memory WHERE brand_id=$1 AND organization_id=$2 AND remote_id='brand-'||slot::text AND retired_at IS NULL",[scope.brand,scope.organization]);
    assert.equal(memory.rowCount,1,"one isolated memory created at onboarding");
    const [adminClient, viewer] = clients;
    await viewer.visit("/new/brand", "404", "01-denied");
    await adminClient.visit("/brands", "Brands", "01-brands");
    assert.equal(await adminClient.page.getByRole("link",{name:"New brand",exact:true}).getAttribute("href"), "/new/brand");
    await adminClient.visit("/new/brand", "New brand", "01-client-new");
    assert.equal(await adminClient.page.locator('input[name="brand_name"]').count(), 1);
    assert.equal(await adminClient.page.locator('input[name="organization_name"]').count(), 0);
    await adminClient.visit("/new/brand?c=00000000-0000-4000-8000-000000000001", "404", "01-private-chat");
    // Model a lost response after a successful create. The next team session
    // must recover that same store, even before the retry lease expires.
    await db.query("UPDATE agent_brand_memory SET remote_id=NULL WHERE brand_id=$1",[scope.brand]);
    log("1 brand");
    const {links, engagement} = await brief(team, base, run);
    const frozen=(await db.query(`SELECT j.journal->'approvedBrief' approved,r.answers,b.messages
      FROM brand_onboarding_conversations c JOIN onboarding_agent_sessions j ON j.conversation_id=c.id
      JOIN brand_engagement_brief_revisions r ON r.engagement_id=c.engagement_id AND r.revision=7
      JOIN brief_chat_sessions b ON b.engagement_id=c.engagement_id AND b.actor_id=$2
      WHERE c.engagement_id=$1`,[engagement,adminId])).rows;
    assert.equal(frozen.length,1);
    assert.equal(frozen[0].messages.length,6);
    assert.equal(frozen[0].answers.business_question,"What brings people back and what makes them leave?");
    assert.deepEqual(frozen[0].approved,{revision:7,collection:{history_months:3,networks:["facebook","instagram"],comments:false,keywords:["Demo "+run,"Grocery"]}});
    assert.equal((await db.query("SELECT FROM noisia_usage_events WHERE brand_id=$1 AND feature='brief' AND profile='brief'",[scope.brand])).rowCount,3);
    assert.equal((await db.query("SELECT FROM noisia_usage_events WHERE brand_id=$1 AND feature='brief' AND profile IS NULL",[scope.brand])).rowCount,1);
    for (const client of clients) {
      await client.visit(base + "/briefs", client.role==="admin"?"Briefs":"404", "02-private");
      await client.visit(base + "/briefs/"+engagement, "404", "02-no-private-draft");
      await readBrief(client, links, run);
    }
    const admin=clients[0].context.request;
    const drafts="/api/brands/"+scope.brand+"/engagements";
    assert.equal((await admin.get(drafts+"/"+engagement+"/chat")).status(),404);
    const comments={comments:["yes"],top_posts:"10",comments_per_post:"20"};
    const title="Private draft";
    const denied=await admin.post(drafts,{data:{kind:"brand_study",title,answers:comments}});
    assert.equal(denied.status(),403,"clients cannot switch on comments during creation");
    const own=await admin.post(drafts,{data:{kind:"brand_study",title,answers:{comments:["no"]}}});
    assert.equal(own.status(),201);
    const draft=(await own.json()).data;
    const ownUrl=drafts+"/"+draft.id;
    const commentEdit={data:{expected_revision:1,expected_title:title,answers:comments}};
    assert.equal((await admin.put(ownUrl,commentEdit)).status(),403,"clients cannot switch on comments during editing");
    const saved=await team.context.request.put(ownUrl,commentEdit);
    assert.equal(saved.status(),200);
    assert.equal((await saved.json()).data.revision,2);
    const owner=clients[0];
    await owner.visit(base+"/briefs/"+draft.id,draft.title,"02-own-draft");
    if(width===390)await owner.press(owner.main.getByRole("tab",{name:"Document"}));
    assert.ok(await owner.button("Approve brief").isDisabled());
    await owner.main.getByText(/Comments can multiply volume/).first().waitFor();
    await owner.press(owner.button("Edit by hand"));
    await owner.button("Back to chat").waitFor();
    assert.ok(await owner.button("Approve brief").isDisabled());
    assert.equal(await owner.button("More actions").count(),0);
    await owner.snap("02-own-manual");
    await owner.verify();
    assert.deepEqual(await (await admin.get(ownUrl+"/chat")).json(),{data:{messages:[]}});
    assert.equal((await admin.post(ownUrl+"/approve",{data:{revision:2}})).status(),403);
    assert.equal((await clients[1].context.request.get(ownUrl+"/chat")).status(),403);
    log("2 brief");
    await sources(team, db, scope, base, run);
    // Verify what Sources actually prepared after resuming, not only the approval snapshot.
    const prepared=(await db.query(`SELECT j.journal#>'{preparedSources,files}' files,
      (q.default_period_start=((q.default_period_end+1)-interval '3 months')::date) AS full_window,
      q.query_text_private AS query
      FROM brand_onboarding_conversations c JOIN onboarding_agent_sessions j ON j.conversation_id=c.id
      JOIN signal_acquisition_query_versions q ON q.workspace_id=$2 AND q.status='current'
      JOIN signal_acquisition_slots s ON s.id=q.slot_id AND s.slot_key='primary-brand'
      WHERE c.engagement_id=$1`,[engagement,scope.workspace])).rows;
    assert.equal(prepared.length,1);
    assert.equal(prepared[0].full_window,true);
    assert.match(prepared[0].query,/"Grocery"/u);
    assert.equal(prepared[0].files.length,3);
    for(const file of prepared[0].files) assert.deepEqual(file.collection,frozen[0].approved.collection);
    const beforeClassification=await briefChat(db,{brand_id:scope.brand,engagement_id:engagement,actor_user_id:adminId}).context();
    assert.equal(beforeClassification.corpus.total,2*size,"count authorized receipts before the map is built");
    assert.equal(beforeClassification.corpus.redes.length,2);
    assert.ok(beforeClassification.corpus.desde && beforeClassification.corpus.hasta);
    const importsUrl="/api/data-os/signal/"+scope.workspace+"/acquisition-plan/imports";
    const receipt=await clients[0].context.request.get(importsUrl);
    assert.equal(receipt.status(),200);
    const history=await receipt.json();
    assert.equal(history.summary.totals.records,size);
    const completed=history.imports.find(row=>row.status==="completed");
    assert.deepEqual(completed.final_counts,{record_count:size});
    const single=await clients[0].context.request.get(importsUrl+"/"+completed.id);
    assert.equal(single.status(),200);
    assert.doesNotMatch(JSON.stringify([history,await single.json()]),
      /"(?:included|duplicates|excluded|included_count|duplicate_count|excluded_count|records_processed|job_id|processing_metrics)":/);
    const detail=await team.context.request.get(importsUrl);
    assert.equal((await detail.json()).summary.totals.included,size);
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
    await processingReview(team, width, log);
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
    assert.equal(skills.filter(v=>v.feature==="questions" && v.user_type==="client").length,4,"separate shared brief and overview per recipient");
    assert.equal(skills.filter(v=>v.feature==="questions" && v.user_type==="noisia_internal").length,2);
    for(const skill of skills)assert.ok(skill.remote_id.startsWith(skill.user_type==="client"?"none-":skill.store+"-"));
    await boardsJourney(team,adminClient,base);
    const reports=await db.query(`SELECT u.profile,u.feature,u.estimated_cents::int estimate,
      u.actual_cents::int actual,u.paused FROM study_agent_sessions j
      JOIN noisia_usage_events u ON u.session_digest=sha256(convert_to('study_agent_sessions:'||j.remote_id,'UTF8'))
        AND u.actor_id=j.actor_id AND u.organization_id=j.organization_id AND u.workspace_id=j.workspace_id
        AND u.brand_id=j.brand_id
      WHERE j.workspace_id=$1 AND j.actor_id=$2 AND j.remote_id LIKE 'none-board-%'`,[scope.workspace,scope.actor]);
    assert.deepEqual(reports.rows,[{profile:"analista",feature:"preguntas",estimate:18,actual:1,paused:false}],
      "exactly one board reading receipt within the automatic cap");
    log("6 boards");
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
    await proposalJourney(db,team,adminClient,viewer,base,engagement,links);
    log("7 proposal");
    for(const client of clients)await client.visit("/settings/noisia/usage","404","08-denied");
    // An isolated synthetic organization with no workspace can never dispatch a job.
    const name="Automatic "+run;
    const org=(await db.query(`INSERT INTO organizations(slug,legal_name,display_name,status)
      VALUES($1,$2,$2,'active') RETURNING id`,["auto-"+run,name])).rows[0].id;
    const policy=(await db.query(`INSERT INTO signal_processing_policy_versions(organization_id,version,
      valid_from,valid_until,budget_timezone,daily_cap_micro_usd,created_by_user_id)
      VALUES($1,1,now(),now()+interval '1 day','UTC',1000000,$2) RETURNING id`,[org,adminId])).rows[0].id;
    await db.query(`INSERT INTO signal_processing_policy_actions(policy_version_id,action,kind,provider,model,
      configuration,configuration_digest,max_execution_micro_usd,automatic_allowed)
      VALUES($1,'mass_labeling_jev','provider','typesafe','jev-1.13.0','{}',signal_semantic_context_digest_json_v2('{}'::jsonb),90000,false)`,[policy]);
    await db.query("UPDATE signal_processing_policy_versions SET status='active' WHERE id=$1",[policy]);
    await team.visit("/settings/noisia/usage","Usage","08-consumption");
    assert.match(await team.main.innerText(),/\$[0-9]/u);
    assert.equal(await team.main.getByText("Estimate",{exact:true}).count(),0);
    const edit=team.main.getByRole("row").filter({has:team.page.getByText(name,{exact:true})}).getByRole("button",{name:"Edit",exact:true});
    await team.press(edit);
    const group=team.page.getByRole("dialog",{name,exact:true});
    const amount=group.getByLabel("Listen limit in USD",{exact:true});
    await amount.fill("0.08");
    await team.press(group.getByRole("button",{name:"Save limit",exact:true}).first());
    await group.getByText("Saved",{exact:true}).first().waitFor();
    await team.snap("08-limit");
    await team.visit("/settings/noisia","Noisia settings","08-settings");
    await team.press(edit);
    assert.equal(await group.getByText("Limit configured",{exact:true}).count(),2);
    for(const step of ["Classify","Listen"]){
      const control=group.getByRole("switch",{name:step,exact:true});
      assert.equal(await control.isChecked(),false);
      await team.press(control.locator(".."));
      await group.locator('input[aria-label="'+step+'"]:checked').waitFor({state:"attached"});
    }
    assert.equal((await db.query(`SELECT FROM signal_processing_policy_versions v
      JOIN signal_processing_policy_actions a ON a.policy_version_id=v.id WHERE v.organization_id=$1
      AND v.status='active' AND a.automatic_allowed AND a.max_execution_micro_usd=
      CASE a.action WHEN 'listening_jev' THEN 80000 WHEN 'mass_labeling_jev' THEN 90000 END`,[org])).rowCount,2);
    await team.snap("08-automatic");
    await team.verify();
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
    await manualApproval(team,db,scope.brand,base);
    const tx=await db.connect();
    try{
      await tx.query("BEGIN");
      await tx.query("UPDATE brands SET status='archived' WHERE id=$1",[scope.brand]);
      assert.equal((await tx.query("SELECT FROM agent_brand_memory WHERE brand_id=$1 AND retired_at IS NOT NULL",[scope.brand])).rowCount,1);
    }finally{await tx.query("ROLLBACK");tx.release();}
    return {scope,base,run,study:study.id};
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

async function processingReview(team,width,log){
  const {main,press,page,snap}=team;
  const tabs=main.getByRole("tablist",{name:"Processing sections",exact:true});
  const select=main.getByRole("combobox",{name:"Processing sections",exact:true});
  const choose=async name=>{
    if(width===390){
      await press(select);
      await press(page.getByRole("option",{name,exact:true}));
      await page.getByRole("listbox").waitFor({state:"hidden"});
    }else{
      const tab=tabs.getByRole("tab",{name,exact:true});
      await press(tab);
      await page.locator("#"+await tab.getAttribute("aria-controls")).waitFor();
    }
  };
  await (width===390?select:tabs).waitFor({timeout:15000});
  await main.getByRole("table",{name:"Processing times"}).waitFor();
  const height=await main.evaluate(node=>node.scrollHeight);
  log("PROCESSING_HEIGHT "+height);
  assert.ok(width===390 || height<=3000);
  const check=async name=>{
    if(width===1440)assert.ok(await tabs.getByRole("tab").evaluateAll(nodes=>
      nodes.length===5 && nodes.every(node=>document.getElementById(node.getAttribute("aria-controls")))));
    assert.deepEqual(await tabs.getByRole("tab").evaluateAll(nodes => nodes.flatMap(node => {
      const range=document.createRange();
      range.selectNodeContents(node);
      return range.getClientRects().length>1?[node.textContent]:[];
    })),[], "tab labels must fit on one line");
    await team.verify();
    await snap("05-progress-"+name);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1));
    assert.doesNotMatch(await main.innerText(),/canal_app_propia|canal_delivery|\b(?:chunks|embeddings)\b/iu);
  };
  await check("initial");
  for(const name of ["Settings","Questions","Topics","Data","Progress"]){
    if (name === "Data") {
      // Opening this panel mounts the independent reader even when the
      // overview already has a receipt. No action should be needed.
      const [response] = await Promise.all([
        page.waitForResponse(r => new URL(r.url()).pathname.endsWith("/corpus/preparation")
          && r.request().method() === "GET"),
        choose(name),
      ]);
      assert.equal(response.status(), 200);
      const receipt = main.locator("#corpus-readiness");
      assert.equal(await receipt.getByRole("button", {name:"Refresh",exact:true}).count(), 0);
      assert.ok((await receipt.getByRole("button", {name:"Check status",exact:true}).count()) <= 1);
    } else await choose(name);
    await check(name);
  }
  // Keep the real route check above. Rehearse wide counts and a full timeline
  // separately; this is a layout fixture, not a synthetic processing request.
  const timing="**/topics/timings";
  let paused=true,blocked=false;
  const scaled=async route=>{
    if(route.request().method()==="POST"){
      assert.equal(route.request().headers()["x-noisia-action"],"resume");
      paused=false;
      return route.fulfill({json:{resumed:true}});
    }
    return route.fulfill({json:{pause:blocked?{stage:"classification",code:"changed"}:paused?{stage:"preparation",code:"policy"}:null,
    steps:["import","preparation","vectors","map","classification","listening","study"].map((stage,i)=>({
    stage,items:i===0?110696:89081,total:i===0?110696:89081,rate:12500,remaining:null,
    status:i===6?"stopped":"completed",cause:null,
  })).concat(blocked?[{stage:"map_review",status:"stopped",items:0,total:null,provider_stop:"provider_balance"}]:[])}});
  };
  await page.route(timing,scaled);
  try {
    await page.reload({waitUntil:"domcontentloaded"});
    await main.getByText("89,081 / 89,081",{exact:true}).first().waitFor();
    const resume=main.getByRole("button",{name:"Resume processing",exact:true});
    await resume.waitFor();
    await check("paused");
    await press(resume);
    await resume.waitFor({state:"hidden"});
    assert.equal(paused,false);
    const scaledHeight=await main.evaluate(node=>node.scrollHeight);
    log("PROCESSING_SCALED_HEIGHT "+scaledHeight);
    assert.ok(width===390 || scaledHeight<=3000);
    await check("scale");
    const review=main.getByRole("alert").getByRole("button");
    await press(review);
    await page.locator("#processing-configure").waitFor();
    if(width===390)assert.match(await select.innerText(),/Settings/);
    else assert.equal(await tabs.getByRole("tab",{name:"Settings",exact:true}).getAttribute("aria-selected"),"true");
    await check("details");
    await choose("Progress");
    blocked=true;
    await page.reload({waitUntil:"domcontentloaded"});
    await main.getByText(/insufficient funds/).first().waitFor();
    await main.getByText(/inputs for .* changed/).first().waitFor();
    assert.equal(await resume.count(),0);
    await check("map-review");
    await team.verify();
  } finally { await page.unroute(timing,scaled); }
  const running=async route=>route.fulfill({json:{steps:[
    {stage:"map",status:"stopped",items:89081,total:89081,rate:2382,remaining:30},
    {stage:"listening",status:"queued",items:0,total:null},
    {stage:"classification",status:"running",items:1240,total:89081,rate:248,remaining:355,trial:"passed"}
  ]}});
  await page.route(timing,running);
  try{
    await page.reload({waitUntil:"domcontentloaded"});
    await main.getByText("1,240 / 89,081",{exact:true}).waitFor();
    assert.doesNotMatch(await main.innerText(),/89,081 \/ 89,081|2,382/);
    await main.getByRole("button",{name:"Review Topic map",exact:true}).waitFor();
    await check("stopped");
    await main.getByText(/Initial test of up to 1,000 mentions passed/).waitFor();
    await choose("Topics");
    await main.getByRole("button",{name:"Refresh classification"}).waitFor();
    await team.verify();
    assert.doesNotMatch(await main.innerText(),/Classification completed|Classification is not available/);
    await check("rate");
  } finally { await page.unroute(timing,running); }
}
