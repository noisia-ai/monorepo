import assert from "node:assert/strict";
import { until } from "./browser.mjs";
import { size } from "./sources.mjs";

export async function boardsJourney(team,admin,base){
  const path=base+"/boards";
  const {visit,main,press,button,page}=team;
  await admin.visit(path,"Boards","06-boards-before");
  assert.doesNotMatch(await admin.main.innerText(),/Customer voice/);
  await visit(path,"Boards","06-boards-list");
  const href=await main.getByRole("link",{name:/Customer voice/}).getAttribute("href");
  assert.ok(href.startsWith(path+"?board="));
  await admin.visit(href,"404","06-boards-denied");
  await visit(href,"Boards","06-boards-private");
  const cards=main.getByRole("region",{name:"Customer voice",exact:true}).locator(":scope > div");
  await cards.nth(2).waitFor();
  assert.equal(await cards.count(),3);
  assert.match(await cards.first().innerText(),/Service/);
  await press(cards.nth(1).getByText("Edit exploration",{exact:true}));
  await press(button("Move up"));
  await until(async()=>/Delivery/.test(await cards.first().innerText()),"ordered cards");
  await press(cards.first().getByText("Edit exploration",{exact:true}));
  await press(button("Full width"));
  await until(async()=>await cards.first().getAttribute("data-span")==="full","resize");
  await press(main.getByText("Edit board",{exact:true}));
  for(const [field,value] of [["Board period","Use each exploration’s period"],["Visibility","Brand"]]){
    await press(main.getByLabel(field,{exact:true}).first());
    await press(page.getByRole("option",{name:value,exact:true}));
  }
  await press(button("Save changes"));
  await main.getByText("Brand · Use each exploration’s period",{exact:true}).waitFor();
  await team.snap("06-boards-shared");
  await press(button("Request report"));
  await main.getByText("Delivery is part of the overall conversation.",{exact:true}).waitFor();
  await team.snap("06-boards-report");
  await team.verify();
  await admin.visit(path,"Boards","06-boards-visible");
  assert.equal(await admin.main.getByRole("link",{name:/Customer voice/}).getAttribute("href"),href);
  const response=await admin.visit(href,"Boards","06-boards-after");
  const visible=admin.main.getByRole("region",{name:"Customer voice",exact:true}).locator(":scope > div");
  assert.equal(await visible.count(),3);
  for(const [i,name] of ["Delivery","Service","Conversation"].entries()){
    const card=visible.nth(i);
    assert.ok((await card.innerText()).includes(name));
    assert.doesNotMatch(await card.innerText(),/not available|isn’t available|Edit exploration/i);
    if(i===2)await card.locator('[data-study-chart="bar"] :is(canvas,svg)').first().waitFor();
    else assert.equal((await card.locator(".ui-kpi").innerText()).trim(),String(i===0?size/2:2*size));
    const box=await card.boundingBox();
    if(admin.page.viewportSize().width===390)assert.ok(box.width<=390 && box.width>250);
  }
  assert.doesNotMatch(await response.text(),/analyst_cards|assigned_unique|internal_coverage|base_chica|\bt[a-f\d]{32}\b|\b[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\b/iu);
  await admin.verify();
}
