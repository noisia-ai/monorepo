import assert from "node:assert/strict";
import test from "node:test";
import { listeningCycleStateKeyV1, listeningCycleStopKeyV1 } from "../../components/brands/ListeningCycle";
import { listeningCycleInputSchemaV1 } from "./signal-listening-api";
import { mfpIntent } from "./mfp-ui-state";
import { readFileSync } from "node:fs";
import path from "node:path";
import { listeningCycleButtonKeyV1, listeningRunButtonKeyV1, listeningRunStatusKeyV1, signalListeningStopReasonV1 } from "./signal-listening-stop-reason";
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
  // On demand, mounting or a stale key forgets what was read and reads nothing.
  assert.match(hook, /if\(onDemand\)\{setError\(null\);setLoading\(false\);\}else void read\(\);/u);
  assert.match(screen, /"signal-listening-estimate-v1", undefined, false, estimateKey, true\)/u);
  assert.match(screen, /onClick=\{\(\) => void estimates\.read\(\)\}>\{t\(estimates\.error \? "retry" : "estimate"\)\}/u);
  // The paid button still appears only with the estimate, so the cost is in sight before anything is queued.
  assert.match(screen, /state\.can_run && state\.population && estimate \? <div className="admin-form-actions">/u);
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
