import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {supplementStudyBook} from "../../packages/query-engine/src/signal-study-book.ts";
import {advanceSignalStudyV1,claimSignalStudyV1, getSignalStudyV1, releaseSignalStudyV1, finishSignalStudyV1} from "../../infrastructure/db/signal-study.ts";
import {claimSignalListeningRunV1} from "../../infrastructure/db/signal-listening.ts";
import {stepSignalStudyV1} from "../../services/workers/src/workers/signal-study-job.ts";
import {processSignalListeningRunV1} from "../../services/workers/src/workers/signal-listening-job.ts";
import {validateJevResponseV1} from "../../services/workers/src/providers/typesafe-jev.ts";

const motives=[
  {key:"delivery", name:"Arrival time", definition:"A parcel arrives early or late.",direction:"trigger",layer:"personal",rationale:"It changes the time available to the buyer."},
  {key:"service", name:"Waiting for help", definition:"The service team answers quickly or leaves someone waiting.",direction:"barrier",layer:"psychological",rationale:"Waiting makes the next purchase feel uncertain."}
];

// Match real wire questions. The model never receives a ready-made study result.
const classifier={
  async evaluate(request, {beforeSend}) {
    // Simulate taking a rate-limit slot before the durable dispatch marker.
    await beforeSend();
    const {model,state,questions}=request;
    const answers={};
    for(const [key,q] of Object.entries(questions)){
      if(q.type==="noul"){
        const motive=motives.find(m=>m.name===q.criteria.true.name);
        assert.ok(motive);
        answers[key]={type:q.type,noul:state.includes(motive.key)?0.97:0.01};
        continue;
      }
      const options=Object.keys(q.criteria);
      const choice=options.includes("trigger") ? (state.includes("order again")?"trigger":"barrier")
        : options.includes("category")?"category":options.includes("literal")?"literal":
        options.includes("no_signal")?"no_signal":assert.fail("unexpected classifier question");
      answers[key]={type:q.type,choice,confidence:0.97,
        probabilities:Object.fromEntries(options.map(o=>[o,o===choice?0.97:0.03/(options.length-1)]))};
    }
    const raw_body=JSON.stringify({model,usage:{input_tokens:110,output_tokens:30},answers});
    return {ok:true,response:validateJevResponseV1(request,{body:raw_body,http_status:200,latency_ms:1}),raw_body,latency_ms:1,attempts:1,throttled:0};
  }
};

async function agent({schema,payload,author}){
  const input=JSON.parse(payload);
  const model=author?.model??"claude-sonnet-4-6";
  let output;
  if(schema.properties.motives && model==="claude-sonnet-5-5"){
    assert.match(input.task,/^(read_(topics|direction|target|network)|consolidate)$/);
    assert.equal(input.brief.questions[0],"What brings people back and what makes them leave?");
    output={motives:input.task==="consolidate"?input.data.readings[0]:motives.map(m=>({...m,target:"category",
      evidence:input.data.extracts.filter(e=>e.text.includes(m.key)).slice(0,3).map(e=>e.id)}))};
  }else if(schema.properties.posts && model==="claude-sonnet-4-6" && input.posts.length>1){
    output={posts:input.posts.map(p=>({id:p.id,proof:p.text,use:"literal",normative_proof:"",
      layer:motives.find(m=>m.key===p.motive).layer}))};
  }else assert.fail("unexpected study request");
  return {output,model,usage:{input_tokens:1000,output_tokens:400}};
}

export async function drain(database,id,until){
  for(let turn=0;turn<32;turn++){
    const study=await claimSignalStudyV1(database,id);
    assert.ok(study);
    let outcome;
    try{
      outcome=await stepSignalStudyV1({database,study,agent});
    }catch(error){
      if(error.message!=="study_cap_reached" || until!=="paused")throw error;
      await finishSignalStudyV1(database,study,{status:"failed",error_code:error.message});
      return getSignalStudyV1(database,id);
    }finally{await releaseSignalStudyV1(database,study);}
    if(outcome==="continue")continue;
    const current=await getSignalStudyV1(database,id);
    if(current.step===until)return current;
    assert.equal(outcome,"waiting");
    const pending=Object.values(current.state.runs??{});
    for(const key of pending){
      const run=await claimSignalListeningRunV1(database,key);
      if(!run)continue;
      assert.ok(["study_axes_v1","study_motives_v1"].includes(run.plan.planner));
      const report=await processSignalListeningRunV1({database,run,client:classifier,
        store_raw:async ({sha256})=>"synthetic/"+sha256, max_in_flight:4,page_size:20});
      assert.equal(report.status,"completed");
    }
  }
  assert.fail("study did not reach "+until);
}

