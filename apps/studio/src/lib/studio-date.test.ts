import assert from "node:assert/strict";
import test from "node:test";
import { formatStudioDate, studioTimeZone } from "./studio-date";

test("personal settings take precedence over organization and the studio default", () => {
  assert.equal(studioTimeZone({timezone:"Asia/Tokyo"}, "Europe/London"), "Asia/Tokyo");
  assert.equal(studioTimeZone({timezone:"invalid"}, "Europe/London"), "Europe/London");
  assert.equal(studioTimeZone({}, null), "America/Mexico_City");
});

test("server and client render the same calendar day and time across host zones", () => {
  const original = process.env.TZ;
  try {
    for (const host of ["UTC", "America/Los_Angeles", "Asia/Tokyo"]) {
      process.env.TZ = host;
      const options = {locale:"es-MX", timeZone:"America/Mexico_City"};
      assert.equal(formatStudioDate("2026-12-22T03:45:00Z", {...options, style:"datetime"}), "21 dic 2026, 21:45");
      assert.equal(formatStudioDate("2026-12-22", options), "22 dic 2026");
      assert.equal(formatStudioDate("2026-12-22T03:45:00Z", {...options,locale:"en-US"}), "Dec 21, 2026");
    }
  } finally {
    if (original === undefined) delete process.env.TZ;
    else process.env.TZ = original;
  }
});
