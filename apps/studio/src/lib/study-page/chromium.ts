import { chromium, type Page } from "playwright";
import { formGates } from "./gates-form";
import { assertSealedDocument } from "./policy";

type Viewport = { width:number; height:number };
const printSize = {width:1920,height:1080};
// Transfer each released permit directly to the oldest waiting export.
let available = 2;
const waiting: Array<() => void> = [];
async function acquire() {
  if (available > 0) available--;
  else await new Promise<void>(resolve => waiting.push(resolve));
}
function release() {
  const next = waiting.shift();
  if (next) next();
  else available++;
}

export async function withStudyPage<T>(html:string, inspect:(page:Page)=>Promise<T>, viewport=printSize, scale=1) {
  assertSealedDocument(html);
  await acquire();
  try {
    const browser = await chromium.launch({headless:true, timeout:15_000, env:{LANG:"en_US.UTF-8"},
      args:["--disable-background-networking","--disable-dev-shm-usage"]});
    let timer: ReturnType<typeof setTimeout> | undefined;
    // Playwright's default timeout does not cover evaluate or PDF generation.
    // A deadline must unwind this scope and close Chromium even on a stalled call.
    const deadline = new Promise<never>((_,reject) => {
      timer = setTimeout(() => reject(Error("study_render_timeout")), 60_000);
    });
    async function render() {
      const page=await browser.newPage({viewport,deviceScaleFactor:scale,serviceWorkers:"block",offline:true,javaScriptEnabled:false});
      await page.route("**/*", route=>route.abort());
      await page.setContent(html,{waitUntil:"load",timeout:15000});
      await page.evaluate(async()=>{
        await document.fonts.ready;
        if ([...document.images].some(i=>!i.naturalWidth)) throw Error("invalid_study_image");
      });
      return inspect(page);
    }
    try {
      return await Promise.race([render(), deadline]);
    } finally {
      clearTimeout(timer);
      await browser.close();
    }
  } finally { release(); }
}

export async function renderSlides(html:string, {viewport=printSize,slides,capture=true}: {viewport?:Viewport; slides?:readonly string[];capture?:boolean}={}) {
  return withStudyPage(html,async page=>{
    const findings=await page.evaluate(formGates);
    const result=[];
    for (const slide of await page.locator("deck-stage > section.slide").all()) {
      const id=(await slide.getAttribute("data-slide"))!;
      if (slides && !slides.includes(id)) continue;
      const png=capture ? await slide.screenshot({type:"png"}) : Buffer.alloc(0);
      result.push({id,png,findings:findings.filter(f=>f.lamina===id)});
    }
    if (!result.length || slides && result.length!==new Set(slides).size) throw Error("invalid_slide_selection");
    return result;
  },viewport,1280/(html.includes('data-study-mode="print"') ? 1920 : viewport.width));
}
