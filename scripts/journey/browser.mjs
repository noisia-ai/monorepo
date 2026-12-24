import assert from "node:assert/strict";
import { refreshAfterPublication } from "./sources.mjs";
import { publish,readEdition } from "./edition.mjs";
import { checkScreen, inspectPayload, inspectBilling } from "./privacy.mjs";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

export async function until(check, reason, deadline = Date.now() + 10000) {
  while (Date.now() < deadline) {
    if (await check()) return;
    await delay(100);
  }
  assert.fail(reason);
}

export async function session(browser, origin, width, role, run, output) {
  const phone = width === 390;
  const context = await browser.newContext({
    baseURL: origin,
    viewport: { width, height: phone ? 844 : 900 },
    hasTouch: phone,
    isMobile: phone,
    timezoneId: "UTC",
    locale: "en-US",
    serviceWorkers: "block",
  });
  await context.addCookies([{ name: "journey", value: role + "-" + run, url: origin, httpOnly: true }]);
  await context.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async (text) => {
          window.copied = text;
        },
      },
    });
  });
  const errors = [],
    pending = new Set(),
    denied = [];
  context.on("response", (response) => {
      const path = new URL(response.url()).pathname;
      const reviewed = /^\/api\/(?:brand-context\/preparation-quote|brands\/(?:call-transcripts\/[^/]+(?:\/intake(?:\/estimate)?)?|[^/]+\/engagements\/[^/]+\/brand-os-proposal(?:\/estimate)?)|data-os\/signal\/[^/]+\/(?:topics\/consolidation(?:\/editorial(?:\/renewal)?)?|semantic-context\/(?:preflight|proposals(?:\/[^/]+(?:\/retry|\/revalidate)?)?)|monitoring\/monthly-insights(?:\/quote)?|reports\/triggers-barriers\/runs(?:\/[^/]+)?|acquisition-plan\/query-generation))$/u.test(path);
      if (role === "team" && !reviewed && !/^\/api\/(?:onboarding\/conversations|brands\/intake-suggestions|data-os\/signal\/[^/]+\/(?:listening(?:\/cycle)?|labeling|topics(?!\/preparation(?:\/|$))(?:\/analysis(?:\/incremental-quote)?)?|corpus\/embeddings(?:\/quote)?|topic-evaluation|memberships\/configuration))(?:\/[^/]+)?$/u.test(path)) return;
      const type = response.headers()["content-type"] ?? "";
      if (
        !/text\/(?:html|x-component)|application\/json/i.test(type) ||
        response.status() === 204 ||
        (response.status() >= 300 && response.status() < 400)
      )
        return;
      const scan = (async () => {
        try {
          const failure = await response.finished();
          if (failure) return;
          const body = await response.text();
          if (role !== "team") inspectPayload(body, denied);
          else {
            assert.ok(!/micro_?usd|usd_per_million_tokens/iu.test(body), "operational response exposed pricing");
            assert.doesNotMatch(
              // Report the failing path only. The assertion must never print the payload.
              body.match(/"(?:[\w-]*_usd|(?:[\w-]+_)?(?:price|cost|cents|tokens)|tokens_upper|resume_run_id|cap|output_token_budget)"\s*:/iu)?.[0] ?? "",
              /./u, "operational response exposed a charge or recovery field"
            );
          }
        } catch (e) {
          errors.push(
            new URL(response.url()).pathname +
              " " +
              (e.code === "ERR_ASSERTION" ? e.message : "unreadable response " + e.name),
          );
        }
      })();
      pending.add(scan);
      scan.finally(() => pending.delete(scan));
    });
  const unexpected = new Set();
  // Only the synthetic post actually fulfilled below may leave this set.
  // The proxy still refuses every off-machine connection.
  async function openSource(anchor, url) {
    assert.equal(new URL(url).origin, "https://posts.example.invalid");
    assert.equal(await anchor.getAttribute("href"), url);
    const fulfill = async route => {
      unexpected.delete(route.request());
      await route.fulfill({contentType:"text/plain",body:"synthetic post"});
    };
    await context.route(url, fulfill);
    try {
      const [popup] = await Promise.all([
        context.waitForEvent("page", {timeout:10000}),
        phone ? anchor.tap() : anchor.click()
      ]);
      await popup.waitForURL(url, {timeout:10000});
      assert.equal(await popup.locator("body").innerText(), "synthetic post");
      assert.ok(await popup.evaluate(() => window.opener === null && !document.referrer));
      await popup.close();
    } finally {
      await context.unroute(url, fulfill);
    }
  }
  const verify = async () => {
    if (role !== "team") await checkScreen(page);
    const responses = [...pending];
    await until(() => responses.every((p) => !pending.has(p)), "response inspection still pending");
    if (role!=="team" || new URL(page.url()).pathname!=="/settings/noisia/usage") {
      assert.doesNotMatch(await page.locator("body").innerText(), /USD\s*[\d{]|\$\d+\.\d{2}|cost of this question/i);
      const hydration=await page.locator("script:not([src])").allTextContents();
      inspectBilling(hydration);
    }
    assert.equal(unexpected.size, 0, "external request");
    assert.deepEqual(errors, []);
  };
  // Observe the native browser network. Routing every asset through Playwright
  // disables the HTTP cache and pauses each request, including Next's RSC stream.
  const pendingRequests = new Map();
  context.on("request", (request) => {
    const url = new URL(request.url());
    if (url.origin !== origin && url.origin !== process.env.SUPABASE_URL) unexpected.add(request);
    pendingRequests.set(request, request.method() + " " + request.resourceType());
  });
  context.on("requestfinished", (request) => pendingRequests.delete(request));
  context.on("requestfailed", (request) => pendingRequests.delete(request));
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  // WebKit can send an empty error name. Keep failing, but identify the
  // document without logging a URL, token, stack or arbitrary error message.
  page.on("pageerror", (error) => {
    const path = new URL(page.url()).pathname;
    const screen = path.endsWith("/sources/imports") ? "imports" : path.endsWith("/studies/online") ? "study" : "other";
    const kind = error.name || (error.message?.includes("ResizeObserver") ? "ResizeObserver" : "unnamed");
    errors.push(`pageerror: ${kind} (${screen})`);
  });
  // A real HTTP 404 for an intentionally denied document produces a browser
  // resource diagnostic. Never suppress errors from scripts or subresources.
  let deniedDocument;
  page.on("response",response=>{
    if(response.request().resourceType()==="document" && response.url()===deniedDocument?.url)
      deniedDocument.status=response.status();
  });
  page.on("console", (m) => {
    if(deniedDocument?.status===404 && m.location().url===deniedDocument.url &&
      /^Failed to load resource:.*\b404\b/iu.test(m.text()))return;
    // Say what failed: without the address and the text, a red run only says that something did.
    if (m.type() === "error") errors.push(`console error: ${m.text().slice(0, 160)} (${new URL(m.location().url || page.url()).pathname})`);
  });
  const press = async (locator) => {
    await locator.waitFor();
    await until(
      () => locator.evaluate((el) => Object.keys(el).some((key) => key.startsWith("__reactProps"))),
      "unhydrated control",
    );
    await (phone ? locator.tap() : locator.click());
  };
  const button = (name) => page.getByRole("button", { name, exact: true });
  const main = page.locator("main:visible").first();
  const snap = async (label, { timeout } = {}) => {
    await mkdir(output, { recursive: true });
    await page.screenshot({ path: join(output, role + "-" + label + ".png"), animations: "disabled", timeout });
  };
  const ready = async (path, title, label, deadline = Date.now() + 10000) => {
    // Client home may commit an intermediate document before Next redirects it.
    // Read the heading in the destination document, within the same 10 s budget.
    await page.waitForURL((url) => url.pathname === path, {
      waitUntil: "domcontentloaded",
      timeout: Math.max(1, deadline - Date.now()),
    });
    await until(
      async () => {
        const h1 = await page.locator("h1:visible").allTextContents();
        return (
          new URL(page.url()).pathname === path &&
          h1.length === 1 &&
          h1[0].trim() === title &&
          !(await main.locator('[aria-busy="true"]:visible,[role="progressbar"]:visible').count())
        );
      },
      "expected " + path + " with h1 " + title + " within 10 s",
      deadline,
    );
    await snap(label);
    await verify();
  };
  const visit = async (path, title, label) => {
    await page.bringToFront();
    deniedDocument=title==="404"?{url:new URL(path,origin).href}:undefined;
    const response = await page.goto(path, { waitUntil: "domcontentloaded" });
    if (response)
      assert.ok(
        response.status() === 200 || (title === "404" && response.status() === 404),
        new URL(path, origin).pathname,
      );
    else assert.equal(page.url(), new URL(path, origin).href); // fragment-only navigation
    await ready(new URL(path, origin).pathname, title === "404" ? "404 · Page not found" : title, label);
    deniedDocument=undefined;
    return response;
  };
  return { context, role, page, openSource, main, button, press, snap, visit, ready, errors, verify, denied, pendingRequests };
}