export async function guided(db,team,base,engagement,run){
  const {page,button,press,snap,visit}=team;
  const path=base+"/studies";
  await page.bringToFront();
  await page.goto(path+"?brief="+engagement,{waitUntil:"domcontentloaded"});
  const dialog=page.getByRole("dialog").last();
  assert.doesNotMatch(await dialog.innerText(),/USD/);
  await dialog.getByText(/The empty fields were filled/).waitFor();
  for(const [label,value] of [["Exact subject of the study","Delivery services"],["Category","Delivery services"],["Own brand","Demo "+run]]){
    await dialog.getByLabel(label,{exact:true}).fill(value);
  }
  const language=dialog.getByRole("radiogroup",{name:"Edition language"});
  await language.getByRole("radio",{name:"Español (México)",checked:true}).waitFor();
  await press(language.getByRole("radio",{name:"English (US)",exact:true}));
  await language.getByRole("radio",{name:"English (US)",checked:true}).waitFor();
  await press(language.getByRole("radio",{name:"Español (México)",exact:true}));
  await language.getByRole("radio",{name:"Español (México)",checked:true}).waitFor();
  await dialog.getByRole("radio",{name:"Automatic",checked:true}).waitFor();
  await press(dialog.getByRole("radio",{name:"Review a proposed plan",exact:true}));
  await dialog.getByText(/The study will pause/).waitFor();
  await snap("07-book-estimate");
  const [response]=await Promise.all([page.waitForResponse(r=>r.request().method()==="POST" && r.url().endsWith("/studies")),press(button("Create study"))]);
  assert.equal(response.status(),202);
  const {study_id:id,engagement_linked}=await response.json();
  assert.equal(engagement_linked,true);
  const body=response.request().postDataJSON();
  assert.equal(body.language,"es-MX");
  assert.ok(body.guided && !Object.hasOwn(body,"book_estimate"));
  await page.waitForURL("**/studies/runs");
  assert.ok(!Object.hasOwn(body,"cap_micro_usd"));
  const forged=await page.request.post(response.url(),{data:{...body,cap_micro_usd:200000000,idempotency_key:randomUUID()}});
  assert.equal(forged.status(),422);
  const paused=await drain(db,id,"paused");
  assert.equal(paused.cut.language,body.language);
  assert.equal(paused.error_code,"study_cap_reached");
  assert.equal(paused.cap_micro_usd,1);
  assert.equal(paused.spent_micro_usd,0);
  await visit(path+"/runs","Runs","07-paused");
  await page.getByText(/Paused. You can continue/).first().waitFor();
  await snap("07-paused");
  const resume=await page.request.post(response.url()+"/"+id,{data:{action:"continue",idempotency_key:randomUUID()}});
  assert.equal(resume.status(),202);
  assert.equal((await resume.json()).continued,true);
  const plan=await drain(db,id,"plan_ready");
  assert.equal(plan.state.agent_plan.motives.length,2);
  for(const url of [response.url(),response.url()+"/"+id]){
    const payload=await (await page.request.get(url)).json();
    assert.equal(payload.studies.find(s=>s.id===id).book.motives.length,2);
    assert.doesNotMatch(JSON.stringify(payload),/"(?:residual|estimate_basis|(?:cap|spent|estimated)_micro_usd)":/u);
  }
  await visit(path,"Studies","07-review-notice");
  const notice=team.main.getByRole("status").filter({hasText:"Study paused. Review the plan to continue."});
  await notice.waitFor();
  await snap("07-plan-alert");
  await press(notice.getByRole("link",{name:"Review plan"}));
  await team.ready(path+"/runs","Runs","07-review-link");
  await visit(path+"/runs","Runs","07-plan");
  await team.main.getByRole("status").filter({hasText:"Study paused. Review the plan to continue."}).waitFor();
  assert.doesNotMatch(await team.main.innerText(),/Working · plan ready/i);
  await team.main.getByText(/Saving a version keeps the study paused/).waitFor();
  await button("Measure plan").waitFor();
  await snap("07-measure-estimate");
  const [accepted]=await Promise.all([page.waitForResponse(r=>r.request().method()==="POST" && r.url().endsWith("/"+id)),press(button("Measure plan"))]);
  assert.equal(accepted.status(),200);
  // A tiny corpus cannot form another residual cluster. Simulate only the
  // suggestion, using the worker's real lease, comparison and handoff.
  const lease=await claimSignalStudyV1(db,id);
  assert.equal(lease.step,"plan_approved");
  try{
    const current=lease.state.agent_plan;
    const suggestion={...current.motives[0],key:"window",name:"Delivery window",definition:"A parcel arrives during the selected window."};
    const next=supplementStudyBook(current,lease.state.book_history,[suggestion]);
    assert.deepEqual(next.proposed,["window"]);
    await advanceSignalStudyV1(db,lease,"plan_ready",{agent_plan:next});
  }finally{await releaseSignalStudyV1(db,lease);}
  const secondPage=await visit(path+"/runs","Runs","07-second-review");
  assert.match(await secondPage.text(),/New suggestions · Delivery window/);
  await team.main.getByText("New suggestions · Delivery window",{exact:true}).waitFor();
  const table=team.main.getByRole("table",{name:"Similarity"});
  await table.waitFor();
  assert.equal(await table.locator("tbody tr").count(),3);
  assert.match(await table.innerText(),/Suggested · Delivery window/);
  await snap("07-similarity");
  await press(team.main.getByLabel("Motive",{exact:true}));
  await press(page.getByRole("option",{name:"Suggested · Delivery window"}));
  await press(button("Remove motive"));
  assert.equal(await table.locator("tbody tr").count(),1);
  const [second]=await Promise.all([page.waitForResponse(r=>r.request().method()==="POST" && r.url().endsWith("/"+id)),press(button("Measure plan"))]);
  assert.equal(second.status(),200);
  const result=await drain(db,id,"published");
  assert.equal(result.status,"completed");
  assert.equal(result.output.cut.corpus_mentions,40);
  assert.deepEqual(result.output.motives.map(m=>m.mentions),[20,20]);
  assert.ok(result.output.motives.every(m=>m.verbatims.length && m.verbatims.every(v=>v.url && v.platform && v.published_at)));
  assert.equal(result.state.answers.book_consolidate.model,"claude-sonnet-5-5");
  assert.equal(result.state.answers.post_layers_a.model,"claude-sonnet-4-6");
  assert.ok(result.spent_micro_usd>0 && result.spent_micro_usd<=result.cap_micro_usd);

  await visit(path+"/runs","Runs","07-finished");
  const manage=await visit(path+"/manage","Prepare & publish","07-prepare-direct");
  assert.ok((await manage.text()).includes("/online?study="+id));
  const link=page.locator('a[href$="/online?study='+id+'"]');
  const status=team.main.getByRole("row").filter({has:link}).getByRole("cell");
  assert.equal((await status.innerText()).trim(),"Ready to write");
  await visit(path,"Studies","07-unpublished");
  const row=team.main.locator('a[href$="/studies/'+id+'"]');
  await row.waitFor();
  assert.match(await row.innerText(),/Ready to write/);
  assert.doesNotMatch(await row.innerText(),/Published/);
  await press(row);
  await page.waitForURL(u=>u.pathname===path+"/"+id);
  // The server renders the link before the study detail replaces its skeleton.
  // Wait for the reader to finish laying out the page before the mobile tap.
  const prepare=team.main.getByRole("link",{name:"Prepare & publish",exact:true});
  await prepare.waitFor();
  assert.equal(await prepare.getAttribute("href"),path+"/online?study="+id);
  await team.main.getByRole("heading",{level:1}).waitFor();
  await prepare.evaluate(el=>el.scrollIntoView({block:"center",behavior:"instant"}));
  await snap("07-study-detail");
  // A pending study read can supersede a client-side transition in WebKit.
  // The editor must get its own document, with the selected study intact.
  const [navigation]=await Promise.all([
    page.waitForRequest(r=>r.isNavigationRequest() && new URL(r.url()).pathname===path+"/online"),
    press(prepare)
  ]);
  assert.equal(navigation.resourceType(),"document");
  await page.waitForURL(u=>u.pathname===path+"/online" && u.searchParams.get("study")===id);
  await team.main.getByText(/There is not enough verified evidence for two chapters/).waitFor();
  await snap("07-open-finished");
  return result;
}
