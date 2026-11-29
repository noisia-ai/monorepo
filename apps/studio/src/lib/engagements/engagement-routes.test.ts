import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

const ROUTES = path.resolve(import.meta.dirname, "../../app/api/brands/[id]/engagements");

function routeFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(directory, entry.name);
    return entry.isDirectory() ? routeFiles(file) : entry.name === "route.ts" ? [file] : [];
  });
}

test("every engagement route identifies a team member before it touches the database", () => {
  const files = routeFiles(ROUTES);
  assert.equal(files.length, 4);
  for (const file of files) {
    const source = readFileSync(file, "utf8");
    assert.match(source, /export const dynamic = "force-dynamic";/u, file);
    const handlers = source.split(/export async function (?:GET|POST|PUT|PATCH|DELETE)\b/u).slice(1);
    assert.ok(handlers.length > 0, file);
    for (const handler of handlers) {
      const guard = handler.indexOf("await engagementActor(context.params)");
      const refusal = handler.indexOf('if ("response" in access) return access.response;');
      const database = handler.indexOf("database: pool");
      assert.ok(guard >= 0 && refusal > guard, `${file}: no guard`);
      assert.ok(database > refusal, `${file}: the database is used before the guard`);
      // The brand and the actor come from the guard, never from the body.
      assert.ok(handler.includes("...access.actor"), file);
      assert.equal(/body\.(brand_id|actor_user_id)/u.test(handler), false, file);
    }
  }
});

test("the guard lets only the team through", () => {
  const source = readFileSync(path.resolve(import.meta.dirname, "engagement-api.ts"), "utf8");
  assert.match(source, /if \(!session\) return \{ response: unauthorized\(/u);
  assert.match(source, /if \(appSessionAudience\(session\.appUser\) !== "team"\) return \{ response: forbidden\(\) \}/u);
});
