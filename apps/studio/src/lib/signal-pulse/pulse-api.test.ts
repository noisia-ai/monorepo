import assert from "node:assert/strict";
import test from "node:test";
import { isSignalPulseOutput, sanitizePulseChartRefsForVisibility, sanitizePulsePeriodsForVisibility } from "./pulse-api";
import { resolveSignalPulseVisibility } from "./runtime-contracts";

test("only Signal Pulse outputs match the Pulse reader", () => {
  const output = { id: "sample", title: null, headline: null, summary: null, payload: {},
    methodologySlug: "signal-pulse", kind: "signal_pulse" };
  assert.equal(isSignalPulseOutput(output), true);
  assert.equal(isSignalPulseOutput({ ...output, kind: "signal" }), false);
  assert.equal(isSignalPulseOutput({ ...output, methodologySlug: "other" }), false);
});

test("published periods and charts still respect the reader's paid coverage permission", () => {
  const client = resolveSignalPulseVisibility({ isInternalUser: false, config: { show_paid_organic: false } });
  const team = resolveSignalPulseVisibility({ isInternalUser: true });
  const rows = [{ coverage: { conversation: 100, spend: 5, impressions: 2, performance: 1, clicks: 3, conversions: 1 } }];
  const charts = { coverage: { rows }, paid_campaign_alignment: {}, other: {} };
  const visible = [{ coverage: { conversation: 100 } }];
  assert.deepEqual(sanitizePulsePeriodsForVisibility(rows, client), visible);
  assert.deepEqual(sanitizePulseChartRefsForVisibility(charts, client), { coverage: { rows: visible }, other: {} });
  assert.deepEqual(sanitizePulsePeriodsForVisibility(rows, team), rows);
  assert.deepEqual(sanitizePulseChartRefsForVisibility(charts, team), charts);
  assert.equal(rows[0]?.coverage.spend, 5);
});
