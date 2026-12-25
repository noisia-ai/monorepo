import assert from "node:assert/strict";
import test from "node:test";
import { studyActionInputSchemaV1, studyBriefChoiceV1, studyContinueInputSchemaV1, studyCreateInputSchemaV1 } from "./signal-study-api";

const idempotency_key = "00000000-0000-4000-8000-000000000001";
const input = { name: "Sparkling water study", idempotency_key,
  subject: { kind: "category", name: "sparkling water", category: "sparkling water", own_brand: "Brand One", competitors: [], alternatives: [] } };

test("a study is created without a ceiling: the server sets it, and there is no least amount to ask for", () => {
  assert.equal(studyCreateInputSchemaV1.safeParse(input).success, true);
  assert.equal(studyCreateInputSchemaV1.safeParse({ ...input, cap_micro_usd: 1_000_000 }).success, false, "a caller cannot set the ceiling");
  for (const cap_micro_usd of [0, -1, 0.5, 900_000_000]) assert.equal(studyCreateInputSchemaV1.safeParse({ ...input, cap_micro_usd }).success, false);
  assert.equal(studyCreateInputSchemaV1.safeParse({ ...input, workspace_id: "injected" }).success, false);
});

test("going on with a paused study sends only the action and the key of the click", () => {
  assert.equal(studyContinueInputSchemaV1.safeParse({ action: "continue", idempotency_key }).success, true);
  assert.equal(studyContinueInputSchemaV1.safeParse({ action: "continue" }).success, false);
  assert.equal(studyContinueInputSchemaV1.safeParse({ action: "continue", idempotency_key, cap_micro_usd: 50_000_000 }).success, false, "the ceiling is not the client's to send");
  assert.equal(studyContinueInputSchemaV1.safeParse({ action: "retry", idempotency_key }).success, false);
  // A study that exists is asked to go on or to stop, and nothing else travels with either.
  assert.deepEqual(["continue", "cancel", "discard", "retry", "delete"].map(action => studyActionInputSchemaV1.safeParse({ action, idempotency_key }).success), [true, true, true, false, false]);
  assert.equal(studyActionInputSchemaV1.safeParse({ action: "discard" }).success, false);
  assert.equal(studyActionInputSchemaV1.safeParse({ action: "cancel" }).success, false);
  assert.equal(studyActionInputSchemaV1.safeParse({ action: "cancel", idempotency_key, study_id: "another" }).success, false);
});

test("a study is offered to start from the approved revision of a brief, or from its latest one when nobody approved it", () => {
  assert.deepEqual(studyBriefChoiceV1({ status: "approved", approved_revision: 2, revision: 3 }), { approved: true, revision: 2 });
  assert.deepEqual(studyBriefChoiceV1({ status: "draft", approved_revision: null, revision: 4 }), { approved: false, revision: 4 },
    "the approval does not hold the study back");
  assert.equal(studyBriefChoiceV1({ status: "archived", approved_revision: 2, revision: 3 }), null);
  assert.equal(studyBriefChoiceV1({ status: "draft", approved_revision: null, revision: 0 }), null, "a brief with nothing written starts nothing");
});


