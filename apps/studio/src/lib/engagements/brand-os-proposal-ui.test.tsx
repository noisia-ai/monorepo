import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { Window } from "happy-dom";
import { createTranslator, NextIntlClientProvider } from "next-intl";

import type { BrandOsApplyResult, BrandOsProposalEstimate } from "./brand-os-proposal-service";
import type { BrandOsProposal as Proposal } from "./brief-to-brand-os";

const browser = new Window({ url: "https://studio.example.test/brands/synthetic/engagements/one" });
Object.assign(globalThis, { window: browser, self: browser, document: browser.document, navigator: browser.navigator,
  Element:browser.Element,Node:browser.Node,requestAnimationFrame:browser.requestAnimationFrame.bind(browser),cancelAnimationFrame:browser.cancelAnimationFrame.bind(browser),
  ResizeObserver:browser.ResizeObserver,getComputedStyle:browser.getComputedStyle.bind(browser),HTMLElement: browser.HTMLElement, React, IS_REACT_ACT_ENVIRONMENT: true });
const { BrandOsProposal } = await import("../../components/engagements/BrandOsProposal");

const source = { quote: "air fryers for small kitchens", source_field: "business_objective", verified: true };
const topic = { ...source, definition: "How long the basket lasts.", key: "basket", name: "Basket" };
const estimate: BrandOsProposalEstimate = {
  allowed: true, brand_has_category: false, cap_micro_usd: 67_614, category_hint: "Appliances", input_tokens: 2_000,
  limit_micro_usd: 500_000, max_output_tokens: 4_096, model: "claude-sonnet-4-6", revision: 1
};

type Sent = { body: { category_value?: string; selection?: { category: boolean; stance?: boolean; topics: string[] } }; path: string };

/** Mounts the panel of a brand that has no category and takes it as far as the paid answer. With `applied`, applying is answered with it. */
async function proposed(locale: "en-US" | "es-MX", category: Proposal["category"], applied?: BrandOsApplyResult, stance: Proposal["stance"] = null, allowed=true) {
  const messages = JSON.parse(await readFile(new URL(`../../../messages/${locale}.json`, import.meta.url), "utf8"));
  const t = messages.Engagements.proposal;
  const sent: Sent[] = [];
  const proposal: Proposal = { category, stance, lexicon_terms: [], questions: [], topics: [topic] };
  globalThis.fetch = (async (url: string, init: { body: string }) => {
    const path = url.split("/brand-os-proposal")[1] ?? "";
    sent.push({ body: JSON.parse(init.body), path });
    if (path === "/estimate") return Response.json({ data: {...estimate,allowed,reference:allowed?"signed":null} });
    if (path === "") return Response.json({ data: { cost_micro_usd: 45_054, input_tokens: 2_058, output_tokens: 2_592, proposal, replayed: false, revision: 1, run_id: "run" } });
    if (applied) return Response.json({ data: applied });
    // The service refuses words, topics or questions for a brand that would still have no category.
    return Response.json({ error: "engagement_category_required" }, { status: 422 });
  }) as never;

  const element = document.createElement("div");
  document.body.appendChild(element);
  const root = createRoot(element);
  // A text the screen asks for and the language does not have fails the test instead of showing a key.
  await act(async () => root.render(
    <NextIntlClientProvider locale={locale} messages={messages} onError={(error) => { throw error; }} timeZone="UTC">
      <BrandOsProposal approved brandId="brand" engagementId="one" />
    </NextIntlClientProvider>));
  const press = async (found: Element | null | undefined) => {
    assert.ok(found);
    await act(async () => { found.dispatchEvent(new browser.MouseEvent("click", { bubbles: true, cancelable: true }) as unknown as Event); });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 10)); });
  };
  const button = (starts: string) => [...element.querySelectorAll("button")].find((item) => item.textContent?.startsWith(starts));
  assert.equal(sent.length,0);
  await press(button(t.ask.split("{")[0]));
  assert.deepEqual(sent.map(x=>x.path),allowed?["/estimate",""]:["/estimate"]);
  return {
    button, element, messages, press, sent, t,
    field: () => element.querySelector<HTMLInputElement>('input[maxlength="160"]'),
    async close() { await act(async () => root.unmount()); element.remove(); }
  };
}

