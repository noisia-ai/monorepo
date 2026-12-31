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

test("every engagement route identifies an authorized actor before it touches the database", () => {
  const files = routeFiles(ROUTES);
  assert.equal(files.length, 8);
  for (const file of files) {
    const source = readFileSync(file, "utf8");
    assert.match(source, /export const dynamic = "force-dynamic";/u, file);
    const handlers = source.split(/export async function (?:GET|POST|PUT|PATCH|DELETE)\b/u).slice(1);
    assert.ok(handlers.length > 0, file);
    for (const handler of handlers) {
      const scoped=!file.includes("brand-os-proposal")&&!file.includes("/archive/");
      const guard = handler.indexOf(scoped?"await briefActor(context.params, request)":"await engagementActor(context.params)");
      const refusal = handler.indexOf('if ("response" in access) return access.response;');
      // Either the database directly, or the agent, which brings the database and the provider with it.
      const reach = [handler.indexOf("database: pool"), handler.indexOf("briefChat(pool"), handler.indexOf("runBriefChat(pool"), handler.indexOf("brandOsProposalDeps(")].filter((index) => index >= 0);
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
  // The editor is never rebuilt by a save. The agent's proposal is the opposite: it belongs to one revision and starts over with the next.
  const editorTag = /<BriefEditor[\s\S]*?\/>/u.exec(page)?.[0] ?? "", proposalTag = /<BrandOsProposal[\s\S]*?\/>/u.exec(page)?.[0] ?? "";
  assert.equal(editorTag.includes("key="), false, "a key by revision rebuilds the form and drops what was being typed");
  assert.equal(proposalTag.includes("key={engagement.revision}"), true, "a proposal must not outlive the revision it read");
});

test("a study that names a brief is checked against it before the study is created", async () => {
  const { studyCreateInputSchemaV1 } = await import("../data-os/signal-study-api");
  const base = { name: "Air fryers", idempotency_key: "study-key-1",
    subject: { kind: "category", name: "Air fryers", category: "Air fryers", own_brand: "Crisp", competitors: [], alternatives: [] } };
  assert.equal(studyCreateInputSchemaV1.safeParse(base).success, true, "a study without a brief is still a study");
  assert.equal(studyCreateInputSchemaV1.safeParse({ ...base, engagement: { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", revision: 2 } }).success, true);
  for (const engagement of [{ id: "not-a-uuid", revision: 1 }, { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", revision: 0 },
    { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", revision: 1, brand_id: "x" }]) {
    assert.equal(studyCreateInputSchemaV1.safeParse({ ...base, engagement }).success, false);
  }
  const route = readFileSync(path.resolve(import.meta.dirname, "../../app/api/data-os/signal/[workspaceId]/studies/route.ts"), "utf8");
  const check = route.indexOf("await briefOfStudy(resolved, engagement)"), create = route.indexOf("await requestSignalStudyV1("),
    link = route.indexOf("linkStudyToBrandEngagementV1({ ...brief.scope");
  assert.ok(check > 0 && create > check && link > create);
  // The brief never travels into the study itself, and its brand comes from the workspace, not from the request.
  assert.match(route, /const \{ engagement, \.\.\.input \} = studyCreateInputSchemaV1\.parse/u);
  assert.match(route, /brand_id: resolved\.brandId/u);
  // The approval of the brief does not hold the study back. The one rule decides which revision a study may start from
  // (the approved one or the latest; none of an archived brief), and what it answers is the error the route returns.
  assert.match(route, /const allowed = brandBriefRevisionForStudyV1\(loaded\.engagement, engagement\.revision\);/u);
  assert.match(route, /if \(allowed !== "ok"\) return \{ response: topicResponse\(\{ error: allowed \}, 409\) \} as const;/u);
  assert.doesNotMatch(route, /engagement_not_approved/u);
  // A study that could not be tied to its brief is not reported as done: the form keeps its attempt and can retry.
  assert.match(route, /if \(linked === false\) return topicResponse\(\{ error: "engagement_link_failed", study_id: created\.study_id \}, 503\);/u);
  const mutation = readFileSync(path.resolve(import.meta.dirname, "../../components/brands/useMfpResource.ts"), "utf8");
  assert.match(mutation, /if\(response\.status<500\)intent\.current=null/u, "a server failure must keep the attempt and its key");
});
