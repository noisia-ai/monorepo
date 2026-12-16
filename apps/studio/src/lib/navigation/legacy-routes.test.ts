import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import {spawnSync} from "node:child_process";
import { pathToFileURL } from "node:url";

import { APP_BRAND_SECTIONS } from "./app-navigation";
import {
  appBrandPathWithSearch,
  appSectionForLegacySignalWorkspace,
  appSectionForLegacyStudioBrand
} from "./legacy-routes";

const APP_DIR = path.resolve(import.meta.dirname, "../../app");

test("each old Studio brand screen with a home in the app points to it", () => {
  assert.equal(appSectionForLegacyStudioBrand(""), "overview");
  assert.equal(appSectionForLegacyStudioBrand("/"), "overview");
  assert.equal(appSectionForLegacyStudioBrand("/data"), "sources");
  assert.equal(appSectionForLegacyStudioBrand("/data/"), "sources");
  assert.equal(appSectionForLegacyStudioBrand("/data/mentions"), "sources-mentions");
  assert.equal(appSectionForLegacyStudioBrand("/topics"), "knowledge-setup");
  assert.equal(appSectionForLegacyStudioBrand("/reports"), "deliverables-manage");
  assert.equal(appSectionForLegacyStudioBrand("/settings"), "brand-settings");
  assert.equal(appSectionForLegacyStudioBrand("/brand-os"), "brand-context");
});

test("unmapped Studio paths fall back to the brand through the wildcard", () => {
  for (const rest of ["/edit", "/data/review", "/data/discovery-review", "/reports/runs/abc", "/constructor", "/__proto__"]) {
    assert.equal(appSectionForLegacyStudioBrand(rest), null, rest);
  }
});

test("each old Signal workspace screen points to its section", () => {
  assert.equal(appSectionForLegacySignalWorkspace(""), "knowledge");
  assert.equal(appSectionForLegacySignalWorkspace("/mentions"), "knowledge-mentions");
  assert.equal(appSectionForLegacySignalWorkspace("/topics-narratives"), "knowledge-topics");
  assert.equal(appSectionForLegacySignalWorkspace("/reports/triggers-barriers"), "deliverables");
  assert.equal(appSectionForLegacySignalWorkspace("/manage/topics"), "knowledge-setup");
  assert.equal(appSectionForLegacySignalWorkspace("/manage/data"), "sources");
  assert.equal(appSectionForLegacySignalWorkspace("/manage/brand-os"), "brand-context");
  assert.equal(appSectionForLegacySignalWorkspace("/settings"), null);
  assert.equal(appSectionForLegacySignalWorkspace("/deck"), null);
});

test("the query the visitor arrived with is kept", () => {
  assert.equal(appBrandPathWithSearch("air-fryer", "overview"), "/brands/air-fryer");
  assert.equal(
    appBrandPathWithSearch("air-fryer", "knowledge-mentions", { start: "2026-01-01", source: ["x", "tiktok"], empty: undefined }),
    "/brands/air-fryer/listening/mentions?start=2026-01-01&source=x&source=tiktok"
  );
});

test("old Studio pages are gone and every destination still exists", () => {
  const sections = new Map(APP_BRAND_SECTIONS.map((section) => [section.key, section]));
  const studio = ["", "/data", "/data/mentions", "/topics", "/reports", "/settings", "/brand-os"];
  for (const rest of studio) {
    assert.ok(!existsSync(path.join(APP_DIR, "studio/brands/[id]", rest, "page.tsx")), `studio ${rest}`);
    const key = appSectionForLegacyStudioBrand(rest);
    assert.ok(key && sections.has(key), rest);
  }
  const signal = ["", "/mentions", "/topics-narratives", "/reports/triggers-barriers", "/manage/topics", "/manage/data", "/manage/brand-os"];
  for (const rest of signal) {
    assert.ok(existsSync(path.join(APP_DIR, "signal/[outputId]", rest, "page.tsx")), `signal ${rest}`);
    const key = appSectionForLegacySignalWorkspace(rest);
    assert.ok(key && sections.has(key), rest);
  }
});

