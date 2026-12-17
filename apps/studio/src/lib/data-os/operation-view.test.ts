import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { operationResponse } from "../api/operation-view";
import { openUnits, sealUnits, openLimit, sealLimit } from "../api/operation-quote";

test("operational API strips nested prices and receipts without changing ledger objects", async () => {
  const raw = {
    status: "ready",
    estimated_micro_usd: 81111,
    authorization: {can_request: true, max_budget_micro_usd: 50},
    quote: {quote_digest: "opaque", reserved_micro_usd: 23, budget_cap_micro_usd: 55},
    budget: {estimated_cost_usd: 50, hard_cap_usd: 51},
    semantic_cap_micro_usd: "44", prototype_cap_micro_usd: "76",
    run: [{ spent_micro_usd: 123, hardCapMicroUsd: 77, count: 20, future: 9, cap: 3, price: 5, cost: 8, cents: 17, tokens: 3, input_tokens: 2, resume_run_id: "secret" }],
  };
  const response = operationResponse(raw, 202);
  assert.equal(response.status, 202);
  assert.deepEqual(await response.json(), { status: "ready", run: [{ count: 20 }], authorization:{can_request:true}, quote:{quote_digest:"opaque"} });
  assert.equal(raw.estimated_micro_usd, 81111);
});

test("a reference restores only the original actor, operation, workspace and input", () => {
  const previous = process.env.KINDE_CLIENT_SECRET;
  process.env.KINDE_CLIENT_SECRET = randomUUID();
  try {
    const scope = { actor: "operator", workspace: "one", action: "prepare", basis: ["abc"] };
    const units = "9223372036854775807";
    const large = sealUnits(scope, units);
    assert.equal(openUnits(scope, large), units);
    assert.throws(() => openLimit(scope, large));
    assert.throws(() => sealUnits(scope,"9223372036854775808"));
    assert.throws(() => openUnits({...scope,actor:"other"}, large));
    for (const amount of [0, 823431, null, Number.MAX_SAFE_INTEGER]) {
      const reference = sealLimit(scope, amount);
      assert.equal(openLimit(scope, reference), amount);
      for (const replacement of [
        { actor: "other" },
        { workspace: "two" },
        { action: "renew" },
        { basis: ["new"] },
      ]) {
        assert.throws(() => openLimit({ ...scope, ...replacement }, reference));
      }
      for (const invalid of [
        amount,
        reference.slice(0, -1),
        reference.replace(/^oq1\.(.)/u, (_, c) => "oq1." + (c === "z" ? "a" : "z")),
      ]) {
        assert.throws(() => openLimit(scope, invalid));
      }
    }
  } finally {
    if (previous === undefined) delete process.env.KINDE_CLIENT_SECRET;
    else process.env.KINDE_CLIENT_SECRET = previous;
  }
});

const marker =
  /\{\s*(?:rest|cap|daily|maximum|remaining|estimate|confirmed|settled|reserved|[\w.-]*(?:amount|money|price|cost|usd|budget|spent|ceiling|charged|importe|monto|precio|gasto|saldo|tope|costo|payment|charge|fee|dollars|cents|credit|spend|exposure|dinero|pago)[\w.-]*|[\w.-]*_cap)\s*[,}]/iu;
test("Studio translations cannot interpolate amounts outside the usage ledger", () => {
  for (const text of [
    "{amount}",
    "{hard_cap}",
    "{cost, number}",
    "{estimatedMicroUsd}",
    "{monto}",
    "{costPerUnit}",
    "{remaining}",
    "{cap}",
  ])
    assert.match(text, marker);
  const directory = new URL("../../../messages/", import.meta.url);
  function visit(value: unknown, path: string) {
    if (typeof value === "string") assert.doesNotMatch(value, marker, path);
    else if (value && typeof value === "object") {
      for (const [key, child] of Object.entries(value)) visit(child, path + "." + key);
    }
  }
  for (const name of readdirSync(directory, { recursive: true, encoding: "utf8" }).filter((file) => file.endsWith(".json"))) {
    visit(JSON.parse(readFileSync(new URL(name, directory), "utf8")), name);
  }
});
