import assert from "node:assert/strict";
import { setImmediate } from "node:timers/promises";
import test, { type TestContext } from "node:test";
import { chromium, type Browser, type LaunchOptions } from "playwright";
import { withStudyPage } from "./chromium";
import { documentPolicy } from "./policy";

const html = '<!doctype html><html lang="es-MX"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="'+documentPolicy+'"><meta name="viewport" content="width=device-width"><style></style></head><body></body></html>';

function browsers(t: TestContext, stallSetup = false) {
  const state = { live: 0, peak: 0, closed: 0, launches: [] as LaunchOptions[] };
  t.mock.method(chromium, "launch", async (options: LaunchOptions) => {
    state.launches.push(options);
    state.peak = Math.max(state.peak, ++state.live);
    return {
      newPage: async () => ({
        route: async () => {}, setContent: async () => {}, evaluate: async () => stallSetup ? new Promise(() => {}) : undefined,
        pdf: () => new Promise(() => {}),
      }),
      close: async () => { state.closed++; state.live--; },
    } as unknown as Browser;
  });
  return state;
}

test("Chromium limits concurrent exports and returns permits on failure", async t => {
  const state = browsers(t);
  let resume!: () => void;
  const gate = new Promise<void>(resolve => { resume = resolve; });
  const jobs = Array.from({ length: 5 }, (_, i) => withStudyPage(html, async () => {
    await gate;
    if (!i) throw Error("inspection failed");
    return i;
  }));
  await setImmediate();
  const running = state.live;
  resume();
  const results = await Promise.allSettled(jobs);
  assert.equal(results.filter(r => r.status === "fulfilled").length, 4);
  assert.equal(state.closed, 5);
  assert.ok(running >= 1 && state.peak <= 2, "peak Chromium count: "+state.peak);
});

test("Chromium launch has an explicit finite deadline", async t => {
  const state = browsers(t);
  await withStudyPage(html, async () => {});
  const timeout = state.launches[0]?.timeout ?? 0;
  assert.ok(timeout > 0 && timeout <= 60_000);
});

for (const step of ["evaluate", "pdf"]) test("Chromium closes even on a stalled " + step, async t => {
  const state = browsers(t, step === "evaluate");
  t.mock.timers.enable({apis:["setTimeout"]});
  const result = assert.rejects(withStudyPage(html, page => page.pdf()), /study_render_timeout/);
  await setImmediate();
  t.mock.timers.tick(59_999);
  assert.equal(state.closed, 0);
  t.mock.timers.tick(1);
  await setImmediate();
  assert.equal(state.closed, 1);
  await result;
  assert.equal(state.live, 0);
});

for (const markup of [
  '<meta http-equiv=refresh content="0">',
  '<MeTa content="0" http-equiv = "ReFrEsH">',
  '<meta http-equiv="re&#102;resh" content="0">',
  '<link rel="preload">', '<IFRAME srcdoc="text"></IFRAME>',
  '<object data="test"></object>', '<svg><use xlink:href="#local"/></svg>',
]) test("Chromium rejects before launch · "+markup, async t => {
  const state = browsers(t);
  await assert.rejects(withStudyPage(html.replace("</head>",markup+"</head>"), async () => {}), /unsealed_study_document/);
  assert.equal(state.launches.length, 0);
});
