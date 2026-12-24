import { startSignalMentionAttributesDrainerV1 } from "../../services/workers/src/workers/signal-mention-attributes-job.ts";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { createHash } from "node:crypto";
import { measureStudy } from "./study-chat.mjs";
const local = createRequire(resolve("apps/studio/package.json"));
const { revisionStore } = local("@noisia/db/study-book/composition-revisions");

async function photo(db, s, scene) {
  const { createStyleTools } = local("./src/lib/study-style/tools.ts");
  const sharp = local("sharp");
  const png = await sharp({ create: { width: 1536, height: 1024, channels: 3, background: "#e0ddd5" } })
    .png()
    .toBuffer();
  const offline = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init) => {
    if (url === "https://api.openai.com/v1/images/generations") {
      calls.push("OpenAI");
      return Response.json({ data: [{ b64_json: png.toString("base64") }] });
    }
    if (url === "https://api.anthropic.com/v1/messages") {
      calls.push("Anthropic");
      return Response.json({
        model: JSON.parse(init.body).model,
        usage: { input_tokens: 10, output_tokens: 10 },
        stop_reason: "end_turn",
        content: [{ type: "text", text: '{"defects":[]}' }],
      });
    }
    return offline(url, init);
  };
  try {
    const tool = createStyleTools(async () => db);
    const scope = {
      workspaceId: s.workspace,
      brandId: s.brand,
      actorId: s.actor,
      organizationId: s.organization,
      studyId: s.study,
    };
    const result = await tool["imagen.generar"]({ escena: scene }, scope);
    assert.deepEqual(calls, ["OpenAI", "Anthropic"], JSON.stringify(result));
    return result.asset ?? result;
  } finally {
    globalThis.fetch = offline;
  }
}

