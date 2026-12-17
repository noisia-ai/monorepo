import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { gunzipSync } from "node:zlib";
import { surveyStore } from "../../infrastructure/db/agent-survey-batches.ts";
import { claimSignalStudyV1 } from "../../infrastructure/db/signal-study.ts";
import { studyPublication } from "../../infrastructure/db/study-publication.ts";
import { serve } from "./engine.mjs";
import { drain } from "./guided.mjs";
import { comparePresentation } from "./presentation.mjs";
import { inspectStudy } from "./privacy.mjs";
import { until } from "./browser.mjs";

const req = createRequire(resolve("apps/studio/package.json"));
const { surveys, surveyIntent } = req("./src/lib/agent-tools/surveys.ts");

async function prepare(db, scope, run) {
  const { actor: id, workspace, brand, organization: organizationId } = scope;
  const filename = "poll.csv",
    lote = "Poll",
    thread = "study-" + run;
  const bytes = Buffer.from(
    "answer,score\n" +
      Array.from({ length: 5000 }, (_, i) => "Sentinel response," + (i < 3000 ? 10 : i < 4000 ? 7 : 2)).join("\n"),
  );
  const actor = {
    id,
    primaryRole: "noisia_admin",
    userType: "noisia_internal",
    status: "active",
    organizationId: null,
  };
  const survey = {
    canImport: true,
    store: surveyStore(db),
    workspace,
    brand,
    upload: { actor: id, workspace, filename, bytes },
  };
  const grant = {
    actorId: id,
    thread,
    organizationId,
    survey,
    directory: [{ id: workspace, organizationId, status: "active", subject: { type: "brand", id: brand } }],
  };
  const ctx = { actor, grant, client: false };
  const mapeo = { texto: "answer", puntuacion: "score" };
  await surveys["datos.subir"].invoke(ctx, { lote, archivo: filename });
  assert.deepEqual((await surveys["datos.proponer_mapeo"].invoke(ctx, { lote })).short, mapeo);
  survey.humanIntent = surveyIntent(actor, grant, lote, createHash("sha256").update(bytes).digest("hex"), mapeo);
  assert.equal((await surveys["datos.confirmar_mapeo"].invoke(ctx, { lote, mapeo })).short.estado, "ready");
  await db.query(
    `INSERT INTO study_theme_layers(organization_id,brand_id,revision,settings)
    VALUES ($1,NULL,2,'{"logo":"faro","accent":"teal"}'),($1,$2,3,'{"icons":"delivery","accent":"ink"}')
    ON CONFLICT DO NOTHING`,
    [organizationId, brand],
  );
}

