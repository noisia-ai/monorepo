import { extractText } from "unpdf";
import { editableStudy } from "../study-preview/pptx";
import type { ResolvedPage } from "../study-spec/resolved";
import { renderStudyDocument } from "./document";
import { withStudyPage } from "./chromium";

export function exportStudyPdf(page:ResolvedPage) {
  return withStudyPage(renderStudyDocument(page,{mode:"print"}),async browser=>{
    const bytes=await browser.pdf({preferCSSPageSize:true,printBackground:true});
    const pdf=await extractText(new Uint8Array(bytes));
    const normalize=(s:string)=>s.normalize("NFKC").replace(/\s+/gu,"").toLowerCase();
    if (pdf.totalPages!==page.slides.length || page.slides.some((s,i)=>!normalize(pdf.text[i]??"").includes(normalize(s.title))))
      throw Error("invalid_study_pdf");
    return bytes;
  });
}

export function exportStudyPptx(page:ResolvedPage) {
  // editableStudy calls captureSlides on the same frame, preserving editable text and shapes.
  return withStudyPage(renderStudyDocument(page,{mode:"print"}),browser=>editableStudy(browser,page.slides.length));
}
