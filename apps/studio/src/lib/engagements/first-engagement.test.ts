import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

import { BRIEF_TEMPLATES } from "./brief-templates";
import { emptyFirstEngagement, FIRST_ENGAGEMENT_KINDS, firstEngagementIntake } from "./first-engagement";
import { INTAKE_BRAND_FIELDS } from "./transcript-to-intake";

const read = (relative: string) => readFileSync(path.resolve(import.meta.dirname, relative), "utf8");
const RUN = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", CALL = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

test("the form offers exactly the kinds a brief exists for", () => {
  assert.deepEqual([...FIRST_ENGAGEMENT_KINDS], BRIEF_TEMPLATES.map((template) => template.key));
  assert.equal(emptyFirstEngagement().kind, BRIEF_TEMPLATES[0]!.key);
});

test("a brand is created without an engagement unless one is named, and a call that was read is never dropped in silence", () => {
  const empty = emptyFirstEngagement();
  assert.deepEqual(firstEngagementIntake(empty), { intake: undefined });
  assert.deepEqual(firstEngagementIntake({ ...empty, title: "   " }), { intake: undefined });
  // Accepted answers, or a call that was uploaded (read or not), need the engagement they belong to.
  assert.deepEqual(firstEngagementIntake({ ...empty, answers: { period: ["last_12_months"] } }), { error: "title_required" });
  assert.deepEqual(firstEngagementIntake({ ...empty, transcript_id: CALL }), { error: "title_required" });
  assert.deepEqual(firstEngagementIntake({ ...empty, transcript_id: CALL, run_id: RUN }), { error: "title_required" });
});

test("the call is tied to the brand whether or not it was read, and a reading only travels with its call", () => {
  const named = { ...emptyFirstEngagement("brand_report"), title: "  Reporte mensual  " };
  assert.deepEqual(firstEngagementIntake(named), {
    intake: { engagement: { kind: "brand_report", title: "Reporte mensual", answers: {}, agent_fields: [] } }
  });
  const fromCall = { ...named, transcript_id: CALL, run_id: RUN, answers: { period: ["last_12_months"] }, agent_fields: ["period"] };
  assert.deepEqual(firstEngagementIntake(fromCall), {
    intake: {
      engagement: { kind: "brand_report", title: "Reporte mensual", answers: { period: ["last_12_months"] }, agent_fields: ["period"] },
      transcript_id: CALL, run_id: RUN
    }
  });
  // Without a reading nothing can be said to come from the agent, whatever the form held. The call still goes with the brand.
  const unread = firstEngagementIntake({ ...fromCall, run_id: null });
  assert.ok("intake" in unread && unread.intake);
  assert.deepEqual([unread.intake.engagement.agent_fields, unread.intake.transcript_id, "run_id" in unread.intake], [[], CALL, false]);
  // A reading whose call is gone is not sent at all.
  const orphan = firstEngagementIntake({ ...fromCall, transcript_id: null });
  assert.ok("intake" in orphan && orphan.intake);
  assert.deepEqual(["transcript_id" in orphan.intake, "run_id" in orphan.intake, orphan.intake.engagement.agent_fields], [false, false, []]);
});

