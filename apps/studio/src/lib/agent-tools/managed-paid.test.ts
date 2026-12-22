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
