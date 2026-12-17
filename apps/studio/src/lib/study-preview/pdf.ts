import {chromium} from "playwright";
import {extractText} from "unpdf";
import {editableStudy} from "./pptx";
import type {Reader} from "./publication";

// Only print a sealed, server-compiled document. No client HTML, URLs,
// session cookies, storage credentials or provider environment in the browser.
export async function printStudy(reader:Reader,engine:Pick<typeof chromium,"launch">=chromium){
  const browser=await engine.launch({headless:true,env:{LANG:"en_US.UTF-8"},
    args:["--disable-background-networking","--disable-dev-shm-usage"]}).catch(()=>{throw Error("chromium_unavailable");});
  try{
    const page=await browser.newPage({viewport:{width:1920,height:1080},serviceWorkers:"block",offline:true});
    await page.route("**/*",r=>r.abort());
    await page.setContent(reader.html,{waitUntil:"load",timeout:15000});
    const count=await page.evaluate(async()=>{
      await document.fonts.ready;
      if(!customElements.get("deck-stage"))return 0;
      return document.querySelectorAll("deck-stage > section.slide").length;
    });
    if(count!==reader.pages.length)throw Error("invalid_print");
    const bytes=await page.pdf({preferCSSPageSize:true,printBackground:true});
    const pdf=await extractText(new Uint8Array(bytes));
    const normalize=(text:string)=>text.normalize("NFKC").replace(/\s+/gu,"").toLowerCase();
    if(pdf.totalPages!==count || reader.pages.some((p,i)=>!normalize(pdf.text[i]??"").includes(normalize(p.title))))
      throw Error("invalid_print");
    const pptx=await editableStudy(page,count).catch(()=>{throw Error("invalid_presentation");});
    return {pdf:bytes,pptx};
  }catch(error){
    if(error instanceof Error && error.message==="invalid_presentation")throw error;
    throw Error("invalid_print");
  }finally{await browser.close();}
}