test("the creation form sends the first engagement with the brand, and only the team is shown it", () => {
  const form = read("../../components/brands/BrandOsForm.tsx");
  assert.match(form, /const first = clientContext \? \{ intake: undefined \} : firstEngagementIntake\(firstEngagement\);/u);
  // While the call is being saved, priced or read, the brand cannot be created: by the button or by the keyboard.
  assert.match(form, /if \(callBusy\) \{ setError\(tCall\("waitForCall"\)\); return; \}/u);
  assert.match(form, /type="submit" disabled=\{isSubmitting \|\| callBusy\}/u);
  assert.match(form, /onBusyChange=\{setCallBusy\}/u);
  // Recovering what the tab held before a reload counts as busy too: creating the brand meanwhile would send it without its call.
  assert.match(read("../../components/engagements/CallIntake.tsx"), /useEffect\(\(\) => \{ onBusyChange\(busy !== null \|\| recovering\); \}, \[busy, onBusyChange, recovering\]\);/u);
  // A reading open in another tab refuses the creation on the server, and the form says why.
  assert.match(form, /if \(!res\.ok && json\?\.error === "transcript_reading_in_progress"\) throw new Error\(tCall\("waitForCall"\)\);/u);
  // A missing name is said before anything is sent.
  const refusal = form.indexOf('if ("error" in first) { setError(tCall("titleRequired")); return; }'), sent = form.indexOf('fetch("/api/brands"');
  assert.ok(refusal > 0 && sent > refusal);
  // The engagement is part of the request and of its key: a changed engagement is not answered as a replay of the earlier one.
  assert.match(form, /const createPayload = first\.intake \? \{ \.\.\.requestPayload, intake: first\.intake \} : requestPayload;/u);
  assert.match(form, /preparation\.forUnfundedRequest\("create-brand", createPayload\)/u);
  assert.match(form, /body: JSON\.stringify\(\{ \.\.\.createPayload, preparation: intent \}\)/u);
  assert.match(form, /\{clientContext \? null : \(\s*<CallIntake /u);
  // An industry or a country the form's lists do not have is not written in: the person is told and chooses.
  assert.match(form, /if \(industry\) setIndustryValue\(industry\); else unplaced\.push\("industry"\);/u);
  assert.match(form, /if \(countries\.length > 0\) setCountryValues\(countries\); else unplaced\.push\("countries"\);/u);
});

test("on the screen nothing is ticked for the person, an unbacked proposal cannot be ticked, and a retry does not pay twice", () => {
  const screen = read("../../components/engagements/CallIntake.tsx");
  // Server modules reach the browser as types only.
  for (const line of screen.split("\n").filter((entry) => /from "@\/lib\/engagements\/transcript-/u.test(entry))) assert.match(line, /^import type /u, line);
  assert.equal(screen.split("setTicks({ brand: [], brief: [] })").length - 1, 2, "after a new reading and after starting over");
  assert.equal(screen.split("disabled={!item.verified || disabled}").length - 1, 2);
  assert.match(screen, /result\.proposal\.brand\.filter\(\(item\) => item\.verified && ticks\.brand\.includes\(item\.field\)\)/u);
  assert.match(screen, /result\.proposal\.brief\.filter\(\(item\) => item\.verified && ticks\.brief\.includes\(item\.field\)\)/u);
  // The cost that was shown and the key of the attempt travel with the paid request.
  assert.match(screen, /json\(\{ kind: value\.kind, cap_micro_usd: estimate\.cap_micro_usd \}, \{ "Idempotency-Key": attempt \}\)/u);
  // An attempt whose end is unknown keeps its key; only the person starts a new one.
  assert.match(screen, /if \(CHARGE_UNKNOWN\.includes\(code\)\) setUnknown\(true\);/u);
  assert.match(screen, /const ATTEMPT_CLOSED = \["agent_run_failed", "agent_call_failed", "agent_answer_invalid", "agent_idempotency_key_conflict"\];/u);
  // The key belongs to one call read for one kind of brief: coming back to a kind that was already paid for returns its answer.
  assert.match(screen, /const slot = `\$\{call\?\.id \?\? "none"\}:\$\{value\.kind\}`;/u);
  assert.match(screen, /const attempt = `\$\{seed\}:\$\{slot\}:\$\{retries\[slot\] \?\? 0\}`;/u);
  assert.equal(screen.includes("crypto.randomUUID()"), true);
  assert.equal(screen.split("crypto.randomUUID()").length - 1, 1, "only the seed is random; a new key is a deliberate step");
  // What the tab remembers to survive a reload is which call and which kind of brief: never the call or what was read.
  assert.match(screen, /type Remembered = \{ kind: string; transcript_id: string \};/u);
  assert.equal(screen.split("window.sessionStorage.setItem(").length - 1, 1);
  assert.match(screen, /window\.sessionStorage\.setItem\(REMEMBERED, JSON\.stringify\(value\)\)/u);
  assert.match(screen, /remember\(transcript_id \? \{ transcript_id, kind: next\.kind \?\? value\.kind \} : null\);/u);
  // Coming back, it only reads: the stored reading is shown again and nothing is asked of the agent.
  assert.match(screen, /await fetch\(`\/api\/brands\/call-transcripts\/\$\{before\.transcript_id\}\?kind=\$\{encodeURIComponent\(before\.kind\)\}`\);/u);
  assert.match(read("../../components/brands/BrandOsForm.tsx"), /preparation\.accepted\("create-brand"\);\s+forgetRememberedCall\(\);/u);
  // While that question is in flight the call and the kind of brief cannot be changed, so a late answer never
  // puts the old call back over a new one.
  assert.ok(screen.indexOf("setRecovering(true);") < screen.indexOf("await fetch(`/api/brands/call-transcripts/${before.transcript_id}"));
  assert.match(screen, /\} finally \{\s+if \(!stale\) setRecovering\(false\);\s+\}/u);
  assert.match(screen, /const locked = disabled \|\| busy !== null \|\| recovering;/u);
  // The call is forgotten only on a final answer. A server that could not answer just now leaves it remembered,
  // so a later reload can still bring back a reading that was paid for.
  assert.match(screen, /const GONE = \[400, 403, 404, 409, 422\];/u);
  assert.match(screen, /if \(GONE\.includes\(response\.status\) \|\| \(response\.ok && json\?\.data && json\.data\.transcript\.status !== "text_ready"\)\) \{ remember\(null\); return; \}\s+if \(!response\.ok \|\| !json\?\.data\) return;/u);
  assert.equal(screen.split("remember(null)").length - 1, 2, "on a final answer, and when the brand is created");
  const recover = read("../../app/api/brands/call-transcripts/[transcriptId]/route.ts");
  assert.equal(/runTranscriptIntake|estimateTranscriptIntake|transcriptIntakeDeps/u.test(recover), false, "recovering reaches neither the counting nor the paid call");
  // Another kind of brief, or another call, drops what was read for the earlier one.
  assert.match(screen, /onChange\(\(current\) => \(\{ \.\.\.current, answers: \{\}, agent_fields: \[\], run_id: null, \.\.\.next \}\)\)/u);
  // Every change starts from the engagement as it is then: a name typed while a request travels is kept.
  assert.equal(screen.includes("...value"), false);
  assert.match(screen, /onChange=\{\(event\) => startOver\(\{ kind: event\.target\.value \}\)\}/u);
});

test("every text of the screen exists in both languages, and every refusal it names has its words", () => {
  const es = JSON.parse(read("../../../messages/es-MX.json")).Engagements.call, en = JSON.parse(read("../../../messages/en-US.json")).Engagements.call;
  const keys = (value: Record<string, unknown>, prefix = ""): string[] => Object.entries(value).flatMap(([key, entry]) =>
    (entry && typeof entry === "object" ? keys(entry as Record<string, unknown>, `${prefix}${key}.`) : [`${prefix}${key}`])).sort();
  assert.deepEqual(keys(es), keys(en));
  const screen = read("../../components/engagements/CallIntake.tsx");
  const known = /const KNOWN_ERRORS = \[([\s\S]*?)\];/u.exec(screen)![1]!.match(/"[a-z_]+"/gu)!.map((code) => code.slice(1, -1));
  assert.deepEqual([...known, "default"].sort(), Object.keys(es.errors).sort());
  assert.deepEqual([...INTAKE_BRAND_FIELDS].sort(), Object.keys(es.brandFields).sort());
  for (const key of screen.match(/\bt\("[A-Za-z]+"/gu)!.map((call) => call.slice(3, -1))) assert.ok(key in es, key);
});
