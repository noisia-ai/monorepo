import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { once } from "node:events";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { join, resolve } from "node:path";
import { chromium, webkit } from "playwright";
import { session, until } from "./browser.mjs";
import { start } from "./studio.mjs";

const local = createRequire(resolve("apps/studio/package.json"));
const publicStudyId = study => digest(["story",study]).slice(0,32);
const { studyPublication } = local("@noisia/db/study-publication");
const { revisionStore } = local("@noisia/db/study-book/composition-revisions");
const { putRef, digest } = local("@noisia/db/study-book/data-refs");
const { auditScope, report } = local("@noisia/db/study-book/composition-eval");
const marker = "Second edition in progress";

async function editions(db, s) {
  await assert.rejects(auditScope(db, s.study, s.actor, randomUUID()), /study_unavailable/);
  const { scope } = await auditScope(db, s.study, s.actor, s.workspace);
  assert.deepEqual(scope, s);
  assert.equal((await report(db, s)).units.length, 0);
  const cwd = process.cwd();
  let document, resolved, refs;
  try {
    process.chdir(resolve("apps/studio"));
    const { fixture, example } = local("./src/lib/study-agent/eval.ts");
    const { freeze } = local("./src/lib/study-agent/publish.ts");
    document = fixture();
    refs = example.refs;
    resolved = freeze(document, example);
  } finally {
    process.chdir(cwd);
  }
  await putRef(
    db,
    s,
    Object.entries(refs).map(([ref_id, snapshot]) => ({
      ref_id,
      kind: ref_id.startsWith("q_") ? "dato" : "cita",
      tool: "corpus.total",
      tool_version: 1,
      params: { input: {} },
      snapshot,
      base: snapshot.base ?? {},
      internal: {},
      digest: digest(snapshot),
    })),
  );
  const store = revisionStore(db, s);
  const save = (base) =>
    store.save({
      base,
      key: "edition-" + base,
      document,
      origin: "turno",
      reason: "Synthetic",
      input: { base },
    });
  const head = await save(0);
  async function publish(head, resolved) {
    const snapshot = Buffer.from(JSON.stringify(resolved));
    const edition = {
      snapshot,
      fingerprint: createHash("sha256").update(snapshot).digest("hex"),
      manifest: {
        kit: "study-agent-v1",
        theme: "resolved",
        recipe: [],
        html: null,
        document: "synthetic",
        language: "es-MX",
        version: 3,
      },
    };
    const spec = {
      id: head.id,
      study: s.study,
      resolved,
      pdf: Buffer.from("%PDF-synthetic"),
      pptx: Buffer.from([80, 75, 3, 4]),
    };
    assert.equal((await studyPublication(db, s, { op: "publish", edition, spec }))?.kind, "done");
  }
  await publish(head, resolved);
  document.stories.stories[0].title = marker;
  const draft = await save(1);
  let base = draft.revision;
  return {
    titles:[resolved.page.slides[0].title,resolved.page.slides.at(-1).title],
    denied: [s.study, head.id, draft.id, marker],
    async publishInvalid(empty) {
      // Simulate old editions with a valid page and an unusable story payload.
      const next = await save(base);
      base = next.revision;
      await publish(next, { ...resolved, stories: { stories: empty ? [] : [{}] } });
      return next.id;
    },
  };
}

async function activity(db, s) {
  return (
    await db.query(
      `SELECT
    (SELECT count(*) FROM study_agent_units WHERE study_id=$1) units,
    (SELECT count(*) FROM study_agent_reviews WHERE study_id=$1) reviews,
    (SELECT count(*) FROM study_spec_revisions WHERE study_id=$1) revisions,
    (SELECT sum(revision) FROM study_agent_sessions WHERE workspace_id=$2) turns,
    (SELECT count(*) FROM noisia_usage_events WHERE brand_id=$3) receipts`,
      [s.study, s.workspace, s.brand],
    )
  ).rows[0];
}

