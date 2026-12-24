import assert from "node:assert/strict";
import test from "node:test";
import { digest } from "../agent-tools/contract";
import { managedTransport, interruptRunning } from "../agent-tools/managed-transport";
import { managedTurn, type RemoteEvent, type Result } from "../agent-tools/managed-turn";
import { recoveryStart } from "./recovery";
import { dispatchUnit, previewRecovery, readUsage, runStage } from "./units";
import { ledger, type Unit } from "@noisia/db/study-book/composition-units";
import { fixture } from "./eval";

type Journal = {
  attempts: Record<string, unknown>;
  receipts: Record<string, string>;
  turnWait?: { key: string; since: number };
};
const unit = { name: "plan", key: "plan", revision: 0, status: "paused" } as Unit;
function session(legacy = false, clock?: () => Promise<number>) {
  let journal: Journal | undefined,
    revision = 0;
  const remote = {
    state: "empty",
    cost: "0",
    failAgain: false,
    sendKeys: [] as string[],
    answers: [] as [string, Result][],
    reads: 0,
  };
  const sessions = {
    retrieve: async () => ({ status: remote.state === "running" ? "running" : "idle" }),
    events: {
      async *list() {
        remote.reads++;
        if (remote.state === "empty") return;
        const action = remote.state === "action" || remote.state === "foreign";
        yield {
          type: "session.status_idle",
          stop_reason: action
            ? { type: "requires_action", event_ids: ["call", "native"] }
            : { type: "end_turn" },
        };
        if (action) {
          yield { type: "agent.tool_use", id: "native", evaluated_permission: "ask", name: "bash" };
          yield {
            type: "agent.custom_tool_use",
            id: "call",
            ...(legacy ? {} : { evaluated_permission: "allow" }),
            name: "imagen__generar",
            input: {},
          };
        }
        yield {
          type: "user.message",
          id: "received",
          content: [{ type: "text", text: remote.state === "foreign" ? "other" : "plan" }],
        };
      },
    },
  };
  const transport = managedTransport(
    { beta: { sessions } } as unknown as Parameters<typeof managedTransport>[0],
    {} as Parameters<typeof managedTransport>[1],
  );
  const args: Parameters<typeof managedTurn>[0] = {
    key: "plan",
    text: "plan",
    profile: "study",
    unit: { cents: 10 },
    limitCents: 10,
    async authorize() {},
    async execute() {
      assert.fail("must not replay a side effect");
    },
    storage: {
      ...(clock ? { clock } : {}),
      async read() {
        return { revision: String(revision), data: structuredClone(journal) };
      },
      async save(r, v) {
        assert.equal(r, String(revision));
        journal = structuredClone(v) as Journal;
        return String(++revision);
      },
      async orphan() {
        assert.fail();
      },
    },
    api: {
      ...transport,
      async create() {
        return "synthetic";
      },
      async send(_, __, key) {
        remote.sendKeys.push(key!);
        if (remote.sendKeys.length === 1 || remote.failAgain) throw Error("timeout");
        return "resent";
      },
      async answer(_, ref, result) {
        remote.answers.push([ref, result]);
        if (remote.answers.length === 2) remote.state = "delivered";
      },
      async *events(): AsyncGenerator<RemoteEvent> {
        yield { kind: "person", id: "resent" };
        yield { kind: "idle", id: "end", reason: "end_turn", pending: [] };
      },
      async cost() {
        return remote.cost;
      },
      async raise() {
        assert.fail("no new budget");
      },
    },
  };
  const run = () => managedTurn(args);
  const stage = () =>
    runStage(unit, [], {
      turn: async () => ({ paused: (await run()).estado === "pausa" }),
      async read() {
        return { revision: 1, document: fixture() };
      },
      async usage() {
        return readUsage(journal, "plan");
      },
      async review() {
        return [];
      },
      async validate() {
        return [];
      },
    });
  return { remote, run, stage, transport, journal: () => journal! };
}

test("the first message appears 30 seconds after an empty history and is adopted without resend", async (t) => {
  let now = 1_800_000_000_000;
  t.mock.method(Date, "now", () => now);
  const { run, remote, journal } = session();
  await assert.rejects(run(), /delivery_unknown/);
  now += 90000; // Age of the send is not proof of absence.
  await assert.rejects(run(), /previous_turn_pending/);
  assert.equal((journal().attempts[digest("plan")] as { absentSince: number }).absentSince, now);
  now += 30000;
  remote.state = "delivered";
  assert.equal((await run()).estado, "entregado");
  assert.equal(remote.sendKeys.length, 1);
});