export async function onboarding(team, run, db) {
  const { page, press, button, visit, ready } = team;
  const name = "Demo " + run;
  await visit("/new/brand", "New brand", "01-new");
  await press(button("New brand"));
  await page.locator("#onboarding-reply").fill(name);
  await press(page.locator("form:has(#onboarding-reply) button[type=submit]"));
  await page.getByText(/Which city should I check\?/).waitFor();
  const clue=page.viewportSize().width===390?"La de Guadalajara, por favor":"Check the shop in Guadalajara.";
  await page.locator("#onboarding-reply").fill(clue);
  await press(page.locator("form:has(#onboarding-reply) button[type=submit]"));
  await page
    .getByText(/Review the brand identity/)
    .first()
    .waitFor();
  const {rows:[proposal]}=await db.query(`SELECT c.sheet, e.estimated_cents*10000 AS estimate, r.cap_micro_usd
    FROM brand_onboarding_conversations c JOIN users u ON u.id=c.opened_by_user_id
    JOIN brand_intake_agent_runs r ON r.actor_user_id=u.id AND r.kind='brand_research'
    JOIN noisia_usage_events e ON e.actor_id=u.id AND e.feature='alta'
      AND e.session_digest=sha256(convert_to('brand_intake_agent_runs:'||r.id::text,'UTF8'))
      AND e.estimated_cents IS NOT NULL
    WHERE u.email=$1`,["team-"+run+"@example.invalid"]);
  assert.ok(proposal);
  const {rows:[totals]}=await db.query(`SELECT
    (SELECT sum(e.estimated_cents)*10000 FROM noisia_usage_events e
      WHERE e.actor_id=u.id AND e.feature='alta') AS recorded,
    (SELECT sum(r.cap_micro_usd) FROM brand_intake_agent_runs r
      WHERE r.actor_user_id=u.id AND r.kind='brand_research' AND r.cost_micro_usd IS NOT NULL) AS quoted
    FROM users u WHERE u.email=$1`,["team-"+run+"@example.invalid"]);
  assert.ok(Number(totals.quoted)>0);
  assert.equal(Number(totals.recorded),Number(totals.quoted));
  assert.equal(Number(proposal.estimate),Number(proposal.cap_micro_usd));
  for (const [field,value] of Object.entries({countries:["MX"],industry:"Retail",industry_sub:["Grocery"],competitors:["Rival "+run],description:"Local grocery store in Guadalajara, Mexico."})){
    const entry=proposal.sheet[field];
    assert.equal(entry.source,"agent");
    assert.equal(entry.evidence.url,"https://shop.example.test/about");
    assert.deepEqual(entry.value,value);
  }
  // Same author and kind, different operation. Creating this brand must leave it alone.
  const unrelated = await db.query(`INSERT INTO brand_intake_agent_runs
    (actor_user_id,kind,idempotency_key,request_digest,model,estimated_input_tokens,max_output_tokens,
     cap_micro_usd)
    SELECT r.actor_user_id,r.kind,'other-'||r.id::text,r.request_digest,r.model,1,1,10000
    FROM brand_intake_agent_runs r JOIN users u ON u.id=r.actor_user_id
    WHERE u.email=$1 AND r.kind='brand_research' LIMIT 1 RETURNING id`, ["team-"+run+"@example.invalid"]);
  assert.equal(unrelated.rowCount,1);
  await db.query(`UPDATE brand_intake_agent_runs SET status='completed',input_tokens=1,output_tokens=1,
    cost_micro_usd=1,result='{}',completed_at=now() WHERE id=$1`,[unrelated.rows[0].id]);
  await team.snap("01-proposals");
  const card = page.getByRole("form", { name: "Who the brand is" });
  await card.locator('[name="onboarding-name"]').fill(name);
  await card.locator('.ui-choice:has([name="onboarding-organization_name"]) [role=combobox]').fill("Group " + run);
  await card.locator('.ui-choice:has([name="onboarding-organization_name"]) [role=combobox]').blur();
  await card.getByText(/Mexico/).first().waitFor();
  await card.getByText(/Grocery/).first().waitFor();
  await press(button("Continue"));
  const details = page.getByRole("form", { name: "What is already known" });
  await details.getByText("Rival "+run).first().waitFor();
  await press(button("Create brand"));
  const slug = "demo-" + run;
  await page
    .locator('a[href="/brands/' + slug + '/briefs"]')
    .first()
    .waitFor();
  await ready("/new/brand", "New brand", "01-created");
  const linked = await db.query(`SELECT e.brand_id, e.organization_id, b.id AS expected_brand,
      b.organization_id AS expected_org, r.id, e.estimated_cents*10000 AS estimate,
      e.actual_cents*10000 AS actual, r.cost_micro_usd
    FROM brand_intake_agent_runs r JOIN users u ON u.id=r.actor_user_id
    JOIN noisia_usage_events e ON e.actor_id=u.id AND e.feature='alta'
      AND e.session_digest=sha256(convert_to('brand_intake_agent_runs:'||r.id::text,'UTF8'))
    JOIN brands b ON b.slug=$2 WHERE u.email=$1 AND r.kind='brand_research'`, ["team-"+run+"@example.invalid",slug]);
  const own = linked.rows.filter(row=>row.id!==unrelated.rows[0].id);
  assert.ok(own.length>0);
  assert.equal(own.reduce((sum,row)=>sum+Number(row.estimate),0),Number(totals.quoted));
  for(const row of own){
    assert.equal(row.brand_id,row.expected_brand);
    assert.equal(row.organization_id,row.expected_org);
    assert.equal(Number(row.actual),Number(row.cost_micro_usd));
  }
  assert.equal(linked.rows.find(row=>row.id===unrelated.rows[0].id)?.brand_id,null);
  return slug;
}

