import {createRequire} from "node:module";
import {resolve} from "node:path";
import {readFile,writeFile} from "node:fs/promises";
import {createHash} from "node:crypto";
import assert from "node:assert/strict";
import {reconcileStudyDispatch} from "../../infrastructure/db/signal-study.ts";
import {availableStudies,readStudyDraft,reserveWriting,editStudyDraft,settleWriting,correctWriting} from "../../infrastructure/db/study-revisions.ts";
import {clipStep,studyPublication} from "../../infrastructure/db/study-publication.ts";
import {checkStudyReviewLink} from "./review-link.mjs";
import {comparePresentation} from "./presentation.mjs";
import {inspectStudy,inspectPayload} from "./privacy.mjs";

const studio=resolve("apps/studio");
const require=createRequire(resolve(studio,"package.json"));
const {measure}=require("./src/lib/study-preview/evidence.ts");
const {compileStudy}=require("./src/lib/study-preview/document.ts");
const {renderStudy}=require("./src/lib/study-preview/render.ts");
const {extractText}=require("unpdf");

let firstPublication=true;
const cover="What makes a buyer order again?";
// A finished analysis is insufficient while its evidence cannot be authorized.
// Check the real screen before the isolated worker consumes the invalidation.
export async function blockedEdition(team,db,base,scope,study){
  const {main,button,press,visit,snap}=team;
  const s={...scope,team:true};
  const pending=await db.query("SELECT FROM signal_studio_pending WHERE workspace_id=$1 AND NOT coverage",[s.workspace]);
  assert.ok(pending.rowCount,"the worker has not refreshed the projection yet");
  const draft=await readStudyDraft(db,s,study.id);
  assert.equal(draft?.source.collected,40);
  assert.equal(draft.job,undefined);
  // Explicitly withdraw the evidence grant in the isolated fixture. Keep
  // the original negative UI assertion, then restore only those grants.
  const withheld=await db.query(`UPDATE signal_studio_roots r SET evidence=false
    FROM signal_mass_labeling_items i WHERE r.workspace_id=$1 AND r.evidence
    AND i.workspace_id=r.workspace_id AND i.map_id=$2 AND i.root_id=r.root_id RETURNING r.root_id`,
    [s.workspace,study.base_map_id]);
  assert.equal(withheld.rowCount,40);
  try{
    assert.equal(await readStudyDraft(db,s,study.id),null);
    await visit(base+"/studies/online","Online study","07-before-refresh");
    await press(button("Journey"));
    await main.getByText(/There is not enough verified evidence for two chapters/).waitFor();
    await snap("07-insufficient");
    assert.equal(await button("Write draft").count(),0);
    assert.equal(await button("Publish revision").count(),0);
    assert.equal((await db.query("SELECT FROM study_writing_jobs WHERE study_id=$1",[study.id])).rowCount,0);
  }finally{
    await db.query("UPDATE signal_studio_roots SET evidence=true WHERE workspace_id=$1 AND root_id=ANY($2::uuid[])",
      [s.workspace,withheld.rows.map(row=>row.root_id)]);
  }
  assert.deepEqual((await readStudyDraft(db,s,study.id))?.source.cut,draft.source.cut);
  await checkStudyReviewLink(team, db, scope, base, study.id);
}

