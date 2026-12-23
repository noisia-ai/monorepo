import assert from "node:assert/strict";

// Start from an approved brief, then save and approve the next version in
// the manual editor. The confirmation must reach the related panel and chat
// even before the server component refresh arrives.
export async function manualApproval(team, db, brand, base) {
  const { context, page, main, button, press } = team;
  const api = "/api/brands/" + brand + "/engagements";
  const title = "Manual revision";
  const created = await context.request.post(api, { data: { kind: "brand_study", title, answers: {} } });
  assert.equal(created.status(), 201);
  const {
    data: { id },
  } = await created.json();
  const url = api + "/" + id;
  const saved = await context.request.put(url, {
    data: {
      expected_revision: 1,
      expected_title: title,
      answers: {
        business_question: "Where is demand growing?",
        networks: ["instagram"],
        history_months: ["m1"],
        comments: ["no"],
      },
    },
  });
  assert.equal(saved.status(), 200);
  assert.equal((await saved.json()).data.revision, 2);
  assert.equal((await context.request.post(url + "/approve", { data: { revision: 2 } })).status(), 200);
  const path = base + "/briefs/" + id;
  await context.addCookies([{name:"noisia_locale",value:"es-MX",url:new URL(page.url()).origin}]);
  await team.visit(path, title, "09-prior-approval");
  await press(button("Editar a mano"));
  await main.getByText("Aprobado en la revisión 2", { exact: true }).waitFor();
  const question = main.locator(".ui-section").filter({ has: page.getByText("La pregunta", { exact: true }) });
  await press(question.getByRole("button", { name: /^Editar ·/ }).first());
  await question.getByLabel("La pregunta de negocio, en una frase", { exact: true }).fill("Where is demand falling?");
  await press(button("Listo"));
  await main
    .getByText(/Revisión 3/)
    .first()
    .waitFor();
  const warning = main.getByText(/Primero aprueba la última revisión del brief/);
  await warning.waitFor();
  const document = await page.evaluateHandle(() => window.document);
  await page.evaluate(() => {
    const original = window.fetch;
    const gate = new Promise((resolve) => {
      window.releaseRefresh = () => {
        window.fetch = original;
        resolve();
      };
    });
    window.fetch = async (input, init) => {
      const headers = new Headers(init?.headers ?? input?.headers);
      const response = await original(input, init);
      if (headers.get("rsc") === "1") await gate;
      return response;
    };
  });
  try {
    const [response] = await Promise.all([
      page.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname === url + "/approve"),
      press(button("Aprobar brief")),
    ]);
    assert.equal((await response.json()).data.approved_revision, 3);
    assert.equal(
      (await db.query("SELECT approved_revision FROM brand_engagements WHERE id=$1", [id])).rows[0].approved_revision,
      3,
    );
    await button("Aprobar brief").waitFor({ state: "hidden" });
    assert.equal(await warning.count(), 0, "manual approval updated the related panel");
    await main.getByText("Aprobado en la revisión 3", { exact: true }).waitFor();
    assert.equal(await main.getByText("Aprobado en la revisión 2", { exact: true }).count(), 0);
    await press(button("Volver al chat"));
    await main
      .getByText(/Aprobado · Revisión 3/)
      .first()
      .waitFor();
    assert.equal(await button("Aprobar brief").count(), 0);
    assert.equal(await document.evaluate((node) => node === window.document), true);
  } finally {
    await page.evaluate(() => window.releaseRefresh());
    await document.dispose();
  }
  await team.snap("09-approved-manual");
}
