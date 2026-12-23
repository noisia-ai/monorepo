import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { command } from "./publication";
import { pagePath } from "../study-stories/navigation";

test("team actions retain the selected publication independently of the editable draft", () => {
  const publicationStudy = randomUUID(), source = "a".repeat(64), email = "demo@example.invalid";
  for (const action of [{ op:"publication" }, { op:"share", email }, { op:"revoke", email }, { op:"withdraw" },
    { op:"publication", format:"pdf" }, { op:"clip", source, voice:false }, { op:"clipStatus", source }]) {
    const request = { ...action, publicationStudy };
    assert.deepEqual(command.parse(request), request);
    assert.ok(!command.safeParse({ ...action, publicationStudy:"unknown" }).success);
  }
  assert.ok(command.safeParse({ op:"read", token:"a".repeat(43) }).success);
  assert.ok(!command.safeParse({ op:"select", publicationStudy }).success);
});

test("the return from a published story keeps its public identifier, never a shared grant in the query", () => {
  const path = "/brands/acme/studies/online", id = "a".repeat(32);
  const back = pagePath(path, 1, undefined, "", "intro", id);
  assert.equal(new URL(back, "https://example.invalid").searchParams.get("story"), id);
  const shared = pagePath(path, 1, undefined, "#link", "intro", id);
  assert.equal(shared, path + "?view=page&fromStory=1&slide=intro#link");
});

test("a team drill from stories identifies its public study without exposing the internal UUID", async () => {
  const { rowLocator, atClick } = await import("../study-agent/drill");
  const { publicStudyId } = await import("../study-agent/stories");
  const prev = process.env.NOISIA_STUDY_DRILL_HMAC_KEY;
  try {
    process.env.NOISIA_STUDY_DRILL_HMAC_KEY = "synthetic".repeat(5);
    const s = { study:randomUUID(), workspace:randomUUID(), revision:randomUUID(), team:true,
      actor:randomUUID(), brand:randomUUID(), organization:randomUUID() };
    const row = rowLocator(s, "q_000000000001", 1)!;
    assert.ok(row.endsWith("." + publicStudyId(s.study)));
    assert.ok(!row.includes(s.study));
    assert.ok(atClick(s, row, "q_000000000001", 1));
    assert.equal(atClick({ ...s, study: randomUUID() }, row, "q_000000000001", 1), undefined);
    assert.match(rowLocator({ ...s, team:false }, "q_000000000001", 1)!, /^row\.[a-f0-9]{64}$/);
  } finally {
    if (prev === undefined) delete process.env.NOISIA_STUDY_DRILL_HMAC_KEY;
    else process.env.NOISIA_STUDY_DRILL_HMAC_KEY = prev;
  }
});

test("after chat withdrawal the team stays on the editable study and can publish its next revision", async () => {
  const {refreshPublication}=await import("./publication-refresh");
  const study=randomUUID(), other=randomUUID();
  const calls:unknown[]=[];
  const draft={kind:"preview",study,number:5};
  const result=await refreshPublication(async request=>{
    calls.push(request);
    if(request.op==="publication")return request.publicationStudy===study?null:{kind:"reader",study:other};
    return request.op==="select" && request.study===study?draft:null;
  },study);
  assert.deepEqual(result,draft);
  assert.deepEqual(calls,[{op:"publication",publicationStudy:study},{op:"select",study}]);
});

test("publishing keeps the current reader, and a missing selection never chooses another draft", async () => {
  const {refreshPublication}=await import("./publication-refresh");
  const study=randomUUID(), reader={kind:"reader",study};
  assert.equal(await refreshPublication(async request=>{
    assert.deepEqual(request,{op:"publication",publicationStudy:study});
    return reader;
  },study),reader);
  assert.equal(await refreshPublication(async request=>{
    assert.equal(request.op,"publication");
    return null;
  }),null);
});

test("manage and detail open the selected edition even when another study is live", async () => {
  const { onlineStudyPath } = await import("../study-stories/navigation");
  const base = "/brands/demo/studies";
  for (const id of [randomUUID(), randomUUID()]) {
    assert.equal(onlineStudyPath(base, { id, published: true }), base + "/online?published=" + id);
    assert.equal(onlineStudyPath(base, { id, published: false }), base + "/online?study=" + id);
  }
});
