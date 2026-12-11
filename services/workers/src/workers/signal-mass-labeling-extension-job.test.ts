import test from "node:test";
import assert from "node:assert/strict";
import { massLabelingExtensionProviderAvailableV2, startMassLabelingExtensionDrainerV2 } from "./signal-mass-labeling-extension-job";

const database = (ready: boolean) => ({ query: async () => ({ rows: [{ ready }] }) }) as never;
const settle = () => new Promise(resolve => setTimeout(resolve, 20));

test("the worker takes every load request that waits, one after another, and a failed one does not stop the next", async () => {
  const outcomes = [{ status: "completed" as const, request_id: "a", error_code: null }, { status: "failed" as const, request_id: "b", error_code: "listening_run_active" },
    { status: "completed" as const, request_id: "c", error_code: null }, { status: "idle" as const }];
  const asked: boolean[] = [];
  const previous = { ...process.env };
  process.env.TYPESAFE_API_KEY = "key-of-the-test"; delete process.env.NOISIA_MASS_LABELING_ENABLED; delete process.env.NOISIA_JEV_PROVIDER_ENABLED;
  try {
    const drainer = startMassLabelingExtensionDrainerV2({ database: database(true), interval_ms: 60_000,
      run: async args => { asked.push(args.provider_available); return outcomes.shift() ?? { status: "idle" }; } });
    await settle(); await drainer.close();
    assert.equal(outcomes.length, 0, "it went on until nothing waited");
    assert.deepEqual(asked, [true, true, true, true], "and said the provider is there, as its own key says");
  } finally { process.env = previous; }
});

test("before the table of requests exists, and with the classification switched off, the worker does nothing", async () => {
  let ran = 0;
  const missing = startMassLabelingExtensionDrainerV2({ database: database(false), interval_ms: 60_000, run: async () => { ran++; return { status: "idle" }; } });
  await settle(); await missing.close();
  const previous = process.env.NOISIA_MASS_LABELING_ENABLED; process.env.NOISIA_MASS_LABELING_ENABLED = "false";
  try {
    const off = startMassLabelingExtensionDrainerV2({ database: database(true), interval_ms: 60_000, run: async () => { ran++; return { status: "idle" }; } });
    await settle(); await off.close();
  } finally { if (previous === undefined) delete process.env.NOISIA_MASS_LABELING_ENABLED; else process.env.NOISIA_MASS_LABELING_ENABLED = previous; }
  assert.equal(ran, 0);
});

test("the worker says the provider is there only with its key, and with neither switch off", () => {
  assert.equal(massLabelingExtensionProviderAvailableV2({ TYPESAFE_API_KEY: "k" }), true);
  assert.equal(massLabelingExtensionProviderAvailableV2({ TYPESAFE_API_KEY: " " }), false);
  assert.equal(massLabelingExtensionProviderAvailableV2({}), false);
  assert.equal(massLabelingExtensionProviderAvailableV2({ TYPESAFE_API_KEY: "k", NOISIA_JEV_PROVIDER_ENABLED: "false" }), false);
  assert.equal(massLabelingExtensionProviderAvailableV2({ TYPESAFE_API_KEY: "k", NOISIA_MASS_LABELING_ENABLED: "false" }), false);
});
