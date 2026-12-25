import { turnWaitMs, type TurnWait } from "@noisia/db/study-book/turn-recovery";
import { intentHold, recipients, type Decision, type Review } from "./study-intent";
import { teamProse } from "./conversation-prose";
import type { onboardingJournal } from "@noisia/db";
import { digest } from "./contract";

type ToolEvent = {
  kind: "tool";
  native?: boolean;
  thread?: string;
  id: string;
  name: string;
  input: unknown;
};
export type RemoteEvent =
  | { kind: "tokens"; id: string; read: number; write: number; input: number; at: number }
  | { kind: "compaction"; id: string }
  | ToolEvent
  | { kind: "message"; id: string; text: string }
  | { kind: "person"; id: string }
  | { kind: "ack"; id: string; ref: string }
  | { kind: "idle"; id: string; reason: string; pending: string[] };
export type Result = {
  images?: string[];
  clue?: boolean;
  data: unknown;
  permission?: "allow" | "deny";
  error?: boolean;
};
type PendingCall = { ref: string; native: boolean };
type Delivery = "absent" | "unknown" | { start: string; pending?: PendingCall[] };
export type ManagedTransport = {
  create(): Promise<string>;
  lower?(id: string, totalCents: number): Promise<void>;
  raise?(id: string, totalCents: number): Promise<void>;
  ended?(id:string,start:string|undefined,sentHash:string|undefined):Promise<boolean>;
  delivery?(id: string, sentHash: string, predecessor?: string): Promise<Delivery>;
  send(id: string, text: string, key?: string): Promise<string>;
  answer(id: string, event: string, result: Result, tool?: string): Promise<void>;
  events(id: string, signal?: AbortSignal): AsyncIterable<RemoteEvent>;
  cost(id: string): Promise<string | null>;
};
type Finish =
  | { estado: "pista" | "siguiente" | "propuesta" | "sin_evidencia"; mensaje: string }
  | { estado: "entregado"; mensaje: "" }
  | { estado: "pausa" };
type Turn = {
  clue?: boolean;
  continuation?: boolean;
  review?: Review;
  reviewPaused?: boolean;
  previousRecipient?: string;
  delegate?: string;
  openingCents?: string | null;
  reservedCents?: number;
  hash: string;
  sentHash?: string;
  resent?: boolean;
  absentSince?: number;
  observedStart?: string;
  costChanged?: boolean;
  start?: string;
  final?: Finish;
  calls: number;
  bytes?: number;
  contextProfile?: {
    requests: number; read: number; write: number; peak: number;
    compactions: number; cold: number; coldAfterGap: number;
  };
  rejections?: number;
  storyRejections?: number;
  failures?: number;
  stopped?: "infraestructura" | "tool_limit" | "acceso_denegado" | "mapa_reemplazado";
  failure?: string;
  refused?: number;
  blocked?: number;
  finalSave?: string;
  finalSaves?: number;
  finalSaveRetry?: boolean;
};
type Entry = {
  imageHashes?: string[];
  ref?: string;
  native?: boolean;
  fingerprint: string;
  result?: Result;
  sending?: boolean;
  sent?: boolean;
};
type ToolMemory = import("./managed-catalog").ToolMemory;
type Journal = {
  reviewSpent?: number;
  reviewCeiling?: number;
  recipient?: string;
  usageReceipt?: {
    model?: string;
    turn: string;
    profile: string;
    version: number;
    estimate: number | null;
    actual: number | null;
    paused: boolean;
  };
  tools?: ToolMemory;
  profile: string;
  limitCents: number;
  remote?: string;
  lastMessage?: string;
  opening?: boolean;
  attempts: Record<string, Turn>;
  active?: string;
  recoverable?: string;
  turnWait?: TurnWait;
  events: Record<string, Entry>;
  activeSince?: number;
  pausedAt?: string;
  ceiling?: number;
  raising?: { key: string; target: number };
  paused?: boolean;
  unsettled?: string;
  lastCents?: string | null;
  receipts: Record<string, string | null>;
};
/** Calls an agent may run in one turn, and how many more are refused before the turn is stopped. */
export const TOOL_CALLS = 32,
  REFUSED_CALLS = 8,
  /** Attempts at the unit's own write once a limit is reached; a rejected save can be corrected. */
  FINAL_SAVES = 3;
// Closed list: adding a paid or external effect to the catalog cannot opt it
// into automatic replay. The original tool id determines the write key.
const replayable = new Set([
  "corpus__total",
  "corpus__fuentes",
  "topicos__mapa",
  "topicos__direccion",
  "menciones__buscar",
  "menciones__muestra",
  "marca__ficha",
  "citas__candidatas",
  "resenas__buscar",
  "engagement__resumen",
  "sentimiento__resumen",
  "estudio__motivos",
  "estudio__motivo_por_mes",
  "estudio__motivo_por_red",
  "estudio__motivo_por_marca",
  "estudio__motivo_por_capa",
  "estudio__motivo_por_topico",
  "estudio__plan",
  "estudio__cruce",
  "pagina__leer",
  "pagina__guardar",
  "pagina__renderizar",
  "historias__renderizar",
  "historias__guardar",
  "historias__lista",
  "hallazgos__guardar",
  "plan__proponer",
  "compuertas__correr",
  "estilo__catalogo",
  "estilo__tema",
  "exploracion__crear",
  "exploracion__ajustar",
]);
const TOOL_LIMIT_MESSAGE =
  "Este turno ya usó todas sus llamadas a herramientas y esta no se ejecutó. No llames más herramientas: " +
  "escribe ahora tu cierre para la persona, con lo que sí quedó guardado y lo que falta.";
