import {test} from "node:test";
import assert from "node:assert/strict";
import {chromium} from "playwright";
import {createRequire} from "node:module";
import {resolve} from "node:path";

const req=createRequire(resolve("apps/studio/package.json"));
const {editableStudy}=req("./src/lib/study-preview/pptx.ts");
const {unzipSync,strFromU8}=req("fflate");
const {DOMParser}=req("@xmldom/xmldom");

test("preserve inline spaces and capture each background at its actual offset",async()=>{
  const browser=await chromium.launch();
  try{
    const page=await browser.newPage({offline:true,viewport:{width:2100,height:1080}});
    await page.setContent(`<style>body{margin:0}section{width:1920px;height:1080px;margin:32px 50px;background:red}
      section+section{margin-top:83px;background:lime}p{margin:0;font:30px sans-serif}</style>
      <deck-stage>${[1,2].map(()=>'<section class="slide"><div class="frame"><p>word <b>x</b> and <i>y</i> <b>next</b>!</p></div></section>').join("")}</deck-stage>`);
    const parts=unzipSync(await editableStudy(page,2));
    for(const i of [1,2]){
      const xml=strFromU8(parts[`ppt/slides/slide${i}.xml`]);
      const doc=new DOMParser().parseFromString(xml,"application/xml");
      assert.equal(Array.from(doc.getElementsByTagName("a:t"),n=>n.textContent).join(""),"word x and y next!");
      const url="data:image/png;base64,"+Buffer.from(parts[`ppt/media/Slide-${i}-image-1.png`]).toString("base64");
      const pixel=await page.evaluate(async src=>{
        const image=new Image();image.src=src;await image.decode();
        const ctx=document.createElement("canvas").getContext("2d");
        ctx.drawImage(image,0,0);
        return [...ctx.getImageData(0,0,1,1).data];
      },url);
      assert.deepEqual(pixel,i===1?[255,0,0,255]:[0,255,0,255]);
    }
  }finally{await browser.close();}
});