test("choosing a brief fills what the brief already says, and never what the person wrote", async () => {
  const { studyFormFromBriefV1 } = await import("./signal-study-api");
  const empty = { name: "", kind: "category" as const, subject: "", category: "", own_brand: "", competitors: "", alternatives: "", lexicon: "" };
  const brief = { title: "  Sparkling water in Mexico ", answers: { brand_subject: "Brand  One sparkling water", industry: "Sparkling water",
    study_subject: "brand_vs_competitors", competitors: "Fizz Co, Bubble House y Tonic & Co; Agua Uno\nFizz Co", company: "Brand One Holdings" } };
  const filled = studyFormFromBriefV1(empty, brief);
  assert.deepEqual(filled, { ...empty, name: "Sparkling water in Mexico", kind: "own_brand", subject: "Brand One sparkling water", category: "Sparkling water",
    own_brand: "Brand One sparkling water", competitors: "Fizz Co\nBubble House\nTonic & Co\nAgua Uno" });
  // The fields the form does not read from the brief stay as they were.
  assert.equal(filled.alternatives, ""); assert.equal(filled.lexicon, "");
  // A brief about the whole category makes a study of the category; one that does not say leaves the kind alone.
  assert.equal(studyFormFromBriefV1(empty, { title: "A", answers: { study_subject: "whole_category" } }).kind, "category");
  assert.equal(studyFormFromBriefV1({ ...empty, kind: "alternative" }, { title: "A", answers: {} }).kind, "alternative");
  // What the person already wrote is theirs: only the empty fields are filled, and the kind is no longer the brief's to say.
  const written = studyFormFromBriefV1({ ...empty, name: "My study", category: "Soft drinks", kind: "category" }, brief);
  assert.equal(written.name, "My study"); assert.equal(written.category, "Soft drinks"); assert.equal(written.kind, "category");
  assert.equal(written.subject, "Brand One sparkling water");
  // Answers that are not text (a list, a number, nothing) fill nothing, and long ones are cut to what the form accepts.
  const odd = studyFormFromBriefV1(empty, { title: "T".repeat(300), answers: { brand_subject: ["a"], industry: 3, competitors: null } });
  assert.deepEqual([odd.subject, odd.category, odd.own_brand, odd.competitors], ["", "", "", ""]);
  assert.equal(odd.name.length, 200);
  // What it fills passes the form's own check once the person adds nothing else.
  assert.equal(studyCreateInputSchemaV1.safeParse({ name: filled.name, idempotency_key, subject: { kind: filled.kind, name: filled.subject, category: filled.category,
    own_brand: filled.own_brand, competitors: filled.competitors.split("\n"), alternatives: [] } }).success, true);

  const { readFile } = await import("node:fs/promises");
  const screen = await readFile(new URL("../../components/brands/Studies.tsx", import.meta.url), "utf8");
  // It reads the revision the study will start from, and says that it filled the form.
  assert.match(screen, /const read = engagement\?\.data\?\.revisions\.find\(item => item\.revision === briefRevision\);/u);
  assert.match(screen, /setForm\(current => studyFormFromBriefV1\(current, from, brandCategory\)\);/u);
  // The category is asked of the brand's labeling settings; if they cannot be read the brief's is the starting point.
  assert.match(screen, /fetch\(`\/api\/data-os\/signal\/\$\{encodeURIComponent\(workspaceId\)\}\/labeling\/settings`, \{ cache: "no-store" \}\)\.then\(json\)\.catch\(\(\) => null\)/u);
  assert.match(screen, /t\(filledFrom\.category === "brand" \? "form\.fromBriefBrandCategory" : filledFrom\.category === "brief" \? "form\.fromBriefOwnCategory" : "form\.fromBrief"\)/u);
  for (const locale of ["es-MX", "en-US"]) {
    const messages = JSON.parse(await readFile(new URL(`../../../messages/${locale}.json`, import.meta.url), "utf8"));
    for (const key of ["fromBrief", "fromBriefBrandCategory", "fromBriefOwnCategory"]) assert.equal(typeof messages.Studies.form[key], "string", key);
    // The form says which of the two the category is.
    assert.notEqual(messages.Studies.form.fromBriefBrandCategory, messages.Studies.form.fromBriefOwnCategory);
  }
});

test("the category of a study is the one in the brand's labeling settings; the brief's only when the brand has none", async () => {
  const { studyFormCategoryFromV1, studyFormFromBriefV1 } = await import("./signal-study-api");
  const empty = { name: "", kind: "category" as const, subject: "", category: "", own_brand: "", competitors: "" };
  const brief = { title: "Sparkling water", answers: { brand_subject: "Brand One", industry: "Drinks and refreshments" } };
  // The cut of a study is made with the brand's category, so that is the one the form starts from.
  assert.equal(studyFormFromBriefV1(empty, brief, "  Sparkling   water ").category, "Sparkling water");
  assert.equal(studyFormCategoryFromV1(empty, brief, "Sparkling water"), "brand");
  // A brand with no category yet, or settings that could not be read: the brief's, and the form says so.
  for (const none of [null, undefined, "", "   "]) {
    assert.equal(studyFormFromBriefV1(empty, brief, none).category, "Drinks and refreshments");
    assert.equal(studyFormCategoryFromV1(empty, brief, none), "brief");
  }
  // Neither has one: nothing is filled and nothing is said about it.
  assert.equal(studyFormFromBriefV1(empty, { title: "A", answers: {} }, null).category, "");
  assert.equal(studyFormCategoryFromV1(empty, { answers: {} }, null), null);
  // A category the person already wrote stays, and the form does not claim to have filled it.
  const written = { ...empty, category: "Soft drinks" };
  assert.equal(studyFormFromBriefV1(written, brief, "Sparkling water").category, "Soft drinks");
  assert.equal(studyFormCategoryFromV1(written, brief, "Sparkling water"), null);
  // The rest of the form is filled the same with or without the brand's category.
  assert.equal(studyFormFromBriefV1(empty, brief, "Sparkling water").subject, "Brand One");
});