async function recordedDraft(db, ctx, scope, run, env) {
  const edition = env.edition;
  const { questions } = await env.sources({ plan: { image_style: { scenes: [] } }, page: { slides: [] } });
  const { fixture } = local("./src/lib/study-agent/eval.ts");
  const { designFixture } = local("./src/lib/study-agent/design-fixture.ts");
  const { runStudyDataTool } = local("./src/lib/study-data/run.ts");
  const { doc, src: template } = designFixture(fixture());
  const read = (name, input) => runStudyDataTool(name, input, ctx);
  const study = { estudio: "actual" };
  const motives = await read("estudio.motivos", study);
  edition.period = motives.base.period;
  const total = await read("corpus.total", { periodo: edition.period, agrupar_por: "nada" });
  const networks = await read("corpus.total", { periodo: edition.period, agrupar_por: "red" });
  const months = await read("corpus.total", { periodo: edition.period, agrupar_por: "mes" });
  const series = await read("estudio.motivo_por_mes", study);
  const matrix = await read("estudio.motivo_por_red", study);
  const layers = await read("estudio.motivo_por_capa", study);
  const { rows } = await db.query(
    `SELECT m.platform,m.url,m.text_clean,
    to_char(m.published_at AT TIME ZONE 'UTC','YYYY-MM') AS month, r.evidence
    FROM mentions m JOIN signal_studio_roots r ON r.workspace_id=m.workspace_id AND r.root_id=m.id
    WHERE m.workspace_id=$1 AND m.canonical_mention_id=m.id AND m.inclusion_status='included'`,
    [scope.workspace],
  );
  assert.equal(rows.length, 52);
  const manual = (m) => m.url.startsWith("https://licensed.example.invalid/");
  assert.equal(rows.filter(manual).length, 12);
  assert.equal(rows.filter((m) => m.url.startsWith("https://posts.example.invalid/")).length, 40);
  for (const m of rows) assert.equal(m.evidence, true);
  assert.equal(total.rows[0].mentions, rows.length);
  for (const r of months.rows) assert.equal(r.mentions, rows.filter((m) => m.month === r.mes.k).length);
  assert.equal(
    months.rows.reduce((n, r) => n + r.mentions, 0),
    rows.length,
  );
  assert.equal(networks.rows.length, 4);
  for (const r of networks.rows) assert.equal(r.mentions, rows.filter((m) => m.platform === r.red.l).length);
  const quotes = [];
  assert.equal(motives.rows.length, 2);
  for (const row of motives.rows) {
    // Check the simulated classifier against the stored originals, independently
    // of the query that built the study and its projections.
    const key = { "Arrival time": "delivery", "Waiting for help": "service" }[row.original.l];
    assert.ok(key);
    const originals = rows.filter((m) => m.text_clean.includes(" " + key + " "));
    const up = originals.filter((m) => m.text_clean.includes("order again")).length;
    assert.deepEqual(
      [row.mentions, row.up, row.down, row.saldo],
      [originals.length, up, originals.length - up, 2 * up - originals.length],
    );
    const byMotive = (r) => r.motivo.k === row.motivo.k;
    assert.equal(layers.rows.find(byMotive).mentions, originals.length);
    for (const [dataset, dimension, field] of [
      [matrix, "red", "platform"],
      [series, "mes", "month"],
    ]) {
      const subset = dataset.rows.filter(byMotive);
      assert.equal(
        subset.reduce((n, r) => n + r.mentions, 0),
        originals.length,
      );
      for (const r of subset)
        assert.equal(r.mentions, originals.filter((m) => m[field] === r[dimension].k).length);
    }
    const packet = await read("citas.candidatas", { ...study, motivo: row.motivo.k, n: 12 });
    assert.equal(packet.items.length, 12);
    assert.ok(packet.items.some(item => item.url.startsWith("https://posts.example.invalid/")));
    for (const item of packet.items)
      assert.ok(
        item.verified &&
          item.country === (manual(item) ? "MX" : undefined) &&
          originals.some(
            (m) => m.url === item.url && m.text_clean.includes(item.text) && m.platform === item.network,
          ),
      );
    quotes.push(packet.items.find(manual) ?? packet.items[0]);
  }
  // Only the text and layout belong to the recorded editorial turn. Every
  // reference is issued by the same reader that replays it on publication.
  const datasets = [total, motives, months, matrix, networks, total, series, layers];
  const visibleMonths = months.rows.filter((r) => r.mentions >= 5);
  assert.ok(visibleMonths.length > 1);
  let content = JSON.stringify(doc)
    .replaceAll("Marca Sintética", "Demo " + run)
    .replaceAll("m03", "m01")
    .replaceAll("m04", "m02")
    .replaceAll("m06", "m02")
    .replace(/2026-0[13]/g, (date) =>
      date === "2026-01" ? visibleMonths[0].mes.k : visibleMonths.at(-1).mes.k,
    );
  for (const [i, value] of datasets.entries())
    content = content.replaceAll("q_00000000000" + (i + 1), value.ref);
  for (const [i, quote] of quotes.entries())
    content = content.replaceAll("c_00000000000" + (i + 1), quote.id);
  const d = JSON.parse(content);
  d.edition = edition;
  d.plan.logos = d.plan.logos.slice(0, 1);
  d.plan.chapters[0].proof.pop();
  const chart = (id) => d.page.slides.find((s) => s.id === id).blocks[0].chart;
  for (const id of ["s03", "s04"]) {
    chart(id).data.ref = layers.ref;
    chart(id).type = id === "s03" ? "bar" : "lollipop";
    chart(id).encoding.value = "mentions";
  }
  chart("s07").encoding.x = "red";
  const size = questions.length;
  assert.ok([1, 2].includes(size));
  d.plan.chapters.length = size;
  d.plan.questions.length = size;
  d.plan.image_style.scenes.length = d.plan.image_style.count = size + 1;
  const index = d.page.slides.find((s) => s.id === "s13").blocks[0];
  for (let i = 0; i < 4; i++) {
    if (i < size) {
      d.plan.questions[i].text = questions[i];
      d.page.slides.find((s) => s.id === "s" + (18 + i)).title =
        "Capítulo 0" + (i + 1) + " · " + questions[i];
    } else {
      delete index.data["image_" + (i + 1)];
      delete index.text["label_" + (i + 1)];
    }
  }
  d.page.slides = d.page.slides.filter(
    (s) => !["s20", "s21", "s10", "s17", "s09", size === 1 ? "s19" : ""].includes(s.id),
  );
  for (const item of [...d.page.slides, ...d.findings.claims, ...d.stories.stories, ...d.story_list.items]) {
    if (item.chapter && !d.plan.chapters.some((c) => c.id === item.chapter))
      item.chapter = d.plan.chapters.at(-1).id;
  }
  for (const scene of d.stories.stories.flatMap((story) => story.scenes)) {
    if (scene.type === "base") scene.networks = networks.rows.map((r) => r.red.l);
    if (["quote", "post"].includes(scene.type)) {
      const quote = quotes[scene.text === template.refs.c_000000000001.text ? 0 : 1];
      scene.text = quote.text;
      scene.platform = quote.network;
    }
  }
  for (const list of [d.story_list.items, d.stories.stories]) {
    const story = list.find((s) => s.id === "d");
    const chart = story.scenes.find((s) => s.type === "chart");
    chart.from_slide = "s03";
    if (chart.spec) chart.spec.block = "s03/b1";
  }
  for (const slide of d.page.slides) {
    const body = JSON.stringify(slide);
    const ref = body.includes(layers.ref) ? layers.ref : body.includes(motives.ref) ? motives.ref : null;
    if (!ref) continue;
    if (slide.id === "s11") {
      slide.title =
        "Acciones · base direccional de {{ref:" + motives.ref + ".mentions[motivo=m01]}} menciones";
      continue;
    }
    const down = slide.id === "s04" ? " y {{ref:" + motives.ref + ".down[motivo=m02]}} en contra" : "";
    slide.footnote = {
      extra: "Base direccional de {{ref:" + ref + ".mentions[motivo=m01]}} menciones" + down + ".",
    };
    if (ref === layers.ref)
      slide.title =
        (slide.id === "s03" ? "Atención" : "Motivos") +
        " · lectura direccional de {{ref:" +
        motives.ref +
        ".mentions[motivo=m01]}} menciones";
  }
  return { d, template };
}

