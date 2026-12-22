import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { chromium } from "playwright";
import { fixture } from "../study-agent/eval";
import { designFixture } from "../study-agent/design-fixture";
import { syntheticDocument, syntheticResolvedPage } from "../study-spec/fixtures";
import { gatesFor } from "./gates";
import { sealedTheme } from "./preview";

// Load the real entry point with isolated providers, in this test process only.
// No Next request, network, database credentials or paid clients are required.
const load = createRequire(import.meta.url);
function isolated<T>(entry: string, overrides: Record<string, Record<string, unknown>>): T {
  const original = new Map<string, NodeJS.Module | undefined>();
  try {
    for (const path of [entry, "./preview", ...Object.keys(overrides)]) {
      const key = load.resolve(path);
      original.set(key, load.cache[key]);
      if (path === entry || path === "./preview") delete load.cache[key];
      else load.cache[key] = { exports: overrides[path], loaded: true } as NodeJS.Module;
    }
    return load(entry);
  } finally {
    for (const [key, previous] of original) {
      if (previous) load.cache[key] = previous;
      else delete load.cache[key];
    }
  }
}

test("publish harvests once after done and never after failed or changed publication", async () => {
  const events: string[] = [];
  let result: { kind: string } | null = null,
    changed = false,
    unavailable = false;
  const ctx = { database: {}, scope: { studyId: "study", workspaceId: "workspace" } } as Parameters<
    typeof import("../study-agent/publish").publish
  >[0];
  const { doc: document, src: example } = designFixture(fixture());
  const { publish } = isolated<typeof import("../study-agent/publish")>("../study-agent/publish", {
    "@noisia/db/study-book/composition-revisions": {
      revisionStore: () => ({ read: async () => ({ id: "rev", revision: 1, document }) }),
    },
    "@noisia/db/study-book/composition-units": {
      ledger: () => ({ state: async () => [{ name: "listo", status: "done" }] }),
    },
    "@noisia/db/study-publication": {
      studyPublication: async () => {
        events.push("publish");
        return result;
      },
    },
    "../study-data/refresh": { refresh: async () => (changed ? [{ slides: ["s01"] }] : []) },
    "../study-agent/compose": { scope: () => ({ study: "study" }), sources: async () => example },
    "../study-agent/render": {
      posters: (_: unknown, stories: unknown) => stories,
      visualChecks: async () => [],
      exporters: () => ({ exportStudyPdf: async () => Buffer.alloc(0), exportStudyPptx: async () => Buffer.alloc(0) }),
    },
    "../study-agent/reviewer": {
      review: async () => [],
      blocking: () => false,
      advisory: (run: () => unknown) => run(),
    },
    "./harvest": {
      harvest: async (pool: unknown, scope: unknown, doc: unknown) => {
        assert.equal(pool, ctx.database);
        assert.equal(scope, ctx.scope);
        assert.deepEqual(doc, document);
        events.push("harvest");
        if (unavailable) throw Error("temporary failure");
      },
    },
  });
  changed = true;
  assert.equal((await publish(ctx, "rev")).kind, "changed");
  changed = false;
  await assert.rejects(publish(ctx, "rev"), /revision_cambio/);
  assert.deepEqual(events, ["publish"]);
  result = { kind: "done" };
  assert.equal((await publish(ctx, "rev")).kind, "done");
  assert.deepEqual(events, ["publish", "publish", "harvest"]);
  unavailable = true;
  assert.equal((await publish(ctx, "rev")).kind, "done");
  assert.deepEqual(events.slice(3), ["publish", "harvest"]);
});

test("empty historical example falls back to rule text", () => {
  const gate = gatesFor([
    {
      id: "max_laminas",
      layer: "marca",
      status: "aprobada",
      text: "Máximo de 2 láminas",
      example: "",
      check: { kind: "limit", params: { max: 2 } },
    },
  ])[0]!;
  assert.equal(gate({ document: syntheticDocument, role: "team" })[0]!.arreglo, "Máximo de 2 láminas");
});

for (const [width, height, output] of [
  [0, 10, "data:,"],
  [10, 0, "data:,"],
  [12, 12, "data:image/jpeg;base64,eA=="],
  [12, 12, "data:image/png;base64,eA=="],
] as const) {
  test("theme excludes logos with invalid dimensions or bytes " + width + "x" + height + " " + output, async (t) => {
    // Evaluate the browser callback against a synthetic canvas.
    const page = {
      route: async () => {},
      setContent: async () => {},
      evaluate: async (fn: (src: string) => Promise<string>, src: string) => {
        if (src === undefined) return;
        const mockImage = class {
          naturalWidth = width;
          naturalHeight = height;
          async decode() {}
        };
        const mockDocument = {
          createElement: () => ({ getContext: () => ({ drawImage() {} }), toDataURL: () => output }),
        };
        const saved = {
          Image: Object.getOwnPropertyDescriptor(globalThis, "Image"),
          document: Object.getOwnPropertyDescriptor(globalThis, "document"),
        };
        try {
          Object.assign(globalThis, { Image: mockImage, document: mockDocument });
          return await fn(src);
        } finally {
          for (const [key, desc] of Object.entries(saved))
            if (desc) Object.defineProperty(globalThis, key, desc);
            else Reflect.deleteProperty(globalThis, key);
        }
      },
    };
    t.mock.method(chromium, "launch", async () => ({ newPage: async () => page, close: async () => {} }));
    const pool = {
      connect: async () => ({
        release() {},
        query: async (q: string) => {
          if (q.includes("FROM users")) return { rowCount: 1, rows: [{ primary_role: "noisia_admin" }] };
          if (q.includes("FROM brand_logo_assets"))
            return {
              rows: [
                { file: Buffer.from(`<svg id="case-${width}-${height}-${output.length}"/>`), hash: "0123456789ab" },
              ],
            };
          return { rowCount: 1, rows: [] };
        },
      }),
    } as unknown as Parameters<typeof sealedTheme>[0];
    const result = await sealedTheme(
      pool,
      { organizationId: "org", brandId: "brand", actorId: "team" },
      {
        ...syntheticResolvedPage.theme,
        logo: "a_0123456789ab",
      },
    );
    assert.equal(result.theme.logo, "ninguno");
    assert.equal(result.logoUnavailable, true);
  });
}