test("the server says whether a study can go on or be canceled, and the row acts on that study and on no other", async () => {
  const { studyContinueKindV1, studyControlBodyV1, studyNeedsNewOneV1 } = await import("./signal-study-api");
  const { studyStatusKeyV1 } = await import("../../components/brands/Studies");
  const failed = { status: "failed", error_code: "study_run_database_unavailable" };
  // What the server says is what the row offers: nothing is worked out again from the code of the stop.
  assert.equal(studyContinueKindV1({ ...failed, can_continue: "retry" }), "retry");
  assert.equal(studyContinueKindV1({ ...failed, can_continue: null }), null);
  assert.equal(studyContinueKindV1({ status: "failed", error_code: "study_cap_reached", can_continue: "ceiling" }), "ceiling");
  assert.equal(studyContinueKindV1({ status: "failed", error_code: "study_cap_reached", can_continue: null }), null, "the server's word wins over the old rule");
  assert.equal(studyContinueKindV1({ ...failed, can_continue: "something_else" as never }), null);
  // A server that does not say it yet is read as before: only the ceiling goes on.
  assert.equal(studyContinueKindV1({ status: "failed", error_code: "study_cap_reached" }), "ceiling");
  assert.equal(studyContinueKindV1(failed), null);
  assert.equal(studyContinueKindV1({ status: "running", error_code: null }), null);

  // Going on and canceling say only what to do. The study is the one of the address, so trying again never creates
  // another study, and the answers already paid for belong to the one that goes on.
  assert.deepEqual(studyControlBodyV1("continue"), { action: "continue" });
  assert.deepEqual(studyControlBodyV1("cancel"), { action: "cancel" });
  assert.equal(studyContinueInputSchemaV1.safeParse({ ...studyControlBodyV1("continue"), idempotency_key }).success, true);
  // What each button sends is what the route accepts for that action, and nothing the route would take for the other.
  const { studyActionInputSchemaV1, studyCancelInputSchemaV1 } = await import("./signal-study-api");
  assert.equal(studyCancelInputSchemaV1.safeParse({ ...studyControlBodyV1("cancel"), idempotency_key }).success, true);
  assert.equal(studyCancelInputSchemaV1.safeParse({ ...studyControlBodyV1("continue"), idempotency_key }).success, false);
  for (const action of ["continue", "cancel"] as const) assert.equal(studyActionInputSchemaV1.safeParse({ ...studyControlBodyV1(action), idempotency_key }).success, true);

  // A study that can be tried again still says why it stopped; one at its ceiling is a pause; a canceled one says so.
  assert.equal(studyStatusKeyV1({ ...failed, can_continue: "retry" }), "stopped.database");
  assert.equal(studyStatusKeyV1({ status: "failed", error_code: "study_cap_reached", can_continue: "ceiling" }), "status.paused");
  assert.equal(studyStatusKeyV1({ status: "failed", error_code: "study_run_cap_reached", can_continue: "ceiling" }), "status.paused", "a pass that used up what the study had left is a pause too");
  assert.equal(studyStatusKeyV1({ status: "canceled", error_code: "study_canceled", can_continue: null }), "status.canceled");
  // Only a failed study that cannot go on has to be created again.
  assert.equal(studyNeedsNewOneV1({ ...failed, can_continue: null }), true);
  assert.equal(studyNeedsNewOneV1({ ...failed, can_continue: "retry" }), false);
  assert.equal(studyNeedsNewOneV1({ status: "canceled", error_code: "study_canceled", can_continue: null }), false);
  assert.equal(studyNeedsNewOneV1({ status: "completed", error_code: null }), false);

  const { readFile } = await import("node:fs/promises");
  const screen = await readFile(new URL("../../components/brands/Studies.tsx", import.meta.url), "utf8");
  // Both buttons post to the address of the study of the row, with the body above; neither posts to the list, which is
  // what creates a study.
  assert.match(screen, /go\.send\(go\.pending \? undefined : studyControlBodyV1\(action\)\)/u);
  assert.equal((screen.match(/<StudyControl action="(?:continue|cancel)"[^>]*endpoint=\{`\$\{endpoint\}\/\$\{study\.id\}`\}/gu) ?? []).length, 2);
  assert.match(screen, /study\.can_cancel === true && list\.can_run/u);
  // The rule of the pause is no longer written on the screen.
  assert.equal(/error_code === "study_cap_reached"/u.test(screen), false);
  for (const locale of ["es-MX", "en-US"]) {
    const messages = JSON.parse(await readFile(new URL(`../../../messages/${locale}.json`, import.meta.url), "utf8"));
    for (const key of ["retry","cancel","canceling","cancelError","continueError"]) assert.equal(typeof messages.Studies[key],"string",key);
    assert.doesNotMatch(JSON.stringify(messages.Studies), /USD|\{cost\}/u);
  }
});


