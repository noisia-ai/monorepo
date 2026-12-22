import assert from "node:assert/strict";
import test from "node:test";
import { previewCookie } from "../navigation/listening-preview";
import { publishedStudyRows, teamStudyRead } from "./study-visibility";

test("a preview cookie can only narrow the current workspace's authenticated study read", () => {
  const request = new Request("https://studio.example.invalid", { headers: { cookie: previewCookie("one") + "=1" } });
  assert.equal(teamStudyRead(request, "one", true), false);
  assert.equal(teamStudyRead(request, "two", true), true);
  assert.equal(teamStudyRead(request, "two", false), false);
  assert.equal(teamStudyRead(request, "one", false), false);
});

test("list and direct links intersect completed studies with the brand's active editions", async () => {
  const scope = { workspace: "one", organization: "org", brand: "brand" };
  const live = { id: "live", status: "completed" };
  const draft = { id: "draft", status: "completed" };
  const pending = { id: "review", status: "running" };
  const db = { query: async (sql: string, args: unknown[]) => {
    assert.match(sql, /withdrawn_at IS NULL/);
    assert.deepEqual(args.slice(0, 3), ["one", "org", "brand"]);
    assert.ok(!(args[3] as string[]).includes(pending.id));
    return { rows: [{ study: live.id }] };
  } } as unknown as Parameters<typeof publishedStudyRows>[0];
  assert.deepEqual(await publishedStudyRows(db, scope, [draft, live, pending]), [live]);
  assert.deepEqual(await publishedStudyRows(db, scope, [draft]), []);
  assert.deepEqual(await publishedStudyRows(db, { ...scope, brand: null }, [live]), []);
});
