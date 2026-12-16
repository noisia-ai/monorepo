import assert from "node:assert/strict";
import test from "node:test";
import { listeningCycleStateKeyV1, listeningCycleStopKeyV1 } from "../../components/brands/ListeningCycle";
import { listeningCycleInputSchemaV1 } from "./signal-listening-api";
import { mfpIntent } from "./mfp-ui-state";
import { createOnDemandReadsV1 } from "./on-demand-reads";
import { listeningEstimateKeyV1 } from "../../components/brands/ListeningQuestions";
import { readFileSync } from "node:fs";
import path from "node:path";
import { listeningCycleButtonKeyV1, listeningRunButtonKeyV1, listeningRunStatusKeyV1, signalListeningStopReasonV1, signalStudyStopReasonV1 } from "./signal-listening-stop-reason";
import { studyStatusKeyV1 } from "../../components/brands/Studies";
import es from "../../../messages/es-MX.json";
import en from "../../../messages/en-US.json";

const loop = (change: Record<string, unknown>) => ({ id: "00000000-0000-4000-8000-00000000000c", status: "completed" as const, paused: false, rounds: 3,
  spent_micro_usd: 1, cap_micro_usd: 2, stop_reason: null, error_code: null, created_at: "2026-01-10", completed_at: null, ...change });

test("a loop that reached its ceiling is shown as paused, not as failed; every other state is shown as it is", () => {
  assert.equal(listeningCycleStateKeyV1(loop({ status: "failed", paused: true, error_code: "listening_cycle_cap_reached" })), "paused");
  assert.equal(listeningCycleStateKeyV1(loop({ status: "failed", error_code: "listening_cycle_failed" })), "failed");
  for (const status of ["queued", "running", "completed", "canceled"] as const) assert.equal(listeningCycleStateKeyV1(loop({ status })), status);
});

test("why a loop ended is said in the words the screen has, and plainly when it has none", () => {
  assert.equal(listeningCycleStopKeyV1("map_unchanged"), "map_unchanged");
  assert.equal(listeningCycleStopKeyV1("budget"), "budget");
  assert.equal(listeningCycleStopKeyV1("max_rounds"), "other");
  assert.equal(listeningCycleStopKeyV1(null), "other");
});

test("starting or continuing the loop sends no ceiling: only the action, the loop to go on with, and the key of the click", () => {
  const key = "00000000-0000-4000-8000-000000000001", cycle_id = "00000000-0000-4000-8000-00000000000c";
  assert.equal(listeningCycleInputSchemaV1.safeParse(mfpIntent({ action: "start" }, "POST", key).body).success, true);
  assert.equal(listeningCycleInputSchemaV1.safeParse(mfpIntent({ action: "continue", cycle_id }, "POST", key).body).success, true);
  for (const refused of [{ action: "start" }, { action: "start", idempotency_key: key, cap_micro_usd: 50_000_000 }, { action: "continue", idempotency_key: key },
    { action: "continue", cycle_id: "not-a-loop", idempotency_key: key }, { action: "set_aside", cycle_id, idempotency_key: key }]) {
    assert.equal(listeningCycleInputSchemaV1.safeParse(refused).success, false, JSON.stringify(refused));
  }
});

