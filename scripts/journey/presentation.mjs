import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve, join } from "node:path";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { inspectPresentationPart, inspectStudy } from "./privacy.mjs";

const req = createRequire(resolve("apps/studio/package.json"));
const { DOMParser } = req("@xmldom/xmldom");
const { unzipSync, strFromU8 } = req("fflate");
const { getDocumentProxy } = req("unpdf");
const compact = (s) => s.normalize("NFKC").replace(/\s+/gu, "");
const all = (parent, tag) => Array.from(parent.getElementsByTagName(tag));
const attr = (parent, tag, key) => all(parent, tag)[0].getAttribute(key);
const read = (parent) =>
  all(parent, "a:t")
    .map((n) => n.textContent)
    .join("");
const px = (value) => Number(value) / 6350;
const execute = promisify(execFile);
const threshold = 2;

export function readPresentation(bytes, pages, denied) {
  const parts = unzipSync(bytes),
    xml = new Map();
  for (const [path, data] of Object.entries(parts)) {
    const doc = /\.(?:xml|rels)$/u.test(path)
      ? new DOMParser({
          onError: () => {
            throw Error("invalid presentation XML");
          },
        }).parseFromString(strFromU8(data), "application/xml")
      : null;
    inspectPresentationPart(path, doc, denied);
    if (doc) xml.set(path, doc);
  }
  assert.equal(all(xml.get("ppt/presentation.xml"), "p:sldId").length, pages.length);
  assert.equal([...xml.keys()].filter((k) => /^ppt\/slides\/slide\d+\.xml$/u.test(k)).length, pages.length);
  assert.equal(all(xml.get("docProps/core.xml"), "dc:creator")[0].textContent, "Noisia");
  return pages.map((page, i) => {
    const doc = xml.get(`ppt/slides/slide${i + 1}.xml`);
    const rels = all(xml.get(`ppt/slides/_rels/slide${i + 1}.xml.rels`), "Relationship");
    const links = rels.filter((r) => r.getAttribute("TargetMode") === "External");
    assert.deepEqual(links.map((r) => r.getAttribute("Target")).sort(), page.links.map((q) => q.url).sort());
    const active = all(doc, "a:hlinkClick").map((el) => el.getAttribute("r:id"));
    for (const link of links) assert.ok(active.includes(link.getAttribute("Id")));
    const backgrounds = all(doc, "p:bg");
    assert.equal(backgrounds.length, 1);
    assert.equal(all(backgrounds[0], "a:blip").length, 1);
    const pictures = all(doc, "p:pic");
    for (const picture of pictures) {
      const imageId = attr(picture, "a:blip", "r:embed");
      const target = rels.find((r) => r.getAttribute("Id") === imageId).getAttribute("Target");
      assert.match(target, /^\.\.\/media\/[\w-]+\.png$/u);
      const png = Buffer.from(parts["ppt/" + target.slice(3)]);
      const size = all(picture, "a:xfrm")[0];
      assert.equal(png.readUInt32BE(16), Math.round(2 * px(attr(size, "a:ext", "cx"))));
      assert.equal(png.readUInt32BE(20), Math.round(2 * px(attr(size, "a:ext", "cy"))));
    }
    const shapes = all(doc, "p:sp");
    const text = shapes.filter((s) => read(s).trim());
    assert.ok(text.length >= 4, "missing editable text");
    const words = compact(text.map(read).join(""));
    assert.ok(words.includes(compact(page.title)), "missing native title");
    for (const q of page.links) assert.ok(words.includes(compact(q.text)), "nonliteral presentation quote");
    if ([3, 4, 9, 10].includes(i)) {
      const types = all(doc, "a:prstGeom").map((el) => el.getAttribute("prst"));
      assert.ok(types.includes("ellipse") && types.includes("line"), "missing native chart marks");
      // A one-month series has only a native dot and axis, no curve.
      if (types.filter((t) => t === "ellipse").length > 1) assert.ok(pictures.length >= 2, "missing chart image");
    }
    return text.map((s) => {
      const x = px(attr(s, "a:off", "x")),
        y = px(attr(s, "a:off", "y"));
      const w = px(attr(s, "a:ext", "cx")),
        h = px(attr(s, "a:ext", "cy"));
      assert.ok(
        x >= 0 && y >= 0 && w > 0 && h > 0 && x + w <= 1920.1 && y + h <= 1080.1,
        "text box outside slide",
      );
      assert.equal(attr(s, "a:bodyPr", "wrap"), "none");
      for (const run of all(s, "a:r")) {
        assert.match(attr(run, "a:latin", "typeface"), /^Google Sans(?: Medium)?$/u);
        assert.ok(Number(attr(run, "a:rPr", "sz")) > 0);
        assert.match(attr(run, "a:srgbClr", "val"), /^[a-f0-9]{6}$/iu);
      }
      return { x, y, w, h, text: read(s) };
    });
  });
}

