import assert from "node:assert/strict";
import test from "node:test";
import { documentResponse } from "./document";

const frame = new Request("https://studio.example.invalid/ui/study/render", { headers: { "sec-fetch-dest": "iframe" } });
const html = { "content-type": "text/html; charset=utf-8" };

test("a trusted study renderer can return its successful HTML inside the viewer", async () => {
  const example = new Response("<main>Study</main>", { headers: html });
  assert.equal(await documentResponse(frame, async () => example, true), example);
});

test("authorized attachments still download when opened from Studio", async () => {
  const file = new Response("example", { headers: { "content-disposition": 'attachment; filename="study.pdf"' } });
  assert.equal(await documentResponse(frame, async () => file), file);
});

test("failed, untrusted and lookalike documents keep the private fallback", async () => {
  for (const value of [
    new Response("denied", { status: 403, headers: html }),
    new Response("invalid", { headers: { "content-type": "text/html-other" } }),
    new Response("invalid", { headers: { "content-disposition": "attachment-disabled" } }),
    new Response("not a viewer", { headers: html }),
  ]) {
    const response = await documentResponse(frame, async () => value, value.headers.get("content-type") !== html["content-type"] || !value.ok);
    assert.equal(response.status, 303);
    assert.equal(response.headers.get("location"), "/link-unavailable");
    assert.equal(response.headers.get("cache-control"), "private, no-store");
  }
});
