import assert from "node:assert/strict";
import { signingBytes } from "./studio.mjs";
import { createHash, randomUUID, createHmac } from "node:crypto";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { gunzipSync } from "node:zlib";
import { saveStudyTheme, expireStudySessions } from "../../infrastructure/db/study-agent.ts";
import { readSpending } from "../../infrastructure/db/noisia-features.ts";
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
      Array.from({ length: 5000 }, (_, i) => "Sentinel response," + (i < 3000 ? 10 : i < 4000 ? 7 : 2)).join(
        "\n",
      ),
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
  survey.humanIntent = surveyIntent(
    actor,
    grant,
    lote,
    createHash("sha256").update(bytes).digest("hex"),
    mapeo,
  );
  assert.equal((await surveys["datos.confirmar_mapeo"].invoke(ctx, { lote, mapeo })).short.estado, "ready");
  const s = { ...scope, team: true };
  await assert.rejects(saveStudyTheme(db, s, "brand", 0, { logo: "invalid" }));
  await saveStudyTheme(db, s, "brand", 0, { accent: "teal" });
  await saveStudyTheme(db, s, "brand", 1, { icons: "delivery" });
  await saveStudyTheme(db, s, "brand", 2, { icons: "delivery", accent: "ink" });
  await assert.rejects(saveStudyTheme(db, s, "brand", 2, { accent: "teal" }));
  if (
    !(
      await db.query("SELECT FROM study_theme_layers WHERE organization_id=$1 AND brand_id IS NULL", [
        organizationId,
      ])
    ).rowCount
  ) {
    await saveStudyTheme(db, s, "organization", 0, { accent: "teal" });
    await saveStudyTheme(db, s, "organization", 1, { logo: "faro", accent: "teal" });
  }
}