for (const fail of [false, true]) {
  test("first instruction missing from an idle session, retry fails = " + fail, async (t) => {
    let now = 1_800_000_000_000;
    t.mock.method(Date, "now", () => now);
    const { run, remote } = session();
    await assert.rejects(run(), /delivery_unknown/);
    await assert.rejects(run(), /previous_turn_pending/);
    now += 59999;
    await assert.rejects(run(), /previous_turn_pending/);
    assert.equal(remote.sendKeys.length, 1);
    now++;
    remote.failAgain = fail;
    if (fail) {
      await assert.rejects(run(), /previous_turn_pending/);
      await assert.rejects(run(), /delivery_failed/);
    } else {
      assert.equal((await run()).estado, "siguiente");
      assert.equal((await run()).estado, "siguiente");
    }
    assert.deepEqual(remote.sendKeys, [digest("plan"), digest("plan")]);

  });
}
for (const legacy of [false, true])
  test(
    "answer pending calls of the exact delivered message without replay · legacy = " + legacy,
    async () => {
      const { run, stage, remote, journal } = session(legacy);
      await assert.rejects(run(), /delivery_unknown/);
      remote.state = "foreign";
      await assert.rejects(run(), /previous_turn_pending/);
      assert.equal(remote.answers.length, 0);
      remote.state = "action";
      remote.cost = "2";
      assert.equal((await stage())?.status, "done");
      assert.deepEqual(remote.answers, [
        ["call", { error: true, data: { codigo: "interrumpida" } }],
        ["native", { data: null, permission: "deny" }],
      ]);
      assert.equal((await run()).estado, "entregado");
      assert.equal(remote.answers.length, 2);
      assert.equal(remote.sendKeys.length, 1);
      assert.equal(readUsage(journal(), "plan").actual, 20000);
      assert.equal(journal().turnWait, undefined);
    },
  );
for (const reason of ["running", "legacy", "cost"]) {
  test("continuous uncertainty expires after fifteen minutes · " + reason, async (t) => {
    let now = 1_800_000_000_000;
    t.mock.method(Date, "now", () => now);
    const { run, stage, remote, journal } = session();
    await assert.rejects(run(), /delivery_unknown/);
    if (reason === "running") remote.state = "running";
    if (reason === "cost") remote.cost = "1";
    if (reason === "legacy")
      for (const key of ["a", "b"]) {
        journal().attempts[key] = { start: key, final: { estado: "siguiente" } };
        journal().receipts[key] = "0";
      }
    assert.deepEqual((await stage())?.pending, ["turno_pendiente"]);
    const since = now;
    now += 899999;
    assert.deepEqual((await stage())?.pending, ["turno_pendiente"]);
    assert.deepEqual(journal().turnWait, { key: digest("plan"), since });
    now++;
    const outcome = await stage();
    assert.deepEqual(outcome?.pending, ["turno_agotado"]);
    assert.equal(outcome?.status, "paused");
    assert.equal(outcome?.actual, null);
    const requests: string[] = [];
    for (const request of ["continue", "restart"] as const)
      await dispatchUnit({ op: "unit", request }, { ...unit, pending: outcome?.pending }, async (s) => {
        requests.push(s.request);
      });
    assert.deepEqual(requests, ["restart"]);
    assert.equal(remote.sendKeys.length, 1);
  });
}
function pausedClaim(reason = "turno_pendiente", reserved = "0") {
  const last = { ...unit, language: "es-MX", reserved, pending: [reason], lease: "lease" };
  const db = {
    release() {},
    async query(sql: string) {
      const result = (...rows: unknown[]) => ({ rows, rowCount: rows.length });
      if (sql.includes("workspace.status workspace_status"))
        return result({
          workspace_status: "active",
          brand_status: "active",
          actor_status: "active",
          organization_status: "active",
          brand_same_organization: true,
          user_type: "noisia_internal",
          primary_role: "noisia_admin",
        });
      if (sql.includes("FROM study_agent_units WHERE study_id")) return result(last);
      if (sql.includes("FROM study_spec_revisions WHERE") || sql.includes("FROM study_agent_sessions"))
        return result();
      if (sql.includes("UPDATE study_agent_units"))
        return result({ ...last, pending: ["turno_sin_reserva"] });
      return result({ language: "es-MX", enabled: true });
    },
  };
  const book = ledger({ connect: async () => db } as unknown as Parameters<typeof ledger>[0], {
    study: "study",
    workspace: "workspace",
    organization: "org",
    brand: "brand",
    actor: "actor",
    team: true,
  });
  const opts = {
    expected: "plan",
    request: "continue",
    language: "es-MX",
    thread: "thread",
    limits: { cap: 10000, turn: 10000 },
    next: () => assert.fail(),
  } as const;
  return { book, opts };
}

for (const cause of ["revision_cambio", "sin_limites", "requiere_reinicio"]) {
  test("an ineffective Continue explains " + cause, async () => {
    const { book, opts } = pausedClaim(cause === "requiere_reinicio" ? "turno_agotado" : undefined, "10000");
    const result = await book.claim({
      ...opts,
      expectedHead: cause === "revision_cambio" ? "old" : undefined,
      limits: cause === "sin_limites" ? null : opts.limits,
    });
    assert.equal(result?.continuar_sin_efecto, cause);
    assert.equal(result?.status, "paused");
    const notice = await dispatchUnit({ op: "unit", request: "continue" }, result, async () => {
      assert.notEqual(cause, "requiere_reinicio");
      return { continuar_sin_efecto: result.continuar_sin_efecto! };
    });
    assert.deepEqual(notice, { continuar_sin_efecto: cause });
  });
}

