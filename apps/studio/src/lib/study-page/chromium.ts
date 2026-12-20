import { chromium, type Page } from "playwright";
import { formGates } from "./gates-form";
import { documentPolicy } from "./policy";

type Viewport = { width:number; height:number };
const printSize = {width:1920,height:1080};
export async function withStudyPage<T>(html:string, inspect:(page:Page)=>Promise<T>, viewport=printSize, scale=1) {
  if (!html.startsWith("<!doctype html>") || !html.includes('content="'+documentPolicy+'"') || /<script\b/i.test(html))
    throw Error("unsealed_study_document");
  const browser = await chromium.launch({headless:true,env:{LANG:"en_US.UTF-8"},
    args:["--disable-background-networking","--disable-dev-shm-usage"]});
  try {
    const page=await browser.newPage({viewport,deviceScaleFactor:scale,serviceWorkers:"block",offline:true,javaScriptEnabled:false});
    await page.route("**/*", route=>route.abort());
    await page.setContent(html,{waitUntil:"load",timeout:15000});
    await page.evaluate(async()=>{
      await document.fonts.ready;
      if ([...document.images].some(i=>!i.naturalWidth)) throw Error("invalid_study_image");
    });
    return await inspect(page);
  } finally { await browser.close(); }
}

export async function renderSlides(html:string, {viewport=printSize,slides}: {viewport?:Viewport; slides?:readonly string[]}={}) {
  return withStudyPage(html,async page=>{
    const findings=await page.evaluate(formGates);
    const result=[];
    for (const slide of await page.locator("deck-stage > section.slide").all()) {
      const id=(await slide.getAttribute("data-slide"))!;
      if (slides && !slides.includes(id)) continue;
      const png=await slide.screenshot({type:"png"});
      result.push({id,png,findings:findings.filter(f=>f.lamina===id)});
    }
    if (!result.length || slides && result.length!==new Set(slides).size) throw Error("invalid_slide_selection");
    return result;
  },viewport,1280/(html.includes('data-study-mode="print"') ? 1920 : viewport.width));
}