export async function brief(team, base, run, fourNetworks = false) {
  const { page, press, button, main, visit, ready } = team;
  await visit(base + "/briefs", "Briefs", "02-list");
  await page.waitForLoadState("load");
  const navigation = [];
  const track = (response) => {
    if (new URL(response.url()).pathname.startsWith(base + "/briefs/")) navigation.push(response.status());
  };
  page.on("response", track);
  const deadline = Date.now() + 10000;
  const [created] = await Promise.all([
    page.waitForResponse(
      (res) => res.request().method() === "POST" && new URL(res.url()).pathname.endsWith("/engagements"),
    ),
    press(button("New brief")),
  ]);
  assert.equal(created.status(), 201, "brief creation");
  const { data } = await created.json();
  assert.match(data.id, /^[\da-f-]{36}$/);
  const path = base + "/briefs/" + data.id;
  try {
    await ready(path, data.title, "02-new", deadline);
  } catch (error) {
    console.log("Brief detail HTTP statuses", navigation);
    throw error;
  } finally {
    page.off("response", track);
  }
  async function turn(message,reply,n){
    const field=main.getByLabel("Message Brief",{exact:true});
    await field.fill(message);
    // Report only the turn and HTTP statuses. Never log the draft or query string.
    const refreshes = [];
    const trackRefresh = r => {
      if (new URL(r.url()).pathname === path) refreshes.push(r.status());
    };
    page.on("response", trackRefresh);
    try {
      const [response]=await Promise.all([
        page.waitForResponse(r=>r.request().method()==="POST" && new URL(r.url()).pathname.endsWith("/"+data.id+"/chat")),
        press(button("Send"))
      ]);
      assert.equal(response.status(),200,"brief reply "+n);
      assert.equal((await response.json()).data.messages.length,n*2);
      await main.getByText(reply,{exact:true}).waitFor();
      // A pending server transition can recover via a fresh GET. An enabled
      // server-rendered textarea alone does not mean React can accept input.
      await page.waitForFunction(() => {
        const field = document.getElementById("brief-reply");
        return field && !field.disabled && Object.keys(field).some(key => key.startsWith("__reactProps"));
      });
      await main.getByText(reply,{exact:true}).waitFor();
    } catch (error) {
      console.log("Brief turn", n, "detail HTTP statuses after reply", refreshes);
      throw error;
    } finally {
      page.off("response", trackRefresh);
    }
    if(page.viewportSize().width===390) {
      // Sample both controls in the same layout, after fonts and the scroll
      // that follows React's commit. Keep the actual no-overlap assertion.
      const tabs = main.getByRole("tab",{name:"Chat",exact:true});
      await tabs.waitFor();
      const checkSend = async () => {
        const geometry = await button("Send").evaluate(async (send, chat) => {
          await document.fonts.ready;
          await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
          if (!send.isConnected || !chat.isConnected) return null;
          const a = send.getBoundingClientRect(), b = chat.getBoundingClientRect();
          return {top:a.top,bottom:a.bottom,height:a.height,tabs:b.top};
        }, await tabs.elementHandle());
        assert.ok(geometry && geometry.height>0 && geometry.top>=0 && geometry.bottom<=geometry.tabs,
          "Send must clear the mobile tabs "+JSON.stringify(geometry));
      };
      await checkSend();
      if (n === 3) {
        // Simulate the late reflow of a wrapped reply after the refresh.
        const message = main.getByText(reply,{exact:true});
        const previous = await message.evaluate(el => {
          const value = el.style.paddingBottom;
          el.style.paddingBottom = "120px";
          return value;
        });
        try {
          await checkSend();
        } finally {
          await message.evaluate((el,value) => { el.style.paddingBottom = value; }, previous);
        }
        await checkSend();
      }
    }
    await team.snap("02-turn-"+n);
  }
  await turn("We need to improve delivery.","Which markets should I include?",1);
  await team.visit(path,data.title,"02-resume");
  await main.getByText("Which markets should I include?",{exact:true}).waitFor();
  await turn(fourNetworks ? "Mexico, TikTok, X, Instagram and Facebook. Three months, posts only." : "Mexico, Facebook and Instagram. Three months, posts only.","What question should the study answer?",2);
  await turn("How does it affect loyalty?","Your draft is ready to review.",3);
  if(page.viewportSize().width===390)await press(main.getByRole("tab",{name:"Document"}));
  await main.getByText("How does delivery affect loyalty?",{exact:true}).waitFor();
  await main.getByText("Initial keywords",{exact:true}).first().waitFor();
  await main.getByText(fourNetworks ? "Facebook, Instagram, TikTok, X" : "Facebook, Instagram",{exact:true}).first().waitFor();
  await team.snap("02-document");
  await button("Approve brief").evaluate(el=>el.scrollIntoView({block:"center",behavior:"instant"}));
  await team.snap("02-collection");
  await press(button("Edit by hand"));
  await press(button("Edit · Name of the brief"));
  await main.getByRole("textbox",{name:/^Name of the brief/}).fill("Journey");
  await press(button("Done"));
  await main.getByText("Journey",{exact:true}).first().waitFor();
  async function edit(section, label, value, revision) {
    const group = main.locator(".ui-section").filter({ has: page.getByText(section, { exact: true }) });
    await press(group.getByRole("button", { name: /^Edit ·/ }).first());
    await group.getByLabel(label, { exact: true }).fill(value);
    await press(button("Done"));
    await main.getByText(new RegExp("Revision " + revision)).first().waitFor();
    assert.equal(await button("Save").count(), 0);
  }
  const revision = team.role === "team" ? 7 : 6;
  if (team.role === "team") await edit("Noisia fills this in", "Final research question", "How do delivery times affect repeat orders?", 5);
  await edit("The question", "The business question, in one sentence", "What brings people back and what makes them leave?", revision-1);
  await edit("General information", "Company", "Group " + run, revision);
  await team.snap("02-manual");
  const [approval]=await Promise.all([
    page.waitForResponse(r=>r.request().method()==="POST" && new URL(r.url()).pathname.endsWith("/"+data.id+"/approve")),
    press(button("Approve brief"))
  ]);
  assert.equal((await approval.json()).data.newlyApproved,true);
  const retry=await team.context.request.post(approval.url(),{data:{revision}});
  assert.equal((await retry.json()).data.newlyApproved,false);
  await main
    .getByText(/Approved/)
    .first()
    .waitFor();
  if (fourNetworks) return { engagement: data.id };
  await press(button("More actions"));
  await press(page.getByText("Share", { exact: true }));
  const panel = page.getByRole("dialog");
  await panel.getByRole("combobox").waitFor();
  await team.snap("02-approve");
  const expected = "/brief-review/" + data.id;
  const links = await share(team, run, panel, expected);
  await press(panel.getByRole("link", { name: "Review brief" }));
  await ready(expected, "Review brief", "02-shared");
  await main.getByText("Group " + run).waitFor();
  return { links, engagement: data.id };
}

