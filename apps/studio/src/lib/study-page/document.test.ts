import assert from "node:assert/strict";
import test from "node:test";
import { syntheticResolvedPage as page } from "../study-spec/fixtures";
import { assertClientSafe } from "../study-spec/privacy";
import { renderStudyDocument } from "./document";
import { libraryPage } from "./samples";

for (const mode of ["print","read"] as const) test("sealed HTML · "+mode, () => {
  const html = renderStudyDocument(page,{mode});
  assertClientSafe(html);
  assert.equal(html.match(/<section class="slide"/g)?.length,12);
  assert.equal(html.match(/data-poster=""/g)?.length,6);
  assert.match(html,/data-poster=""[^>]*><svg /);
  assert.match(html,/script-src 'none'/);
  assert.match(html,/font\/ttf;base64,/);
  assert.doesNotMatch(html.replaceAll(/xmlns(?::xlink)?="http:\/\/www.w3.org\/[^"]+"/g,""),/<script|<canvas|<iframe|https?:\/\/|@import|\s(?:src|href)="(?!data:image\/)/i);
  const selection = renderStudyDocument(libraryPage,{mode,slides:["s03","s01"]});
  assert.match(selection,/id="s01".*id="s03"/s);
  assert.doesNotMatch(selection,/id="s02"/);
});
test("the seal rejects missing slides, untrusted assets and private data", () => {
  const options = {mode:"print"} as const;
  assert.throws(()=>renderStudyDocument(page,{...options,slides:["s90"]}),/invalid_slide_selection/);
  assert.throws(()=>renderStudyDocument({...page,slides:[{...page.slides[0]!,image:"https://example.invalid"}]},options),/unsealed_study_asset/);
  assert.throws(()=>renderStudyDocument({...page,slides:[{...page.slides[0]!,title:"m_internal"}]},options),/Unsafe/);
});

test("the App Router preview worker renders the synthetic study without a session or secrets", async () => {
  const {galleryDocument}=await import("./gallery");
  const html=await galleryDocument("en-US","print",false);
  assert.match(html,/<html lang="en-US">/);
  assert.equal(html.match(/<section class="slide"/g)?.length,12);
  assert.doesNotMatch(html,/<script|<canvas|<iframe/i);
});

test("a sealed document never substitutes an empty slide for overflow",()=>{
  const tampered=structuredClone(page);
  const slide=tampered.slides[0]!;
  slide.blocks.push({...slide.blocks[0]!,id:"b2"});
  for(const mode of ["read","print"] as const)
    assert.throws(()=>renderStudyDocument(tampered,{mode,slides:[slide.id]}),/study_area_overflow/);
});