export function turnReceipt(start?: string | null, end?: string | null) {
  if (!start || !end || !/^\d+$/u.test(start) || !/^\d+$/u.test(end)) return;
  const amount = (Number(end) - Number(start)) * 10000;
  if (
    !Number.isSafeInteger(Number(start)) ||
    !Number.isSafeInteger(Number(end)) ||
    !Number.isSafeInteger(amount) ||
    amount < 0
  )
    return;
  return { receipt: amount };
}

type Authority = {
  review(): Promise<Decision | undefined>;
  previousRecipient?: string;
  checkpoint(): Promise<void>;
  continuation: boolean;
  rejections?: number;
  storyRejections?: number;
};
type Args = {
  unit?: { cents: number; saveTool?: string; reconcileOnly?: boolean };
  reviewer?: { tranche: number; run(): Promise<Review> };
  meter?: Pick<ReturnType<typeof import("./managed-transport").managedSettings>, "profile" | "version"> & {
    legacy?: boolean;
  };
  storage: ReturnType<typeof onboardingJournal> & { clock?(): Promise<number> };
  api: ManagedTransport;
  profile: string;
  limitCents: number;
  key: string;
  text: string;
  // A retry may have a newer sheet or visible steps. Bind the turn to the
  // immutable human message. A replay cannot start a new provider request.
  personMessage?: string;
  resumeOnly?: boolean;
  discardProse?: boolean;
  continueStep?: string;
  authorize(): Promise<void>;
  allowNative?(name: string, input: unknown): boolean;
  execute(call: ToolEvent, memory: ToolMemory, session: string, authority: Authority): Promise<Result>;
};

function precedingMessage(journal: Journal, previous: Turn) {
  // Older journals did not persist the previous message id separately.
  // JSONB has no insertion order. Only trust a unique matching closing receipt.
  let predecessor = journal.lastMessage;
  if (!predecessor) {
    const candidates = Object.entries(journal.attempts).filter(
      ([k, t]) =>
        t.start &&
        t.final &&
        previous.openingCents != null &&
        journal.receipts[k] === previous.openingCents,
    );
    if (candidates.length === 1) predecessor = candidates[0]![1].start;
    else if (Object.keys(journal.attempts).length > 1) return null;
  }
  return predecessor;
}

async function readCost(api: ManagedTransport, journal: Journal, id: string, attempts: number) {
  for (let i = 0; i < attempts; i++) {
    const n = await api.cost(id).catch(() => null);
    if (n !== null && /^\d+$/.test(n) && Number.isSafeInteger(Number(n)) && Number(n) >= Number(journal.lastCents ?? 0))
      return n;
  }
  return null;
}

// Shared by the team preview and the lease holder. The preview has no
// mutation capability. The holder must prove delivery again before saving.
export async function lateReceipt(data: unknown, key: string, api: ManagedTransport) {
  const journal = data as Journal | undefined;
  const turn = journal?.attempts?.[key];
  if (!journal?.remote || journal.active || journal.recoverable !== key || !turn?.sentHash || !api.delivery)
    return;
  const prior = precedingMessage(journal, turn);
  if (prior === null) return;
  const result = await api.delivery(journal.remote, turn.sentHash, prior).catch(() => undefined);
  if (typeof result !== "object" || result.pending || (turn.observedStart && result.start !== turn.observedStart))
    return;
  const amount = await readCost(api, journal, journal.remote, 2);
  if (amount !== null) return { start: result.start, amount };
}

