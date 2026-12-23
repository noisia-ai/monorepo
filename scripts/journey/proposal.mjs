import assert from "node:assert/strict";

export async function proposalJourney(db,team,admin,reader,base,engagement,links){
  const latest=async()=> (await db.query(`SELECT revision,answers->>'business_question' question
    FROM brand_engagement_brief_revisions WHERE engagement_id=$1 ORDER BY revision DESC LIMIT 1`,[engagement])).rows[0];
  const before={revision:7,question:"What brings people back and what makes them leave?"};
  const next="What drives repeat orders?";
  const reason="we need a retention plan";
  await admin.visit(links.admin,"Review brief","07-suggestion-open");
  const chat=admin.main.getByRole("region",{name:"Ask about this brief"});
  await chat.locator("#study-message").fill("Ask what drives repeat orders because "+reason);
  await admin.press(chat.getByRole("button",{name:"Send message"}));
  const confirm=chat.getByRole("button",{name:"Confirm suggestion",exact:true});
  await confirm.waitFor();
  for(const value of [before.question,next,reason])assert.ok((await chat.innerText()).includes(value));
  assert.deepEqual(await latest(),before);
  await confirm.evaluate(el=>el.scrollIntoView({block:"center"}));
  await admin.snap("07-suggestion-before");
  await admin.press(confirm);
  await confirm.waitFor({state:"detached"});
  const check=async label=>{
    await chat.getByText(label,{exact:false}).waitFor();
    assert.equal(await admin.main.getByText(label,{exact:false}).count(),2);
    await admin.verify();
  };
  await check("Awaiting review");
  assert.deepEqual(await latest(),before);
  await reader.visit(links.reader,"Review brief","07-other-link");
  await reader.main.getByText("Revision 7",{exact:true}).waitFor();
  assert.doesNotMatch(await reader.main.innerText(),/repeat orders|retention plan/);
  await team.visit(base+"/briefs/"+engagement,"Journey","07-suggestion-notice");
  await team.press(team.main.getByRole("link",{name:"Review suggestions"}));
  await team.ready("/brief-review/"+engagement,"Review brief","07-suggestion-review");
  await team.main.getByText("Reason · "+reason,{exact:true}).waitFor();
  const suggestion=team.main.getByText("Suggested text · "+next,{exact:true}).locator("../..");
  await team.press(suggestion.getByRole("button",{name:"Accept",exact:true}));
  await team.main.getByText("Revision 8",{exact:true}).waitFor();
  await team.main.getByText(next,{exact:true}).waitFor();
  assert.deepEqual(await latest(),{revision:8,question:next});
  await team.snap("07-suggestion-approved");
  await admin.page.bringToFront();
  await check("Accepted by the team");
  await chat.scrollIntoViewIfNeeded();
  await admin.snap("07-suggestion-after");
  await admin.page.reload({waitUntil:"domcontentloaded"});
  await check("Accepted by the team");
  assert.equal(await confirm.count(),0);
  await team.verify();
}
