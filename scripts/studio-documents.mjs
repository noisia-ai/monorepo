import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { readdirSync } from "node:fs";
import { get } from "node:http";
import { createServer } from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import { test } from "node:test";

// Use the compiled router. Never follow a redirect to the identity provider.
const studio = "apps/studio";
const id = "11111111-1111-4111-8111-111111111111";
const documentHeaders = { "sec-fetch-mode": "navigate", "sec-fetch-dest": "document", accept: "text/html" };

async function start(t) {
  const socket = createServer().listen(0, "127.0.0.1");
  await once(socket, "listening");
  const port = String(socket.address().port);
  await new Promise((resolve) => socket.close(resolve));
  const origin = "http://127.0.0.1:" + port;
  const server = spawn(
    process.execPath,
    ["node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1", "-p", port],
    {
      cwd: studio,
      stdio: "ignore",
      env: {
        PATH: process.env.PATH,
        NODE_ENV: "production",
        NEXT_TELEMETRY_DISABLED: "1",
        DATABASE_URL: "postgresql://test@127.0.0.1:1/unused",
        KINDE_ISSUER_URL: "https://127.0.0.1:1",
        KINDE_CLIENT_ID: "synthetic",
        KINDE_CLIENT_SECRET: "synthetic",
        REDIS_URL: "redis://127.0.0.1:1",
        KINDE_POST_LOGIN_ALLOWED_URL_REGEX: "^http://127[.]0[.]0[.]1:" + port + "/",
        KINDE_SITE_URL: origin,
        KINDE_POST_LOGIN_REDIRECT_URL: origin + "/auth/continue",
        KINDE_POST_LOGOUT_REDIRECT_URL: origin,
      },
    },
  );
  t.after(() => server.kill());
  for (let n = 0; n < 120; n++) {
    if (server.exitCode !== null) break;
    if (
      await fetch(origin + "/link-unavailable").then(
        (r) => r.ok,
        () => false,
      )
    )
      return origin;
    await delay(250);
  }
  throw new Error("Local Studio did not start");
}

function request(origin, path, headers = documentHeaders) {
  return new Promise((resolve, reject) => {
    get(origin + path, { headers, timeout: 12000 }, async (res) => {
      const chunks = [];
      for await (const chunk of res) chunks.push(chunk);
      const html = Buffer.concat(chunks).toString();
      const visible = html
        .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, "")
        .replace(/<[^>]+>/g, " ")
        .trim();
      resolve({ status: res.statusCode, headers: res.headers, visible, html });
    })
      .on("error", reject)
      .on("timeout", function () {
        this.destroy(new Error("timeout"));
      });
  });
}

function assertPage(response, path) {
  const { headers, visible } = response;
  assert.match(headers["content-type"] ?? "", /^text\/html/, path);
  assert.ok(visible.length > 5, "Empty page at " + path);
  assert.doesNotMatch(
    visible,
    /digest|stack trace|server error|application error|exception|node_modules|internal_canary|\b[a-f0-9]{8}-[a-f0-9-]{27}\b|\bat .+:\d+:\d+/i,
    path,
  );
}