async function share(team, run, panel, expected) {
  const { page, button, press } = team;
  const links = {};
  for (const role of ["admin", "reader"]) {
    const email = role + "-" + run + "@example.invalid";
    const field = panel.getByRole("combobox");
    await field.waitFor();
    if (!(await field.innerText()).includes(email)) {
      await press(field);
      await press(page.getByRole("option", { name: email }));
    }
    if(role==="admin")await press(panel.getByRole("switch",{name:"Allow suggestions"}).locator(".."));
    const n = await button("Revoke").count();
    await press(button("Create link"));
    await button("Revoke").nth(n).waitFor();
    await page.evaluate(() => {
      window.copied = null;
    });
    await press(button("Copy link"));
    const link = new URL(await page.evaluate(() => window.copied));
    assert.equal(link.origin, new URL(page.url()).origin);
    assert.equal(link.pathname, expected);
    assert.ok(link.hash.startsWith("#brief="));
    links[role] = link.pathname + link.hash;
  }
  assert.notEqual(links.admin, links.reader);
  return links;
}

export async function readBrief(client, links, run) {
  const { main, role, visit, ready } = client;
  const path = links[role].split("#")[0];
  await visit(links[role === "admin" ? "reader" : "admin"], "Review brief", "02-other-link");
  await main.getByText("This revision is unavailable. Check your access.", { exact: true }).waitFor();
  assert.ok(!(await main.innerText()).includes("Group " + run));
  assert.equal(await main.locator("#study-message").count(),0);
  await ready(path, "Review brief", "02-wrong-person");
  await visit(links[role], "Review brief", "02-review");
  await main.getByText("Revision 7", { exact: true }).waitFor();
  await main.getByText("Group " + run).waitFor();
  assert.equal(await client.button("Share revision").count(), 0);
  assert.equal(await client.button("Create link").count(), 0);
  await ready(path, "Review brief", "02-open");
  const conversation=main.getByRole("region",{name:"Ask about this brief"});
  await conversation.locator("#study-message").fill("Which business question did we share?");
  await client.press(conversation.getByRole("button",{name:"Send message"}));
  const answer=conversation.getByText("What brings people back and what makes them leave?",{exact:true});
  await answer.waitFor();
  await answer.scrollIntoViewIfNeeded();
  assert.doesNotMatch(await conversation.innerText(),/Private prompt|run_id|Continue/);
  await client.verify();
  await client.snap("02-client-brief");
}

