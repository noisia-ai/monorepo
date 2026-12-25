import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

import { APP_BRAND_SECTIONS, APP_NEW_BRAND_PATH, isAppBrandSlug } from "./app-navigation";

/**
 * Walks the pages of the single app as they are on disk. A page added later
 * without a guard, or with the guard of another section, fails here.
 */
const APP_DIR = fileURLToPath(new URL("../../app", import.meta.url));
const APP_GROUPS = ["(app)", "(app-brand)", "(app-workspace)"];
const BRAND_PREFIX = "/brands/[slug]";
const GUARD = /\b(requireAppUser|requireTeamUser|requireBrandSection)\(/u;

/** Pages that are not a brand section, and the guard each must call. */
const GLOBAL_PAGES: Record<string, "requireAppUser" | "requireTeamUser"> = {
  "/brands": "requireAppUser",
  "/brief-review/[engagementId]": "requireAppUser",
  "/clients": "requireTeamUser",
  "/clients/[org]": "requireTeamUser",
  "/new/brand": "requireAppUser",
  "/settings": "requireTeamUser",
  "/settings/noisia": "requireTeamUser",
  "/settings/noisia/studies": "requireTeamUser",
  "/settings/noisia/usage": "requireTeamUser",
  "/ui": "requireTeamUser",
  "/ui/study-page": "requireTeamUser",
  "/ui/study": "requireTeamUser",
  "/ui/study-stories/[[...n]]": "requireTeamUser",
  "/team": "requireTeamUser"
};

async function walk(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(entries.map((entry) => {
    const path = join(directory, entry.name);
    return entry.isDirectory() ? walk(path) : Promise.resolve([path]);
  }));
  return nested.flat();
}

async function appFiles() {
  const files = (await Promise.all(APP_GROUPS.map((group) => walk(join(APP_DIR, group))))).flat();
  return Promise.all(files.filter((file) => /\.tsx?$/u.test(file)).map(async (file) => ({
    file,
    /** The address the file serves: route groups do not appear in it. */
    route: `/${relative(APP_DIR, file).split(sep).slice(1, -1).join("/")}`.replace(/\/$/u, "") || "/",
    name: file.split(sep).at(-1)!,
    source: await readFile(file, "utf8")
  })));
}

test("every page of the app calls a guard itself", async () => {
  const pages = (await appFiles()).filter((file) => file.name === "page.tsx");
  assert.ok(pages.length >= 16, `expected the app pages, found ${pages.length}`);
  for (const page of pages) {
    assert.match(page.source, GUARD, `${page.route} has no guard`);
    assert.match(page.source, /export const dynamic = "force-dynamic";/u, `${page.route} must not be cached`);
  }
});

/** Pages under a section that show one item of it. Each guards the section it belongs to. */
const BRAND_DETAIL_PAGES: Record<string, string> = {
  "/settings/studies": "brand-settings",
  "/studies/online": "deliverables",
  "/studies/online/historias/[studyId]": "deliverables",
  "/studies/online/historias/[studyId]/[n]": "deliverables",
  "/studies/[id]": "deliverables",
  "/studies/runs": "deliverables-manage",
  "/studies/manage/review/[analysisId]": "deliverables-manage",
  "/briefs/[engagementId]": "briefs"
};

test("every brand page guards the section of its own address", async () => {
  const pages = (await appFiles()).filter((file) => file.name === "page.tsx" && file.route.startsWith(BRAND_PREFIX));
  const served = new Map(pages.map((page) => [page.route.slice(BRAND_PREFIX.length), page]));
  for (const [path, key] of Object.entries(BRAND_DETAIL_PAGES)) {
    const page = served.get(path);
    assert.ok(page, `no page serves ${path}`);
    assert.ok(page.source.includes(`requireBrandSection(slug, "${key}", searchParams,`), `${page.route} must guard the section ${key}`);
    served.delete(path);
  }
  for (const section of APP_BRAND_SECTIONS) {
    const page = served.get(section.path);
    assert.ok(page, `no page serves the section ${section.key}`);
    assert.ok(
      page.source.includes(`requireBrandSection(slug, "${section.key}", searchParams)`),
      `${page.route} must guard the section ${section.key}`
    );
  }
  assert.deepEqual([...served.keys()].sort(), APP_BRAND_SECTIONS.map((section) => section.path).sort());
});

test("pages outside a brand call the guard of their audience", async () => {
  const pages = (await appFiles()).filter((file) => file.name === "page.tsx" && !file.route.startsWith(BRAND_PREFIX));
  assert.deepEqual(pages.map((page) => page.route).sort(), Object.keys(GLOBAL_PAGES).sort());
  for (const page of pages) {
    assert.ok(page.source.includes(`${GLOBAL_PAGES[page.route]}(`), `${page.route} must call ${GLOBAL_PAGES[page.route]}`);
  }
});

test("a section open to clients never mounts a team screen", async () => {
  const pages = (await appFiles()).filter((file) => file.name === "page.tsx" && file.route.startsWith(BRAND_PREFIX));
  for (const page of pages) {
    const path = page.route.slice(BRAND_PREFIX.length);
    const section = APP_BRAND_SECTIONS.find((item) => item.path === path || item.key === BRAND_DETAIL_PAGES[path])!;
    assert.ok(!page.source.includes("@/app/studio/"), page.route);
    const mountsTeamScreen = page.source.includes("@/components/team-pages/");
    if (section.audience === "everyone") assert.equal(mountsTeamScreen, false, `${page.route} is open to clients`);
  }
});

test("no link of the app prefetches a protected route", async () => {
  const shared = await Promise.all([
    "../../components/workspace/AppShell.tsx",
    "../../components/workspace/AppSidebar.tsx",
    "../../components/brands/AppBrandList.tsx"
  ].map(async (path) => ({ route: path, source: await readFile(new URL(path, import.meta.url), "utf8") })));
  for (const file of [...await appFiles(), ...shared]) {
    for (const tag of file.source.match(/<Link\b[^>]*>/gu) ?? []) {
      assert.ok(tag.includes("prefetch={false}"), `${file.route}: ${tag}`);
    }
  }
});

test("the app adds no middleware", async () => {
  const files = await readdir(fileURLToPath(new URL("../..", import.meta.url)));
  assert.equal(files.some((file) => /^middleware\.[jt]sx?$/u.test(file)), false);
});

test("the listening workspace resolves the workspace again with the session it reads itself", async () => {
  const source = await readFile(new URL("../../components/signal-v2/SignalV2WorkspacePage.tsx", import.meta.url), "utf8");
  const session = source.indexOf("const session = await requirePortalUser(returnPath);");
  const resolve = source.indexOf("await resolveSignalWorkspaceForUser(session.appUser, { workspaceId })");
  const refuse = source.indexOf('if (!workspace || workspace.status !== "active") notFound();');
  // The id a page hands over only says which workspace to ask for: whether this
  // person may see it is decided here, from the session, on every request.
  assert.ok(session > 0 && resolve > session && refuse > resolve);
  assert.equal(source.slice(0, refuse).includes("pool.query"), false);
});

test("no fixed page takes the address of a brand or of a client", async () => {
  const routes = (await appFiles()).filter((file) => file.name === "page.tsx" || file.name === "route.ts").map((file) => file.route);
  for (const [prefix, dynamic] of [["/brands/", "[slug]"], ["/clients/", "[org]"]] as const) {
    const first = new Set(routes.filter((route) => route.startsWith(prefix)).map((route) => route.slice(prefix.length).split("/")[0]!));
    // Under these addresses the first word is always the name of a brand or a client.
    assert.deepEqual([...first], [dynamic], `${prefix} has a fixed page that would hide a ${dynamic} with the same name`);
  }
  assert.equal(isAppBrandSlug("new"), true, "a brand can be called new");
  assert.equal(APP_NEW_BRAND_PATH.startsWith("/brands/"), false);
});

test("expired brand frames defer to each page, preserving its address through refresh and login", async () => {
  const ts = await import("typescript");
  const navigation = await import("./app-navigation");
  const redirects = await import("../auth/redirects");
  const { z } = await import("zod");
  let lifecycle = "refresh_required";
  const bindings: Record<string, unknown> = {
    ...navigation, ...redirects, z, cache: (fn: unknown) => fn,
    resolveAuthenticatedAppSession: async () => ({ session: null, lifecycle }),
    redirect: (to: string) => { throw new Error(to); }
  };
  const load = (source: string) => {
    const api: Record<string, (props: unknown) => Promise<unknown>> = {};
    const js = ts.transpileModule(source, { compilerOptions: {
      module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX
    } }).outputText;
    new Function("require", "exports", js)(() => bindings, api);
    return api;
  };
  for (const file of ["guards", "app-guards"]) Object.assign(bindings,
    load(await readFile(new URL("../auth/"+file+".ts", import.meta.url), "utf8")));
  const files = (await appFiles()).filter(file => file.route.startsWith(BRAND_PREFIX));
  const slug = "synthetic";
  const pages = files.filter(file => file.name === "page.tsx");
  assert.equal(pages.length, APP_BRAND_SECTIONS.length + Object.keys(BRAND_DETAIL_PAGES).length);
  const searchParams = Promise.resolve({ brief: "a+b & c", tag: ["a", "b"], blank: "" });
  for (const page of pages) {
    const params = Object.fromEntries([...page.route.matchAll(/\[(\w+)\]/g)].map(([_, key]) =>
      [key, key === "slug" ? slug : key === "n" ? "1" : "00a00000-0000-4000-8000-000000000001"]));
    const path = page.route.replace(/\[(\w+)\]/g, (_, key) => params[key]!)+"?brief=a%2Bb+%26+c&tag=a&tag=b&blank=";
    const handler = load(page.source).default!;
    for (lifecycle of ["refresh_required", "anonymous"]) {
      const expected = lifecycle === "anonymous" ? redirects.loginPath(path) : redirects.sessionRefreshPath(path);
      await assert.rejects(handler({ params: Promise.resolve(params), searchParams }), (error: Error) => {
        assert.equal(error.message, expected, page.route);
        return true;
      });
      assert.equal(redirects.postLoginPath("noisia_admin", path), path);
    }
  }
  const access = bindings.requireBrandAccess as (slug: string) => Promise<unknown>;
  assert.equal(await access(slug), null, "a layout does not know the requested page or filters");
});