test(
  "document requests across the compiled route tree never show protocol errors",
  { timeout: 180000 },
  async (t) => {
    const origin = await start(t);
    const files = readdirSync(studio + "/src/app", { recursive: true, encoding: "utf8" }).filter((f) =>
      /\/route\.[jt]sx?$/.test(f),
    );
    const paths = files.map(
      (file) =>
        "/" +
        file
          .replace(/\([^)]+\)\//g, "")
          .replace(/\/route\.[jt]sx?$/, "")
          .replace("[kindeAuth]", "login")
          .replace("[[...path]]", "mentions.csv")
          .replace("[[...rest]]", "invalid")
          .replace(/\[\w+\]/g, id),
    );
    paths.push(
      "/api/auth/logout",
      "/api/auth/register",
      "/api/auth/not-a-method",
      "/api/missing",
      "/portal/missing",
      "/unauthorized",
      "/missing",
    );
    for (const path of paths) {
      const response = await request(origin, path + "?next=internal_canary");
      assert.doesNotMatch(response.headers["content-type"] ?? "", /json/i, path);
      if (response.status >= 300 && response.status < 400) {
        assert.ok(response.headers.location, path);
        assert.ok(/^\/(?:link-unavailable|api\/auth\/)|^https?:\/\//.test(response.headers.location), path);
      } else if (path === "/api/public/openapi.yaml") {
        assert.match(response.headers["content-disposition"], /^attachment/);
      } else assertPage(response, path);
    }
    for (const locale of ["en-US", "es-MX"]) {
      for (const path of ["/api/auth/setup", "/missing", "/unauthorized", "/link-unavailable"]) {
        const response = await request(origin, path + "?id=" + id, {
          accept: "text/html",
          cookie: "noisia_locale=" + locale,
        });
        assertPage(response, path);
        assert.match(
          response.visible,
          locale === "es-MX" ? /Volver a Studio|Cerrar sesión/ : /Back to Studio|Sign out/,
        );
      }
    }
    const api = await request(origin, "/api/auth/setup", { "sec-fetch-mode": "cors", accept: "text/html" });
    assert.equal(api.status, 404);
    assert.deepEqual(JSON.parse(api.html), { error: "not_found" });
    t.diagnostic(paths.length + " navigations plus 8 localized pages and one fetch");
    if (process.env.STUDIO_DOCUMENT_CAPTURE) await capture(origin);
  },
);

async function capture(origin) {
  const { chromium, webkit } = await import("playwright");
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch();
    try {
      for (const width of [1440, 390]) {
        for (const path of ["/missing", "/unauthorized", "/api/auth/setup"]) {
          const page = await browser.newPage({
            viewport: { width, height: 880 },
            hasTouch: width === 390,
            isMobile: width === 390,
          });
          await page.route("**/*", (route) =>
            new URL(route.request().url()).origin === origin ? route.continue() : route.abort(),
          );
          await page
            .context()
            .addCookies([{ name: "noisia_locale", value: width === 390 ? "es-MX" : "en-US", url: origin }]);
          await page.goto(origin + path, { waitUntil: "domcontentloaded" });
          const action = page.getByRole("link");
          await action.waitFor();
          assert.equal(await action.count(), 1);
          await page.screenshot({
            path:
              process.env.STUDIO_DOCUMENT_CAPTURE +
              "/" +
              engine.name() +
              "-" +
              width +
              path.replaceAll("/", "-") +
              ".png",
          });
          assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
          const target = await action.getAttribute("href");
          assert.equal(target, path === "/unauthorized" ? "/api/auth/logout" : "/");
          const sent = page.waitForRequest((req) => new URL(req.url()).pathname === target, { timeout: 6000 });
          await Promise.all([sent, width === 390 ? action.tap() : action.click()]);
          await page.close();
        }
      }
    } finally {
      await browser.close();
    }
  }
}

test("both error boundaries discard the exception, stack, digest and actor", async () => {
  const { build } = await import("esbuild");
  const { createRequire } = await import("node:module");
  const { resolve } = await import("node:path");
  const load = createRequire(resolve(studio, "package.json"));
  const React = load("react");
  const { renderToStaticMarkup } = load("react-dom/server");
  for (const name of ["error", "global-error"]) {
    const result = await build({
      entryPoints: [studio + "/src/app/" + name + ".tsx"],
      platform: "node",
      format: "cjs",
      write: false,
      bundle: true,
      packages: "external",
      tsconfig: studio + "/tsconfig.json",
      jsx: "automatic",
      loader: { ".css": "empty" },
    });
    const mod = { exports: {} };
    const requireModule = (specifier) =>
      specifier === "next-intl"
        ? { useLocale: () => "es-MX" }
        : specifier.startsWith("@phosphor-icons/")
          ? {}
          : load(specifier);
    new Function("require", "module", "exports", result.outputFiles[0].text)(requireModule, mod, mod.exports);
    const error = Object.assign(new Error("internal_canary " + id), { digest: "987654321" });
    const tree = React.createElement(mod.exports.default, { error, reset() {} });
    const html = renderToStaticMarkup(tree);
    assert.doesNotMatch(html, /internal_canary|987654321|11111111-|node_modules|Error:/);
    assert.match(html, /Try again|Reintentar/);
    assert.equal(html.match(/<button\b/g)?.length, 1);
  }
});

test("12 · the online reader and gallery send an image-only source allowlist",async t=>{
  const origin=await start(t);
  for(const path of ["/brands/example/studies/online","/ui/study-page","/ui"]) {
    const response=await request(origin,path);
    assert.equal(response.headers["content-security-policy"],"img-src 'self' data:",path);
  }
});
