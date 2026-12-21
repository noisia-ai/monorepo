import { createRequire } from "node:module";
import { resolve, join } from "node:path";
import { mkdir, readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { chromium, webkit } from "playwright";

const studio = resolve("apps/studio"),
  require = createRequire(join(studio, "package.json"));
const out = process.env.RUNNER_TEMP ? resolve(process.env.RUNNER_TEMP, "studio-ui") : resolve(".data", "studio-ui");
await mkdir(out, { recursive: true });
const css = (
  await Promise.all(
    ["app/globals", "app/workspace-shell", "components/ui/tokens", "components/ui/ui"].map(async (n) => {
      const from = join(studio, "src", n + ".css"),
        source = await readFile(from, "utf8");
      return n.endsWith("tokens")
        ? (await require("postcss")([require("@tailwindcss/postcss")({ base: studio })]).process(source, { from })).css
        : source;
    }),
  )
).join("\n");
const bundle = await build({
  bundle: true,
  write: false,
  jsx: "automatic",
  tsconfig: join(studio, "tsconfig.json"),
  define: { "process.env.NODE_ENV": '"production"', "process.env": "{}" },
  plugins: [
    {
      name: "next-image-cjs",
      setup(builder) {
        builder.onResolve({ filter: /^next\/image$/ }, () => ({ path: "image", namespace: "next" }));
        builder.onLoad({ filter: /.*/, namespace: "next" }, () => ({
          resolveDir: studio,
          contents: 'export {Image as default} from "next/dist/client/image-component"',
        }));
      },
    },
  ],
  stdin: {
    resolveDir: studio,
    loader: "tsx",
    contents: `
      import { createRoot } from "react-dom/client";
      import { NextIntlClientProvider } from "next-intl";
      import { UiPage } from "./src/components/ui/primitives/surfaces";
      import { Studies } from "./src/components/brands/Studies";
      import es from "./messages/es-MX.json";
      createRoot(document.getElementById("root")).render(
        <NextIntlClientProvider messages={es} locale="es-MX" timeZone="UTC">
          <UiPage title={es.StudyPages.runs}><Studies mode="runs" workspaceId="demo" /></UiPage>
        </NextIntlClientProvider>
      );
    `,
  },
});
const list = {
  contract_version: "signal-studies-v1",
  workspace_id: "demo",
  can_run: true,
  can_edit: true,
  promotions: [],
  studies: ["completed", "running"].map((status, i) => ({
    id: String(i),
    name: "Preferencias de café en casa frente a las alternativas del mercado ".repeat(3),
    status,
    step: "created",
    created_at: "2026-12-20T12:00:00Z",
    error_code: null,
  })),
};
const measurements = [];
for (const engine of [chromium, webkit]) {
  const browser = await engine.launch();
  try {
    for (const width of [1440, 390]) {
      const page = await browser.newPage({ viewport: { width, height: 900 }, hasTouch: width === 390 });
      page.on("pageerror", console.error);
      await page.route("**/*", (route) => {
        const path = new URL(route.request().url()).pathname;
        if (path === "/")
          return route.fulfill({
            contentType: "text/html",
            body: `<!doctype html><html lang="es-MX"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style><body class="ui-studio"><div class="workspace-shell admin-shell app-shell ui-frame" data-shell="app"><main id="root" class="workspace-shell__main admin-shell__main ui-frame-main"></main></div><script src="/app.js"></script></body></html>`,
          });
        if (path === "/app.js")
          return route.fulfill({ contentType: "text/javascript", body: bundle.outputFiles[0].text });
        if (path === "/api/data-os/signal/demo/studies") return route.fulfill({ json: list });
        if (path === "/fonts/ProductSans-Regular.ttf" || path === "/fonts/ProductSans-Bold.ttf")
          return route.fulfill({ path: join(studio, "public", path) });
        return route.abort();
      });
      await page.goto("https://studio.invalid/");
      const buttons = page.getByRole("button", { name: "Ver resultado", exact: true });
      await buttons.last().waitFor({ timeout: 8000 });
      await page.evaluate(() => document.fonts.ready);
      assert.equal(await buttons.count(), 2);
      assert.ok((await buttons.first().isEnabled()) && (await buttons.last().isDisabled()));
      const lines = await buttons.evaluateAll((nodes) =>
        nodes.map((node) => {
          const text = document.createRange();
          text.selectNodeContents(node);
          return new Set([...text.getClientRects()].map((rect) => Math.round(rect.top))).size;
        }),
      );
      const name = engine.name() + "-" + width;
      await page.screenshot({ path: join(out, "runs-" + name + ".png"), fullPage: true });
      const overflow = await page.evaluate(() =>
        [document.documentElement, document.querySelector("main"), document.querySelector("table").parentElement].some(
          (el) => el.scrollWidth > el.clientWidth + 1,
        ),
      );
      measurements.push({ name, lines, overflow });
      await page.close();
    }
  } finally {
    await browser.close();
  }
}
console.log(measurements);
for (const { name, lines, overflow } of measurements) {
  assert.deepEqual(lines, [1, 1], name);
  assert.equal(overflow, false, name);
}