export async function listening(actor, base, run, count, team) {
  const { role, main, page, visit, press, ready, button } = actor;
  const overview = base + "/listening",
    topics = overview + "/topics",
    mentions = overview + "/mentions";
  const phone = page.viewportSize().width === 390;
  const metric = async () =>
    until(
      async () => new RegExp("Mentions\\s+" + count + "\\b").test(await main.innerText()),
      "wrong total in " + new URL(page.url()).pathname,
    );
  const navigate = async (path, title, label) => {
    const anchor = page.locator((phone ? ".ui-brand-tabs " : "") + 'a[href="' + path + '"]:visible').first();
    await press(anchor);
    await ready(path, title, label);
  };
  if (role === "team") {
    await visit(base, "Home", "06-home");
    const context = main.locator("header").filter({ has: page.locator("h1") }).locator(".ui-secondary");
    assert.equal((await context.innerText()).split(" · ")[0], "Demo " + run);
    await main.getByText(count + " collected mentions", { exact: true }).waitFor();
    const recent = main.locator('ul[aria-label="Latest mentions"] a[href]');
    await recent.nth(3).waitFor();
    assert.equal(await recent.count(), 4);
    for (const href of await recent.evaluateAll(links => links.map(link => link.href))) {
      const search = new URL(href).searchParams;
      assert.equal(search.get("conversation_segment"), "all");
      assert.ok(search.get("mention"));
    }
    const changed = main.locator('ul[aria-label="Topics with the biggest changes"] a[href]');
    await changed.first().waitFor();
    const period = new URL(await recent.first().evaluate(link=>link.href)).searchParams;
    for (const href of await changed.evaluateAll(links=>links.map(link=>link.href))) {
      const target = new URL(href);
      assert.equal(target.pathname, topics);
      assert.ok(target.searchParams.get("topico"));
      assert.equal(target.searchParams.get("desde"),period.get("start"));
      assert.equal(target.searchParams.get("hasta"),period.get("end"));
    }
    await press(main.getByText("Open Overview", { exact: true }));
  } else {
    await page.bringToFront();
    await page.goto(base, { waitUntil: "domcontentloaded" });
  }
  await ready(overview, "Overview", "06-overview");
  await metric();
  await main.locator("#ask-noisia textarea").fill("How many mentions are in the current overview?");
  await press(button("Ask"));
  if(role!=="team"){
    await main.getByText("Your question is waiting for the team.").waitFor();
    assert.equal(await button("Continue").count(),0);
    await actor.snap("06-client-waiting");
    assert.equal(await main.getByText(/A client question is paused/).count(),0);
    await team.page.bringToFront();
    await team.visit(overview,"Overview","06-"+role+"-paused");
    const pending=team.main.getByText(/A client question is paused/);
    await pending.waitFor();
    await team.press(pending.getByRole("button",{name:"Continue",exact:true}));
    await pending.waitFor({state:"detached"});
    await page.bringToFront();
    await press(main.locator("#ask-noisia").getByRole("button",{name:"Check answer",exact:true}));
  }
  await main.getByText("Overview recorded " + count + " mentions.", { exact: true }).waitFor();
  if(role==="team"){

    await main.locator("#ask-noisia textarea").fill("What is the current total?");
    await press(button("Ask"));
    await main.getByText("Overview recorded " + count + " mentions.", { exact: true }).waitFor();
  }else assert.equal(await main.getByText(/Cost of this question/).count(),0);
  if(role==="team")await main.locator("#ask-noisia").evaluate(el=>el.scrollIntoView({block:"center"}));
  await ready(overview, "Overview", "06-ask");
  const attachment=main.locator("#ask-noisia").getByRole("button",{name:"Attach survey (CSV)",exact:true});
  if(role==="team"){
    const panel = main.locator("#ask-noisia");
    await panel.locator("textarea").fill("Which period did you mean?");
    await press(button("Ask"));
    await panel.getByText("Choose a month to compare.", { exact: true }).waitFor();
    assert.doesNotMatch(await panel.innerText(), /Overview recorded/);
    await actor.snap("06-prose");
    const [chooser]=await Promise.all([page.waitForEvent("filechooser"),press(attachment)]);
    await chooser.setFiles({name:"table.csv",mimeType:"text/csv",buffer:Buffer.from("group,count\nA,3500\nB,1500\n")});
    await main.locator("#ask-noisia textarea").fill("Compare the groups in my table");
    await press(button("Ask"));
    await main.getByText("Totals by group · A 3500 · B 1500",{exact:true}).waitFor();
    assert.doesNotMatch(await main.innerText(),/Unverified stdout sentinel/);
    await actor.snap("06-table");
  }else {
    assert.equal(await attachment.count(),0);
    assert.equal(await main.locator('#ask-noisia input[type=file]').count(),0);
  }
  await navigate(topics, "Topics", "06-topics");
  await metric();
  if (phone) await press(main.getByRole("button", { name: /1 subtopic/ }));
  await press(main.getByRole("button", { name: /Customer experience/ }).first());
  await main.getByText("View in Mentions", { exact: true }).first().waitFor();
  await ready(topics, phone ? "Customer experience" : "Topics", "06-detail");
  const recorded=async(question,reply,label,kpi)=>{
    const panel=main.locator("#ask-noisia");
    await panel.locator("textarea").waitFor();
    assert.equal(await panel.count(),1);
    await panel.locator("textarea").fill(question);
    await press(panel.getByRole("button",{name:"Ask",exact:true}));
    const answer=panel.getByText(reply,{exact:true});
    await answer.waitFor({timeout:35000});
    await answer.evaluate(el=>el.scrollIntoView({block:"center"}));
    if(kpi!==undefined){
      const value=panel.locator('[data-analysis-chart="kpi"] .ui-kpi');
      await value.waitFor();
      assert.equal((await value.innerText()).trim(),String(kpi));
    }
    await actor.snap("06-analyst-"+label);
    await press(panel.getByRole("button",{name:"Save to board",exact:true}));
    const title=panel.getByLabel("Exploration title",{exact:true});
    assert.equal(await title.inputValue(),"Selected mentions");
    await title.fill({topic:"Service",filtered:"Delivery",studies:"Conversation"}[label]);
    if(label==="topic")await panel.getByLabel("Board name",{exact:true}).fill("Customer voice");
    else await panel.getByText("Customer voice",{exact:true}).first().waitFor();
    await press(panel.getByRole("button",{name:"Save exploration",exact:true}));
    await panel.getByText("Saved to board",{exact:true}).waitFor();
    await actor.snap("06-saved-"+label);
  };
  if(role==="team")await recorded("How many in this topic?",/Customer experience recorded [\d,]+ mentions/,"topic");
  await metric();
  await navigate(mentions, "Mentions", "06-mentions");
  await main
    .getByText(count + (phone ? " collected" : " mentions"), { exact: true })
    .first()
    .waitFor();
  await page.goBack();
  await ready(topics, phone ? "Customer experience" : "Topics", "06-back");
  await metric();
  await page.goForward();
  await ready(mentions, "Mentions", "06-forward");
  await main
    .getByText(count + (phone ? " collected" : " mentions"), { exact: true })
    .first()
    .waitFor();

  // Check the first deferred request itself, before any manual filter edit.
  const [firstRead] = await Promise.all([
    page.waitForRequest(r => r.method() === "GET" && /^\/api\/data-os\/signal\/[^/]+\/mentions$/u.test(new URL(r.url()).pathname)),
    visit(mentions + "?view=all_conversations", "Mentions", "06-default-period"),
  ]);
  const range = new URL(firstRead.url()).searchParams;
  const start = range.get("start"), end = range.get("end");
  assert.ok(start && end, "missing initial period");
  assert.equal(Date.parse(end) - Date.parse(start), 29 * 86400000, "expected 30 inclusive days");
  await main.getByText(count + (phone ? " collected" : " mentions"), { exact:true }).first().waitFor();

  const dialog = page.getByRole("dialog").last();
  const apply = () => press(dialog.getByRole("button", { name: "Apply", exact: true }));
  const field = (name) => press(dialog.getByRole("button", { name }).first());
  if (phone) {
    await press(page.getByRole("button", { name: /^Filters/ }).first());
    await field(/^Network/);
  } else await press(button("Network"));
  await press(dialog.getByRole("checkbox", { name: /Instagram/i }));
  await apply();
  if (phone) await field(/^Search mentions/);
  else {
    await dialog.waitFor({ state: "hidden" });
    await page.waitForURL((u) => u.searchParams.get("platform") === "instagram");
    await main
      .getByText("1–" + count / 2 + " of " + count / 2, { exact: true })
      .first()
      .waitFor();
    await press(button("More filters"));
  }
  await dialog.getByRole("textbox", { name: "Search mentions" }).fill("delivery");
  await apply();
  if (phone) await apply();
  await dialog.waitFor({ state: "hidden" });
  await page.waitForURL(
    (u) => u.searchParams.get("q") === "delivery" && u.searchParams.get("platform") === "instagram",
  );
  const matches = count / 4;
  await main
    .getByText("1–" + matches + " of " + matches, { exact: true })
    .first()
    .waitFor();
  if (phone) await main.getByText(matches + " matching filters", { exact: true }).waitFor();
  else {
    await press(button("About Mentions"));
    await page
      .getByText(new RegExp("The list shows " + matches + " with visible text"))
      .first()
      .waitFor();
  }
  const visible = await main.innerText();
  assert.ok(visible.includes("Rival " + run + " delivery"));
  assert.doesNotMatch(visible, /service observation|Demo \w+ delivery observation/);
  await ready(mentions, "Mentions", "06-filter");
  if(role==="team"){
    await page.keyboard.press("Escape");
    await recorded("Show this filtered total as a KPI","I found "+matches+" mentions in the list.","filtered",matches);
    await visit(base+"/studies","Studies","06-analyst-entry");
    await recorded("What did we collect for this period?",/Overview recorded [\d,]+ mentions/,"studies");
  }
}