async function say(who, text, expected, label) {
  const input = who.main.locator("#study-message");
  await input.fill(text);
  await who.press(who.button("Send message"));
  await until(
    async () => (await input.isEnabled()) && (await input.inputValue()) === "",
    "study tool failed at " + label,
    Date.now() + 50000,
  );
  const message = who.main.locator(".ui-message:not(.ui-message--person)").last();
  const reply = await message.innerText();
  assert.match(reply, expected);
  assert.doesNotMatch(reply, /sentinel/i);
  assert.ok(await who.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  await message.scrollIntoViewIfNeeded();
  await who.snap("08-" + label);
  return reply;
}

export async function studyJourney(db, team, clients, scope, run, base) {
  const path = base + "/studies/online";
  await prepare(db, scope, run);
  await team.visit(path, "Online study", "08-chat");
  await say(
    team,
    "Build a study for Parcel delivery using the Journey brief",
    /Motive book estimate.*USD/,
    "book",
  );
  const studies = async () =>
    (
      await db.query(
        "SELECT id FROM signal_studies WHERE workspace_id=$1 AND subject->>'name'='Parcel delivery'",
        [scope.workspace],
      )
    ).rows;
  assert.equal((await studies()).length, 0);
  await say(team, "Start study", /Study queued/, "start");
  const rows = await studies();
  assert.equal(rows.length, 1);
  const id = rows[0].id;
  for (const client of clients) client.denied.push(id);
  // A lost worker loses its lease, not the study. The next worker continues it.
  const lease = await claimSignalStudyV1(db, id);
  assert.ok(lease);
  assert.equal(await claimSignalStudyV1(db, id), null);
  await db.query("UPDATE signal_studies SET lease_until=now()-interval '1 minute' WHERE id=$1", [id]);
  const paused = await drain(db, id, "paused");
  assert.equal(paused.spent_micro_usd, 0);
  await say(team, "Study status", /Paused.*USD/, "paused");
  await say(team, "Continue", /Study resumed/, "resume");
  await drain(db, id, "plan_ready");
  await say(team, "Study status", /Measurement estimate.*USD/, "amount");
  await say(team, "Measure plan", /Study resumed/, "measure");
  const measured = await drain(db, id, "published");
  assert.equal(measured.status, "completed");
  await serve(db, scope, 40);
  await say(team, "Reuse Parcel delivery with the Journey brief", /Reuse the current study/, "reuse");
  assert.equal((await studies()).length, 1);
  const jobs = async () =>
    (await db.query("SELECT status,spent_micro_usd FROM study_writing_jobs WHERE study_id=$1", [id])).rows;
  await say(team, "Estimate the draft", /Writing estimate.*USD/, "price");
  assert.equal((await jobs()).length, 0);
  await say(team, "Write draft", /Revision 1/, "draft");
  const paid = await jobs();
  assert.equal(paid.length, 1);
  assert.equal(paid[0].status, "written");
  assert.ok(Number(paid[0].spent_micro_usd) > 0);
  await say(team, "Check chapter 2", /Revision 1/, "excerpt");
  await say(team, "Change the title of chapter 2 to What happens while waiting for help?", /Revision 2/, "title");
  await say(team, "Use the brand theme", /Brand theme applied.*Revision 3/, "theme");
  await say(team, "Add the survey to chapter 2", /Separate comparison.*Revision 4/, "survey");
  await say(team, "Preview revision 4", /Revision 4/, "preview");
  await team.main.getByText("1 of 22", { exact: true }).waitFor();
  await say(team, "Publish revision 4", /Study published.*Revision 4/, "publish");
  await team.button("Download PPTX").waitFor();
  const published = (
    await db.query(
      `SELECT p.snapshot,p.manifest,p.pdf,p.pptx,v.revision FROM study_example_publications p
    JOIN study_revisions v ON p.revision_id=v.id WHERE p.workspace_id=$1 AND p.withdrawn_at IS NULL`,
      [scope.workspace],
    )
  ).rows[0];
  assert.equal(published.revision, 4);
  assert.deepEqual(published.manifest.theme, {
    logo: "faro",
    icons: "delivery",
    accent: "ink",
    revisions: [2, 3, 3],
  });
  const { pages } = JSON.parse(gunzipSync(published.snapshot).toString());
  assert.equal(pages[8].title, "What happens while waiting for help?");
  assert.match(pages[14].text.join(" "), /60% of rated survey responses/);
  assert.doesNotMatch(pages[14].text.join(" "), /listening|mentions|5000|sentinel/i);
  assert.ok(pages[0].text.some((s) => s.startsWith("40 ")));
  assert.ok(pages.filter((_, i) => i !== 14).every((p) => !JSON.stringify(p).includes("rated survey")));
  const originals = (await db.query("SELECT text_clean FROM mentions WHERE workspace_id=$1", [scope.workspace]))
    .rows;
  for (const q of pages.flatMap((p) => p.links)) assert.ok(originals.some((m) => m.text_clean.includes(q.text)));
  assert.equal(pages.flatMap((p) => p.links).length, 4);
  await comparePresentation(published.pptx, published.pdf, pages, [id]);
  assert.deepEqual(await jobs(), paid);
  for (const client of clients) {
    const email = client.role + "-" + run + "@example.invalid";
    await team.page.bringToFront();
    await say(team, "Share revision 4 with " + email, /Link created. No email sent/, "share-" + client.role);
    await team.press(team.button("Copy recipient link").last());
    await team.button("Recipient link copied").last().waitFor();
    const url = new URL(await team.page.evaluate(() => window.copied));
    await client.visit(url.pathname + url.hash, "Online study", "08-reader");
    const reply = await say(client, "What did the study conclude?", /Early parcels/, "answer");
    inspectStudy(reply, client.denied);
    assert.equal(reply, [pages.at(-1).title, ...pages.at(-1).text].join(" · "));
    await client.main.getByText("22 of 22", { exact: true }).waitFor();
    await say(client, "Open chapter 2", /What happens while waiting for help/, "chapter");
    await client.main.getByText("9 of 22", { exact: true }).waitFor();
    await say(client, "Compare the survey", /60% of rated survey responses/, "table");
    await client.main.getByText("15 of 22", { exact: true }).waitFor();
    await team.page.bringToFront();
    await say(team, "Revoke revision 4 from " + email, /Access revoked/, "revoke-" + client.role);
    await client.page.bringToFront();
    await client.page.reload({ waitUntil: "domcontentloaded" });
    await client.main.getByText("The study could not be opened.", { exact: true }).waitFor();
    assert.equal(await client.main.locator("#study-message").count(), 0);
  }
  assert.deepEqual(await jobs(), paid);
  assert.deepEqual(await studyPublication(db, { ...scope, team: true }, { op: "withdraw" }), { kind: "done" });
}
