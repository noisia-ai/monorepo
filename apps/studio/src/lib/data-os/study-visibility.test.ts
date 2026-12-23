import assert from "node:assert/strict";
import test from "node:test";
import { previewCookie } from "../navigation/listening-preview";
import { teamStudyRead } from "./study-visibility";

test("a preview cookie can only narrow the current workspace's authenticated study read", () => {
  const request = new Request("https://studio.example.invalid", { headers: { cookie: previewCookie("one") + "=1" } });
  assert.equal(teamStudyRead(request, "one", true), false);
  assert.equal(teamStudyRead(request, "two", true), true);
  assert.equal(teamStudyRead(request, "two", false), false);
  assert.equal(teamStudyRead(request, "one", false), false);
});