function settings(renderPage: () => Promise<unknown>) {
  const { act } = isolated<typeof import("./settings")>("./settings", {
    "./config-agent": {
      suggestStyle: async (_: unknown, _rows: unknown, layer: string, request: string) => ({
        capa: layer,
        explicacion: request,
        cambios: { tokens: { firma: request } },
        ejemplos: [],
        preview: { theme: { ...syntheticResolvedPage.theme, firma: request } },
      }),
    },
    "../study-agent/render": { renderPage },
  });
  const pool = {
    connect: async () => ({
      release() {},
      query: async (q: string) => {
        if (q.includes("FROM users")) return { rowCount: 1, rows: [{ primary_role: "noisia_admin" }] };
        if (q.includes("pg_try_advisory")) return { rowCount: 1, rows: [{ locked: true }] };
        return { rowCount: 1, rows: [] };
      },
    }),
  } as unknown as Parameters<typeof act>[0];
  return (brandId: string, request: string) =>
    act(pool, { brandId, actorId: "team", organizationId: "org" }, "es-MX", {
      action: "suggest",
      layer: "marca",
      request,
    });
}
test("render outage keeps paid suggestion and returns an empty slide list", async () => {
  let attempts = 0;
  const suggest = settings(async () => {
    attempts++;
    throw Error("render_failed");
  });
  const result = await suggest("outage", "Marca Sintética");
  assert.equal(attempts, 1);
  assert.equal(result.proposal?.explicacion, "Marca Sintética");
  assert.deepEqual(result.proposal?.slides, []);
});
test("preview shares identical work, serializes changes per brand and isolates brands", async () => {
  let calls = 0,
    active = 0,
    peak = 0;
  const suggest = settings(async () => {
    calls++;
    active++;
    peak = Math.max(peak, active);
    await new Promise((resolve) => setTimeout(resolve, 10));
    active--;
    return { images: ["sample"] };
  });
  const [a, b, c] = await Promise.all([suggest("brand", "A"), suggest("brand", "A"), suggest("brand", "B")]);
  assert.equal(peak, 1);
  assert.equal(calls, 2);
  assert.ok(a.proposal?.slides.length);
  assert.deepEqual(a.proposal?.slides, b.proposal?.slides);
  assert.ok(c.proposal?.slides.length);
  await suggest("brand", "B");
  assert.equal(calls, 2);
  await suggest("other", "B");
  assert.equal(calls, 3);
});

test("9 · production rule hits are scheduled after the request, once for the whole pass", async () => {
  const jobs: (() => Promise<void>)[] = [];
  const writes: unknown[] = [];
  const rules = ["one", "two"].map((id) => ({
    id,
    layer: "marca",
    status: "aprobada",
    text: "Máximo de dos láminas",
    check: { kind: "limit", gate: "max_laminas", params: { max: 2 } },
  }));
  const { styleRuntime } = isolated<typeof import("./index")>("./index", {
    "next/server": { after: (job: () => Promise<void>) => jobs.push(job) },
    "./layers": {
      levels: { marca: "brand" },
      snapshot: () => ({}),
      readStyle: () => ({ theme: syntheticResolvedPage.theme, rules }),
    },
    "@noisia/db/study-book/style-layers": {
      styleTransaction: async (_pool: unknown, _scope: unknown, fn: () => Promise<unknown>) => fn(),
      layerRows: async () => [{ scope: "brand", id: "layer" }],
      recordRuleHits: async (_pool: unknown, _scope: unknown, items: unknown) => {
        writes.push(items);
      },
    },
  });
  const runtime = styleRuntime(
    async () => ({}) as Awaited<ReturnType<NonNullable<Parameters<typeof styleRuntime>[0]>>>,
  );
  const loaded = await runtime.studyRules({
    actorId: "team",
    organizationId: "org",
    brandId: "brand",
    studyId: "study",
  });
  const input = { document: syntheticDocument, role: "team" as const, rules: loaded };
  for (let n = 0; n < 3; n++) assert.equal(runtime.ruleGates[0]!(input).length, 2);
  assert.equal(writes.length, 0);
  assert.equal(jobs.length, 1);
  await jobs[0]!();
  assert.deepEqual(writes, [
    [
      { layer: "layer", rule: "one" },
      { layer: "layer", rule: "two" },
    ],
  ]);
});

test("11 · a forbidden preview keeps the paid proposal with a private warning", async (t) => {
  const warn = t.mock.method(console, "warn", () => {});
  const suggest = settings(async () => {
    throw Error("study_forbidden");
  });
  const result = await suggest("forbidden", "Marca Sintética");
  assert.equal(result.proposal?.explicacion, "Marca Sintética");
  assert.deepEqual(result.proposal?.slides, []);
  assert.ok(warn.mock.callCount());
  assert.doesNotMatch(JSON.stringify(warn.mock.calls[0]!.arguments), /Marca Sintética/);
});
