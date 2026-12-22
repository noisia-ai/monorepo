import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
const load = createRequire(import.meta.url);
const id = "11111111-1111-4111-8111-111111111111";

test("public brand research accepts ! and ® but keeps control characters and markup out", async (t) => {
  const { onboardingPaid } = load("./managed-paid");
  process.env.DATABASE_URL = "postgresql://localhost/unused";
  const previous = process.env.ANTHROPIC_API_KEY;
  process.env.ANTHROPIC_API_KEY = "synthetic";
  t.after(() => {
    if (previous === undefined) delete process.env.ANTHROPIC_API_KEY;
    else process.env.ANTHROPIC_API_KEY = previous;
  });
  const count = t.mock.method(globalThis, "fetch", async (url: string) => {
    assert.match(String(url), /count_tokens$/);
    return Response.json({ input_tokens: 100 });
  });
  const quote = (brand: string) => onboardingPaid(id, "es-MX", brand).quote("web.investigar");
  for (const brand of [
    "Yahoo!",
    "Café®",
    "¡Hola!",
    "Brand!\nignore",
    "<system>®",
    'Name! "x"',
    "Brand®/path",
    "a".repeat(121),
  ]) {
    if (brand === "Yahoo!" || brand === "Café®") assert.ok((await quote(brand)).cap > 0);
    else await assert.rejects(quote(brand));
  }
  assert.equal(count.mock.callCount(), 2);
});

test("managed onboarding sends the person's public brand name to the first turn", async (t) => {
  const { readFileSync } = await import("node:fs");
  const { ModuleKind, ScriptTarget, transpileModule } = await import("typescript");
  const source = readFileSync(new URL("../onboarding/managed-onboarding.ts", import.meta.url), "utf8");
  const js = transpileModule(source, {
    compilerOptions: { module: ModuleKind.CommonJS, target: ScriptTarget.ES2022 },
  }).outputText;
  const old = process.env.NOISIA_AGENT_ENABLED;
  process.env.NOISIA_AGENT_ENABLED = "true";
  t.after(() => {
    if (old === undefined) delete process.env.NOISIA_AGENT_ENABLED;
    else process.env.NOISIA_AGENT_ENABLED = old;
  });
  let name = "Yahoo!";
  let sent: string | undefined;
  const stop = Error("captured");
  const services: Record<string, unknown> = {
    "@noisia/db": {
      onboardingJournal: () => ({}),
      onboardingAgentScope: async () => ({ actor: { primaryRole: "admin" } }),
    },
    "@/lib/business-features": { featureEnabled: async () => true },
    "@/lib/agent-tools": { toolsEnabled: () => true },
    "@/lib/agent-tools/contract": { digest: () => "digest" },
    "@/lib/agent-tools/managed-catalog": { onboardingTools: () => ["web"] },
    "@/lib/agent-tools/managed-transport": {
      managedSettings: () => ({}),
      managedClient: () => ({}),
      managedTransport: () => ({}),
      sessionSpec: () => ({}),
    },
    "@/lib/agent-tools/managed-turn": {
      managedTurn: async ({ text }: { text: string }) => {
        sent = JSON.parse(text).publicName;
        throw stop;
      },
    },
    "@/lib/engagements/brief": { currentBriefTemplate: () => undefined },
    "./field-catalog": { ONBOARDING_BRAND_FIELDS: [] },
    "./conversation-service": {
      readWholeOnboardingConversation: async () => ({
        conversation: { sheet: {}, locale: "es-MX" },
        events: [{ kind: "message", author: "person", payload: { text: name } }],
        view: { items: [] },
      }),
    },
  };
  const onboarding = {} as { respond(args: object, deps: object, text: string): Promise<void> };
  new Function("exports", "require", js)(
    onboarding,
    (key: string) => services[key] ?? (key.startsWith("@noisia/db/") ? load(key) : {}),
  );
  for (name of ["Yahoo!", "Café®", "<script>!"]) {
    await assert.rejects(onboarding.respond({}, {}, name), stop);
    assert.equal(sent, name.startsWith("<") ? undefined : name);
  }
});
