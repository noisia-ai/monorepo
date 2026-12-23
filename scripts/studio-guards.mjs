import assert from "node:assert/strict";
import { inspectStudioControls } from "./studio-controls.mjs";

// This function runs in the document. It cannot rely on test-time selectors for typography.
export function observeStudio() {
  const state = (window.studioCheck = { shifts: [], cls: 0, replaced: false, watch: false });
  let start = 0,
    last = 0,
    sum = 0;
  if (PerformanceObserver.supportedEntryTypes.includes("layout-shift")) {
    new PerformanceObserver((list) => {
      for (const shift of list.getEntries()) {
        if (shift.hadRecentInput) continue;
        if (shift.startTime - last > 1000 || shift.startTime - start > 5000) {
          start = shift.startTime;
          sum = 0;
        }
        state.shifts.push([
          shift.value,
          ...shift.sources.map((s) => [
            s.node?.className?.toString()?.slice(0, 25),
            s.previousRect.y,
            s.currentRect.y,
          ]),
        ]);
        last = shift.startTime;
        sum += shift.value;
        state.cls = Math.max(state.cls, sum);
      }
    }).observe({ type: "layout-shift", buffered: true });
  } else state.cls = null;
  new MutationObserver((records) => {
    if (!state.watch) return;
    for (const r of records)
      for (const n of r.addedNodes)
        if (
          n.nodeType === 1 &&
          (n.matches('[data-ui-skeleton="page"]') || n.querySelector('[data-ui-skeleton="page"]'))
        )
          state.replaced = true;
  }).observe(document, { childList: true, subtree: true });
}
export async function checkStudio(page, { shell = true } = {}) {
  await page.evaluate(async () => {
    for(const weight of [400,700]){
      const faces=await document.fonts.load(weight+' 14px "Product Sans"', "Ámbito 123");
      if(!faces.length || !faces.every(face=>face.status==="loaded" && face.weight===String(weight)))
        throw Error("Missing local Studio font at "+weight);
    }
  });
  assert.deepEqual(await page.evaluate(inspectStudioControls), [], "Studio controls and headings");
  const result = await page.evaluate((shell) => {
    const errors = new Set(),
      main = document.querySelector(shell ? "main#signal-v2-content" : "main");
    if (!main) throw Error("Missing main");
    if (shell) {
      const frame = document.querySelector(".signal-v2-shell");
      if (!frame || getComputedStyle(frame).position !== "fixed") errors.add("shell is not fixed");
      const y = main.scrollTop;
      main.scrollTop = y ? 0 : 10;
      if (main.scrollTop === y) errors.add("main cannot scroll");
      main.scrollTop = y;
    }
    if (main.scrollWidth > main.clientWidth + 1 || document.documentElement.scrollWidth > innerWidth)
      errors.add("horizontal overflow");
    for (const el of main.querySelectorAll("*")) {
      if (el.matches("[data-detail], [data-ui-card], [data-summary], [data-directory]") &&
          !el.closest('[data-ui-scroll="x"]') && el.getBoundingClientRect().right > innerWidth+1)
        errors.add("card extends beyond the viewport");
      if (!el.getClientRects().length || el.closest("svg")) continue;
      if (el.matches(".ui-property__value > .ui-button") &&
          (el.scrollWidth > el.clientWidth + 1 || el.getBoundingClientRect().right > el.parentElement.getBoundingClientRect().right + 1))
        errors.add("property action exceeds its value column");
      const s = getComputedStyle(el);
      const label = el.tagName + "." + String(el.className).slice(0, 42);
      if (
        /auto|scroll/.test(s.overflowX + s.overflowY) &&
        !el.hasAttribute("data-ui-scroll") &&
        !el.matches("textarea")
      )
        errors.add("unmanaged scroll " + label);
      if (
        ![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) &&
        !el.matches("input,textarea,select")
      )
        continue;
      if (!/^["']?Product Sans/.test(s.fontFamily)) errors.add("wrong font " + label);
      if (!["12px", "13px", "14px", "16px", "20px", "26px"].includes(s.fontSize))
        errors.add(s.fontSize + " " + label);
      if (!["400", "700"].includes(s.fontWeight)) errors.add("weight " + s.fontWeight + " " + label);
      if (["rgb(0, 0, 238)", "rgb(0, 0, 255)", "rgb(0, 122, 255)"].includes(s.color))
        errors.add("link blue " + label);
    }
    if (window.studioCheck.replaced) errors.add("filter replaced the page");
    if (window.studioCheck.cls >= 0.02) errors.add("CLS " + JSON.stringify(window.studioCheck.shifts));
    return [...errors];
  }, shell);
  assert.deepEqual(result, []);
}
export async function checkLayer(page, layer, options) {
  await layer.waitFor({ state: "visible" });
  await page.waitForFunction(
    (el) => {
      if (!el?.isConnected) return false;
      const b = el.getBoundingClientRect(),
        top = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2);
      return b.width > 0 && b.height > 0 && top && el.contains(top);
    },
    await layer.elementHandle(),
    { timeout: 3000 },
  );
  await checkStudio(page, options);
}
export async function press(page, control, touch) {
  const target = await control.elementHandle();
  if (touch) await control.tap();
  else await control.click();
  if (!touch)
    assert.equal(
      await target.evaluate(
        (el) =>
          el.matches(":focus") &&
          getComputedStyle(el).outlineStyle !== "none" &&
          getComputedStyle(el).outlineWidth !== "0px",
      ),
      false,
      "pointer focus ring",
    );
}

/** Use the visible destination, including on mobile where its sidebar is collapsed. */
export async function checkBrandHeading(page) {
  const headings = await page.locator("h1").allTextContents();
  assert.equal(await page.locator("main h1").count(), 1, "Expected a single title in main");
  const labels = await page.locator('nav.app-nav a[aria-current="page"]').allTextContents();
  assert.equal(labels.length, 1, "Expected a single active brand destination");
  assert.deepEqual(headings, labels, "Brand page H1 must match its menu label exactly");
}
