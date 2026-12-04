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
  assert.equal(files.length, 7);
  for (const file of files) {
    const source = readFileSync(file, "utf8");
    assert.match(source, /export const dynamic = "force-dynamic";/u, file);
    const handlers = source.split(/export async function (?:GET|POST|PUT|PATCH|DELETE)\b/u).slice(1);
    assert.ok(handlers.length > 0, file);
    for (const handler of handlers) {
      const guard = handler.indexOf("await engagementActor(context.params)");
      const refusal = handler.indexOf('if ("response" in access) return access.response;');
      // Either the database directly, or the agent, which brings the database and the provider with it.
      const reach = [handler.indexOf("database: pool"), handler.indexOf("brandOsProposalDeps(")].filter((index) => index >= 0);
      assert.ok(guard >= 0 && refusal > guard, `${file}: no guard`);
      assert.ok(reach.length > 0 && Math.min(...reach) > refusal, `${file}: the database or the agent is reached before the guard`);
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

test("a save names the revision and the name it was opened with, and the form is not rebuilt after it", () => {
  const route = readFileSync(path.join(ROUTES, "[engagementId]/route.ts"), "utf8");
  assert.match(route, /!Number\.isInteger\(body\.expected_revision\) \|\| typeof body\.expected_title !== "string"/u);
  assert.match(route, /expected_title: body\.expected_title/u);
  const editor = readFileSync(path.resolve(import.meta.dirname, "../../components/engagements/BriefEditor.tsx"), "utf8");
  assert.match(editor, /expected_revision: saved\.revision, expected_title: saved\.title, answers: sent\.answers/u);
  // What was typed while the save travelled is kept: only what was sent is settled.
  assert.match(editor, /setTitle\(\(current\) => \(current === sent\.title \? data\.title : current\)\)/u);
  const page = readFileSync(path.resolve(import.meta.dirname, "../../app/(app-brand)/brands/[slug]/briefs/[engagementId]/page.tsx"), "utf8");
  assert.equal(page.includes("key={engagement.revision}"), false, "a key by revision rebuilds the form and drops what was being typed");
});