test("Continue without a reservation returns an explained pause and never runs a turn", async () => {
  const { book, opts } = pausedClaim();
  const result = await book.claim(opts);
  assert.equal(result?.status, "paused");
  assert.deepEqual(result.pending, ["turno_sin_reserva"]);
  const requests: string[] = [];
  await dispatchUnit({ op: "unit", request: "restart" }, result, async (s) => {
    requests.push(s.request);
  });
  assert.deepEqual(requests, ["restart"]);
});

test("a confirmed delivery or changed cost rules out resend even if the next read looks empty", async () => {
  for (const state of ["delivered", "empty"]) {
    const { run, remote } = session();
    await assert.rejects(run(), /delivery_unknown/);
    remote.state = state;
    remote.cost = state === "delivered" ? "unavailable" : "2";
    await assert.rejects(run(), /previous_turn_pending/);
    remote.state = "empty";
    remote.cost = "0";
    await assert.rejects(run(), /previous_turn_pending/);
    assert.equal(remote.sendKeys.length, 1);
    remote.state = "delivered";
    remote.cost = "3";
    assert.equal((await run()).estado, "entregado");
  }
});

for (const state of ["delivered", "empty", "action", "foreign", "running"]) {
  test("the last check at 15 minutes is read-only · " + state, async (t) => {
    let now = 1_800_000_000_000;
    t.mock.method(Date, "now", () => now);
    const { run, stage, remote, journal } = session();
    await assert.rejects(run(), /delivery_unknown/);
    remote.state = "running";
    await assert.rejects(run(), /previous_turn_pending/);
    now += 900000;
    remote.state = state;
    const outcome = await stage();
    if (state === "delivered") {
      assert.equal(outcome?.status, "done");
      assert.equal((await run()).estado, "entregado");
      assert.equal(journal().turnWait, undefined);
    } else {
      assert.deepEqual(outcome?.pending, ["turno_agotado"]);
    }
    if (state !== "running") assert.equal(remote.reads, 1);
    assert.equal(remote.sendKeys.length, 1);
    assert.deepEqual(remote.answers, []);
  });
}

test("an explicit restart interrupts only a running composition session", async () => {
  const events: unknown[] = [];
  for (const status of ["idle", "terminated", "running"]) {
    const sessions = {
      async retrieve() { return { status }; },
      events: { async send(id: string, input: unknown) { events.push([id, input]); } },
    };
    await interruptRunning({ beta: { sessions } } as unknown as Parameters<typeof managedTransport>[0], status);
  }
  assert.deepEqual(events, [["running", { events: [{ type: "user.interrupt" }] }]]);
});

test("the server reconciles a completed late delivery without writing on open", async (t) => {
  let now = 1_800_000_000_000;
  t.mock.method(Date, "now", () => now);
  const { run, remote, journal, transport } = session();
  await assert.rejects(run(), /delivery_unknown/);
  remote.state = "running";
  await assert.rejects(run(), /previous_turn_pending/);
  now += 900000;
  const paused = { ...unit, reserved: "10000", pending: ["turno_agotado"] };
  const before = structuredClone(journal());
  const preview = () => previewRecovery({ expiredJournal: async () => journal() }, paused, () => ({
    ...transport, cost: async () => "1",
  }));
  assert.deepEqual((await preview())?.pending, ["turno_agotado"]);
  remote.state = "delivered";
  const view = await preview();
  assert.deepEqual(view?.pending, ["turno_recuperado"]);
  const requests: unknown[] = [];
  for (const request of ["restart", "continue"] as const)
    await dispatchUnit({ op: "unit", request }, view, async (s) => { requests.push(s); });
  assert.deepEqual(requests, []);
  assert.equal(recoveryStart(view!)?.reconcileOnly, true);
  assert.deepEqual(journal(), before);
  assert.equal(remote.sendKeys.length, 1);
});

test("a skewed worker clock cannot authorize early resend or restart", async (t) => {
  let db = 1_800_000_000_000;
  let worker = db - 3600000;
  t.mock.method(Date, "now", () => worker);
  const { run, remote, journal } = session(false, async () => db);
  await assert.rejects(run(), /delivery_unknown/);
  await assert.rejects(run(), /previous_turn_pending/);
  assert.equal(journal().turnWait?.since, db);
  worker += 7200000;
  db += 59999;
  await assert.rejects(run(), /previous_turn_pending/);
  assert.equal(remote.sendKeys.length, 1);
  db++;
  assert.equal((await run()).estado, "siguiente");
  assert.equal(remote.sendKeys.length, 2);
});