export async function publish(team,db,scope,study){
  const {press,button,page,main,snap}=team;
  const s={...scope,team:true};
  assert.ok((await availableStudies(db,s)).some(item=>item.id===study.id));
  const {rows:[rights]}=await db.query(`SELECT count(*)::int total,
    count(*) FILTER(WHERE r.metrics AND r.llm)::int allowed,
    count(*) FILTER(WHERE r.evidence AND r.text_valid AND i.text=m.text_clean)::int originals
    FROM signal_studio_roots r JOIN signal_mass_labeling_items i USING(workspace_id,root_id)
    JOIN mentions m ON m.id=r.root_id AND m.workspace_id=r.workspace_id
    WHERE r.workspace_id=$1 AND i.map_id=$2`,[s.workspace,study.base_map_id]);
  assert.deepEqual(rights,{total:40,allowed:40,originals:40});
  const draft=await readStudyDraft(db,s,study.id);
  assert.ok(draft,"no eligible source for the finished study");
  assert.equal(draft.version,undefined);
  const facts=measure(draft.source,"en-US");
  assert.throws(()=>measure({...draft.source,originals:[]},"en-US"));
  assert.ok(draft.source.layerPosts.length>0);
  assert.ok(facts.chapters.every(ch=>ch.layer!=="unclear"));
  assert.ok(measure({...draft.source,layerPosts:[]},"en-US").chapters.every(ch=>ch.layer==="unclear"));
  const before=study.spent_micro_usd;
  // The study link lands directly on this offer, even with other finished studies.
  await button("Continue").waitFor();
  assert.equal((await readStudyDraft(db,s,study.id)).job,undefined);
  const language=main.getByRole("radiogroup",{name:"Edition language"});
  assert.equal(draft.defaultLanguage,"es-MX");
  await language.getByRole("radio",{name:"Español (México)",checked:true}).waitFor();
  await snap("07-author-estimate");
  const jobs=async()=> (await db.query(`SELECT status,spent_micro_usd::int spent FROM study_writing_jobs
    WHERE workspace_id=$1 AND study_id=$2 ORDER BY attempt`,[s.workspace,study.id])).rows;
  for(const [i,message] of [/Writing could not start\. Reopen the study to try again\./,/draft used figures that are not in the evidence/,/reconcile the receipt/].entries()){
    if(i===1){
      assert.equal((await readStudyDraft(db,s,study.id)).job.language,"es-MX");
      await press(language.getByRole("radio",{name:"English (US)"}));
      await language.getByRole("radio",{name:"English (US)",checked:true}).waitFor();
      assert.equal((await jobs()).length,1);
      await snap("07-author-language");
    }
    if(i===2)await language.getByRole("radio",{name:"English (US)",checked:true}).waitFor();
    await press(button("Continue"));
    await main.getByText(message).waitFor();
    assert.doesNotMatch(await main.innerText(),/before billing|USD\s*\d|\$\d/u);
    if(i===0)assert.deepEqual(await jobs(),[{status:"rejected",spent:0}]);
    await snap("07-attempt-"+(i+1));
    assert.equal((await jobs()).length,[1,3,4][i]);
    if(i===1){
      await press(button("Retry"));
      await button("Continue").waitFor();
      assert.equal((await jobs()).length,3,"Retry opens the offer without spending");
    }else{
      if(i===2)assert.equal(await button("Retry").count(),0);
      await press(button("Back to study list"));
      await press(button("Journey"));
    }
  }
  await main.getByText(/reconcile the receipt/).waitFor();
  assert.equal(await button("Continue").count(),0);
  assert.deepEqual(await jobs(),[{status:"rejected",spent:0},{status:"rejected",spent:125},{status:"rejected",spent:125},{status:"unknown",spent:null}]);
  const receipt={database:db,workspace_id:s.workspace,actor_user_id:s.actor,study_id:study.id,
    dispatch:"edition_xl:sent:4",receipt:"demo_reconciled",cost_micro_usd:140};
  await assert.rejects(reconcileStudyDispatch({...receipt,dispatch:"edition_xl:sent:2"}));
  const charges=async()=>Number((await db.query(`SELECT coalesce(sum(actual_cents),0)*10000 total
    FROM noisia_usage_events WHERE workspace_id=$1 AND feature IN ('redaccion','estudios')`,[s.workspace])).rows[0].total);
  const chargedBefore=await charges();
  await reconcileStudyDispatch(receipt);
  assert.equal((await charges())-chargedBefore,140,"one charge for the reconciled unknown delivery");
  await assert.rejects(reconcileStudyDispatch(receipt));
  const fifth=await reserveWriting(db,s,{study:study.id,language:"en-US",cut:draft.source.cut,estimate:200,
    previous:(await readStudyDraft(db,s,study.id)).job.job,pricing:{model:"claude-opus-5-5",cap:1},resume:true});
  assert.ok(fifth);
  const stale={...receipt,dispatch:"edition_xl:sent:5",receipt:"recovered",cost_micro_usd:0};
  await assert.rejects(reconcileStudyDispatch(stale));
  await db.query("UPDATE study_writing_jobs SET dispatched_at=now()-interval '4 minutes' WHERE id=$1",[fifth]);
  await reconcileStudyDispatch(stale);
  await press(button("Back to study list"));
  await press(button("Journey"));
  await press(button("Continue"));
  await button("Edit text and color").waitFor({timeout:30000});
  await main.getByText("Preview · Revision 1",{exact:true}).waitFor();
  const first=await readStudyDraft(db,s,study.id);
  assert.equal(first.version.revision,1);
  assert.equal(first.job.language,"en-US");
  assert.equal(await reserveWriting(db,s,{study:study.id,language:"en-US",cut:draft.source.cut,
    estimate:1,pricing:{model:"claude-opus-5-5",cap:10}}),null);
  await main.getByText(/PDF and editable PPTX files become available/).waitFor();
  await snap("07-preview");
  await press(button("Edit text and color"));
  await main.getByLabel("Cover question").fill(cover);
  const finding="Customers notice when parcels arrive within 24 hours";
  await main.getByLabel("Chapter 1 finding").fill(finding);
  await press(main.getByLabel("Brief question for chapter 1"));
  await press(page.getByRole("option",{name:"How do delivery times affect repeat orders?"}));
  await press(page.getByText("Use dark accents",{exact:true}));
  await snap("07-edit");
  await press(button("Save revision"));
  await main.getByText("Preview · Revision 2",{exact:true}).waitFor();
  await main.getByText(cover,{exact:true}).waitFor();
  const record=await readStudyDraft(db,s,study.id);
  const revision=record.version;
  // A late save from the first tab may not overwrite the human edit.
  assert.equal(await editStudyDraft(db,s,study.id,first.version.id,revision),false);
  const built=renderStudy(facts,revision.document,studio);
  assert.deepEqual(revision.manifest,built.manifest);
  assert.equal(built.manifest.theme.accent,"ink");
  const doc=compileStudy(facts,revision.document);
  assert.equal(doc.pages.length,21);
  assert.equal(doc.pages[0].title,cover);
  assert.equal(doc.pages[6].title,finding);
  assert.equal(doc.provenance.volume.value,40);
  const evidence=doc.pages.flatMap(p=>p.tiles.flatMap(t=>t.quote?[t.quote]:[]));
  assert.equal(evidence.length,4);
  const originals=(await db.query(`SELECT text_clean,platform,url,published_at FROM mentions WHERE workspace_id=$1`,[s.workspace])).rows;
  for(const q of evidence){
    assert.ok(originals.some(o=>o.text_clean.includes(q.text) && o.platform===q.network &&
      o.url===q.url && o.published_at.toISOString().slice(0,10)===q.date));
  }
  for(const [i,chapter] of facts.chapters.entries()){
    const pages=doc.pages.slice(2+6*i,8+6*i);
    assert.equal(pages.length,6);
    assert.ok(pages.every(p=>p.question===(i===0?1:0) && p.finding===chapter.key));
    assert.ok(pages[0].text.includes(facts.questions[i===0?1:0]));
    assert.match(pages[1].title,/Share and direction/);
    assert.match(pages[2].title,/Monthly distribution/);
    assert.ok(pages.slice(1,3).every(p=>p.title.includes(facts.subject)&&p.title.includes(chapter.name)));
    assert.ok(pages[3].title.startsWith(chapter.balance==="trigger"?"Triggers outweigh":"Barriers outweigh"));
    assert.ok(pages[5].text.includes(pages[4].title));
    for(const t of pages[5].tiles.slice(1))assert.equal(t.metric,undefined);
  }
  for(const page of doc.pages)for(const tile of page.tiles)if(tile.metric){
    const m=tile.metric;
    assert.equal(m.cut.key,draft.source.cut);
    assert.equal(m.value,Math.round(100*m.numerator/m.base));
    assert.ok(page.text.includes(m.value+"% "+m.baseLabel));
  }
  await main.locator("h1").evaluate(el=>{
    const box=el.getBoundingClientRect();
    if(!el.contains(document.elementFromPoint(box.left+box.width/2,box.top+box.height/2)))
      throw Error("preview heading covered after save");
  });
  await snap("07-child");
  if(firstPublication){
    firstPublication=false;
    await writeFile(resolve(process.argv[2],"simulate-print-failure"),"");
    const paid=await jobs();
    for(const [i,message] of [/Chromium could not start/,/editable presentation is pending/].entries()){
      await press(button("Publish revision"));
      await main.getByText(message).waitFor({timeout:45000});
      await snap("07-print-retry-"+i);
      assert.equal((await readStudyDraft(db,s,study.id)).version.id,revision.id);
      assert.deepEqual(await jobs(),paid);
      const active=await db.query("SELECT pdf IS NOT NULL AS pdf, pptx IS NULL AND pptx_source IS NULL AND pptx_sha256 IS NULL AS pending FROM study_example_publications WHERE workspace_id=$1 AND withdrawn_at IS NULL",[s.workspace]);
      assert.deepEqual(active.rows,i===0?[]:[{pdf:true,pending:true}]);
      if(i===1){
        assert.equal(await button("Download PPTX").count(),0);
        const [file]=await Promise.all([page.waitForEvent("download"),press(button("Download PDF"))]);
        assert.equal((await readFile(await file.path())).subarray(0,5).toString(),"%PDF-");
        await press(button("Withdraw study and links"));
        await main.getByText("Study withdrawn.").waitFor();
        await press(button("Journey"));
        await main.getByText("Preview · Revision 2",{exact:true}).waitFor();
      }
    }
  }
  await press(button("Publish revision"));
  await button("Create link").waitFor({timeout:45000});
  const {rows}=await db.query(`SELECT p.manifest,p.snapshot,p.pdf_sha256,p.pptx_sha256,p.pptx_source,p.fingerprint,v.parent,v.revision,s.spent_micro_usd::int spent,
    j.model,j.spent_micro_usd::int charge,j.reserved_micro_usd::int reserved,j.status
    FROM study_example_publications p JOIN study_revisions v ON p.revision_id=v.id
    JOIN study_writing_jobs j ON j.id=v.job_id JOIN signal_studies s ON s.id=v.study_id
    WHERE p.workspace_id=$1 AND p.withdrawn_at IS NULL AND v.study_id=$2`,[scope.workspace,study.id]);
  assert.equal(rows.length,1);
  const [row]=rows;
  assert.equal(row.parent,1);
  assert.equal(row.revision,2);
  assert.match(row.pptx_sha256,/^[a-f0-9]{64}$/u);
  assert.equal(row.pptx_source,row.fingerprint);
  // Reproduce from the sealed publication in a separate browser process.
  const {present}=require("./src/lib/study-preview/publication.ts");
  const {printStudy}=require("./src/lib/study-preview/pdf.ts");
  const replay=await printStudy(present({kind:"reader",edition:row}));
  assert.equal(createHash("sha256").update(replay.pptx).digest("hex"),row.pptx_sha256);
  assert.equal(row.spent,before+3*125+140+row.charge);
  assert.equal((await jobs()).length,7);
  const attempts=(await db.query(`SELECT id,attempt,status,receipt,pricing,reserved_micro_usd::int reserved,
    spent_micro_usd::int spent FROM study_writing_jobs WHERE workspace_id=$1 AND study_id=$2 ORDER BY attempt`,
    [s.workspace,study.id])).rows;
  for(const [i,status] of [[1,"rejected"],[5,"written"]]){
    const original=attempts[i],repair=attempts[i+1];
    assert.equal(original.status,"rejected");
    assert.equal(repair.status,status);
    assert.equal(repair.pricing.correction_of,original.id);
    assert.ok(original.spent+repair.reserved<=original.reserved);
    assert.notEqual(original.receipt.request,repair.receipt.request);
    assert.deepEqual(original.receipt.violations,[{field:"summary",rule:"unsupported_number"}]);
    if(status==="rejected")assert.deepEqual(repair.receipt.violations,original.receipt.violations);
    else assert.equal(repair.receipt.violations,undefined);
    assert.equal(await correctWriting(db,s,study.id,original.id,original.receipt,1),null);
    assert.equal(await settleWriting(db,s,study.id,repair.id,repair.receipt,null),false);
    assert.doesNotMatch(JSON.stringify([original.receipt,repair.receipt]),/invented reading/);
  }
  assert.equal((await jobs()).length,7);
  const ledger=(await db.query("SELECT state->'answers' AS ledger FROM signal_studies WHERE id=$1",[study.id])).rows[0].ledger;
  for(const marker of ["unused:1","billed:2","billed:3","unknown:4","settled:4","settled:5","billed:6","billed:7"]){
    assert.ok(ledger["edition_xl:"+marker]);
    assert.ok(ledger["edition_xl:sent:"+marker.split(":")[1]]);
  }
  assert.equal(row.status,"written");
  assert.equal(row.model,"claude-opus-5-5");
  assert.ok(row.charge>0 && row.charge<=row.reserved);
  assert.deepEqual(row.manifest,built.manifest);
  // Exercise the same version, lease, recipient and original access checks as the player.
  const current=await studyPublication(db,s,{op:"read"});
  const source=current.clip.source;
  const claim={op:"claim",voice:false};
  const lease=await clipStep(db,s,source,claim);
  assert.ok(lease);
  assert.equal(await clipStep(db,s,source,claim),null);
  const {compileClip}=require("./src/lib/study-preview/clip.ts");
  const {renderClip}=require("./src/lib/study-preview/clip-render.ts");
  const rendered=await renderClip(compileClip(present(current),row.manifest),undefined,studio);
  assert.equal(await clipStep(db,s,source,{op:"save",lease,file:rendered}),lease);
  assert.equal(await clipStep(db,s,source,claim),null);
  for(const role of ["reader","admin"]){
    const actor=(await db.query(`SELECT u.id,u.email FROM users u JOIN user_brand_access a ON a.user_id=u.id
      WHERE a.brand_id=$1 AND u.organization_id=$2 AND a.revoked_at IS NULL AND u.email LIKE $3`,
      [s.brand,s.organization,role+"-%@example.invalid"])).rows[0];
    assert.ok(actor);
    const visitor={...s,team:false,actor:actor.id};
    const read=token=>studyPublication(db,visitor,{op:"read",download:"clip",token});
    const share=clip=>studyPublication(db,s,{op:"share",email:actor.email,clip});
    assert.equal(await clipStep(db,{...visitor,team:true},source,claim),null);
    assert.equal(await read((await share()).token),null);
    const {token}=await share(source);
    assert.ok((await read(token)).file.equals(rendered));
    assert.equal(await studyPublication(db,visitor,{op:"share",email:actor.email,clip:source}),null);
    await studyPublication(db,s,{op:"revoke",email:actor.email});
    assert.equal(await read(token),null);
  }
  return {cover,pages:built.pages,digest:row.pdf_sha256,pptx:row.pptx_sha256,denied:[row.fingerprint,row.pdf_sha256,row.pptx_sha256,revision.id,record.job.job,draft.source.cut]};
}