for (const locale of ["es-MX", "en-US"] as const) {
  test(`${locale}: a single request stops at the limit and bulk acceptance excludes unsupported suggestions`,async()=>{
    const refused=await proposed(locale,null,undefined,null,false);
    assert.ok(refused.element.textContent?.includes(refused.t.aboveLimit));
    await refused.close();
    const panel=await proposed(locale,{...source,value:"Category",verified:false});
    await panel.press(panel.button(panel.t.acceptAll));
    assert.deepEqual([...panel.element.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')].map(x=>x.checked),[false,true]);
    assert.equal(panel.sent.length,2);
    await panel.close();
  });

  test(`${locale}: with no category from the agent, the field starts from what the brand was filed under`, async () => {
    const panel = await proposed(locale, null);
    assert.equal(panel.field()?.value, "Appliances");
    assert.ok(panel.element.textContent?.includes(panel.t.ownCategoryHint));
    // The same when the agent's category cannot be accepted because its quote did not check out.
    const unverified = await proposed(locale, { ...source, value: "air fryers", verified: false });
    assert.equal(unverified.field()?.value, "Appliances");
    assert.ok(unverified.element.textContent?.includes(unverified.t.ownCategoryHint));
    await panel.close();
    await unverified.close();
  });

  test(`${locale}: with a category from the agent left unticked, the field starts empty and nothing is saved unseen`, async () => {
    const panel = await proposed(locale, { ...source, value: "air fryers" });
    assert.equal(panel.field()?.value, "");
    assert.ok(panel.element.textContent?.includes(panel.t.ownCategoryInstead));

    // Ticking the agent's takes the field away; unticking brings it back, still empty.
    const boxes = () => [...panel.element.querySelectorAll('input[type="checkbox"]')];
    await panel.press(boxes()[0]);
    assert.equal(panel.field(), null);
    await panel.press(boxes()[0]);
    assert.equal(panel.field()?.value, "");

    // A topic with no category at all is sent as it is and refused, and the reason is said in this panel.
    await panel.press(boxes()[1]);
    await panel.press(panel.button(panel.t.apply.split("{")[0]));
    const applied = panel.sent.at(-1);
    assert.equal(applied?.path, "/apply");
    assert.equal(applied?.body.category_value, "");
    assert.deepEqual(applied?.body.selection, { category: false, stance: false, lexicon_terms: [], questions: [], topics: ["basket"] });
    assert.ok(panel.element.querySelector('[role="alert"]')?.textContent?.includes(panel.t.errors.engagement_category_required));
    await panel.close();
  });

  test(`${locale}: the words that were not saved are named, with the reason`, async () => {
    const panel = await proposed(locale, null, {
      category_applied: true, lexicon_added: 1, lexicon_known: ["crisp fryer"], lexicon_no_room: ["basket", "tray"],
      questions_added: [], questions_error: null, questions_skipped: [], topics_added: ["basket"], topics_skipped: [],
      stance_applied: null, stance_kept: false, stance_error: null
    });
    await panel.press(panel.element.querySelector('input[type="checkbox"]'));
    await panel.press(panel.button(panel.t.apply.split("{")[0]));
    const said = panel.element.querySelector(".ui-notice--success")?.textContent ?? "";
    const text = createTranslator({ locale, messages: panel.messages, namespace: "Engagements.proposal" });
    // A count alone ("1 word") left the person guessing which of the ones they ticked was missing.
    assert.ok(said.includes(text("wordsKnown", { count: 1, words: "crisp fryer" })), said);
    assert.ok(said.includes(text("wordsNoRoom", { count: 2, words: "basket, tray" })), said);
    await panel.close();
  });
}

for (const locale of ["es-MX", "en-US"] as const) {
  test(`${locale}: the agent's reading of how the subject is talked about is shown with its line, and is sent only when ticked`, async () => {
    const result: BrandOsApplyResult = { category_applied: false, lexicon_added: 0, lexicon_known: [], lexicon_no_room: [], questions_added: [],
      questions_error: null, questions_skipped: [], topics_added: [], topics_skipped: [], stance_applied: "position", stance_kept: false, stance_error: null };
    const panel = await proposed(locale, { ...source, value: "air fryers" }, result, { ...source, kind: "position" });
    const text = () => panel.element.textContent ?? "";
    assert.ok(text().includes(panel.t.stance));
    assert.ok(text().includes(panel.t.stanceKind.position));
    assert.ok(!text().includes(panel.t.stanceKind.consumption));
    assert.ok(text().includes(panel.t.stanceHelp));
    // Second checkbox: the category is the first. Nothing is ticked for the person.
    const boxes = [...panel.element.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')];
    assert.equal(boxes[1]?.checked, false);
    await panel.press(boxes[0]);
    await panel.press(boxes[1]);
    await panel.press(panel.button(panel.t.apply.split("{")[0]));
    const applied = panel.sent.find((item) => item.path === "/apply");
    assert.equal(applied?.body.selection?.stance, true);
    assert.ok(text().includes(panel.t.stanceApplied));
    await panel.close();

    // One whose quote is not in the brief can be seen and cannot be ticked. One a person had set is said to stay.
    const kept = await proposed(locale, { ...source, value: "air fryers" }, { ...result, stance_applied: null, stance_kept: true },
      { ...source, kind: "position", verified: false });
    assert.equal([...kept.element.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')][1]?.disabled, true);
    await kept.press(kept.element.querySelector('input[type="checkbox"]'));
    await kept.press(kept.button(kept.t.apply.split("{")[0]));
    assert.ok((kept.element.textContent ?? "").includes(kept.t.stanceKept));
    await kept.close();
  });
}

for (const screen of ["proposal","call"] as const) {
  test(`${screen}: changing scope during the quote releases the control without starting a run`,async()=>{
    const {CallIntake}=await import("../../components/engagements/CallIntake");
    const {emptyFirstEngagement}=await import("./first-engagement");
    const messages=JSON.parse(await readFile(new URL("../../../messages/en-US.json",import.meta.url),"utf8"));
    const element=document.createElement("div");
    document.body.appendChild(element);
    const root=createRoot(element);
    const original=globalThis.fetch;
    const requests:string[]=[];
    let resolve!:(r:Response)=>void;
    const pending=new Promise<Response>(done=>{resolve=done;});
    browser.sessionStorage.setItem("noisia:new-brand:call", JSON.stringify({kind:"brand_study",transcript_id:"example"}));
    globalThis.fetch=async url=>{
      if(String(url).includes("?kind="))return Response.json({data:{reading:null,transcript:{id:"example",
        status:"text_ready",file_name:"example.txt",text_chars:30}}});
      requests.push(String(url));
      return pending;
    };
    const render=async (kind:string)=>act(async()=>root.render(
      <NextIntlClientProvider locale="en-US" messages={messages} timeZone="UTC">
        {screen==="proposal" ? <BrandOsProposal approved brandId="brand" engagementId={kind}/> :
          <CallIntake value={emptyFirstEngagement(kind)} onBrandFields={()=>[]} disabled={false}
            onBusyChange={()=>{}} onChange={()=>{}}/>}
      </NextIntlClientProvider>));
    const ask=()=>[...element.querySelectorAll("button")].find(item=>item.textContent===messages.Engagements[screen].ask);
    try {
      await render("brand_study");
      const button=ask();
      assert.ok(button);
      await act(async()=>button.click());
      assert.equal(requests.length,1);
      await render("brand_report");
      await act(async()=>resolve(Response.json({data:{...estimate,reference:"quote"}})));
      assert.equal(ask()?.disabled,false);
      assert.equal(requests.length,1);
    } finally {
      await act(async()=>root.unmount());
      globalThis.fetch=original;
      browser.sessionStorage.clear();
      element.remove();
    }
  });
}

for (const stage of ["estimate","run"]) test("editing the brief during " + stage + " preserves only work already started",async()=>{
  const {ManualBriefApproval}=await import("../../components/engagements/BrandOsProposal");
  const messages=JSON.parse(await readFile(new URL("../../../messages/en-US.json",import.meta.url),"utf8"));
  const t=messages.Engagements.proposal;
  const original=globalThis.fetch, element=document.createElement("div");
  document.body.appendChild(element);
  const root=createRoot(element);
  let release!:(r:Response)=>void;
  let calls=0;
  const quote=()=>Response.json({data:{...estimate,reference:"signed"}});
  globalThis.fetch=async()=>{
    calls++;
    if(stage==="run" && calls===1)return quote();
    return new Promise<Response>(resolve=>{release=resolve;});
  };
  const render=(approved:boolean)=>act(async()=>root.render(
    <NextIntlClientProvider locale="en-US" messages={messages} timeZone="UTC">
      <ManualBriefApproval.Provider value={approved}>
        <BrandOsProposal approved brandId="brand" engagementId="one"/>
      </ManualBriefApproval.Provider>
    </NextIntlClientProvider>));
  try{
    await render(true);
    const ask=[...element.querySelectorAll("button")].find(b=>b.textContent===t.ask);
    assert.ok(ask);
    await act(async()=>ask.click());
    await render(false);
    await act(async()=>release(stage==="estimate"?quote():Response.json({data:{
      proposal:{category:null,stance:null,lexicon_terms:[],questions:[],topics:[topic]},revision:1,run_id:"synthetic"
    }})));
    assert.equal(calls,stage==="estimate"?1:2);
    assert.ok(element.textContent?.includes(t.needsApproval));
    if(stage==="run")assert.ok(element.textContent?.includes(topic.name),"show the completed proposal even while editing");
    await render(true);
    if(stage==="run")assert.ok(element.textContent?.includes(topic.name));
  }finally{
    await act(async()=>root.unmount());
    globalThis.fetch=original;
    element.remove();
  }
});