test("the config forwards exactly the old Studio screens that have a home in the app", async () => {
  const configFile = pathToFileURL(path.resolve(import.meta.dirname, "../../../next.config.mjs")).href;
  const { default: nextConfig, LEGACY_STUDIO_BRAND_SCREENS } = await import(configFile) as {
    default: (phase:string)=>{ redirects?: () => Promise<Array<{ destination: string; permanent: boolean; source: string }>> };
    LEGACY_STUDIO_BRAND_SCREENS: string[];
  };
  for (const rest of LEGACY_STUDIO_BRAND_SCREENS) {
    assert.ok(appSectionForLegacyStudioBrand(rest), rest);
  }
  for (const rest of ["/edit", "/data/review", "/data/discovery-review"]) {
    assert.equal(LEGACY_STUDIO_BRAND_SCREENS.includes(rest), false, rest);
  }
  const rules = await nextConfig("phase-production-build").redirects?.();
  const redirects = rules?.filter(rule => !rule.permanent);
  const aliases = rules?.filter(rule => rule.permanent && rule.source.startsWith("/brands/"));
  assert.equal(aliases?.length, 11);
  for (const alias of aliases ?? []) {
    assert.ok(APP_BRAND_SECTIONS.some(section => alias.destination === "/brands/:slug" + section.path));
    assert.ok(alias.source.startsWith("/brands/:slug/"));
    assert.ok(!alias.destination.includes("?"));
  }
  assert.equal(redirects?.length, 8);
  for (const rule of redirects ?? []) {
    assert.match(rule.source, /^\/studio\/brands\/:id\(/u);
    assert.match(rule.destination, /^\/go\/brand\/:id/u);
    assert.equal(rule.permanent, false);
  }
  // `/studio/brands/new` is a word, not an id, so it is never forwarded.
  const id = /:id\((.+?)\)(?:\/|$)/u.exec(redirects?.[0]?.source ?? "")?.[1];
  assert.ok(id);
  assert.equal(new RegExp(`^${id}$`, "u").test("new"), false);
  assert.equal(new RegExp(`^${id}$`, "u").test("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"), true);
});

test("the forwarding address answers only to the team, and checks before it looks the brand up", () => {
  const source = readFileSync(path.join(APP_DIR, "go/brand/[id]/[[...rest]]/route.ts"), "utf8");
  const guard = source.indexOf("await requireTeamUser(");
  const lookup = source.indexOf("await loadAppBrandSlugById(");
  assert.ok(guard > 0 && lookup > guard);
  assert.match(source, /export const dynamic = "force-dynamic"/u);
  assert.equal(/export async function (POST|PUT|PATCH|DELETE)/u.test(source), false);
});

test("Studio has no outgoing links to the retired admin",()=>{
  const root=path.join(APP_DIR,"..");
  const broken:string[]=[];
  for(const file of readdirSync(root,{recursive:true,encoding:"utf8"})){
    if (!/\.[jt]sx?$/u.test(file) || file.includes(".test.") || file==="lib/navigation/legacy-routes.ts")continue;
    if (/\/studio\//u.test(readFileSync(path.join(root,file),"utf8")))broken.push(file);
  }
  assert.deepEqual(broken,[]);
});

test("Studio requires runtime configuration at production start only",()=>{
  const config=pathToFileURL(path.resolve(import.meta.dirname,"../../../next.config.mjs")).href;
  const child=spawnSync(process.execPath,["--input-type=module","-e",`
    import getConfig from ${JSON.stringify(config)};
    getConfig("phase-production-build");
    getConfig("phase-development-server");
    console.log("built");
    getConfig("phase-production-server");
  `],{encoding:"utf8",env:{NODE_ENV:"production",KINDE_CLIENT_SECRET:"synthetic-private"}});
  assert.match(child.stdout,/built/);
  assert.notEqual(child.status,0);
  assert.match(child.stderr,/DATABASE_URL.*REDIS_URL.*KINDE_CLIENT_ID/);
  assert.doesNotMatch(child.stderr,/RESEND_API_KEY|RESEND_FROM_EMAIL|synthetic-private/);
});
