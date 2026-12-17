import PptxGenJS from "pptxgenjs";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import type { Page } from "playwright";
import { sourceLink } from "./evidence";
import { captureSlides, type Mark, type Run } from "./pptx-capture";

const inch = (px: number) => px / 144; // 1920 × 1080 to 13⅓ × 7½ inches
const pt = (px: number) => px / 2;
const family = (r: Run) => (r.weight === 500 && r.font === "Google Sans" ? "Google Sans Medium" : r.font);

function draw(slide: PptxGenJS.Slide, m: Mark) {
  const { x, y, w, h } = m;
  const position = { x: inch(x), y: inch(y), w: inch(w), h: inch(h) };
  if (m.kind === "text") {
    const size = Math.max(...m.runs.map((r) => r.size));
    if (x < -1 || y < -1 || x + w > 1921 || y + h > 1081) throw Error("study_text_outside_slide");
    const runs = m.runs.map((r) => {
      if (r.link && !sourceLink(r.link)) throw Error("invalid_source_link");
      const options: PptxGenJS.TextPropsOptions = {
        fontFace: family(r),
        fontSize: pt(r.size),
        bold: r.weight >= 600,
        italic: r.italic,
        color: r.color,
        transparency: r.transparency,
        charSpacing: pt(r.spacing),
        underline: r.underline ? { style: "sng" } : { style: "none" },
        hyperlink: r.link ? { url: r.link } : undefined,
      };
      return { text: r.text, options };
    });
    // A fixed box for each rendered line. Leave a little room for differences
    // in glyph metrics without letting an editor silently wrap or shrink it.
    // Centering the Google Sans em in DrawingML puts the baseline 0.06 em
    // below the Chromium range (verified against the two printed PDFs).
    const center = y + h / 2 - size * 0.06;
    const height = Math.min(size * 1.35, 2 * Math.min(center, 1080 - center));
    slide.addText(runs, {
      ...position,
      w: inch(Math.min(1920 - x, w * 1.04 + 3)),
      y: inch(center - height / 2),
      h: inch(height),
      margin: 0,
      wrap: false,
      align: "left",
      valign: "middle",
      paraSpaceAfter: 0,
      paraSpaceBefore: 0,
      fontSize: pt(size),
      objectName: "Text",
    });
  } else if (m.kind === "png") {
    slide.addImage({ ...position, data: m.data, objectName: "Artwork", altText: "" });
  } else {
    const line = m.stroke ? { ...m.stroke, width: pt(m.stroke.width) } : { type: "none" as const };
    if (m.kind === "line") slide.addShape("line", { ...position, line, flipV: m.flip, objectName: "Line" });
    else
      slide.addShape(m.ellipse ? "ellipse" : m.radius ? "roundRect" : "rect", {
        ...position,
        rectRadius: inch(Math.min(m.radius, w / 2, h / 2)),
        line,
        fill: m.fill ?? { type: "none" },
        objectName: "Shape",
      });
  }
}

// Strip the clock from the generated package. The sealed edition already
// records the publication time. The same inputs should produce the same file.
function stablePackage(data: Uint8Array) {
  const parts = unzipSync(data);
  const core = "docProps/core.xml";
  parts[core] = strToU8(
    strFromU8(parts[core]!).replace(/<dcterms:(created|modified)\b[^>]*>[^<]*<\/dcterms:\1>/gu, ""),
  );
  return Buffer.from(zipSync(parts, { mtime: new Date(2000, 0, 1), level: 6 }));
}

export async function editableStudy(page: Page, count: number) {
  await page.emulateMedia({ media: "print" });
  const slides = await page.evaluate(captureSlides);
  if (slides.length !== count) throw Error("invalid_presentation");
  const pptx = new PptxGenJS();
  pptx.layout = "LAYOUT_WIDE";
  pptx.author = "Noisia";
  pptx.company = "Noisia";
  pptx.title = "Study";
  pptx.subject = "Study";
  pptx.theme = { headFontFace: "Google Sans", bodyFontFace: "Google Sans" };
  for (const [i, marks] of slides.entries()) {
    if (!marks.some((mark) => mark.kind === "text")) throw Error("missing_editable_text");
    const background = await page.screenshot({
      type: "png",
      fullPage: true,
      clip: { x: 0, y: i * 1080, width: 1920, height: 1080 },
    });
    const slide = pptx.addSlide();
    slide.background = { data: "data:image/png;base64," + background.toString("base64") };
    for (const mark of marks) draw(slide, mark);
  }
  return stablePackage((await pptx.write({ outputType: "uint8array" })) as Uint8Array);
}