async function read(db, s, who, base, email, denied, titles) {
  let before=await activity(db,s);
  const { page, press, button, snap, verify } = who;
  const path = base + "/studies/online";
  await page.emulateMedia({ reducedMotion: "reduce" });
  const open = (href) => page.goto(href, { waitUntil: "domcontentloaded" });
  const active = (n) => page.locator(`.ui-story-player[data-active="${n - 1}"]`).waitFor();
  if (who.role === "team") {
    const response = await open(path + "/historias/1?study=" + s.study + "&revision=2");
    assert.match(response.headers()["content-security-policy"], /img-src 'self' data:/);
    await active(1);
    assert.equal(new URL(page.url()).pathname, path+"/historias/"+s.study+"/1");
    await page.getByText(marker, { exact: true }).first().waitFor();
    assert.equal(await page.locator("#study-message").count(),0);
    await snap("p5-draft");
    await verify();
    assert.deepEqual(await activity(db,s),before);
    return;
  }
  who.denied.push(...denied);
  const shared = await studyPublication(db, s, { op: "share", email });
  assert.equal(shared?.kind, "link");
  // A shared transition must reach the guarded document even while a previous
  // server action is completing. Its token must never enter the document URL
  // sent to the server.
  const documents = [];
  page.on("request", request => {
    if (request.resourceType() === "document") documents.push(request.url());
  });
  const hash = "#" + shared.token;
  const phone = page.viewportSize().width === 390;
  // An old player can remain visible during Back or a document replacement.
  // Check the canonical destination and the player under one deadline.
  async function sharedStory(number) {
    const deadline = Date.now() + 10000;
    const expected = path + "/historias/" + publicStudyId(s.study) + "/" + number;
    await until(() => {
      const current = new URL(page.url());
      return current.pathname === expected && current.hash === hash;
    }, "shared story document " + number, deadline);
    await page.locator(`.ui-story-player[data-active="${number - 1}"]`).waitFor({
      timeout: Math.max(1,deadline-Date.now()),
    });
    assert.equal(new URL(page.url()).pathname,expected);
    assert.ok(new URL(page.url()).hash === hash);
  }
  assert.equal((await open(path + hash))?.status(),200);
  if (phone) {
    await sharedStory(1);
    await press(button("Ask"));
  }
  const messages=page.locator("#study-message");
  await messages.waitFor();
  assert.deepEqual(await activity(db,s),before,"opening the reader never starts a turn");
  for(const [i,prompt] of ["What opens the published study?","How does the published study close?"].entries()){
    await messages.fill(prompt);
    await press(button("Send message"));
    const reply=page.locator(".ui-message--prose:visible").filter({hasText:titles[i]}).last();
    await reply.waitFor();
    assert.doesNotMatch(await reply.innerText(),/Private prompt|run_id|Continue/);
    await reply.scrollIntoViewIfNeeded();
    await verify();
    await snap("p5-client-"+(phone?"stories-":"study-")+(i+1));
  }
  const after=await activity(db,s);
  assert.ok(Number(after.turns)>Number(before.turns));
  for(const key of ["units","reviews","revisions"])assert.equal(after[key],before[key]);
  before=after;
  if(phone){
    await page.keyboard.press("Escape");
    await messages.waitFor({state:"detached"});
  }else await press(button("View as stories"));
  await sharedStory(1);
  await snap("p5-stories");
  await press(button("Story 1 of 6"));
  await press(page.getByRole("button", { name: /^2\. / }));
  await active(2);
  const url = () => new URL(page.url());
  await until(() => url().pathname === path + "/historias/"+publicStudyId(s.study)+"/2" && url().hash === hash, "story permalink");
  await verify();
  await press(button("Evidence"));
  await snap("p5-evidence");
  const beforeEvidence = documents.length;
  await press(button("View in study"));
  const slide = page.locator('section[data-slide="s03"]').first();
  await slide.waitFor();
  assert.ok(documents.slice(beforeEvidence).some(value => {
    const url = new URL(value);
    return url.pathname === path && url.searchParams.get("slide") === "s03";
  }), "evidence opens a fresh study document");
  await until(
    () =>
      slide.evaluate((el) => {
        const r = el.getBoundingClientRect();
        return r.top >= -20 && r.top < innerHeight;
      }),
    "evidence slide in viewport",
  );
  assert.ok(url().hash === hash);
  // The slide can be in view before the chart runtime chunk arrives in WebKit.
  const plot = slide.locator('[data-study-chart="bar"] [data-plot-ready="true"]');
  await plot
    .locator(phone ? "svg text" : "canvas")
    .first()
    .waitFor();
  await snap("p5-slide");
  await page.goBack();
  await sharedStory(2);
  await press(button("View full study"));
  await button("View as stories").waitFor();
  await snap("p5-page");
  await press(button("View as stories"));
  await sharedStory(2);
  await press(button("Story 2 of 6"));
  await press(page.getByRole("button", { name: /^3\. / }));
  await active(3);
  await page.goBack();
  await button("View as stories").waitFor();
  assert.equal(url().pathname, path);
  // Reopen both links as new documents in the same tab. After Back, changing
  // only the fragment can leave the previous document and its router alive.
  async function reopen(href, number) {
    await page.goto("about:blank");
    const response = await open(href + hash);
    assert.equal(response?.status(), 200);
    await sharedStory(number);
    await verify();
  }
  await reopen(path, 1);
  await reopen(path + "/historias/2", 2);
  await open(path+"/historias/"+publicStudyId(randomUUID())+"/1"+hash);
  await page.getByText("The study could not be opened.", { exact: true }).first().waitFor();
  assert.equal(await page.locator(".ui-story-player").count(),0);
  assert.equal((await studyPublication(db, s, { op: "revoke", email }))?.kind, "done");
  for (const href of [path + "/historias/2", path]) {
    await open(href + hash);
    await page.getByText("The study could not be opened.", { exact: true }).first().waitFor();
    assert.equal(await page.locator(".ui-story-player,section[data-slide]").count(), 0);
    await verify();
  }
  assert.ok(documents.every(value => !value.includes(shared.token)), "share token in a document request");
  assert.equal(await page.locator("#study-message").count(),0);
  assert.deepEqual(await activity(db,s),before,"navigation never starts another turn");
  await snap("p5-revoked");
}