test("a stop is said by its cause: no balance with the provider, access refused, no connection to the database, or an error of the system", () => {
  assert.equal(signalListeningStopReasonV1("jev_http_402"), "provider_balance");
  for (const code of ["jev_http_401", "jev_http_403", "jev_configuration_invalid", "listening_review_http_401", "listening_review_http_403"]) {
    assert.equal(signalListeningStopReasonV1(code), "provider_access", code);
  }
  // The provider of the model did not attend the request: too many at once, overloaded, down, or never reached.
  for (const code of ["listening_review_http_429", "listening_review_http_529", "listening_review_http_500", "listening_review_unreachable", "jev_http_429"]) {
    assert.equal(signalListeningStopReasonV1(code), "provider_error", code);
  }
  // A request the provider refused as malformed is ours to fix: trying again later would not help.
  for (const code of ["listening_review_http_400", "listening_review_http_404", "listening_review_http_422"]) assert.equal(signalListeningStopReasonV1(code), "system", code);
  assert.equal(signalListeningStopReasonV1("listening_review_http_402"), "provider_balance");
  for (const code of ["listening_round_run_failed", "listening_round_run_cap_reached", "listening_round_run_canceled"]) assert.equal(signalListeningStopReasonV1(code), "round_run", code);
  // The workers will name the lost connection with a code of their own: any that says database, connection or pool is read as that.
  for (const code of ["listening_cycle_database_unavailable", "listening_db_connection_timeout", "database_connection_exhausted", "listening_cycle_pool_exhausted"]) {
    assert.equal(signalListeningStopReasonV1(code), "database", code);
  }
  assert.equal(signalListeningStopReasonV1("listening_cycle_statement_timeout"), "statement_timeout");
  for (const code of ["listening_cycle_failed", "listening_run_failed", "listening_run_claims_exhausted", "listening_review_attempts_exhausted",
    "jev_rate_limiter_unavailable", "a_code_nobody_wrote_words_for", "", null, undefined]) assert.equal(signalListeningStopReasonV1(code), "system", String(code));
});

test("the listening button continues what a ceiling or an empty balance left pending, and retries what failed; both say the cost", () => {
  const button = (change: Partial<Parameters<typeof listeningRunButtonKeyV1>[0]>) => listeningRunButtonKeyV1({ active: false, resend: false, status: null, error_code: null, pending: 10, ...change });
  assert.equal(button({ status: "cap_reached" }), "continue");
  assert.equal(button({ status: "failed", error_code: "jev_http_402" }), "continue");
  assert.equal(button({ status: "failed", error_code: "listening_run_failed" }), "retryPending");
  assert.equal(button({ status: "failed", error_code: null }), "retryPending");
  assert.equal(button({ status: "completed" }), "update");
  assert.equal(button({}), "update");
  // With nothing pending there is nothing to continue or retry.
  assert.equal(button({ status: "failed", error_code: "jev_http_402", pending: 0 }), "update");
  assert.equal(button({ status: "failed", active: true }), "running");
  assert.equal(button({ status: "failed", resend: true }), "retry");
  for (const messages of [es, en]) for (const key of ["continue", "retryPending", "update"] as const) assert.match(messages.Listening[key], /\{cost\}/u);
});

test("the map review button retries a review that failed, and starts one otherwise", () => {
  assert.equal(listeningCycleButtonKeyV1({ active: false, resend: false, state: "failed" }), "retry");
  assert.equal(listeningCycleButtonKeyV1({ active: false, resend: true, state: "completed" }), "retry");
  assert.equal(listeningCycleButtonKeyV1({ active: false, resend: false, state: "completed" }), "startAgain");
  assert.equal(listeningCycleButtonKeyV1({ active: false, resend: false, state: "canceled" }), "startAgain");
  assert.equal(listeningCycleButtonKeyV1({ active: false, resend: false, state: null }), "start");
  assert.equal(listeningCycleButtonKeyV1({ active: true, resend: false, state: "running" }), "running");
});

test("both languages have words for every cause, for the listening and for the map review, and none says only that it stopped", () => {
  const reasons = ["provider_balance", "provider_access", "provider_error", "database", "statement_timeout", "round_run", "system"] as const;
  for (const messages of [es, en]) {
    assert.deepEqual(Object.keys(messages.Listening.run.stopped).sort(), [...reasons].sort());
    assert.deepEqual(Object.keys(messages.Listening.cycle.stopped).sort(), [...reasons].sort());
    assert.equal("failed" in messages.Listening.run, false);
    assert.equal("failed" in messages.Listening.cycle.state, false);
    for (const reason of reasons) {
      assert.match(messages.Listening.run.stopped[reason], /\{done\}.*\{cost\}/u);
      assert.match(messages.Listening.cycle.stopped[reason], /\{rounds\}.*\{spent\}/u);
    }
  }
  assert.match(es.Listening.run.stopped.provider_balance, /falta de saldo con el proveedor/u);
  assert.match(es.Listening.cycle.stopped.system, /error del sistema/u);
  assert.match(es.Listening.cycle.stopped.provider_access, /el proveedor rechazó el acceso/u);
  assert.match(es.Listening.cycle.stopped.provider_error, /el proveedor no atendió el pedido.*reintenta en unos minutos/u);
  assert.match(es.Listening.cycle.stopped.database, /sin conexión a la base/u);
  assert.match(es.Listening.run.cap_reached, /techo automático/u);
  assert.match(es.Listening.cycle.state.paused, /techo automático/u);
});