test("the period of a study is two days a person means in full, sent as the instants the brand's time zone gives them", async () => {
  const { studyCreatedLabelV1, studyPeriodFromDaysV1, zonedDayStartV1 } = await import("./signal-study-api");
  // A day starts when the clock of the zone says midnight, not when UTC does.
  assert.equal(zonedDayStartV1("2026-09-01", "America/Mexico_City"), "2026-09-01T06:00:00.000Z");
  assert.equal(zonedDayStartV1("2026-09-01", "UTC"), "2026-09-01T00:00:00.000Z");
  assert.equal(zonedDayStartV1("2026-09-01", "Asia/Tokyo"), "2026-08-31T15:00:00.000Z");
  // The day the clocks change, and the day after: each starts at its own distance from UTC.
  assert.equal(zonedDayStartV1("2026-03-08", "America/New_York"), "2026-03-08T05:00:00.000Z");
  assert.equal(zonedDayStartV1("2026-03-09", "America/New_York"), "2026-03-09T04:00:00.000Z");
  assert.equal(zonedDayStartV1("2026-11-01", "America/New_York"), "2026-11-01T04:00:00.000Z");
  assert.equal(zonedDayStartV1("2026-11-02", "America/New_York"), "2026-11-02T05:00:00.000Z");
  for (const wrong of ["2026-02-30", "2026-13-01", "01/09/2026", ""]) assert.equal(zonedDayStartV1(wrong, "UTC"), null, wrong);
  assert.equal(zonedDayStartV1("2026-09-01", "Not/AZone"), null);

  // No days: everything collected, as before. One day alone is not a period.
  assert.deepEqual(studyPeriodFromDaysV1("", "", "America/Mexico_City"), { period: null, error: null });
  assert.equal(studyPeriodFromDaysV1("2026-09-01", "", "UTC").error, "incomplete");
  assert.equal(studyPeriodFromDaysV1("", "2026-09-01", "UTC").error, "incomplete");
  // The last day is meant in full: the period ends when the day after it starts, because the engine leaves the end out.
  assert.deepEqual(studyPeriodFromDaysV1("2026-09-01", "2026-11-30", "America/Mexico_City"),
    { period: { start_at: "2026-09-01T06:00:00.000Z", end_at: "2026-12-01T06:00:00.000Z" }, error: null });
  // One day is a whole day, and the last day of a year rolls into the next.
  assert.deepEqual(studyPeriodFromDaysV1("2026-12-31", "2026-12-31", "UTC").period, { start_at: "2026-12-31T00:00:00.000Z", end_at: "2027-01-01T00:00:00.000Z" });
  assert.equal(studyPeriodFromDaysV1("2026-11-30", "2026-09-01", "UTC").error, "order");
  assert.equal(studyPeriodFromDaysV1("2026-09-01", "2026-09-31", "UTC").error, "invalid");
  assert.equal(studyPeriodFromDaysV1("2026-09-01", "2026-09-02", "Not/AZone").error, "invalid");
  // What the form sends with a period is what the server accepts, and a start that is not before its end never leaves the form.
  const period = studyPeriodFromDaysV1("2026-09-01", "2026-11-30", "America/Mexico_City").period!;
  assert.equal(studyCreateInputSchemaV1.safeParse({ ...input, period }).success, true);
  assert.ok(Date.parse(period.start_at) < Date.parse(period.end_at));

  // Two studies of the same name are told apart by the hour; one of its own name shows the day only.
  const studies = [{ name: "A · agente v6" }, { name: "A" }, { name: "B" }];
  const first = { name: "A", created_at: "2026-12-12T03:27:38.000Z" };
  const tz = "America/Mexico_City";
  assert.equal(studyCreatedLabelV1(first, studies, "es-MX", tz), "11 dic 2026, 21:27");
  assert.equal(studyCreatedLabelV1({ ...first, name: "B" }, studies, "en-US", tz), "Dec 11, 2026");
  assert.equal(studyCreatedLabelV1({ name: "B", created_at: "2026-12-11-invalid" }, studies, "es-MX", tz), "2026-12-11");
  const { studyTitle } = await import("./signal-study-api");
  assert.equal(studyTitle("la entrega · agente v6"), "La entrega");
  assert.equal(studyTitle("Agents and versions"), "Agents and versions");

  const { readFile } = await import("node:fs/promises");
  const screen = await readFile(new URL("../../components/brands/Studies.tsx", import.meta.url), "utf8");
  assert.match(screen, /if \(chosenPeriod\.error\) return null;/u);
  assert.match(screen, /\.\.\.\(chosenPeriod\.period \? \{ period: chosenPeriod\.period \} : \{\}\)/u);
  const manager = await readFile(new URL("../../components/signal-v2/SignalV2BrandMonitoring.tsx", import.meta.url), "utf8");
  assert.match(manager, /<StudyActions [^>]*timezone=\{data\.workspace\.timezone\}/u);
  const sheet=await readFile(new URL("../../components/brands/StudyActions.tsx",import.meta.url),"utf8");
  assert.match(sheet, /<Studies [^>]*timezone=\{timezone\}/u);
  for (const locale of ["es-MX", "en-US"]) {
    const messages = JSON.parse(await readFile(new URL(`../../../messages/${locale}.json`, import.meta.url), "utf8"));
    assert.deepEqual(Object.keys(messages.Studies.form.periodError).sort(), ["incomplete", "invalid", "order"]);
    assert.match(messages.Studies.form.periodHelp, /\{timezone\}/u);
    // The form says what the count beside the cut is of, so a period is not read as its base.
    assert.match(messages.Studies.form.periodHelp, locale === "es-MX" ? /sigue siendo todo lo recolectado, no sólo esas fechas/u : /still everything collected, not only those dates/u);
  }
});