export async function online(team, clients, base, run, db, scope, study) {
  const path = base + "/studies/online",
    title = "Online study";
  const { main, visit, button, press, page, ready } = team;
  await visit(path+"?study="+study.id, title, "07-start");
  await main.getByText(/PDF and editable PPTX files become available/).waitFor();
  const edition=await publish(team,db,scope,study);
  const {cover}=edition;
  const replays=[];
  for(const client of clients)client.denied.push(...edition.denied);
  await main.getByText(cover, { exact: true }).waitFor();
  await ready(path, title, "07-published");
  await visit(base, "Home", "07-home");
  const published = main.locator('ul[aria-label="Recent studies"] a[href]');
  await published.first().waitFor();
  const targets = await published.evaluateAll(links=>links.map(link=>link.href));
  assert.ok(targets.some(href=>{
    const target = new URL(href);
    return target.pathname===base+"/studies" && target.searchParams.get("study")===study.id;
  }),"the published study is linked from Home");
  const checkStatus=async(label,name)=>{
    await visit(base+"/studies","Studies",name);
    const row=main.locator('a[href$="/studies/'+study.id+'"]');
    await row.waitFor();
    assert.ok((await row.innerText()).includes(label));
  };
  await checkStatus("Published","07-published-list");
  await press(main.getByRole("link",{name:"Prepare & publish",exact:true}));
  await page.waitForURL(url=>url.pathname===path && url.searchParams.get("prepare")==="1");
  await button("Journey").waitFor();
  assert.equal(await button("Create link").count(),0,"preparation must offer other studies even when one is published");
  await team.snap("07-choose-after-publishing");
  await press(button("Journey"));
  await button("Create link").waitFor();
  await refreshAfterPublication(team,db,scope,base,run);
  await visit(path,title,"07-refreshed");
  await main.getByText(cover,{exact:true}).waitFor();
  await button("Withdraw study and links").waitFor();
  const links = new Map();
  for (const client of clients) {
    await main.locator("#recipient").fill(client.role + "-" + run + "@example.invalid");
    await page.evaluate(() => {
      window.copied = null;
    });
    await press(button("Create link"));
    await press(button("Copy link"));
    const url = new URL(await page.evaluate(() => window.copied));
    assert.equal(url.origin + url.pathname, page.url());
    assert.ok(url.hash.length > 1);
    // A failed revoke must leave the existing, still-valid link copyable.
    const recipient = client.role + "-" + run + "@example.invalid";
    const changed = await db.query("UPDATE users SET email=$2 WHERE email=$1 RETURNING id",
      [recipient, "moved-" + recipient]);
    assert.equal(changed.rowCount, 1);
    try {
      await press(button("Revoke link"));
      await main.getByText("The study could not be opened.", { exact: true }).waitFor();
    } finally {
      await db.query("UPDATE users SET email=$2 WHERE id=$1", [changed.rows[0].id, recipient]);
    }
    await page.evaluate(() => { window.copied = null; });
    await press(button("Copy link"));
    await until(() => page.evaluate(() => !!window.copied), "lost recipient link");
    assert.equal(await page.evaluate(() => window.copied), url.href);
    await team.snap("07-revoke-failed-" + client.role);
    links.set(client, url.pathname + url.hash);
  }
  const open = async (client, link, allowed, label) => {
    await client.visit(link, title, "07-" + label);
    await client.main.getByText(allowed ? cover : "The study could not be opened.", { exact: true }).waitFor();
    assert.equal(await client.main.locator("#recipient").count(), 0);
    if (allowed) {
      replays.push(await readEdition(client,edition));
    } else {
      assert.equal(await client.main.locator("iframe").count(), 0);
      assert.ok(!(await client.main.innerText()).includes(cover));
    }
    await client.ready(path, title, "07-" + label + "-verified");
  };
  for (const client of clients) {
    await open(client, links.get(clients.find((c) => c !== client)), false, "wrong-person");
    await open(client, links.get(client), true, "opened");
  }
  await page.bringToFront();
  await press(button("Withdraw study and links"));
  await main.getByText("Study withdrawn.").waitFor();
  await ready(path, title, "07-withdrawn");
  const removed=await db.query(`SELECT pdf IS NULL AND pptx IS NULL AS cleared,pdf_sha256 AS digest,pptx_sha256 AS pptx FROM study_example_publications
    WHERE workspace_id=$1 AND withdrawn_at IS NOT NULL AND pptx_sha256 IS NOT NULL AND pdf_sha256=$2`,[scope.workspace,edition.digest]);
  assert.deepEqual(removed.rows,[{cleared:true,digest:edition.digest,pptx:edition.pptx}]);
  await checkStatus("Ready to write","07-withdrawn-list");
  for(const replay of replays)await replay();
  for (const client of clients) {
    await client.page.reload({ waitUntil: "domcontentloaded" });
    await open(client, links.get(client), false, "withdrawn");
  }
}
