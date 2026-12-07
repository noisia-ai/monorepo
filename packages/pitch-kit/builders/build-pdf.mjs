#!/usr/bin/env node
/**
 * build-pdf.mjs — render an assembled Noisia deck (index.html) to a 16:9 PDF.
 *
 * Usage:  node build-pdf.mjs <path/to/index.html> [out.pdf]
 *
 * No npm dependency: it drives a locally installed headless Chrome/Chromium via
 * --print-to-pdf. The deck engine (deck-stage.js) already ships an @media print
 * block that lays out one 1920x1080 slide per page, so the output is a clean deck.
 *
 * After the export it runs pdf-nav.py (internal links as GoTo, compression only above 7 MB,
 * cover and subcovers untouched); PDF_NAV=0 skips it.
 *
 * If you prefer the in-browser path, just open index.html and use Chrome →
 * Print → Save as PDF, then run pdf-nav.py on it.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { resolve, dirname, join } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";

const input = process.argv[2];
if (!input || !existsSync(input)) {
  console.error("Usage: node build-pdf.mjs <index.html> [out.pdf]");
  process.exit(1);
}
const htmlPath = resolve(input);
const outPath = resolve(process.argv[3] ?? join(dirname(htmlPath), "deck.pdf"));

const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Chromium.app/Contents/MacOS/Chromium",
  "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
].filter(Boolean);

const chrome = CHROME_CANDIDATES.find((p) => existsSync(p));
if (!chrome) {
  console.error("No Chrome/Chromium found. Set CHROME_PATH, or open the deck in Chrome and Print → Save as PDF.");
  process.exit(2);
}

// A failed export once left the previous PDF in place without an error, and that stale file was
// sent. Delete first, then check the page count against the slides in the deck.
rmSync(outPath, { force: true });
console.log(`Rendering ${htmlPath}\n  with ${chrome}\n  → ${outPath}`);
execFileSync(chrome, [
  "--headless=new",
  "--disable-gpu",
  "--no-pdf-header-footer",
  `--print-to-pdf=${outPath}`,
  pathToFileURL(htmlPath).href,
], { stdio: "inherit" });
if (!existsSync(outPath)) {
  console.error("Chrome exited without writing the PDF. Nothing was exported.");
  process.exit(3);
}
const slides = (readFileSync(htmlPath, "utf8").match(/<section\b[^>]*class="[^"]*\bslide\b/g) || []).length;
const pages = (readFileSync(outPath, "latin1").match(/\/Type\s*\/Page(?!s)/g) || []).length;
if (slides && pages !== slides) {
  console.error(`Page count mismatch: ${pages} pages in the PDF, ${slides} slides in the deck.`);
  process.exit(4);
}
console.log(`Done. ${pages} pages.`);

// Internal links as GoTo and the weight under Drive's limit, cover and subcovers untouched
// (pdf-nav.py). PDF_NAV=0 skips it; without Python/PyMuPDF the PDF stays as Chrome wrote it.
if (process.env.PDF_NAV !== "0") {
  try {
    execFileSync("python3", [join(dirname(fileURLToPath(import.meta.url)), "pdf-nav.py"), outPath, "--html", htmlPath],
      { stdio: "inherit" });
  } catch (e) {
    if (e.status === 1) {
      console.error("pdf-nav: internal links were lost; the PDF is not ready to send.");
      process.exit(5);
    }
    console.warn("pdf-nav did not run (python3 + pymupdf + pillow); internal links stay as Chrome wrote them.");
  }
}