test("a working study says it is building its cut until its quote exists, and only then that it is asking", async () => {
  const { studyStepKeyV1 } = await import("./signal-study-api");
  // The cut takes minutes and costs nothing: saying «asking» there told a person the money was already running.
  assert.equal(studyStepKeyV1({ step: "created", quote: null }), "step.buildingCut");
  assert.equal(studyStepKeyV1({ step: "created" }), "step.buildingCut");
  assert.equal(studyStepKeyV1({ step: "created", quote: { estimated_micro_usd: 1 } }), "step.created");
  // Past the first step the quote says nothing about what the study is doing.
  assert.equal(studyStepKeyV1({ step: "axes_asked", quote: null }), "step.axes_asked");
  assert.equal(studyStepKeyV1({ step: "grouped", quote: { estimated_micro_usd: 1 } }), "step.grouped");
  const { readFile } = await import("node:fs/promises");
  const source = await readFile(new URL("../../components/brands/Studies.tsx", import.meta.url), "utf8");
  assert.match(source, /t\(studyStepKeyV1\(study\)\)/u);
  for (const locale of ["es-MX", "en-US"]) {
    const messages = JSON.parse(await readFile(new URL(`../../../messages/${locale}.json`, import.meta.url), "utf8")) as { Studies: { step: Record<string, string> } };
    assert.ok(messages.Studies.step.buildingCut, locale);
    assert.doesNotMatch(messages.Studies.step.buildingCut!, /\d/u, "no figure: the cut has no cost to show");
  }
});

