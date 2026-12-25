import assert from "node:assert/strict";
import test from "node:test";
import React, { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { UiStudySlide } from "../../components/ui/UiStudySlide";
import { syntheticDocument, syntheticRefs, syntheticResolvedPage as page } from "../study-spec/fixtures";
import { resolveDocument } from "../study-data/resolve";
import { records, safeAsset } from "./blocks";
import type { ResolvedBlock } from "../study-spec/resolved";
import en from "../../../messages/en-US.json";

Object.assign(globalThis,{React});
const origin = "https://assets.noisia.ai";
const pixel = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAOcA/0sAAAAASUVORK5CYII=";
const logo = "/mark.png";
const options = {role:"team",locale:"es-MX",theme:page.theme} as const;
function render(block:ResolvedBlock, mode:"print"|"read"="read", mark="ninguno") {
  const provider = {
    messages:en,locale:"en-US",timeZone:"UTC",
    children:createElement(UiStudySlide,{slide:{...page.slides[0]!,blocks:[block],image:mark,background:mark},
      index:0,total:1,theme:{...page.theme,logo:mark,co_brand:mark},mode}),
  };
  return renderToStaticMarkup(createElement(NextIntlClientProvider,provider));
}

test("12 · live images reject external origins including lookalikes and credentials",()=>{
  assert.equal(safeAsset(pixel),pixel);
  assert.equal(safeAsset(logo),logo);
  assert.equal(safeAsset(logo,true),undefined);
  assert.equal(safeAsset(origin+logo),undefined);
  for (const url of ["https://tracker.invalid/x",origin+".invalid/x",origin+"@example.org/x",
    "https://user@assets.noisia.ai/x",origin+":444/x","http://assets.noisia.ai/x","//assets.noisia.ai/x"])
    assert.equal(safeAsset(url),undefined,url);
  assert.doesNotMatch(render(page.slides[0]!.blocks[0]!,"read","https://tracker.invalid/x"),/tracker\.invalid/);
});
test("12 · approved theme marks are embedded before client serialization",()=>{
  const refs = {...syntheticRefs,a_000000000001:pixel};
  const theme={...page.theme,logo:"a_000000000001",co_brand:"a_000000000001"};
  const resolved=resolveDocument(syntheticDocument,refs,{...options,theme,role:"client"}).page;
  assert.equal(resolved.theme.logo,pixel);
  assert.equal(resolved.theme.co_brand,pixel);
  assert.doesNotMatch(JSON.stringify(resolved),/a_000000000001/);
});

test("13 · invalid field budgets are rejected by resolution",()=>{
  const doc=structuredClone(syntheticDocument);
  Object.assign(doc.page.slides[0]!.blocks[0]!,{text:{brand:"x".repeat(61)}});
  assert.throws(()=>resolveDocument(doc,syntheticRefs,options),/limite_campo/);
});
test("13 · a layout overflow degrades to a local status even in static markup",()=>{
  const block=page.slides[0]!.blocks[0]!;
  assert.match(render({...block,area:"left"}),/role="status"/);
});
function free(html:string) {
  const doc=structuredClone(syntheticDocument);
  Object.assign(doc.page.slides[10]!.blocks[0]!,{html});
  return resolveDocument(doc,syntheticRefs,options).page.slides[10]!.blocks[0]!.html;
}
test("13 · the resolved free block contains only allowed markup",()=>{
  assert.equal(free('<p class="study-lead other">Safe<img src="https://example.invalid"></p>'),'<p class="study-lead">Safe</p>');
});
test("14 · visible digits require an actual reference even across markup or entities",()=>{
  for (const text of ["42","&#52;&#x32;","&lt;42&gt;","٤٢","<strong>4</strong>2","&#123;&#123;ref:q_000000000001.mentions}}"])
    assert.throws(()=>free("<p>"+text+"</p>"),/cifra_tecleada|Invalid marker/);
  assert.equal(free("<h2>Valor &#169; {{ref:q_000000000001.mentions}}</h2>"),"<h2>Valor &#169; 1,200</h2>");
});
test("14 · providers and tool names are rejected in sanitized visible text",()=>{
  for (const text of ["Anthropic","Anthr<b>opic</b>","Anthr&#111;pic","corpus.total","corpus&period;total","corpus&lowbar;&UnderBar;total","Anthr&#x6f;pic"])
    assert.throws(()=>free("<p>"+text+"</p>"),/herramienta_o_proveedor/);
});
const voice=page.slides[4]!.blocks[0]!.quotes.voice![0]!;
const items:ResolvedBlock={id:"b1",area:"main",component:"three_readings",
  text:{label_9:"Last",label_2:"First",label_5:"Middle"},tables:{},values:{},assets:{photo_9:pixel},
  quotes:{quote_9:[{...voice,text:"Last voice"}],quote_2:[{...voice,text:"First voice"}]}};
test("15 · metadata never creates a numbered record",()=>{
  assert.equal(records({...items,text:{caption:"Caption",...items.text},values:{total:{value:7,text:"7"}}}).length,3);
});
test("15 · sparse evidence binds by suffix, not by insertion order",()=>{
  const html=render(items);
  assert.match(html,/alt="Last"/);
  assert.match(html,/First<\/strong>.*First voice.*Middle<\/strong>.*Last<\/strong>.*Last voice/s);
});
test("15 · comparison logos and evidence follow their numbered brand",()=>{
  const block:ResolvedBlock={...items,component:"brand_cards",text:{brand_2:"First",brand_9:"Last"},
    assets:{logo_9:pixel,logo_2:logo}};
  const html=render(block);
  assert.match(html,/alt="First"[^>]+src="\/mark.png"/);
  assert.match(html,/First voice.*alt="Last".*Last voice/s);
});
test("15 · evidence captions stay with their numbered source",()=>{
  const block:ResolvedBlock={...items,component:"review_card",text:{caption_9:"Last caption",caption_2:"First caption"}};
  const html=render(block);
  assert.match(html,/First voice.*First caption.*Last voice.*Last caption/s);
});
test("17 · print without a poster cannot request any remote images",()=>{
  const cover=page.slides[0]!.blocks[0]!;
  assert.doesNotMatch(render(cover,"print",logo),/mark\.png/);
  assert.match(render(cover,"print",pixel),/data:image\/png/);
  for(const component of ["review_card","three_readings","brand_cards"] as const) {
    const block={...items,component,assets:{image_9:logo,image_2:logo,image_5:logo},
      text:component==="brand_cards"?{brand_2:"First",brand_5:"Middle",brand_9:"Last"}:items.text};
    assert.doesNotMatch(render(block,"print"),/mark\.png/);
  }
});

test("B6d chapter_dashboard shows estudio.motivos with low direction counts and a share column",async()=>{
  const {dim,num}=await import("../study-data/project");
  const ref="q_000000000002";
  const motives=syntheticRefs[ref];
  const doc=structuredClone(syntheticDocument);
  doc.page.slides[1]!.blocks=[{id:"b1",area:"main",component:"chapter_dashboard",data:{motivos:ref}}];
  const data={...motives,columns:[dim("motivo"),dim("original"),dim("definicion"),dim("capa"),dim("permiso"),
    num("mentions"),num("cuota","percent"),num("up"),num("down"),num("tension"),num("saldo","count")],
    rows:motives.rows.map(row=>({...row,original:row.motivo!,definicion:row.motivo!,capa:row.motivo!,permiso:row.motivo!,
      cuota:0.1,tension:9}))};
  const block=resolveDocument(doc,{...syntheticRefs,[ref]:data},options).page.slides[1]!.blocks[0]!;
  assert.equal(block.tables.motivos?.rows.length,7);
  for(const mode of ["print","read"] as const){
    const html=render(block,mode);
    assert.doesNotMatch(html,/No data|Nothing to show|Sin datos|No information/i);
    assert.match(html,/data-study-chart="bar"/);
  }
});