// PDF drawing order may differ from the order of text boxes. Require all
// characters, with multiplicity, independently of the visual comparison.
async function verifySource(bytes, boxes) {
  const pdf = await getDocumentProxy(new Uint8Array(bytes));
  const glyphs = (s) => [...compact(s)].sort().join("");
  try {
    assert.equal(pdf.numPages, boxes.length);
    for (const [i, lines] of boxes.entries()) {
      const { items } = await (await pdf.getPage(i + 1)).getTextContent();
      const native = glyphs(lines.map((line) => line.text).join(""));
      assert.ok(
        native === glyphs(items.map((item) => item.str ?? "").join("")),
        `source text mismatch on slide ${i + 1}`,
      );
    }
  } finally {
    await pdf.destroy();
  }
}

async function verifyText(file, boxes, denied) {
  const pdf = await getDocumentProxy(new Uint8Array(await readFile(file)));
  try {
    assert.equal(pdf.numPages, boxes.length);
    for (const [i, lines] of boxes.entries()) {
      const page = await pdf.getPage(i + 1);
      const { width, height } = page.getViewport({ scale: 1 });
      const { items } = await page.getTextContent();
      const visible = items.filter((item) => item.str?.trim());
      inspectStudy(visible.map((item) => item.str).join(" "), denied);
      // Use actual rendered glyph positions. A line can include several fonts.
      for (const line of lines) {
        const spans = visible.filter((v) => {
          const left = (v.transform[4] * 1920) / width,
            baseline = 1080 - (v.transform[5] * 1080) / height;
          return (
            left >= line.x - 2 &&
            left < line.x + line.w &&
            baseline >= line.y - 1 &&
            baseline <= line.y + line.h + 1
          );
        });
        const match = compact(spans.map((v) => v.str).join(""));
        assert.ok(
          match.includes(compact(line.text)),
          `missing rendered text on slide ${i + 1} at ${Math.round(line.x)},${Math.round(line.y)}`,
        );
        for (const v of spans) {
          if (!compact(line.text).includes(compact(v.str))) continue;
          const right = ((v.transform[4] + v.width) * 1920) / width;
          assert.ok(
            right <= line.x + line.w + 1,
            `text overflow on slide ${i + 1} by ${Math.ceil(right - line.x - line.w)}px`,
          );
        }
      }
    }
  } finally {
    await pdf.destroy();
  }
}

export function pixelDifference(a, b) {
  const length = 1920 * 1080 * 3;
  for (const data of [a, b]) {
    assert.match(data.subarray(0, data.length - length).toString("ascii"), /^P6\s+1920\s+1080\s+255\s$/u);
  }
  const first = a.subarray(-length),
    second = b.subarray(-length);
  let changed = 0;
  for (let i = 0; i < length; i += 3) {
    if (
      Math.abs(first[i] - second[i]) > 32 ||
      Math.abs(first[i + 1] - second[i + 1]) > 32 ||
      Math.abs(first[i + 2] - second[i + 2]) > 32
    )
      changed++;
  }
  return (100 * changed) / (1920 * 1080);
}

export async function comparePresentation(pptx, pdf, pages, denied) {
  const boxes = readPresentation(pptx, pages, denied);
  await verifySource(pdf, boxes);
  const dir = await mkdtemp(join(tmpdir(), "study-comparison-"));
  const env = { PATH: process.env.PATH, HOME: dir, LANG: "C.UTF-8", FONTCONFIG_FILE: process.env.FONTCONFIG_FILE };
  const run = (file, args) => execute(file, args, { cwd: dir, env, timeout: 120000 });
  try {
    await writeFile(join(dir, "download.pptx"), pptx);
    await writeFile(join(dir, "original.pdf"), pdf);
    await run("soffice", [
      "-env:UserInstallation=" + pathToFileURL(join(dir, "profile")).href,
      "--headless",
      "--convert-to",
      "pdf",
      "download.pptx",
    ]);
    await verifyText(join(dir, "download.pdf"), boxes, denied);
    const differences = [];
    for (const name of ["original", "download"])
      await run("pdftoppm", ["-q", "-scale-to-x", "1920", "-scale-to-y", "1080", name + ".pdf", name]);
    for (let i = 1; i <= pages.length; i++) {
      const suffix = "-" + String(i).padStart(String(pages.length).length, "0") + ".ppm";
      const [a, b] = await Promise.all(["original", "download"].map((n) => readFile(join(dir, n + suffix))));
      differences.push(pixelDifference(a, b));
    }
    const max = Math.max(...differences);
    console.log(
      "PPTX diff %",
      differences.map((v) => v.toFixed(3)).join(" "),
      "worst",
      differences.indexOf(max) + 1,
      max.toFixed(3),
    );
    assert.ok(max <= threshold, "presentation exceeds per-slide pixel budget");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