// Only journal CAS winners can cross a transport boundary. Unknown deliveries stay reserved.
// Neither model text nor embedded tool calls are ever interpreted as a person's submission.
export async function managedTurn(args: Args): Promise<Finish> {
  const { storage, api } = args;
  await args.authorize();
  const { revision: initial, data } = await storage.read();
  let revision = initial;
  const journal: Journal = (data as Journal) ?? {
    profile: args.profile,
    limitCents: args.limitCents,
    attempts: {},
    events: {},
    receipts: {},
  };
  const cost = (id: string) => readCost(api, journal, id, args.unit ? 2 : 1);
  function settleUsage(turn: string, cumulative: string | null, paused = false) {
    const baseline = journal.receipts[turn] ?? journal.attempts[turn]?.openingCents;
    if (cumulative !== null) {
      journal.lastCents = journal.receipts[turn] = cumulative;
      delete journal.unsettled;
    } else if (args.unit) {
      journal.unsettled = turn;
      journal.receipts[turn] ??= null;
    } else journal.receipts[turn] ??= null;
    if (!args.meter) return;
    const delta = turnReceipt(baseline, cumulative);
    const attempt = journal.attempts[turn];
    // The research receipt already owns its quote. The conversation only
    // reports its own actual cost, including after a reconnect.
    const estimated = args.meter.profile === "alta" ? null : (attempt?.reservedCents ?? journal.limitCents);
    journal.usageReceipt = {
      turn: digest([turn, cumulative, paused]),
      profile: args.meter.profile,
      version: args.meter.version,
      ...(args.meter.profile === "estudio" &&
      !args.meter.legacy &&
      (args.unit || process.env.NOISIA_STUDY_AGENT_ENABLED === "true")
        ? { model: "claude-opus-5-5" }
        : {}),
      estimate: estimated,
      actual: delta ? delta.receipt / 10000 : null,
      paused,
    };
  }
  let tail = Promise.resolve();
  const save = () => {
    // The transport alone needs the PNG. A restart can render again from the
    // same immutable revision. Do not persist image bytes even before the ACK.
    const snapshot = structuredClone(journal);
    for (const entry of Object.values(snapshot.events)) {
      if (entry.result?.images) delete entry.result;
    }
    tail = tail.then(async () => {
      revision = await storage.save(revision, snapshot, snapshot.remote ?? null);
    });
    return tail;
  };
  const key = digest(args.key);
  if (
    journal.profile !== args.profile ||
    (!args.unit && journal.limitCents !== args.limitCents) ||
    args.limitCents < 1
  )
    throw Error("profile_changed");
  if (args.resumeOnly && (!journal.remote || !journal.attempts[key]?.start)) throw Error("turn_missing");
  // A replay must not spend a fresh continuation on an older message.
  const previous = journal.attempts[key];
  if (previous && previous.hash !== digest(args.personMessage ?? args.text)) throw Error("delivery_unknown");
  // Tie the clock to the waiting unit, including one blocked by a prior
  // turn before its own attempt exists. Polls must not renew the deadline.
  // Composition always supplies the database clock. In-memory transports
  // and non-composition journals can use the process clock.
  const now = () => storage.clock?.() ?? Date.now();
  const expired = async () => journal.turnWait?.key === key && (await now()) - journal.turnWait.since >= turnWaitMs;
  async function waitForTurn(): Promise<never> {
    if (journal.turnWait?.key !== key) {
      journal.turnWait = { key, since: await now() };
      await save();
    }
    if (await expired()) throw Error("previous_turn_timeout");
    throw Error("previous_turn_pending");
  }
  async function adopt(turn: Turn, start: string, amount: string): Promise<Finish> {
    // Only the receipt is closed. runStage still checks the saved document.
    if (journal.receipts[key] !== amount) settleUsage(key, amount);
    journal.lastMessage = turn.start = start;
    turn.final = { estado: "entregado", mensaje: "" };
    delete journal.turnWait;
    delete journal.recoverable;
    await save();
    return turn.final;
  }
  if (args.unit && (args.unit.reconcileOnly || await expired())) {
    const receipt = await lateReceipt(journal, key, api);
    if (!receipt || !previous) throw Error("previous_turn_timeout");
    return adopt(previous, receipt.start, receipt.amount);
  }

  // Never execute a tool just because it appears in history. Close only the
  // outstanding requests of the exact turn, reusing a durable result if available.
  async function closeCalls(id: string, calls: PendingCall[]) {
    for (const { ref, native } of calls) {
      const eventKey = digest(ref);
      const entry = journal.events[eventKey];
      if (entry?.sent) continue;
      const result: Result = native || entry?.native
        ? { data: null, permission: "deny" }
        : entry?.result ?? { error: true, data: { codigo: "interrumpida" } };
      await args.authorize();
      journal.events[eventKey] = { ...entry, fingerprint: entry?.fingerprint ?? "unknown", ref, native, sending: true };
      await save();
      try {
        await api.answer(id, ref, result);
      } catch {
        return waitForTurn();
      }
      journal.events[eventKey]!.sent = true;
      journal.events[eventKey]!.result = { data: null };
      await save();
    }
  }
  if (args.unit && previous && !previous.start && journal.active === key && journal.remote) {
    // A crash between send and saving the remote id leaves delivery ambiguous.
    // Release and meter it, but never submit the same instruction twice.
    journal.recoverable=key;
    settleUsage(key, await cost(journal.remote));
    delete journal.active;
    delete journal.activeSince;
    await save();
    throw Error("delivery_unknown");
  }
  if (args.unit && previous && !previous.start && journal.recoverable === key && journal.remote) {
    const id = journal.remote;
    const { sentHash } = previous;
    const { delivery: checkDelivery } = api;
    if (journal.active || !sentHash || !checkDelivery) return waitForTurn();
    await args.authorize();
    const predecessor = precedingMessage(journal, previous);
    if (predecessor === null) return waitForTurn();
    const inspect = async () => {
      const read = () => checkDelivery(id, sentHash, predecessor).catch(() => "unknown" as const);
      const current = await read();
      if (previous.observedStart && (typeof current !== "object" || current.start !== previous.observedStart))
        return waitForTurn();
      if (typeof current !== "object") return current;
      if (!previous.observedStart) {
        previous.observedStart = current.start;
        await save();
      }
      if (!current.pending) return current;
      await closeCalls(id, current.pending);
      // Once delivery is proven we can never switch back to a resend, even
      // if the provider temporarily stops returning the matching message.
      await args.authorize();
      const next = await read();
      if (typeof next !== "object" || next.start !== current.start || next.pending) return waitForTurn();
      return next;
    };
    let delivery = await inspect();
    if (delivery === "unknown") return waitForTurn();
    // An empty first history can lag behind delivery. Measure from the
    // observation (not the send) and keep the mark across workers and clicks.
    if (delivery === "absent" && !predecessor && previous.absentSince == null) {
      previous.absentSince = await now();
      await save();
    }
    let latest = await cost(id);
    if (latest === null) return waitForTurn();
    if (delivery === "absent") {
      // A later stale cost reading cannot restore permission to resend.
      if (latest !== previous.openingCents && !previous.costChanged) {
        previous.costChanged = true;
        await save();
      }
      if (!predecessor && (previous.absentSince == null || (await now()) - previous.absentSince < 60_000))
        return waitForTurn();
      // The SDK forwards headers, but events.send promises no deduplication.
      // The original send may have landed while we were checking its cost.
      await args.authorize();
      delivery = await inspect();
      if (delivery === "unknown") return waitForTurn();
      if (typeof delivery === "object") {
        latest = await cost(id);
        if (latest === null) return waitForTurn();
      }
    }
    if (typeof delivery === "object") return adopt(previous, delivery.start, latest);
    if (args.resumeOnly || previous.costChanged || await expired()) return waitForTurn();
    // Only two observations of idle non-delivery can offer a fresh session.
    if (previous.resent || sentHash !== digest(args.text)) throw Error("delivery_failed");
    delete journal.turnWait;
    previous.resent = true;
    journal.active = key;
    journal.activeSince = Date.now();
    delete journal.recoverable;
    // Persist the one resend before crossing the transport boundary. A crash
    // or another tab cannot buy an additional attempt or increase the cap.
    await save();
    try {
      journal.lastMessage = previous.start = await api.send(id, args.text, key);
    } catch {
      journal.recoverable = key;
      delete journal.active;
      delete journal.activeSince;
      const amount = await cost(id);
      if (journal.receipts[key] !== amount) settleUsage(key, amount);
      await save();
      return waitForTurn();
    }
    await save();
  }
  if (previous?.failure) throw Error(previous.failure);
  if (previous?.final) return previous.final;
  if (
    args.unit &&
    journal.active &&
    journal.active !== key &&
    journal.activeSince &&
    Date.now() - journal.activeSince < 600000
  )
    throw Error("turn_in_progress");
  if (
    args.unit &&
    journal.remote &&
    !previous &&
    Object.keys(journal.attempts).length &&
    (journal.lastCents == null || journal.unsettled)
  ) {
    const latest = await cost(journal.remote);
    if (latest === null) {
      if (journal.recoverable) return waitForTurn();
      throw Error("turn_in_progress");
    }
    if (journal.unsettled) settleUsage(journal.unsettled, latest);
    else journal.lastCents = latest;
    await save();
  }
  if (previous?.start && journal.active !== key) {
    // A disconnected cursor is not a reservation. Reclaim it before
    // dispatching more tools, and never splice a later turn into its bill.
    if (journal.active || journal.recoverable !== key) throw Error("turn_superseded");
    delete journal.recoverable;
    journal.active = key;
    journal.activeSince = Date.now();
    await save();
  }
  if (journal.paused) {
    if (!args.continueStep) return { estado: "pausa" };
    const pausedAt =
      journal.pausedAt ??
      Object.keys(journal.attempts)
        .reverse()
        .find((k) => journal.attempts[k]?.final?.estado === "pausa");
    if (!pausedAt || args.continueStep !== "step-" + pausedAt || !journal.remote || !api.raise)
      throw Error("pause_changed");
    if (journal.raising && journal.raising.key !== key) throw Error("pause_changed");
    // Persist the absolute target before sending it. After an interrupted
    // response even a second tab can only set that same target.
    let target = journal.raising?.target;
    if (target === undefined) {
      const spent = await cost(journal.remote);
      if (spent === null || !/^(0|[1-9][0-9]*)$/u.test(spent)) throw Error("budget_invalid");
      target = args.unit
        ? Number(spent) + args.unit.cents
        : Math.max(journal.ceiling ?? journal.limitCents, Number(spent)) + journal.limitCents;
    }
    if (!Number.isSafeInteger(target)) throw Error("budget_invalid");
    journal.raising = { key, target };
    await save();
    await args.authorize();
    await api.raise(journal.remote, target);
    journal.ceiling = target;
    if (args.reviewer)
      journal.reviewCeiling = (journal.reviewCeiling ?? args.reviewer.tranche) + args.reviewer.tranche;
    delete journal.raising;
    delete journal.paused;
    delete journal.pausedAt;
    // The next CAS atomically records the turn and releases the pause.
  } else if (args.continueStep && !journal.attempts[key]) throw Error("pause_changed");
  const interrupted = journal.recoverable ?? journal.active;
  if (journal.active && journal.active !== key) {
    if (journal.activeSince && Date.now() - journal.activeSince < 600_000) throw Error("turn_in_progress");
    // An expired process cannot commit after this CAS. Do not resend its tools.
    if(args.unit)journal.recoverable=journal.active;
    const cumulative = journal.remote ? await cost(journal.remote) : null;
    if (args.unit && cumulative === null) throw Error("turn_in_progress");
    settleUsage(journal.active, cumulative);
    delete journal.active;
    delete journal.activeSince;
  }
  if (!journal.remote) {
    if (journal.opening && !args.unit) throw Error("delivery_unknown");
    journal.opening = true;
    await save();
    // Creation carries no message. Until an id is returned, no user turn
    // has been sent and a later request may safely open a fresh session.
    try {
      journal.remote = await api.create();
    } catch (error) {
      delete journal.opening;
      await save();
      throw error;
    }
    delete journal.opening;
    try {
      await save();
    } catch (error) {
      const latest = await storage.read().catch(() => null);
      if ((latest?.data as Journal | undefined)?.remote !== journal.remote) await storage.orphan(journal.remote);
      throw error;
    }
  }
  const id = journal.remote;
  if (args.unit && !previous) {
    // A new instruction must not overtake a previous unanswered tool.
    await closeCalls(id, Object.values(journal.events).flatMap(entry =>
      entry.ref && !entry.sent ? [{ ref: entry.ref, native: !!entry.native }] : [],
    ));
    // Local cleanup and a cost reading are not evidence of a remote end-turn.
    // Refuse to send or increase the budget until the exact prior turn is idle.
    if (interrupted) {
      const prior = journal.attempts[interrupted];
      await args.authorize();
      if (!prior?.start) return waitForTurn();
      if (!(await api.ended?.(id, prior.start, prior.sentHash).catch(() => false))) {
        const delivery = prior.sentHash && await api.delivery?.(id, prior.sentHash).catch(() => undefined);
        if (typeof delivery !== "object" || delivery.start !== prior.start || !delivery.pending)
          return waitForTurn();
        await closeCalls(id, delivery.pending);
        if (!(await api.ended?.(id, prior.start, prior.sentHash).catch(() => false))) return waitForTurn();
      }
      const latest = await cost(id);
      if (latest === null) return waitForTurn();
      if (journal.receipts[interrupted] !== latest) settleUsage(interrupted, latest);
      delete journal.recoverable;
      await save();
    }
  }
  const hash = digest(args.personMessage ?? args.text);
  let turn = journal.attempts[key];
  if (!turn) {
    // Provider cost is cumulative. Store the baseline at reservation time so
    // a replay after later turns never bills the whole session as one read.
    const openingCents = Object.keys(journal.attempts).length === 0 ? "0" : (journal.lastCents ?? null);
    if (args.unit) {
      if (
        openingCents === null ||
        !Number.isSafeInteger(args.unit.cents) ||
        args.unit.cents < 1 ||
        args.unit.cents > args.limitCents
      )
        throw Error("budget_invalid");
      const target = Number(openingCents) + args.unit.cents;
      const ceiling =
        journal.ceiling ?? (Object.keys(journal.attempts).length ? journal.limitCents : args.unit.cents);
      if (!Number.isSafeInteger(target)) throw Error("budget_invalid");
      if (target < ceiling) {
        if (!api.lower) throw Error("budget_invalid");
        await args.authorize();
        await api.lower(id, target);
      }
      if (target > ceiling) {
        if (!api.raise) throw Error("budget_invalid");
        journal.raising = { key, target };
        await save();
        await args.authorize();
        await api.raise(id, target);
        delete journal.raising;
      }
      journal.ceiling = target;
    }
    const reservedCents = Math.max(0, (journal.ceiling ?? journal.limitCents) - Number(openingCents ?? 0));
    if (!Number.isSafeInteger(reservedCents)) throw Error("budget_invalid");
    delete journal.recoverable;
    delete journal.turnWait;
    turn = journal.attempts[key] = {
      hash,
      calls: 0,
      ...(args.unit ? { bytes: Buffer.byteLength(args.text), sentHash:digest(args.text) } : {}),
      openingCents,
      reservedCents,
      continuation: !!args.continueStep,
      previousRecipient: journal.recipient,
    };
    journal.active = key;
    journal.activeSince = Date.now();
    await save();
    try {
      turn.start = await api.send(id, args.text, args.unit ? key : undefined);
      if (args.unit) journal.lastMessage = turn.start;
    } catch {
      // Preserve the barrier even if the provider did not acknowledge the send.
      if(args.unit)journal.recoverable=key;
      delete journal.active;
      delete journal.activeSince;
      settleUsage(key, await cost(id));
      await save();
      throw Error("delivery_unknown");
    }
    await save();
  }
  if (turn.hash !== hash || !turn.start) throw Error("delivery_unknown");
  if (turn.final) return turn.final;
  async function finish(answer: Finish) {
    settleUsage(key, await cost(id), answer.estado === "pausa");
    journal.attempts[key]!.final = answer;
    delete journal.active;
    delete journal.activeSince;
    await save();
    return answer;
  }

  const current = turn;
  // The reviewer is stateless. Reserve within this session's allocation
  // before dispatch. A crash cannot replay a request with unknown delivery.
  async function decide() {
    const reviewer = args.reviewer;
    if (!reviewer || !args.meter || current.continuation || args.resumeOnly || args.continueStep) return;
    if (current.review) return current.review.decision;
    const held = (journal.reviewSpent ?? 0) + intentHold;
    if (!Number.isSafeInteger(held) || held > (journal.reviewCeiling ?? reviewer.tranche)) {
      current.reviewPaused = true;
      return;
    }
    journal.reviewSpent = held;
    current.review = { actual: null };
    await save();
    await args.authorize();
    const result = await reviewer.run().catch(() => ({ actual: null }));
    current.review = result;
    if (result.actual !== null) journal.reviewSpent = held - intentHold + result.actual;
    journal.usageReceipt = {
      turn: digest(["review", key]),
      profile: args.meter.profile,
      version: args.meter.version,
      estimate: intentHold / 10000,
      actual: result.actual === null ? null : result.actual / 10000,
      paused: false,
    };
    await save();
    await args.authorize();
    return current.review.decision;
  }
  let evaluation: ReturnType<typeof decide> | undefined;
  const authority: Authority = {
    continuation: !!current.continuation,
    get storyRejections() { return current.storyRejections ?? 0; },
    get rejections() {
      return current.rejections ?? 0;
    },
    review: () => (evaluation ??= decide()),
    previousRecipient: current.previousRecipient,
    checkpoint: async () => {
      await save();
      await args.authorize();
    },
  };
  const pending = new Map<string, Promise<void>>();
  let failure: unknown;
  let lost = false;
  let transportFailure: unknown;
  let connectionAbort: AbortController;
  let slow: Promise<void> = Promise.resolve();
  async function settle() {
    await Promise.all(pending.values());
    if (failure) throw failure;
  }
  async function dispatch(event: ToolEvent, entry: Entry) {
    if (!entry.result) {
      await args.authorize();
      entry.result = event.native
        ? { data: null, permission: args.allowNative?.(event.name, event.input) ? "allow" : "deny" }
        : await args.execute(event, (journal.tools ??= {}), id, authority);
      if (entry.result.images) entry.imageHashes = entry.result.images.map((image) => digest(image));
      const output = entry.result.data as { estado?: string; codigo?: string } | null;
      // Each event reserves a call until its first durable result. A replay
      // only resends the answer and cannot refund the same call twice.
      if (event.name === "historias__guardar") {
        if (output?.estado === "rechazada" && "editorial" in output && output.editorial===true)
          current.storyRejections=(current.storyRejections ?? 0)+1;
        else if (!entry.result.error) current.storyRejections=0;
      }
      if (current.finalSave === digest(event.id)) {
        if (!entry.result.error) {
          if (current.stopped === "tool_limit") delete current.stopped;
        } else current.finalSaveRetry = true;
      } else if (output?.codigo === "filtro_no_disponible" || output?.codigo === "entrada_invalida") {
        current.calls--;
        current.refused = (current.refused ?? 0) + 1;
      }
      if (args.unit) {
        current.bytes =
          (current.bytes ?? 0) +
          Buffer.byteLength(JSON.stringify([event.input, output])) +
          (entry.imageHashes?.length ?? 0) * 4096;
        if (output?.estado === "rechazada") current.rejections = (current.rejections ?? 0) + 1;
        else if (/__(guardar|lista|proponer)$/.test(event.name)) current.rejections = 0;
        current.failures = output?.codigo === "infraestructura" ? (current.failures ?? 0) + 1 : 0;
        if (output?.codigo === "acceso_denegado" || output?.codigo === "mapa_reemplazado") current.stopped = output.codigo;
        else if (current.failures >= 2 && current.stopped !== "acceso_denegado" && current.stopped !== "mapa_reemplazado") current.stopped = "infraestructura";
      }
      if (!entry.result.error && entry.result.clue) current.clue = true;
      if (
        !entry.result.error &&
        event.name === "estudio__compartir" &&
        current.review?.decision?.recipient === "current"
      ) {
        const list = recipients(args.personMessage ?? "");
        if (list.length === 1) journal.recipient = list[0];
      }
      await save();
    }
    if (!entry.sent) {
      entry.sending = true;
      await save();
      // Resend the saved answer, never the effect. Every attempt retains
      // the original tool use id, even after a process restart.
      for (let attempt = 0; ; attempt++) {
        if (attempt) await new Promise((resolve) => setTimeout(resolve, 100 * 2 ** (attempt - 1)));
        await args.authorize();
        if (entry.sent) return;
        try {
          await api.answer(id, event.id, entry.result, event.name);
          break;
        } catch (error) {
          if (attempt === 2) {
            transportFailure = error;
            lost = true;
            connectionAbort.abort();
            return;
          }
        }
      }
      entry.sent = true;
      // Acknowledged images and tables need not grow the session journal forever.
      if (entry.result.images || args.unit) entry.result = { data: null };
      await save();
    }
  }
  async function schedule(event: ToolEvent, current: Turn) {
    const ref = digest(event.id);
    const fingerprint = digest([
      event.name,
      event.input,
      ...(event.native ? ["native"] : []),
      ...(event.thread ? [event.thread] : []),
    ]);
    const old = journal.events[ref];
    if (old) {
      if (old.sent && old.fingerprint === "unknown") return;
      if (old.fingerprint !== fingerprint) throw Error("delivery_unknown");
      if (old.sent) return;
      if (!old.result && !pending.has(ref)) {
        if (!args.unit && !old.imageHashes) throw Error("delivery_unknown");
        // Only deterministic readers and writes protected by the original
        // event key can run a second time. Never repeat native or paid tools.
        const safe = replayable.has(event.name);
        if (event.native || event.thread || !safe)
          old.result = event.native
            ? { data: null, permission: "deny" }
            : { error: true, data: { codigo: "interrumpida" } };
      }
      if (!pending.has(ref)) await dispatch(event, old);
      return;
    }
    // Resolve reserved reads before deciding whether the unit is out of calls.
    if (pending.size && (current.calls >= TOOL_CALLS || (current.refused ?? 0) + pending.size >= REFUSED_CALLS))
      await settle();
    const limited = current.calls >= TOOL_CALLS || (current.refused ?? 0) >= REFUSED_CALLS;
    const saveTool =
      (!current.finalSave || current.finalSaveRetry) &&
      (current.finalSaves ?? 0) < FINAL_SAVES &&
      (!current.stopped || current.stopped === "tool_limit")
        ? args.unit?.saveTool
        : undefined;
    if (limited && saveTool && !event.native && !event.thread && event.name === saveTool) {
      // Reserve the one final write before dispatch. Only a successful save
      // clears the failure, and the unit stays closed to all further calls.
      current.finalSave = ref;
      current.finalSaves = (current.finalSaves ?? 0) + 1;
      delete current.finalSaveRetry;
      current.stopped = "tool_limit";
    } else if (limited || current.stopped || current.finalSave) {
      current.blocked = (current.blocked ?? 0) + 1;
      if (!args.unit && current.blocked > REFUSED_CALLS) throw Error("tool_limit");
      if (args.unit && !current.finalSave) current.stopped ??= "tool_limit";
      const mensaje = saveTool
        ? ((current.refused ?? 0) >= REFUSED_CALLS
            ? "Demasiadas llamadas rechazadas en esta etapa. "
            : "Llegaste al límite de lecturas. ") +
          "Guarda ahora lo que ya leíste con " +
          saveTool.replace("__", ".") +
          "."
        : TOOL_LIMIT_MESSAGE;
      const refused: Entry = (journal.events[ref] = {
        fingerprint,
        ...(args.unit ? { ref: event.id, native: event.native } : {}),
        result: event.native
          ? { data: null, permission: "deny" }
          : { error: true, data: { codigo: current.stopped ?? "tool_limit", mensaje } },
      });
      await save();
      await dispatch(event, refused);
      if (current.blocked > REFUSED_CALLS) throw Error(current.stopped ?? "tool_limit");
      return;
    } else {
      current.calls++;
    }
    if (event.thread) {
      if (current.delegate && current.delegate !== event.thread) throw Error("delegate_limit");
      current.delegate = event.thread;
    }
    const entry = (journal.events[ref] = {
      fingerprint,
      ...(args.unit ? { ref: event.id, native: event.native } : {}),
    });
    await save();
    // Independent reads and native confirmations remain responsive. Serialize
    // mutations of the shared working draft, including calls by the writer.
    const background =
      (event.name.startsWith("estudio__") && event.name !== "estudio__leer") ||
      /^(?:datos__(?:subir|confirmar_mapeo)|fuentes__(?:probar|proponer_plan|lanzar|ajustar))$/u.test(event.name);
    if (!background) {
      await dispatch(event, entry);
      return;
    }
    slow = slow
      .then(async () => {
        if (!failure) await dispatch(event, entry);
      })
      .catch((e) => {
        failure = e;
        connectionAbort.abort();
      })
      .finally(() => {
        pending.delete(ref);
      });
    pending.set(ref, slow);
  }

  try {
    // A stream window ends after three minutes even while the agent works.
    // A unit keeps its turn for as long as each window brings something new.
    // A failed or silent stream still leaves through the caller's retries.
    const known = new Set<string>();
    for (let connection = 0; connection < (args.unit ? 20 : 6); connection++) {
      const before = known.size;
      lost = false;
      let started = false,
        text = "";
      const seen = new Set<string>();
      // Rebuild from ordered history on a reconnect. Never add a replay to
      // saved totals. Diagnostic events do not consume the tool/event budget.
      const spans = new Set<string>();
      const profile = { requests: 0, read: 0, write: 0, peak: 0, compactions: 0, cold: 0, coldAfterGap: 0 };
      let previousEnd: number | undefined;
      connectionAbort = new AbortController();
      const events = api.events(id, connectionAbort.signal)[Symbol.asyncIterator]();
      try {
        while (seen.size < 2500) {
          const next = await events.next().catch((error) => { transportFailure ??= error; return null; });
          if (lost || failure || !next || next.done) break;
          const event = next.value;
          if (event.kind === "tokens" || event.kind === "compaction") {
            if (!args.unit || spans.has(event.id)) continue;
            spans.add(event.id);
            if (event.kind === "tokens") {
              if (started) {
                profile.requests++;
                profile.read += event.read;
                profile.write += event.write;
                profile.peak = Math.max(profile.peak, event.input + event.read + event.write);
                if (!event.read && event.write) {
                  profile.cold++;
                  // End-to-end gap is a clue, not a cache eviction reason.
                  if (previousEnd != null && event.at - previousEnd >= 300_000) profile.coldAfterGap++;
                }
              }
              previousEnd = event.at;
            } else if (started) profile.compactions++;
            if (started) known.add(event.id);
            if (started && profile.requests >= (current.contextProfile?.requests ?? 0))
              current.contextProfile = profile;
            continue;
          }
          if (seen.has(event.id)) continue;
          seen.add(event.id);
          if (event.kind === "person") {
            if (started && event.id !== turn.start) throw Error("turn_superseded");
            started = event.id === turn.start;
          }
          if (!started) continue;
          const replayed = known.has(event.id);
          if (event.kind !== "person") known.add(event.id);
          await args.authorize();
          if (event.kind === "message") {
            text = event.text;
            if (args.unit && !replayed) current.bytes = (current.bytes ?? 0) + Buffer.byteLength(text);
          }
          if (event.kind === "tool") {
            await schedule(event, turn);
            if (lost) break;
          }
          if (event.kind === "ack") {
            const entry = journal.events[digest(event.ref)];
            if (entry?.sending && !entry.sent) {
              entry.sent = true;
              await save();
            }
          }
          if (event.kind !== "idle") continue;
          if (event.reason === "requires_action") {
            if (args.unit)
              for (const ref of event.pending) {
                const eventKey = digest(ref);
                const entry = journal.events[eventKey];
                if (entry?.sent || pending.has(eventKey)) continue;
                await args.authorize();
                await api.answer(
                  id,
                  ref,
                  entry?.native
                    ? { data: null, permission: "deny" }
                    : (entry?.result ?? { error: true, data: { codigo: "interrumpida" } }),
                );
                journal.events[eventKey] = {
                  fingerprint: entry?.fingerprint ?? "unknown",
                  sending: true,
                  sent: true,
                };
                await save();
              }
            if (event.pending.some((ref) => !journal.events[digest(ref)]?.sending && !pending.has(digest(ref))))
              throw Error("unknown_tool");
            continue;
          }
          await settle();
          if (lost) break;
          if (current.stopped === "acceso_denegado" || current.stopped === "mapa_reemplazado") throw Error(current.stopped);
          if (event.reason === "budget_reached" || turn.reviewPaused) {
            journal.paused = true;
            journal.pausedAt = key;
            return await finish({ estado: "pausa" });
          }
          if (current.stopped) throw Error(current.stopped);
          if (event.reason !== "end_turn") throw Error("agent_unavailable");
          const mensaje = args.discardProse ? "" : finalProse(text);
          return await finish({ estado: turn.clue && mensaje ? "pista" : "siguiente", mensaje });
        }
      } finally {
        connectionAbort.abort();
        await events.return?.();
        await settle();
      }
      if (args.unit && (lost || transportFailure || known.size === before)) break;
    }
    // Retain the cursor for an exact replay but free the session for a new
    // message. Debit information can still be reconciled from the remote log.
    if (current.stopped === "acceso_denegado" || current.stopped === "mapa_reemplazado") throw Error(current.stopped);
    journal.recoverable = key;
    delete journal.active;
    delete journal.activeSince;
    settleUsage(key, await cost(id));
    await save();
    throw Error("agent_disconnected", { cause: transportFailure });
  } catch (error) {
    if (args.unit && journal.active === key) {
      await args.authorize();
      settleUsage(key, await cost(id));
      if (current.stopped) current.failure = current.stopped;
      else journal.recoverable = key;
      delete journal.active;
      delete journal.activeSince;
      await save();
    }
    throw error;
  }
}

// Version 1 sessions may still finish in the old envelope during rollout.
// Discard its state. It cannot request a send, grant authority or trigger a repair.
function finalProse(text: string) {
  if (text.trim().startsWith("{")) {
    try {
      const old = JSON.parse(text);
      text = typeof old?.mensaje === "string" && old.mensaje !== "OK" ? old.mensaje : "";
    } catch {
      return "";
    }
  }
  return teamProse(text) ?? "";
}
