import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  APP_BRAND_SECTIONS,
  activeAppNavigationKey,
  appBrandPath,
  appHomePath,
  clientBrandDestination,
  isCurrentAppNavigationPath,
  appSessionAudience,
  buildAppNavigation,
  canOpenAppBrandSection,
  isAppBrandSlug
} from "./app-navigation";

const brand = { slug: "air-fryer", name: "Air Fryer" };
const CLIENT_SECTIONS = ["knowledge", "knowledge-topics", "knowledge-mentions", "boards", "deliverables"];

test("brief navigation is limited to managers and client administrators", () => {
  for (const role of ["noisia_admin", "analyst"]) {
    const navigation = buildAppNavigation({ role, brand });
    assert.equal(navigation?.audience, "team");
    assert.deepEqual(
      navigation?.brand?.items.map((item) => item.key),
      APP_BRAND_SECTIONS.filter(s => s.key !== "deliverables-manage" && (role!=="analyst"||s.key!=="briefs")).map((section) => section.key)
    );
  }
  for (const role of ["client_admin", "client_viewer"]) {
    const navigation = buildAppNavigation({ role, brand });
    assert.equal(navigation?.audience, "client");
    assert.deepEqual(navigation?.brand?.items.map((item) => item.key), role==="client_admin"?["briefs",...CLIENT_SECTIONS]:CLIENT_SECTIONS);
    assert.deepEqual(navigation?.global.map((item) => item.key), ["brands"]);
  }
});

test("only managers can open brief editing",()=>{
  for(const role of ["client_viewer","analyst","ux_data_specialist"])assert.equal(canOpenAppBrandSection(role,"briefs"),false);
  for(const role of ["client_admin","noisia_admin","insights_manager"])assert.equal(canOpenAppBrandSection(role,"briefs"),true);
});

test("only a Noisia admin gets the team page", () => {
  const keys = (role: string) => buildAppNavigation({ role })?.global.map((item) => item.key);
  assert.deepEqual(keys("noisia_admin"), ["clients", "brands", "team", "settings"]);
  assert.deepEqual(keys("analyst"), ["clients", "brands", "settings"]);
});

test("an unknown role gets no navigation and opens no section", () => {
  assert.equal(buildAppNavigation({ role: "stranger", brand }), null);
  for (const section of APP_BRAND_SECTIONS) {
    assert.equal(canOpenAppBrandSection("stranger", section.key), false);
  }
});

test("the sidebar and the guard agree on every section", () => {
  for (const role of ["noisia_admin", "analyst", "client_admin", "client_viewer"]) {
    const shown = new Set(buildAppNavigation({ role, brand })?.brand?.items.map((item) => item.key));
    for (const section of APP_BRAND_SECTIONS) {
      assert.equal(shown.has(section.key) || (section.key === "deliverables-manage" && !role.startsWith("client")), canOpenAppBrandSection(role, section.key), `${role} ${section.key}`);
    }
  }
});

test("a session whose role and user type disagree has no audience", () => {
  assert.equal(appSessionAudience({ primaryRole: "noisia_admin", userType: "noisia_internal" }), "team");
  assert.equal(appSessionAudience({ primaryRole: "client_viewer", userType: "client" }), "client");
  assert.equal(appSessionAudience({ primaryRole: "client_viewer", userType: "noisia_internal" }), null);
  assert.equal(appSessionAudience({ primaryRole: "noisia_admin", userType: "client" }), null);
  assert.equal(appSessionAudience({ primaryRole: "stranger", userType: "client" }), null);
});

test("addresses use the brand slug and the home depends on the audience", () => {
  assert.equal(appBrandPath("air-fryer"), "/brands/air-fryer");
  assert.equal(appBrandPath("air-fryer", "knowledge-topics"), "/brands/air-fryer/listening/topics");
  assert.equal(appHomePath("analyst"), "/clients");
  assert.equal(appHomePath("client_admin"), "/brands");
  assert.equal(isAppBrandSlug("air-fryer"), true);
  for (const value of ["", "Air-Fryer", "air_fryer", "air--fryer", "../studio", "a".repeat(81)]) {
    assert.equal(isAppBrandSlug(value), false, value);
  }
});

test("the active item is the most specific one", () => {
  const items = buildAppNavigation({ role: "analyst", brand })!.brand!.items;
  assert.equal(activeAppNavigationKey(items, "/brands/air-fryer"), "overview");
  assert.equal(activeAppNavigationKey(items, "/brands/air-fryer/listening"), "knowledge");
  assert.equal(activeAppNavigationKey(items, "/brands/air-fryer/listening/topics"), "knowledge-topics");
  assert.equal(activeAppNavigationKey(items, "/brands/air-fryer/settings/profile"), "brand-context");
  assert.equal(activeAppNavigationKey(items, "/brands/air-fryer/settings/studies"), "brand-settings");
  assert.equal(activeAppNavigationKey(items, "/brands/other"), null);
});

test("every navigation label exists in both languages with the same keys", async () => {
  const [english, spanish] = await Promise.all(["en-US", "es-MX"].map(async (locale) => (
    JSON.parse(await readFile(new URL(`../../../messages/${locale}.json`, import.meta.url), "utf8")).App
  )));
  assert.deepEqual(keyPaths(english), keyPaths(spanish));
  for (const messages of [english, spanish]) {
    for (const section of APP_BRAND_SECTIONS) {
      assert.equal(typeof messages.nav.brand[section.key], "string", section.key);
    }
    for (const key of ["clients", "brands", "team", "settings"]) {
      assert.equal(typeof messages.nav.global[key], "string", key);
    }
  }
});

function keyPaths(value: unknown, prefix = ""): string[] {
  if (!value || typeof value !== "object") return [prefix];
  return Object.entries(value).flatMap(([key, child]) => keyPaths(child, prefix ? `${prefix}.${key}` : key)).sort();
}

test("a link is the current page only on its own address, not on a page under it", () => {
  assert.equal(isCurrentAppNavigationPath("/brands", "/brands"), true);
  assert.equal(isCurrentAppNavigationPath("/brands", "/brands/"), true);
  assert.equal(isCurrentAppNavigationPath("/brands", "/brands/air-fryer"), false);
  assert.equal(isCurrentAppNavigationPath("/clients", "/clients/kitchen-co"), false);
  assert.equal(isCurrentAppNavigationPath("/brands/air-fryer", "/brands/air-fryer/sources"), false);
  // The sidebar still highlights the parent, so the person sees where they are.
  assert.equal(activeAppNavigationKey([{ key: "brands", href: "/brands" }], "/brands/air-fryer"), "brands");
});

test("only one accessible brand bypasses the list and opens its overview", () => {
  assert.equal(clientBrandDestination([]),null);
  assert.equal(clientBrandDestination([brand]),"/brands/air-fryer/listening");
  assert.equal(clientBrandDestination([brand,{slug:"other"}]),null);
  assert.equal(clientBrandDestination([{slug:"../team"}]),null);
});
