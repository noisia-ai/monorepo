import test from "node:test";
import { existsSync } from "node:fs";
import assert from "node:assert/strict";
import { chromium, webkit } from "playwright";
import { frameStats } from "./metrics/frames.mjs";
import { gallery, settled } from "./stories.mjs";

const engines = process.env.STUDIO_BROWSER ? [process.env.STUDIO_BROWSER] : ["chromium", "webkit"];
for (const engine of engines) test(engine + " 30 story snaps at 390", async t => {
  // Hosted Linux runners can expose /dev/dri even with emulated GL. Its first
  // SVG paint stalls WebKit. Use Skia's CPU backend for these benchmarks.
  const cpu = engine === "webkit" && process.platform === "linux" &&
    (process.env.GITHUB_ACTIONS === "true" || !existsSync("/dev/dri"));
  const browser = await (engine === "webkit" ? webkit : chromium).launch(cpu ? {
    env: { ...process.env, WEBKIT_SKIA_ENABLE_CPU_RENDERING: "1" },
  } : {});
  try {
    const page = await gallery(t, browser);
    await settled(page, 0);
    await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
    const cdp = engine === "chromium" ? await page.context().newCDPSession(page) : null;
    async function memory() {
      if (cdp) await cdp.send("HeapProfiler.collectGarbage");
      return {
        nodes: await page.evaluate(() => document.querySelectorAll("*").length),
        heap: cdp ? (await cdp.send("Runtime.getHeapUsage")).usedSize : null,
      };
    }
    await page.evaluate(() => {
      const root = document.querySelector(".ui-story-player");
      window.stats = { frames: [], peaks: [], maxLive: 0, violations: [] };
      const sample = () => {
        const active = Number(root.dataset.active);
        const live = Array.from(root.querySelectorAll("[_echarts_instance_]")).filter(n => n.getAttribute("_echarts_instance_"));
        const slots = [...root.querySelectorAll("article[data-slot]")];
        const visible = slots[active].querySelectorAll('[data-story-plot] [data-study-chart]').length;
        for (const poster of root.querySelectorAll('article[aria-hidden=true] [data-story-plot]')) {
          if (!poster.querySelector('img[src^="data:image/svg+xml"]')) window.stats.violations.push("missing poster");
        }
        window.stats.maxLive = Math.max(window.stats.maxLive, live.length);
        if (live.length > visible || live.some(n => !slots[active].contains(n))) window.stats.violations.push("instance outside active scene");
        if (slots.some((slot, i) => Math.abs(i - active) > 1 && slot.childElementCount)) window.stats.violations.push("distant stage at " + active);
      };
      new MutationObserver(sample).observe(root, { subtree: true, childList: true, attributes: true,
        attributeFilter: ["_echarts_instance_", "data-active", "data-scene"] });
      window.snap = (index, dy, keyboard) => {
        const node = root.querySelector(".ui-story-scroll");
        return new Promise((resolve, reject) => {
          const offset = window.stats.frames.length;
          let last, stable = 0;
          function tick(now) {
            sample();
            if (last !== undefined) window.stats.frames.push(now - last);
            last = now;
            const atTarget = Math.abs(node.scrollTop - index * node.clientHeight) < 1 && Number(root.dataset.active) === index;
            stable = atTarget ? stable + 1 : 0;
            if (stable === 3) {
              clearTimeout(timer);
              window.stats.peaks.push({ index, dy, keyboard, ms: Math.max(...window.stats.frames.slice(offset)) });
              resolve();
            }
            else requestAnimationFrame(tick);
          }
          const timer = setTimeout(() => reject(Error(JSON.stringify({ index, keyboard, active: root.dataset.active,
            height: node.clientHeight, top: node.scrollTop, frames: window.stats.frames.length }))), 5000);
          requestAnimationFrame(now => {
            last = now;
            if (keyboard) node.dispatchEvent(new KeyboardEvent("keydown", { key: dy > 0 ? "PageDown" : "PageUp", bubbles: true, cancelable: true }));
            else node.scrollBy({ top: dy * node.clientHeight, behavior: "smooth" });
            requestAnimationFrame(tick);
          });
        });
      };
    });
    const drawn = new Set();
    let count = 0, down = 0, baseline, final;
    // Enter each walk from the index. The first starts at the heatmap and goes up
    // twice, so both heap readings follow the same snap from line to diverging.
    for (const walk of [[-2, 4, -1, 1], [6, -2, 2], [5, -3, 2, -2]]) {
      let active = count === 0 ? 4 : 0;
      await page.locator(".ui-story-bar button").click();
      await page.locator("dialog[open]").getByRole("button", { name: active ? /^5\./ : /^1\./ }).click();
      await settled(page, active);
      if (active) await page.locator('[data-study-chart="heatmap"] svg text').first().waitFor();
      for (const dy of walk.flatMap(n => Array(Math.abs(n)).fill(Math.sign(n)))) {
        if (dy > 0) down++;
        active += dy;
        await page.evaluate(args => window.snap(...args), [active, dy, count % 2 === 0]);
        count++;
        if (active >= 1 && active <= 4) {
          const chart = page.locator('article[aria-hidden=false] [data-study-chart]');
          await chart.locator('[_echarts_instance_] svg text').first().waitFor();
          drawn.add(await chart.getAttribute("data-study-chart"));
        }
        if (count === 2 || count === 30) {
          assert.equal(active, 2);
          await page.waitForTimeout(1200);
          if (count === 2) baseline = await memory(); else final = await memory();
        }
      }
    }
    const { frames, peaks, maxLive, violations } = await page.evaluate(() => window.stats);
    const stats = frameStats(engine, frames, cpu && process.env.GITHUB_ACTIONS === "true");
    console.log(JSON.stringify({ engine, cpu, count, down, frames: frames.length, ...stats, maxLive, baseline, final,
      peaks: peaks.filter(p => p.ms > 34) }));
    assert.equal(peaks.length, 30);
    assert.equal(count, 30);
    assert.equal(down, 20);
    assert.deepEqual(violations, []);
    assert.equal(maxLive, 1);
    assert.deepEqual([...drawn].sort(), ["bar", "diverging", "heatmap", "line"]);
    assert.ok(stats.smooth, JSON.stringify(stats));
    assert.ok(Math.abs(final.nodes / baseline.nodes - 1) <= 0.1);
    if (cdp) assert.ok(final.heap <= baseline.heap * 1.15);
  } finally { await browser.close(); }
});