test("what is pending is worked out when the person asks, never by opening the screen, and a pause without it does not invent how much is left", () => {
  const source = (file: string) => readFileSync(path.resolve(import.meta.dirname, "../../components/brands", file), "utf8");
  const hook = source("useMfpResource.ts"), screen = source("ListeningQuestions.tsx"), cycle = source("ListeningCycle.tsx");
  // The estimate is read through the on-demand store, which reads nothing until asked.
  assert.match(screen, /const estimates = useOnDemandRead\(estimateReads, `\$\{endpoint\}\?view=estimate`, estimateKey\);/u);
  assert.equal(/useMfpResource<Estimate>/u.test(screen), false);
  assert.match(hook, /const read=useCallback\(\(\)=>\{if\(key===null\)return;void reads\.request\(endpoint,key\);settled\(\);\}/u);
  assert.match(screen, /onClick=\{\(\) => void estimates\.read\(\)\}>\s*\{t\(estimates\.error \? "retry" : "estimate"\)\}/u);
  // The paid button still appears only with the estimate, so the cost is in sight before anything is queued.
  assert.match(screen, /state\.can_run && state\.population && estimate \? \(\s*<UiChipRow>\s*<UiButton\s+variant="primary"/u);
  // Starting the map review reads no estimate.
  assert.equal(/estimate/u.test(cycle), false);
  assert.equal(listeningRunStatusKeyV1({ status: "cap_reached", error_code: null, estimated: false }), "run.cap_reached_unestimated");
  assert.equal(listeningRunStatusKeyV1({ status: "cap_reached", error_code: null, estimated: true }), "run.cap_reached");
  assert.equal(listeningRunStatusKeyV1({ status: "failed", error_code: "jev_http_402", estimated: false }), "run.stopped.provider_balance");
  assert.equal(listeningRunStatusKeyV1({ status: "completed", error_code: null, estimated: false }), "run.completed");
  for (const messages of [es, en]) {
    assert.equal(/\{rest\}/u.test(messages.Listening.run.cap_reached_unestimated), false);
    assert.match(messages.Listening.run.cap_reached, /\{rest\}/u);
    for (const key of ["estimate", "estimateOnDemand", "estimating", "estimateError"] as const) assert.equal(typeof messages.Listening[key], "string");
  }
});

test("a read asked for with a button outlives the section that asked: mounted again it is still going, then answered, and it is asked once", async () => {
  const calls: Array<{ endpoint: string; resolve: (value: string) => void; reject: (cause: Error) => void }> = [];
  const reads = createOnDemandReadsV1<string>(endpoint => new Promise((resolve, reject) => { calls.push({ endpoint, resolve, reject }); }));
  // Nothing is read by looking.
  assert.deepEqual(reads.peek("/estimate", "k1"), { data: null, pending: null, error: null });
  assert.equal(calls.length, 0);
  const first = reads.request("/estimate", "k1");
  // The section is mounted again mid-read: it sees the read going and, asking again, follows the same one.
  assert.notEqual(reads.peek("/estimate", "k1").pending, null);
  assert.equal(reads.request("/estimate", "k1"), first);
  assert.equal(calls.length, 1);
  calls[0]!.resolve("answer"); await first;
  assert.deepEqual(reads.peek("/estimate", "k1"), { key: "k1", data: "answer", pending: null, error: null });
  // An answer already here is not asked for again.
  await reads.request("/estimate", "k1");
  assert.equal(calls.length, 1);
  // Under another key it is stale: nothing is shown until it is asked for again.
  assert.deepEqual(reads.peek("/estimate", "k2"), { data: null, pending: null, error: null });
  assert.deepEqual(reads.peek("/estimate", null), { data: null, pending: null, error: null });
  const second = reads.request("/estimate", "k2");
  assert.equal(calls.length, 2);
  // A failure is said, and asking again reads again.
  calls[1]!.reject(new Error("request")); await second;
  assert.equal(reads.peek("/estimate", "k2").error, "request");
  const third = reads.request("/estimate", "k2");
  assert.equal(calls.length, 3);
  // The key changes while a read is in flight: its late answer belongs to nobody and is dropped.
  const fourth = reads.request("/estimate", "k3");
  calls[2]!.resolve("late"); await third;
  assert.equal(reads.peek("/estimate", "k3").data, null);
  assert.notEqual(reads.peek("/estimate", "k3").pending, null);
  calls[3]!.resolve("fresh"); await fourth;
  assert.equal(reads.peek("/estimate", "k3").data, "fresh");
  // Another endpoint, such as another workspace, never sees it.
  assert.deepEqual(reads.peek("/other", "k3"), { data: null, pending: null, error: null });
});

test("an estimate is stale when the saved questions, the map, its mentions or the last run change", () => {
  const state = { revision: 3, unsaved_settings: false, population: { map_id: "m1", roots: 100 }, run: { id: "r1", status: "completed" } } as Parameters<typeof listeningEstimateKeyV1>[0];
  const key = listeningEstimateKeyV1(state);
  assert.equal(listeningEstimateKeyV1({ ...state }), key);
  for (const change of [{ revision: 4 }, { unsaved_settings: true }, { population: { map_id: "m2", roots: 100 } }, { population: { map_id: "m1", roots: 101 } },
    { population: null }, { run: { ...state.run!, id: "r2" } }, { run: { ...state.run!, status: "failed" } }, { run: null }]) {
    assert.notEqual(listeningEstimateKeyV1({ ...state, ...change } as typeof state), key, JSON.stringify(change));
  }
});

test("a study that failed says why in its row, in both languages, and a paused one is still a pause", () => {
  // What the worker stores today when the pass of a study does not finish, and what it stores for the other stops.
  assert.equal(signalStudyStopReasonV1("study_run_failed"), "run");
  assert.equal(signalStudyStopReasonV1("study_run_cap_reached"), "run");
  assert.equal(signalStudyStopReasonV1("study_market_mismatch"), "market_mismatch");
  assert.equal(signalStudyStopReasonV1("study_agent_attempts_exhausted"), "system");
  assert.equal(signalStudyStopReasonV1("study_failed"), "system");
  assert.equal(signalStudyStopReasonV1(null), "system");
  // A pass that says why it stopped gives the study the same cause, whatever the prefix.
  assert.equal(signalStudyStopReasonV1("study_run_database_unavailable"), "database");
  assert.equal(signalStudyStopReasonV1("study_run_statement_timeout"), "statement_timeout");
  assert.equal(signalStudyStopReasonV1("study_run_jev_http_402"), "provider_balance");
  assert.equal(signalStudyStopReasonV1("study_run_jev_http_401"), "provider_access");
  assert.equal(signalStudyStopReasonV1("study_run_jev_http_503"), "provider_error");

  assert.equal(studyStatusKeyV1({ status: "failed", error_code: "study_run_failed" }), "stopped.run");
  assert.equal(studyStatusKeyV1({ status: "failed", error_code: "study_cap_reached" }), "status.paused");
  assert.equal(studyStatusKeyV1({ status: "failed", error_code: null }), "stopped.system");
  assert.equal(studyStatusKeyV1({ status: "running", error_code: null }), "status.running");
  assert.equal(studyStatusKeyV1({ status: "completed", error_code: null }), "status.completed");

  const reasons = ["provider_balance", "provider_access", "provider_error", "database", "statement_timeout", "run", "market_mismatch", "system"] as const;
  for (const messages of [es, en]) {
    assert.deepEqual(Object.keys(messages.Studies.stopped).sort(), [...reasons].sort());
    // "Failed" alone is no longer what a row says: every failure goes through its cause.
    for (const reason of reasons) assert.notEqual(messages.Studies.stopped[reason], messages.Studies.status.failed);
  }
  assert.equal(signalStudyStopReasonV1("study_run_canceled"), "run");
  // The server only goes on with a study that reached its ceiling, so the screen says how a failed one is repeated.
  assert.match(es.Studies.failedHint, /créalo de nuevo/u);
  assert.match(en.Studies.failedHint, /create it again/u);
  // It is said only while some failed study cannot go on: one that can be tried again has its own button.
  assert.match(readFileSync(path.resolve(import.meta.dirname, "../../components/brands/Studies.tsx"), "utf8"), /list\.studies\.some\(studyNeedsNewOneV1\) \? <UiNotice[^>]*>\{t\("failedHint"\)\}/u);
  assert.match(es.Studies.stopped.database, /sin conexión a la base/u);
  assert.match(es.Studies.stopped.run, /una de sus pasadas de preguntas no terminó/u);
  assert.match(readFileSync(path.resolve(import.meta.dirname, "../../components/brands/Studies.tsx"), "utf8"), /t\(studyStatusKeyV1\(study\)\)/u);
});

test("the listening section reads again instead of being mounted again, so it neither blinks nor loses what is being written", () => {
  const source = (file: string) => readFileSync(path.resolve(import.meta.dirname, "../../components", file), "utf8");
  const manager = source("brands/TopicsManager.tsx"), screen = source("brands/ListeningQuestions.tsx");
  // A key that changes throws the section away: back to "loading", and the questions being written are gone.
  assert.equal(/<ListeningQuestions key=/u.test(manager), false);
  assert.match(manager, /<ListeningQuestions refreshSignal=\{String\(labelingRefresh\)\}/u);
  // The signal reads the state again; the first render does not read twice.
  assert.match(screen, /if \(asked\.current === refreshSignal\) return; asked\.current = refreshSignal; void read\(\);/u);
  // The draft is replaced only by a saved version, never by a reading of the same one.
  assert.match(screen, /useEffect\(\(\) => \{ if \(state\) setDraft\(toDraft\(state\.configuration\.questions\)\); \}, \[state\?\.revision, state\?\.workspace_id\]\);/u);
});

test("the study form gives no figure that is not of this study, and the answers of the brand say how long they take", () => {
  for (const messages of [es, en]) {
    // "About USD 2" came from two small studies; a study of a large cut cost several times that.
    assert.equal(/USD 2(?!0)/u.test(messages.Studies.form.help), false);
    assert.match(messages.Studies.form.help, /USD 20/u);
  }
  assert.match(es.Studies.form.help, /depende de cuántas menciones entran en su corte.*en su fila mientras corre/u);
  assert.match(en.Studies.form.help, /depends on how many mentions fall in its cut.*in its row while it runs/u);
  assert.match(es.Listening.metrics.loading, /tarda cerca de un minuto/u);
  assert.match(en.Listening.metrics.loading, /takes about a minute/u);
  const metrics = readFileSync(path.resolve(import.meta.dirname, "../../components/signal-v2/SignalListeningMetrics.tsx"), "utf8");
  // A question already read is shown from what was kept: going back to it does not wait half a minute again.
  assert.match(metrics, /const kept = answers\.current\.get\(selected\)/u);
  assert.match(metrics, /if \(kept\) return;/u);
  assert.match(metrics, /read\.set\(selected, body\); setMetrics\(body\);/u);
  // A page opened for another brand starts with nothing kept.
  assert.match(metrics, /setMetrics\(null\); answers\.current = new Map\(\);/u);
});

test("a click that was sent says so on its button, and a finished classification says what it cost", () => {
  // The answer to asking what is pending took most of half a minute, and the button only went grey.
  assert.equal(listeningRunButtonKeyV1({ active: false, resend: false, status: null, error_code: null, pending: 5, sending: true }), "asking");
  assert.equal(listeningRunButtonKeyV1({ active: true, resend: false, status: "running", error_code: null, pending: 5, sending: true }), "asking");
  assert.equal(listeningRunButtonKeyV1({ active: false, resend: false, status: null, error_code: null, pending: 5, sending: false }), "update");
  assert.equal(listeningRunButtonKeyV1({ active: false, resend: false, status: null, error_code: null, pending: 5 }), "update");
  const source = (file: string) => readFileSync(path.resolve(import.meta.dirname, "../../components/brands", file), "utf8");
  assert.match(source("ListeningQuestions.tsx"), /pending, sending: run\.busy \}\)/u);
  // The estimate and the real cost of a classification can be far apart: the real one is said once it is finished.
  assert.match(source("StudyLabelingControls.tsx"), /typeof data\.run!\.spent_micro_usd === "number" \? ` \$\{t\("completedSpent", \{ spent: money\(data\.run!\.spent_micro_usd\) \}\)\}` : ""/u);
  for (const messages of [es, en]) {
    assert.match(messages.StudyLabeling.completedSpent, /\{spent\}/u);
    assert.equal(typeof messages.Listening.asking, "string");
    assert.notEqual(messages.Listening.asking, messages.Listening.running);
  }
});