async function fallback(db, s, who, path, email, empty) {
  const { page, press, snap, verify } = who;
  const shared = await studyPublication(db, s, { op: "share", email });
  assert.equal(shared?.kind, "link");
  const hash = "#" + shared.token;
  const before = await activity(db, s);
  await page.goto(path + hash, { waitUntil: "domcontentloaded" });
  if (empty) {
    await page.locator('section[data-slide="s01"]').first().waitFor();
    assert.equal(await who.button("View as stories").count(), 0);
  } else {
    await page.getByText("The study could not be opened.", { exact: true }).first().waitFor();
    assert.equal(new URL(page.url()).pathname, path + "/historias/"+publicStudyId(s.study)+"/1");
    await snap("p5-projection-error");
    // A router transition can be discarded by the action that just settled.
    const [document] = await Promise.all([
      page.waitForRequest(r => r.resourceType() === "document" && new URL(r.url()).pathname === path),
      press(page.getByRole("link", { name: "View full study", exact: true })),
    ]);
    assert.ok(!document.url().includes(shared.token));
    await page.locator('section[data-slide="s01"]').first().waitFor();
    assert.equal(new URL(page.url()).searchParams.get("view"), "page");
  }
  assert.equal(new URL(page.url()).pathname, path);
  assert.ok(new URL(page.url()).hash === hash);
  await verify();
  await snap(empty ? "p5-empty-page" : "p5-recovered-page");
  assert.deepEqual(await activity(db, s), before, "fallback must not start a turn");
}

export async function checkStories(db, { scope, study, run, base }, dir, output, proxy) {
  const listener = createServer().listen(0, "127.0.0.1");
  await once(listener, "listening");
  const { port } = listener.address();
  await new Promise((done) => listener.close(done));
  const app = await start(dir, port, true);
  const s = { ...scope, study, team: true };
  const flags = ["NOISIA_STUDY_AGENT_ENABLED", "NOISIA_AGENT_ENABLED", "NOISIA_AGENT_STUDIES_ENABLED"];
  const env = flags.map((key) => process.env[key]);
  try {
    for (const key of flags) process.env[key] = "true";
    const { denied, titles, publishInvalid } = await editions(db, s);
    for (const engine of [chromium, webkit]) {
      const browser = await engine.launch({ proxy });
      try {
        for (const width of [1440, 390]) {
          const pair = engine.name() + "-" + width;
          for (const role of ["reader", "team"]) {
            const who = await session(
              browser,
              "http://127.0.0.1:" + port,
              width,
              role,
              run,
              join(output, pair),
            );
            try {
              await read(db, s, who, base, "reader-" + run + "@example.invalid", denied,titles);
              console.log(pair, "P5", role, "passed");
            } catch (e) {
              console.error(pair, "P5", role, new URL(who.page.url()).pathname, who.errors);
              await who.snap("p5-failure").catch(() => {});
              throw e;
            } finally {
              await who.context.close();
            }
          }
        }
      } finally {
        await browser.close();
      }
    }
    for (const empty of [true, false]) {
      const revision = await publishInvalid(empty);
      for (const engine of [chromium, webkit]) {
        const browser = await engine.launch({ proxy });
        try {
          const pair = engine.name() + "-390";
          const who = await session(
            browser,
            "http://127.0.0.1:" + port,
            390,
            "reader",
            run,
            join(output, pair),
          );
          who.denied.push(...denied, revision);
          await fallback(db, s, who, base + "/studies/online", "reader-" + run + "@example.invalid", empty);
          console.log(pair, "P5", empty ? "empty" : "projection", "passed");
        } finally {
          await browser.close();
        }
      }
    }
  } finally {
    flags.forEach((key, i) => {
      if (env[i] === undefined) delete process.env[key];
      else process.env[key] = env[i];
    });
    app.kill("SIGTERM");
  }
}