test("client studies contain only completed deliverables and no processing details at any depth", async () => {
  const { finishedStudiesForClient } = await import("./signal-study-api");
  const wording = { name: "Ease", definition: "Simple", prompt: "private" };
  const motive = { motive_key: "ease", wording: { en: wording, es: wording }, layer: "use", permission: "allow",
    mentions: 17, mentions_with_trigger_signal: 12, mentions_with_barrier_signal: 5,
    verbatims: [{ quote: "", url: "https://example.test", platform: null, published_at: null, root_id: "private" }] };
  const row = { id: "study", status: "completed", name: "Study", completed_at: null,
    output: { motives: [motive, { ...motive, motive_key: "other", mentions: 20 }], cut: { mentions: 39 } },
    spent_micro_usd: 9, cap_micro_usd: 10, quote: {}, error_code: "private" };
  const card=finishedStudiesForClient([{...row,subject:{name:"Example",prompt:"PRIVATE"},
    name:"INTERNAL",methodology_key:"code",cut:{start_at:"2026-01-01T00:00:00Z",end_at:"2026-02-01T00:00:00Z",questions:["PRIVATE"]}}]);
  assert.equal(card.studies[0]?.name,"Example");
  assert.equal(card.studies[0]?.period?.start_at,"2026-01-01T00:00:00Z");
  assert.doesNotMatch(JSON.stringify(card),/INTERNAL|PRIVATE|questions|prompt|cost|price|micro_usd|kappa|sample|coverage|run_id/);
  const result = finishedStudiesForClient([row, { ...row, status: "running" }, { ...row, status: "failed" }]);
  assert.equal(result.studies.length, 1);
  assert.deepEqual(result.studies[0]?.output?.motives.map(item => [item.motive_key, item.lean]), [["other", "trigger"], ["ease", "trigger"]]);
  // A stored output cannot prove current text and mention-list permissions for any of its excerpts.
  assert.deepEqual(result.studies[0]?.output?.motives[0]?.verbatims, []);
  assert.doesNotMatch(JSON.stringify(result), /example\.test|private|mentions|micro_usd|prompt|root_id|error_code|cut/);
  assert.deepEqual(finishedStudiesForClient([{ ...row, output: null }]), {
    studies: [{ id: row.id, name: row.name, status: row.status, completed_at: null, output: null }]
  });
});

test("both study reads project client results and all study writes require team audience", async () => {
  const { readFile } = await import("node:fs/promises");
  for (const suffix of ["", "[studyId]/", "[studyId]/promotions/"]) {
    const source = await readFile(new URL(`../../app/api/data-os/signal/[workspaceId]/studies/${suffix}route.ts`, import.meta.url), "utf8");
    if (!suffix.endsWith("promotions/")) assert.match(source, /finishedStudiesForClient\(result.studies\)/);
    assert.match(source.split("export async function POST")[1]!, /studies_forbidden/);
  }
});

import {teamStudies} from "./signal-study-api";
test("list and detail keep the editable plan without residual, balances or pricing",()=>{
  const hidden={spent_micro_usd:38,cap_micro_usd:45,quote:{price:28},estimate_basis:{residual:13}};
  const result=teamStudies({last_completed:{study_id:"visible",...hidden},studies:[{
    ...hidden,id:"visible",book:{revision:1,residual:13,motives:[{name:"Speed"}],...hidden}
  }]} as unknown as Parameters<typeof teamStudies>[0]);
  assert.equal(result.studies[0]?.book?.revision,1);
  assert.doesNotMatch(JSON.stringify(result),/micro_usd|residual|estimate_basis|price|quote/u);
});

test("the approved brief can prioritize quote markets without changing the study population", async () => {
  const { studyQuoteMarkets } = await import("./signal-study-api");
  assert.deepEqual(studyQuoteMarkets({markets: "México, Colombia y US"}), ["MX", "CO", "US"]);
  assert.deepEqual(studyQuoteMarkets({markets: ["Mexico", "MX"]}), ["MX"]);
  assert.deepEqual(studyQuoteMarkets({markets: "sin definir"}), []);
});