test("a client reads the counts of a question's tables, without how many mentions were answered or the revision", async () => {
  const { listeningDistributionBaseV1, listeningMetricsForReaderV1 } = await import("./signal-listening-metrics-reader");
  const route = readFileSync(path.resolve(import.meta.dirname, "../../app/api/data-os/signal/[workspaceId]/listening/metrics/route.ts"), "utf8");
  assert.match(route, /listeningMetricsForReaderV1\(metrics, readsWholeListeningSetup\(loaded.session.appUser\)\)/u);
  const metrics = { question_key: "use", revision: 919, answered: 333,
    distribution: [{ option: "one", roots: 111 }, { option: "two", roots: 222 }],
    by_topic: [{ topic_key: "first", option: "one", roots: 10 }, { topic_key: "second", option: "two", roots: 30 },
      { topic_key: "first", option: "two", roots: 10 }],
    trend: [{ period: "2026-11", option: "one", roots: 20 }, { period: "2026-12", option: "two", roots: 18 }]
  };
  assert.equal(listeningMetricsForReaderV1(metrics, true), metrics, "the team reads everything");
  const visible = listeningMetricsForReaderV1(metrics, false);
  // The counts are what the client is served: they stay as they were read, in the same order.
  assert.deepEqual(visible, { question_key: "use", distribution: metrics.distribution, by_topic: metrics.by_topic, trend: metrics.trend });
  assert.deepEqual(Object.keys(visible).sort(), ["by_topic", "distribution", "question_key", "trend"]);
  assert.doesNotMatch(JSON.stringify(visible), /revision|answered|percentage|919|333/u);
  // The screen reads the shares over what was answered when it is told, and over the counts of its own table when not:
  // a client still sees each option's count and share, and only the note of how many were answered is not shown.
  assert.equal(listeningDistributionBaseV1({ ...metrics, answered: 300 }), 300);
  assert.equal(listeningDistributionBaseV1(visible), 333);
  assert.equal(listeningDistributionBaseV1({ distribution: [] }), 0);
  const screen = readFileSync(path.resolve(import.meta.dirname, "../../components/signal-v2/SignalListeningMetrics.tsx"), "utf8");
  assert.match(screen, /const answered = metrics \? listeningDistributionBaseV1\(metrics\) : 0;/u);
  assert.match(screen, /\{"answered" in metrics \? <p className="signal-v2-listening__note">/u);
  assert.match(screen, /<td>\{row\.roots\.toLocaleString\(\)\}<\/td><td>\{share\(row\.roots, answered\)\}<\/td>/u);
  assert.doesNotMatch(screen, /percentage/u);
  // A field the read gains later does not reach a client by itself.
  assert.equal("later" in listeningMetricsForReaderV1({ ...metrics, later: "internal" } as typeof metrics, false), false);
});