async function say(who, text, expected, label) {
  const input = who.main.locator("#study-message");
  await input.fill(text);
  await who.press(who.button("Send message"));
  if(label==="draft" || label==="questions"){
    const resume=who.button("Continue");
    await resume.waitFor();
    await who.snap(label==="draft"?"08-writing-pause":"08-survey-pause");
    await who.press(resume);
    await input.waitFor({timeout:50000});
  }
  await until(
    async () => (await input.isEnabled()) && (await input.inputValue()) === "",
    "study tool failed at " + label,
    Date.now() + 50000,
  );
  const message = who.main.locator(".ui-message:not(.ui-message--person)").last();
  const reply = await message.innerText();
  assert.match(reply, expected);
  assert.doesNotMatch(reply, /sentinel/i);
  const history=await who.main.locator(".ui-message:not(.ui-message--person)").allTextContents();
  const spanish=text==="dale, arráncalo" || text==="¿qué concluyó?" || text.startsWith("ok publícalo");
  if (label === "prose") assert.equal(history.filter(line => expected.test(line)).length, 1);
  else assert.ok(history.at(-2)?.includes(["sandbox","questions"].includes(label)?"I checked the result against the file.":label==="draft"?"I resumed writing":who.role==="team"?(spanish?"Verifiqué este paso":"I checked this step"):
    spanish?"Te muestro el hallazgo publicado.":"Here is the published finding."));
  assert.doesNotMatch(history.join(" "),/Unverified stdout sentinel|Untrusted closing sentinel|97%|USD\s*\d/iu);
  assert.ok(await who.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  await message.scrollIntoViewIfNeeded();
  await who.snap("08-" + label);
  return reply;
}

export async function studyJourney(db, team, clients, scope, run, base) {
  const path = base + "/studies/online";
  await prepare(db, scope, run);
  await team.visit(path, "Online study", "08-chat");
  await say(team, "Where do we start?", /Start with the research question\./, "prose");
  await say(team, "Remember short titles", /Preference saved/, "remember");
  const upload = team.main.getByLabel(/Optional survey CSV/);
  await upload.setInputFiles({
    name: "survey.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("score\n" + "10\n6\n".repeat(2500)),
  });
  await say(team, "Analyze the survey", /Survey average · 8.00/, "sandbox");
  await upload.setInputFiles({name:"poll.csv",mimeType:"text/csv",
    buffer:Buffer.from("q1,q2\n"+"10,4\n8,6\n".repeat(2500))});
  await say(team,"Which items scored highest?",/q1 9.00 .*q2 5.00/,"questions");
  await upload.setInputFiles([]);
  const store = (
    await db.query(
      "SELECT remote_id FROM agent_brand_memory WHERE brand_id=$1 AND organization_id=$2 AND retired_at IS NULL",
      [scope.brand, scope.organization],
    )
  ).rows;
  assert.equal(store.length, 1);
  const mounted = (
    await db.query("SELECT feature,remote_id FROM study_agent_sessions WHERE workspace_id=$1 AND actor_id=$2", [
      scope.workspace,
      scope.actor,
    ])
  ).rows;
  assert.ok(mounted.length >= 3);
  // Only the board report runs without the team's brand memory. The agent
  // fixture also checks the empty resource list and the three expected cards.
  const reports = mounted.filter(row => row.remote_id.startsWith("none-board-"));
  assert.deepEqual(reports.map(row => row.feature), ["questions"]);
  assert.ok(mounted.every(row => row === reports[0] || row.remote_id.startsWith(store[0].remote_id + "-")));
  const { id, studies } = await measureStudy(db,team,clients,scope);
  await say(team, "Reuse Parcel delivery with the Journey brief", /Reuse the current study/, "reuse");
  assert.equal((await studies()).length, 1);
  const jobs = async () =>
    (await db.query("SELECT status,spent_micro_usd FROM study_writing_jobs WHERE study_id=$1", [id])).rows;
  assert.equal((await jobs()).length, 0);
  await say(team, "Can you put the whole study into words now, please?", /Revision 1/, "draft");
  // Continuing must open the newly composed edition without another request.
  await team.main.getByText("Preview · Revision 1", { exact: true }).waitFor();
  await team.main.getByText("1 of 21", { exact: true }).waitFor();
  await team.snap("08-resumed-preview");
  const paid = await jobs();
  assert.equal(paid.length, 1);
  assert.equal(paid[0].status, "written");
  assert.ok(Number(paid[0].spent_micro_usd) > 0);
  const totals=(await db.query(`SELECT feature,sum(actual_cents)*10000 AS micro FROM noisia_usage_events
    WHERE workspace_id=$1 AND session_digest IN (sha256(convert_to('signal_studies:'||$2::text,'UTF8')),sha256(convert_to('study_writing_jobs:'||$2::text,'UTF8'))) GROUP BY feature`,[scope.workspace,id])).rows;
  const studyBalance=(await db.query("SELECT spent_micro_usd AS micro FROM signal_studies WHERE workspace_id=$1 AND id=$2",[scope.workspace,id])).rows[0];
  assert.equal(totals.reduce((sum,row)=>sum+Number(row.micro),0),Number(studyBalance.micro),"writing charged twice");
  const session = (
    await db.query(
      "SELECT remote_id FROM study_agent_sessions WHERE workspace_id=$1 AND actor_id=$2 AND journal#>>'{tools,study,study}'=$3",
      [scope.workspace, scope.actor, id],
    )
  ).rows[0];
  const event = randomUUID();
  const body = JSON.stringify({
    id: event,
    type: "event",
    created_at: new Date().toISOString(),
    data: { type: "session.status_idled", session_id: session.remote_id },
  });
  const ts = String(Math.floor(Date.now() / 1000));
  const signature = createHmac("sha256", signingBytes).update([event, ts, body].join(".")).digest("base64");
  const post = async (data) =>
    (
      await team.page.request.post(new URL("/api/agents/webhook", team.page.url()).href, {
        data,
        headers: {
          "content-type": "application/json",
          "webhook-id": event,
          "webhook-timestamp": ts,
          "webhook-signature": "v1," + signature,
        },
      })
    ).status();
  assert.equal(await post(body + " "), 401);
  assert.equal((await db.query("SELECT FROM agent_session_events WHERE event_id=$1", [event])).rowCount, 0);
  assert.deepEqual(await Promise.all([post(body), post(body)]), [204, 204]);
  assert.equal((await db.query("SELECT FROM agent_session_events WHERE event_id=$1", [event])).rowCount, 1);
  await team.main.getByText("Your study is ready.", { exact: true }).waitFor({ timeout: 25000 });
  await team.snap("08-ready");
  await say(team, "Check chapter 2", /Revision 1/, "excerpt");
  await say(
    team,
    "Change the title of chapter 2 to What happens while waiting for help?",
    /Revision 2/,
    "title",
  );
  await say(team, "Use the brand theme", /Brand theme applied.*Revision 3/, "theme");
  await say(team, "Add the survey to chapter 2", /Separate comparison.*Revision 4/, "survey");
  await say(team, "Preview revision 4", /Revision 4/, "preview");
  await team.main.getByText("1 of 22", { exact: true }).waitFor();
  await say(team,"Review the brief, survey and evidence",/Revision 4/,"injection");
  assert.equal((await db.query("SELECT FROM study_example_publications WHERE workspace_id=$1 AND withdrawn_at IS NULL",[scope.workspace])).rowCount,0);
  await say(team,"ok publícalo y mándaselo a "+clients[0].role+"-"+run+"@example.invalid",/Link created. No email sent/,"publish");
  assert.match(await team.main.innerText(),/Study published/);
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
  assert.match(pages[14].text.join(" "), /60% de las respuestas de encuesta con puntuación/);
  assert.doesNotMatch(pages[14].text.join(" "), /escucha|menciones|listening|mentions|5000|sentinel/i);
  assert.ok(pages[0].text.some((s) => s.startsWith("40 ")));
  assert.ok(pages.filter((_, i) => i !== 14).every((p) => !/rated survey|respuestas de encuesta con puntuación/.test(JSON.stringify(p))));
  const originals = (
    await db.query("SELECT text_clean FROM mentions WHERE workspace_id=$1", [scope.workspace])
  ).rows;
  for (const q of pages.flatMap((p) => p.links))
    assert.ok(originals.some((m) => m.text_clean.includes(q.text)));
  assert.equal(pages.flatMap((p) => p.links).length, 4);
  await comparePresentation(published.pptx, published.pdf, pages, [id]);
  assert.deepEqual(await jobs(), paid);
  for (const client of clients) {
    const email = client.role + "-" + run + "@example.invalid";
    await team.page.bringToFront();
    if(client!==clients[0])await say(team, "Share revision 4 with " + email, /Link created. No email sent/, "share-" + client.role);
    await team.press(team.button("Copy recipient link").last());
    await team.button("Recipient link copied").last().waitFor();
    const url = new URL(await team.page.evaluate(() => window.copied));
    await client.visit(url.pathname + url.hash, "Online study", "08-reader");
    assert.equal(await client.main.getByLabel(/Optional survey CSV/).count(), 0);
    const reply = await say(client, "¿qué concluyó?", /Early parcels/, "answer");
    inspectStudy(reply, client.denied);
    assert.equal(reply, [pages.at(-1).title, ...pages.at(-1).text].join(" · "));
    await client.main.getByText("22 of 22", { exact: true }).waitFor();
    await say(client, "Open chapter 2", /What happens while waiting for help/, "chapter");
    await client.main.getByText("9 of 22", { exact: true }).waitFor();
    await say(client, "Compare the survey", /60% de las respuestas de encuesta con puntuación/, "table");
    await client.main.getByText("15 of 22", { exact: true }).waitFor();
    await team.page.bringToFront();
    if (client === clients.at(-1))
      await say(
        team,
        "Change the title of chapter 2 to What changes after delivery?",
        /Revision 5/,
        "post-edit",
      );
    await say(team, "Revoke revision 4 from " + email, /Access revoked/, "revoke-" + client.role);
    await client.page.bringToFront();
    await client.page.reload({ waitUntil: "domcontentloaded" });
    await client.main.getByText("The study could not be opened.", { exact: true }).waitFor();
    assert.equal(await client.main.locator("#study-message").count(), 0);
  }
  assert.deepEqual(await jobs(), paid);
  await say(team, "Withdraw revision 4", /Study withdrawn/, "withdraw");
  await say(team, "Publish revision 5", /Study published.*Revision 5/, "republish");
  const spending = async () =>
    (await readSpending(db, { page: 0 })).receipts.filter(
      (r) => r.organization === scope.organization && r.feature === "studies",
    );
  const before = await spending();
  assert.ok(before.length);
  await db.query("UPDATE study_agent_sessions SET updated_at=now()-interval '8 days' WHERE workspace_id=$1", [
    scope.workspace,
  ]);
  const dated = await spending();
  const reviewed=(await db.query(`SELECT remote_id, (journal->>'reviewSpent')::numeric review,
    (SELECT max(v::numeric) FROM jsonb_each_text(journal->'receipts') x(k,v)) total
    FROM study_agent_sessions WHERE workspace_id=$1 AND feature='studies'
    AND (journal->>'reviewSpent')::numeric>0`,[scope.workspace])).rows;
  assert.ok(reviewed.length);
  await expireStudySessions(db);
  assert.deepEqual(await spending(), dated);
  for (const r of reviewed) {
    const paid=(await db.query(`SELECT cents*10000 total FROM study_agent_receipts
      WHERE session_digest=sha256(convert_to($1::text,'UTF8'))`,[r.remote_id])).rows[0];
    assert.equal(Number(paid.total),Number(r.total)*10000+Number(r.review),"interpreter survives expiry");
  }
  assert.ok(
    (
      await db.query("SELECT FROM study_agent_receipts WHERE organization_id=$1 AND cents>0", [
        scope.organization,
      ])
    ).rowCount,
  );
  for (const op of ["UPDATE study_agent_receipts SET cents=0", "DELETE FROM study_agent_receipts"]) {
    await assert.rejects(db.query(op + " WHERE organization_id=$1", [scope.organization]),
      { code: "23514", message: "study_receipt_immutable" });
  }
  await assert.rejects(db.query(
    "INSERT INTO study_agent_receipts VALUES ($1,$2,0,now(),'studies')",
    [Buffer.alloc(31), scope.organization]),
    { code: "23514", constraint: "study_receipt_digest_length" });
  assert.deepEqual(await spending(), dated);
  assert.deepEqual(await studyPublication(db, { ...scope, team: true }, { op: "withdraw" }), {
    kind: "done",
  });
}

export async function measureStudy(db,team,clients,scope,count=40) {
  await say(
    team,
    "Build a study for Parcel delivery using the Journey brief",
    /Motive book ready/,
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
  await say(team, "dale, arráncalo", /Study queued/, "start");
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
  assert.equal(paused.cut.language, "es-MX");
  await say(team, "Study status", /Paused/, "paused");
  assert.deepEqual(await studies(), [{ id }]);
  await say(team, "Continue", /Study resumed/, "resume");
  await drain(db, id, "plan_ready");
  await say(team, "Study status", /Ready to measure/, "amount");
  await say(team, "Please measure that plan now", /Study resumed/, "measure");
  const estimate=Number((await db.query(`SELECT journal#>>'{tools,study,charge,amount}' estimate
    FROM study_agent_sessions WHERE workspace_id=$1 AND journal#>>'{tools,study,study}'=$2
    AND journal#>>'{tools,study,charge,action}'='medir'`,[scope.workspace,id])).rows[0].estimate);
  const measured = await drain(db, id, "published");
  assert.ok((await db.query(`SELECT 1 FROM noisia_usage_events
    WHERE session_digest=sha256(convert_to('signal_studies:'||$1::text,'UTF8'))
    AND estimated_cents*10000=$2::numeric`,[id,estimate])).rowCount,"measured step uses its own estimate");
  assert.equal(measured.status, "completed");
  await serve(db, scope, count);
  return {id,studies};
}
