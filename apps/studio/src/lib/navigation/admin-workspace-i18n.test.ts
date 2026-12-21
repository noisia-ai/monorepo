import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createTranslator } from "next-intl";
import { knownReportState, registryStates, releaseStates, runStates } from "../data/admin-report-states";

const REQUIRED_PATHS = [
  "SearchSpaces.objective",
  "SearchSpaces.suggestedPurpose",
  "SearchSpaces.purpose",
  "AdminWorkspace.navigation.items.dashboard",
  "AdminWorkspace.navigation.items.corpora",
  "AdminWorkspace.context.items.data",
  "AdminWorkspace.dashboard.priority.workspace_missing",
  "BrandProgress.viewBrief",
  "BrandProgress.viewStudies",
  "AdminWorkspace.data.create.primaryBrand",
  "AdminWorkspace.data.history.counts",
  "AdminWorkspace.reports.preflight.items.population",
  "AdminWorkspace.reports.launch.check",
  "AdminWorkspace.reports.launch.confirm",
  "AdminWorkspace.reports.launch.preflight.authorizationPending",
  "AdminWorkspace.reports.launch.errors.notAuthorized",
  "AdminWorkspace.settings.archive.subtitle",
  "AdminWorkspace.globalSettings.serving.deferred",
  "SignalV2.settings.data.noVisibleSources",
  "SignalV2.settings.profiles.kinds.topic",
  "SignalV2.settings.states.not_available"
] as const;

test("Admin and client-safe Settings contracts are translated in both locales", async () => {
  const locales = await Promise.all(["en-US", "es-MX"].map(async (locale) => ({
    locale,
    messages: JSON.parse(await readFile(
      new URL(`../../../messages/${locale}.json`, import.meta.url),
      "utf8"
    )) as Record<string, unknown>
  })));
  for (const { locale, messages } of locales) {
    for (const path of REQUIRED_PATHS) {
      const value = path.split(".").reduce<unknown>((current, key) => (
        current && typeof current === "object"
          ? (current as Record<string, unknown>)[key]
          : undefined
      ), messages);
      assert.equal(typeof value, "string", `${locale} is missing ${path}`);
      assert.notEqual(value, path, `${locale} renders a raw key for ${path}`);
    }
  }
});

for (const locale of ["en-US","es-MX"] as const) {
  test(locale + " renders every registry, release and strategic run state", async () => {
    const messages = JSON.parse(await readFile(new URL(`../../../messages/${locale}.json`, import.meta.url), "utf8"));
    const search = createTranslator({ locale, messages, namespace: "SearchSpaces", onError(error) { throw error; } });
    assert.match(search("objective", { brand: "Ejemplo" }), /Ejemplo/u);
    assert.notEqual(search("purpose"), search("suggestedPurpose"));
    assert.equal(search("summary",{total:9,withData:9,running:0,waiting:0}),locale==="en-US"?"9 searches · 9 with mentions":"9 búsquedas · 9 con menciones");
    assert.match(search("summary",{total:3,withData:0,running:1,waiting:2}),/3 .* · 1 .* · 2 /u);
    const t = createTranslator({ locale, messages, namespace: "AdminWorkspace", onError(error) { throw error; } });
    for (const state of registryStates) assert.ok(t(`states.${state}`).trim());
    for (const state of new Set([...releaseStates,...runStates])) assert.ok(t(`reports.states.${state}`).trim());
    assert.equal(knownReportState(registryStates, "draft"), "draft");
    assert.equal(knownReportState(runStates, "cancel_requested"), "cancel_requested");
    assert.equal(knownReportState(runStates, "unknown_status"), "not_available");
  });
}