async function composeStudy(db, scope, run) {
  const { compose, runtime, scope: checkedScope } = local("./src/lib/study-agent/compose.ts");
  const { complete, nextStage, permits, planUnit } = local("./src/lib/study-agent/units.ts");
  const { inspect, blocked } = local("./src/lib/study-agent/gates.ts");
  const { ledger } = local("@noisia/db/study-book/composition-units");
  const { studyRules } = local("./src/lib/study-style/index.ts");
  const actor = (
    await db.query(
      'SELECT id,status,user_type "userType",primary_role "primaryRole",organization_id "organizationId" FROM users WHERE id=$1',
      [scope.actor],
    )
  ).rows[0];
  const ctx = {
    database: db,
    actor,
    locale: "es-MX",
    scope: {
      workspaceId: scope.workspace,
      brandId: scope.brand,
      actorId: actor.id,
      organizationId: scope.organization,
      studyId: scope.study,
    },
  };
  const s = checkedScope(ctx);
  const env = await runtime(ctx);
  const rules = await studyRules(ctx.scope);
  const { d, template } = await recordedDraft(db, ctx, s, run, env);
  const book = ledger(db, s);
  const thread = createHash("sha256").update(s.study).digest("hex");
  let head;
  for (let n = 0; n < 30; n++) {
    const done = await book.state();
    const step = nextStage(done, head?.document);
    if (!step) break;
    const language = env.edition.language;
    const unit = await book.claim({
      request: n ? "next" : "start",
      expected: done.at(-1)?.key,
      thread,
      version: 7,
      mode: "tools",
      language,
      limits: { cap: 5000000, turn: 100000 },
      next: (rows, document, revision) =>
        planUnit(rows, document, revision, { language, rules, mount: false, restart: false }),
    });
    assert.equal(unit?.name, step.name);
    assert.equal(unit.status, "running");
    const base = head?.revision ?? 0;
    async function change(name, args) {
      assert.ok(permits(name, step.name));
      const reply = await compose(
        env,
        name,
        base ? { ...args, base_revision: base } : args,
        "recorded-" + step.name,
      );
      assert.ok(!reply.error, step.name + " " + JSON.stringify(reply.data).slice(0, 600));
      head = await env.store.read();
      assert.equal(head.revision, base + 1);
    }
    switch (step.name) {
      case "plan": {
        const { status, ...plan } = d.plan;
        await change("plan.proponer", plan);
        let slides = JSON.stringify(d.page);
        for (const scene of d.plan.image_style.scenes) {
          const asset = await photo(db, s, scene.key);
          slides = slides.replaceAll(template.photos[scene.key].asset, asset);
        }
        d.page = JSON.parse(slides);
        break;
      }
      case "hallazgos":
        await change("hallazgos.guardar", d.findings);
        break;
      case "revision":
        break;
      case "lista":
        await change("historias.lista", { items: d.story_list.items });
        break;
      case "historias":
        {
          const { page } = inspect(head.document, await env.sources(head.document, "client"));
          for (const scene of d.stories.stories.flatMap((s) => s.scenes)) {
            const source = page.slides.find((s) => s.id === scene.from_slide);
            if (scene.note) scene.note = source.blocks[0].chart?.table.base ?? source.footnote;
          }
        }
        await change("historias.guardar", { cambios: d.stories });
        break;
      case "listo":
        break;
      default: {
        const last = ["s11", "s12", "s22"];
        const slides = d.page.slides.filter((slide) =>
          step.name === "apertura"
            ? !slide.chapter && !last.includes(slide.id)
            : step.name === "cierre"
              ? last.includes(slide.id)
              : slide.chapter === step.name.slice(9),
        );
        await change("pagina.guardar", {
          cambios: slides.map((valor) => ({ op: "agregar", lamina: valor.id, valor })),
        });
      }
    }
    const src = await env.sources(head.document, "client");
    assert.ok(complete(unit, head.revision, head.document, src.refs), step.name);
    await book.finish(unit, "done", 0);
  }
  assert.equal((await book.state()).at(-1)?.name, "listo");
  const src = await env.sources(head.document, "client");
  const { page, findings } = inspect(head.document, src, true);
  assert.ok(page && !blocked(findings), JSON.stringify(findings).slice(0, 900));
  return { head, s };
}
export async function study(db, team, desktop, phone, scope, base, run, log) {
  Object.assign(process.env, {
    NOISIA_STUDY_AGENT_ENABLED: "true",
    NOISIA_AGENT_ENABLED: "true",
    NOISIA_AGENT_STUDIES_ENABLED: "true",
    OPENAI_API_KEY: "offline",
    ANTHROPIC_API_KEY: "offline",
    NOISIA_STUDY_AGENT_CAP_MICRO_USD: "5000000",
  });
  const path = base + "/studies/online";
  await team.visit(path, "Online study", "06-chat");
  const { id } = await measureStudy(db, team, [desktop, phone], scope, 52);

  log("6 medición");
  await startSignalMentionAttributesDrainerV1({ database: db }).close();
  await (await import("./engine.mjs")).serve(db, scope, 52);

  const cwd = process.cwd();
  let publication;
  try {
    process.chdir(resolve("apps/studio"));
    publication = await composeStudy(db, { ...scope, study: id }, run);
  } finally {
    process.chdir(cwd);
  }
  const { head, s } = publication;
  const unpublished = async () => {
    const publications = await db.query("SELECT FROM study_example_publications WHERE workspace_id=$1", [
      scope.workspace,
    ]);
    assert.equal(publications.rowCount, 0);
  };
  await unpublished();
  for (const who of [desktop, phone]) {
    await who.visit(path, "Online study", "06-private");
    assert.equal(await who.page.locator("[data-study-mode],.ui-story-player").count(), 0);
    await who.verify();
  }
  await team.visit(path + "?study=" + id, "Online study", "06-ready");
  const publish = team.button("Publish this revision");
  async function submit(button, op) {
    const [reply] = await Promise.all([
      team.page.waitForResponse(
        (r) =>
          r.request().method() === "POST" &&
          new URL(r.url()).pathname === path &&
          r.request().postData()?.includes(op),
        { timeout: 120000 },
      ),
      team.press(button),
    ]);
    assert.equal(reply.status(), 200);
    assert.equal(await reply.finished(), null);
  }
  await publish.waitFor();
  assert.equal(await team.main.getByText("Falta aclarar la base", { exact: true }).count(), 0);
  await submit(publish, "publish");
  await unpublished();
  const reviews = await db.query(
    `SELECT batch,findings,actual,dismissed_by FROM study_agent_reviews WHERE study_id=$1 ORDER BY batch`,
    [id],
  );
  assert.equal(reviews.rowCount, Math.ceil(head.document.page.slides.length / 4));
  assert.ok(
    reviews.rows.every((r) => r.actual !== null && r.dismissed_by === null && Array.isArray(r.findings)),
  );
  assert.deepEqual(
    reviews.rows.flatMap((r) => r.findings.map((f) => [f.lamina, f.severidad])),
    [["s01", "alto"]],
  );
  await team.main.getByText("Falta aclarar la base", { exact: true }).waitFor();
  const dismiss = team.button("Dismiss the listed findings under my name");
  await dismiss.waitFor();
  await team.snap("06-blocked");
  await unpublished();
  await team.page
    .getByLabel("Reason for dismissing the review")
    .fill("El total coincide con las menciones de la lámina de base.");
  await submit(dismiss, "dismiss");
  await dismiss.waitFor({ state: "hidden" });
  const decision = await db.query(
    "SELECT dismissed_by FROM study_agent_reviews WHERE study_id=$1 AND batch=0",
    [id],
  );
  assert.equal(decision.rows[0].dismissed_by, scope.actor);
  await submit(publish, "publish");
  assert.equal(
    (
      await db.query(
        "SELECT FROM study_example_publications WHERE workspace_id=$1 AND spec_revision_id=$2 AND withdrawn_at IS NULL",
        [scope.workspace, head.id],
      )
    ).rowCount,
    1,
  );
  log("6 composición, revisión y publicación");
  const marker = "Private pending edition";
  head.document.stories.stories[0].title = marker;
  await revisionStore(db, s).save({
    base: head.revision,
    key: "private",
    document: head.document,
    origin: "turno",
    reason: "New draft",
    input: {},
  });
  for (const who of [desktop, phone]) {
    who.denied.push(head.id, marker, "https://posts.example.invalid/");
    await team.page.bringToFront();
    await team.page.locator("#recipient").fill(who.role + "-" + run + "@example.invalid");
    await team.page.evaluate(() => {
      window.copied = null;
    });
    await submit(team.button("Create link"), "share");
    await team.press(team.button("Copy link"));
    const link = new URL(await team.page.evaluate(() => window.copied));
    assert.equal(link.origin, new URL(team.page.url()).origin);
    assert.equal(link.pathname, path);
    assert.ok(link.hash.length > 1);
    await who.page.bringToFront();
    await who.page.emulateMedia({ reducedMotion: "reduce" });
    await who.page.goto(link.href, { waitUntil: "domcontentloaded" });
    if (who === desktop) {
      const slide = who.page.locator("[data-study-mode=present] section[data-slide]").first();
      await slide.waitFor();
      const { width, height } = await slide.boundingBox();
      assert.ok(width > 600 && Math.abs(width - (height * 16) / 9) < 2, JSON.stringify({ width, height }));
      await who.button("View as stories").waitFor();
    } else {
      await who.page.locator('.ui-story-player[data-active="0"]').waitFor();
      await who.press(who.button("Story 1 of 6"));
      await who.press(who.page.getByRole("button", { name: /^2\. / }));
      await who.page.locator('.ui-story-player[data-active="1"]').waitFor();
    }
    assert.ok(!(await who.page.locator("body").innerText()).includes(marker));
    await who.snap("07-published");
    await who.verify();
  }
  log("7 lámina e historias");
}