const compact=text=>text.normalize("NFKC").toLowerCase().replace(/\s+/gu,"");
export async function readEdition(client,edition){
  const {main,page,press,button,snap,denied}=client;
  let opened = false;
  assert.equal(await page.locator("iframe").getAttribute("sandbox"),"allow-scripts allow-popups allow-popups-to-escape-sandbox");
  const deck=page.frameLocator("iframe");
  const slides=deck.locator("section.slide");
  const at=i=>main.getByText(i+" of "+edition.pages.length,{exact:true}).waitFor();
  const phone=page.viewportSize().width===390;
  await at(1);
  // The parent renders its page counter before the sandbox has laid out
  // its slides. Wait for the first painted cover, including the fonts and
  // the reader adapter, before switching an entire deck to grid layout.
  await page.locator(".ui-presentation").evaluate(el=>el.scrollIntoView({block:"center",behavior:"instant"}));
  const stage = deck.locator(".stage");
  await stage.evaluate(async el => {
    await document.fonts.ready;
    await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
    if (!el.clientHeight || !el.clientWidth || !el.querySelector(".canvas")?.style.getPropertyValue("--reader-scale"))
      throw Error("reader_layout_missing");
  });
  assert.equal(await slides.count(),edition.pages.length);
  const normal = await stage.evaluate(el => [el.clientWidth, el.clientHeight]);
  const start = Date.now();
  await press(button("Thumbnails"));
  await button("Read slides").waitFor();
  await deck.locator("deck-stage[data-grid]").waitFor();
  console.log("Thumbnail grid visible",client.role,Date.now()-start,"ms");
  // WebKit may spend more than 10 s rasterizing all slides together on CI.
  // Keep navigation deadlines separate from encoding the evidence.
  await snap("07-thumbnails", { timeout: 25000 });
  if(phone)await slides.nth(3).tap();else await slides.nth(3).click();
  await at(4);
  await press(button("Full screen"));
  await page.locator('.ui-presentation[data-full="true"]').waitFor();
  await snap("07-full");
  await deck.locator(".stage").focus();
  await page.keyboard.press("End");
  await at(edition.pages.length);
  await page.keyboard.press("Home");
  await at(1);
  await press(button("Exit full screen"));
  await page.locator('.ui-presentation[data-full="false"]').waitFor();
  // The shell leaves fullscreen before the sandbox's ResizeObserver has
  // restored its single-column geometry. Its layout() jumps to the current
  // slide, so an earlier scroll would be reset to the cover on WebKit.
  await page.waitForFunction(() => !document.fullscreenElement);
  await stage.evaluate(async (el, [width, height]) => {
    const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
    const deadline = performance.now() + 10000;
    let stable = 0;
    while (stable < 2) {
      await frame();
      if (performance.now() > deadline) throw Error("reader_resize_timeout");
      stable = el.clientWidth === width && el.clientHeight === height && el.scrollTop === 0 ? stable + 1 : 0;
    }
    const slides = document.querySelectorAll("section.slide");
    const distance = slides[2].getBoundingClientRect().top - slides[0].getBoundingClientRect().top;
    if (distance <= 0) throw Error("reader_scroll_geometry");
    el.scrollTop = distance;
  }, normal);
  await at(3);
  await snap("07-continuous");
  if(phone){
    // WebKit's Playwright driver offers taps only. Exercise the swipe handler
    // with a pair of synthetic touch events in addition to the real grid tap.
    await deck.locator(".stage").evaluate(el=>{
      for(const [type,x] of [["touchstart",220],["touchend",30]]){
        const event=new Event(type,{bubbles:true});
        const points=[{clientX:x,clientY:100}];
        Object.assign(event,{touches:points,changedTouches:points});
        el.dispatchEvent(event);
      }
    });
    await at(4);
    await snap("07-swipe");
  }
  await deck.locator(".stage").focus();
  await page.keyboard.press("Home");
  await at(1);
  await press(button("Share"));
  await main.getByText(/This link only works for its recipient/).waitFor();
  assert.equal(await page.evaluate(()=>window.copied===location.href),true);
  await snap("07-private-share");
  for(const [i,p] of edition.pages.entries()){
    if(i)await press(button("Next"));
    await main.getByText((i+1)+" of "+edition.pages.length,{exact:true}).waitFor();
    await main.getByText(p.title,{exact:true}).first().waitFor();
    const text=await main.innerText();
    inspectStudy(text,denied);
    for(const link of p.links)assert.ok(text.includes(link.text));
    if(!opened && p.links.length){
      const link = page.frameLocator("iframe").locator("section.slide").nth(i).locator("a").first();
      await client.openSource(link,p.links[0].url);
      const credit=main.getByRole("link",{name:p.links[0].network+" · "+p.links[0].date+" ↗",exact:true}).first();
      assert.equal(await credit.getAttribute("target"),"_blank");
      assert.equal(await credit.getAttribute("rel"),"noopener noreferrer");
      await client.openSource(credit,p.links[0].url);
      opened = true;
    }
    await snap("07-slide-"+String(i+1).padStart(2,"0"));
  }
  assert.ok(opened, "missing clickable source");
  const requests=[];
  async function downloadFile(format,digest){
    const [download,request]=await Promise.all([
      page.waitForEvent("download",{timeout:30000}),
      page.waitForRequest(r=>r.method()==="POST" && r.postData()?.includes("download")),
      press(button("Download "+format.toUpperCase()))
    ]);
    assert.equal(download.suggestedFilename(),"study."+format);
    const file=await readFile(await download.path());
    assert.equal(createHash("sha256").update(file).digest("hex"),digest);
    requests.push(request);
    return file;
  }
  const bytes=await downloadFile("pdf",edition.digest);
  const pptx=await downloadFile("pptx",edition.pptx);
  await comparePresentation(pptx,bytes,edition.pages,denied);
  const pdf=await extractText(new Uint8Array(bytes));
  assert.equal(pdf.totalPages,edition.pages.length);
  for(const [i,text] of pdf.text.entries()){
    inspectStudy(text,denied);
    assert.ok(compact(text).includes(compact(edition.pages[i].title)));
    for(const q of edition.pages[i].links)assert.ok(compact(text).includes(compact(q.text)));
  }
  return async()=>{
    // Replay exactly what downloaded successfully, after withdrawal. No
    // re-navigation, hidden button or expired browser state can fake a denial.
    for(const request of requests){
      const response=await page.request.fetch(request);
      assert.equal(response.status(),200);
      const body=await response.text();
      inspectPayload(body,denied);
      assert.ok(body.length<16384 && !body.includes(edition.cover) && !/JVBER|UEsDB/.test(body));
      assert.match(body,/\d+:null/);
    }
  };
}
