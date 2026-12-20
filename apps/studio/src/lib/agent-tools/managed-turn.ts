import {intentHold, recipients, type Decision, type Review} from "./study-intent";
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
  | ToolEvent
  | { kind: "message"; id: string; text: string }
  | { kind: "person"; id: string }
  | { kind: "ack"; id: string; ref: string }
  | { kind: "idle"; id: string; reason: string; pending: string[] };
export type Result = { images?:string[]; clue?: boolean; data: unknown; permission?: "allow" | "deny"; error?: boolean };
export type ManagedTransport = {
  create(): Promise<string>;
  raise?(id: string, totalCents: number): Promise<void>;
  send(id: string, text: string): Promise<string>;
  answer(id: string, event: string, result: Result, tool?:string): Promise<void>;
  events(id: string, signal?: AbortSignal): AsyncIterable<RemoteEvent>;
  cost(id: string): Promise<string | null>;
};
type Finish = {estado:"pista"|"siguiente"|"propuesta"|"sin_evidencia";mensaje:string} | { estado: "pausa" };
type Turn = {
  clue?: boolean;
  continuation?: boolean;
  review?: Review;
  reviewPaused?: boolean;
  previousRecipient?: string;
  delegate?: string;
  openingCents?: string | null;
  reservedCents?:number;
  hash: string;
  start?: string;
  final?: Finish;
  calls: number;
};
type Entry = { fingerprint: string; result?: Result; sending?: boolean; sent?: boolean };
type ToolMemory = import("./managed-catalog").ToolMemory;
type Journal = {
  reviewSpent?: number;
  reviewCeiling?: number;
  recipient?: string;
  usageReceipt?: {model?:string;turn:string;profile:string;version:number;estimate:number|null;actual:number|null;paused:boolean};
  tools?: ToolMemory;
  profile: string;
  limitCents: number;
  remote?: string;
  opening?: boolean;
  attempts: Record<string, Turn>;
  active?: string;
  recoverable?: string;
  events: Record<string, Entry>;
  activeSince?: number;
  pausedAt?: string;
  ceiling?: number;
  raising?: { key: string; target: number };
  paused?: boolean;
  lastCents?: string | null;
  receipts: Record<string, string | null>;
};
/** Calls an agent may run in one turn, and how many more are refused before the turn is stopped. */
export const TOOL_CALLS = 32, REFUSED_CALLS = 8;
const TOOL_LIMIT_MESSAGE = "Este turno ya usó todas sus llamadas a herramientas y esta no se ejecutó. No llames más herramientas: "
  + "escribe ahora tu cierre para la persona, con lo que sí quedó guardado y lo que falta.";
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
  review():Promise<Decision|undefined>;
  previousRecipient?:string;
  checkpoint():Promise<void>;
  continuation:boolean;
};
type Args = {
  unit?:{cents:number};
  reviewer?:{tranche:number;run():Promise<Review>};
  meter?: Pick<ReturnType<typeof import("./managed-transport").managedSettings>, "profile" | "version"> & {legacy?:boolean};
  storage: ReturnType<typeof onboardingJournal>;
  api: ManagedTransport;
  profile: string;
  limitCents: number;
  key: string;
  text: string;
  // A retry may have a newer sheet or visible steps. Bind the turn to the
  // immutable human message. A replay cannot start a new provider request.
  personMessage?: string;
  resumeOnly?: boolean;
  discardProse?:boolean;
  continueStep?: string;
  authorize(): Promise<void>;
  allowNative?(name: string, input: unknown): boolean;
  execute(call: ToolEvent, memory: ToolMemory, session: string, authority:Authority): Promise<Result>;
};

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
  function settleUsage(turn:string, cumulative:string|null, paused=false) {
    const baseline=journal.receipts[turn] ?? journal.attempts[turn]?.openingCents;
    journal.lastCents=journal.receipts[turn]=cumulative;
    if(!args.meter) return;
    const delta=turnReceipt(baseline,cumulative);
    const attempt=journal.attempts[turn];
    // The research receipt already owns its quote. The conversation only
    // reports its own actual cost, including after a reconnect.
    const estimated = args.meter.profile === "alta" ? null : attempt?.reservedCents ?? journal.limitCents;
    journal.usageReceipt={turn:digest([turn,cumulative,paused]),profile:args.meter.profile,version:args.meter.version,
      ...(args.meter.profile==="estudio" && !args.meter.legacy && (args.unit || process.env.NOISIA_STUDY_AGENT_ENABLED==="true")?{model:"claude-opus-5-5"}:{}),
      estimate:estimated,actual:delta?delta.receipt/10000:null,paused};
  }
  let tail = Promise.resolve();
  const save = () => {
    const snapshot = structuredClone(journal);
    tail = tail.then(async () => {
      revision = await storage.save(revision, snapshot, snapshot.remote ?? null);
    });
    return tail;
  };
  const key = digest(args.key);
  if (journal.profile !== args.profile || journal.limitCents !== args.limitCents || args.limitCents < 1)
    throw Error("profile_changed");
  if (args.resumeOnly && (!journal.remote || !journal.attempts[key]?.start)) throw Error("turn_missing");
  // A replay must not spend a fresh continuation on an older message.
  const previous = journal.attempts[key];
  if (previous && previous.hash !== digest(args.personMessage ?? args.text)) throw Error("delivery_unknown");
  if (previous?.final) return previous.final;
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
      const spent = await api.cost(journal.remote);
      if (spent === null || !/^(0|[1-9][0-9]*)$/u.test(spent)) throw Error("budget_invalid");
      target = args.unit ? Number(spent)+args.unit.cents :
        Math.max(journal.ceiling ?? journal.limitCents, Number(spent)) + journal.limitCents;
    }
    if (!Number.isSafeInteger(target)) throw Error("budget_invalid");
    journal.raising = { key, target };
    await save();
    await args.authorize();
    await api.raise(journal.remote, target);
    journal.ceiling = target;
    if(args.reviewer) journal.reviewCeiling=(journal.reviewCeiling??args.reviewer.tranche)+args.reviewer.tranche;
    delete journal.raising;
    delete journal.paused;
    delete journal.pausedAt;
    // The next CAS atomically records the turn and releases the pause.
  } else if (args.continueStep && !journal.attempts[key]) throw Error("pause_changed");
  if (journal.active && journal.active !== key) {
    if (journal.activeSince && Date.now() - journal.activeSince < 600_000) throw Error("turn_in_progress");
    // An expired process cannot commit after this CAS. Do not resend its tools.
    settleUsage(journal.active,journal.remote
      ? await api.cost(journal.remote).catch(() => null)
      : null);
    delete journal.active;
    delete journal.activeSince;
  }
  if (!journal.remote) {
    if (journal.opening) throw Error("delivery_unknown");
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
      if ((latest?.data as Journal | undefined)?.remote !== journal.remote)
        await storage.orphan(journal.remote);
      throw error;
    }
  }
  const id = journal.remote;
  const hash = digest(args.personMessage ?? args.text);
  let turn = journal.attempts[key];
  if (!turn) {
    // Provider cost is cumulative. Store the baseline at reservation time so
    // a replay after later turns never bills the whole session as one read.
    const openingCents = Object.keys(journal.attempts).length === 0 ? "0" : (journal.lastCents ?? null);
    if(args.unit){
      if(openingCents===null || !Number.isSafeInteger(args.unit.cents) || args.unit.cents<1 ||
          args.unit.cents>args.limitCents)throw Error("budget_invalid");
      const target=Number(openingCents)+args.unit.cents;
      const ceiling=journal.ceiling??(Object.keys(journal.attempts).length?journal.limitCents:args.unit.cents);
      if(!Number.isSafeInteger(target) || target<ceiling)throw Error("budget_invalid");
      if(target>ceiling){
        if(!api.raise)throw Error("budget_invalid");
        journal.raising={key,target};
        await save();
        await args.authorize();
        await api.raise(id,target);
        delete journal.raising;
      }
      journal.ceiling=target;
    }
    const reservedCents=Math.max(0,(journal.ceiling??journal.limitCents)-Number(openingCents??0));
    if (!Number.isSafeInteger(reservedCents)) throw Error("budget_invalid");
    delete journal.recoverable;
    turn = journal.attempts[key] = { hash, calls: 0, openingCents, reservedCents,
      continuation:!!args.continueStep,previousRecipient:journal.recipient };
    journal.active = key;
    journal.activeSince = Date.now();
    await save();
    try {
      turn.start = await api.send(id, args.text);
    } catch {
      // Do not retransmit an ambiguous send. Keep the key and let a
      // different message proceed instead of locking the conversation.
      delete journal.active;
      delete journal.activeSince;
      settleUsage(key,await api.cost(id).catch(() => null));
      await save();
      throw Error("delivery_unknown");
    }
    await save();
  }
  if (turn.hash !== hash || !turn.start) throw Error("delivery_unknown");
  if (turn.final) return turn.final;
  async function finish(answer: Finish) {
    settleUsage(key,await api.cost(id).catch(() => null),answer.estado==="pausa");
    journal.attempts[key]!.final = answer;
    delete journal.active;
    delete journal.activeSince;
    await save();
    return answer;
  }

  const current = turn;
  // The reviewer is stateless. Reserve within this session's allocation
  // before dispatch. A crash cannot replay a request with unknown delivery.
  async function decide(){
    const reviewer=args.reviewer;
    if(!reviewer || !args.meter || current.continuation || args.resumeOnly || args.continueStep)return;
    if(current.review)return current.review.decision;
    const held=(journal.reviewSpent??0)+intentHold;
    if(!Number.isSafeInteger(held) || held>(journal.reviewCeiling??reviewer.tranche)){
      current.reviewPaused=true;
      return;
    }
    journal.reviewSpent=held;
    current.review={actual:null};
    await save();
    await args.authorize();
    const result=await reviewer.run().catch(()=>({actual:null}));
    current.review=result;
    if(result.actual!==null)journal.reviewSpent=held-intentHold+result.actual;
    journal.usageReceipt={turn:digest(["review",key]),profile:args.meter.profile,version:args.meter.version,
      estimate:intentHold/10000,actual:result.actual===null?null:result.actual/10000,paused:false};
    await save();
    await args.authorize();
    return current.review.decision;
  }
  let evaluation:ReturnType<typeof decide>|undefined;
  const authority:Authority={
    continuation:!!current.continuation,
    review:()=>evaluation??=decide(),
    previousRecipient:current.previousRecipient,
    checkpoint:async()=>{
      await save();
      await args.authorize();
    },
  };
  const pending = new Map<string, Promise<void>>();
  let failure: unknown;
  let lost = false;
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
      if (!entry.result.error && entry.result.clue) current.clue = true;
      if(!entry.result.error && event.name==="estudio__compartir" && current.review?.decision?.recipient==="current"){
        const list=recipients(args.personMessage??"");
        if(list.length===1)journal.recipient=list[0];
      }
      await save();
    }
    if (!entry.sent) {
      entry.sending = true;
      await save();
      // Resend the saved answer, never the effect. Every attempt retains
      // the original tool use id, even after a process restart.
      for (let attempt = 0; ; attempt++) {
        if (attempt) await new Promise(resolve => setTimeout(resolve, 100 * 2 ** (attempt - 1)));
        await args.authorize();
        if (entry.sent) return;
        try {
          await api.answer(id, event.id, entry.result,event.name);
          break;
        } catch {
          if (attempt === 2) {
            lost = true;
            connectionAbort.abort();
            return;
          }
        }
      }
      entry.sent = true;
      // Acknowledged images and tables need not grow the session journal forever.
      if (entry.result.images || args.unit) entry.result={data:null};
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
      if (old.fingerprint !== fingerprint || (!old.result && !pending.has(ref)))
        throw Error("delivery_unknown");
      if (!pending.has(ref)) await dispatch(event, old);
      return;
    }
    if (++current.calls > TOOL_CALLS) {
      // The turn used its calls. A further one is refused without running, so the agent is told and can still close
      // in words: a turn never ends mute. An agent that keeps asking anyway is stopped.
      if (current.calls > TOOL_CALLS + REFUSED_CALLS) throw Error("tool_limit");
      const refused: Entry = (journal.events[ref] = { fingerprint, result: event.native
        ? { data: null, permission: "deny" }
        : { error: true, data: { codigo: "tool_limit", mensaje: TOOL_LIMIT_MESSAGE } } });
      await save();
      await dispatch(event, refused);
      return;
    }
    if (event.thread) {
      if (current.delegate && current.delegate !== event.thread) throw Error("delegate_limit");
      current.delegate = event.thread;
    }
    const entry = (journal.events[ref] = { fingerprint });
    await save();
    // Independent reads and native confirmations remain responsive. Serialize
    // mutations of the shared working draft, including calls by the writer.
    const background =
      (event.name.startsWith("estudio__") && event.name !== "estudio__leer") ||
      /^(?:datos__(?:subir|confirmar_mapeo)|fuentes__preparar)$/u.test(
        event.name,
      );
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

  for (let connection = 0; connection < 6; connection++) {
    lost = false;
    let started = false,
      text = "";
    const seen = new Set<string>();
    connectionAbort = new AbortController();
    const events = api.events(id, connectionAbort.signal)[Symbol.asyncIterator]();
    try {
      while (seen.size < 2500) {
        const next = await events.next().catch(() => null);
        if (lost || failure || !next || next.done) break;
        const event = next.value;
        if (seen.has(event.id)) continue;
        seen.add(event.id);
        if (event.kind === "person") {
          if (started && event.id !== turn.start) throw Error("turn_superseded");
          started = event.id === turn.start;
        }
        if (!started) continue;
        await args.authorize();
        if (event.kind === "message") text = event.text;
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
          if (event.pending.some((ref) => !journal.events[digest(ref)]?.sending && !pending.has(digest(ref))))
            throw Error("unknown_tool");
          continue;
        }
        await settle();
        if (lost) break;
        if (event.reason === "budget_reached" || turn.reviewPaused) {
          journal.paused = true;
          journal.pausedAt = key;
          return await finish({ estado: "pausa" });
        }
        if (event.reason !== "end_turn") throw Error("agent_unavailable");
        const mensaje=args.discardProse?"":finalProse(text);
        return await finish({estado:turn.clue && mensaje?"pista":"siguiente",mensaje});
      }
    } finally {
      connectionAbort.abort();
      await events.return?.();
      await settle();
    }
  }
  // Retain the cursor for an exact replay but free the session for a new
  // message. Debit information can still be reconciled from the remote log.
  journal.recoverable = key;
  delete journal.active;
  delete journal.activeSince;
  settleUsage(key,await api.cost(id).catch(() => null));
  await save();
  throw Error("agent_disconnected");
}

// Version 1 sessions may still finish in the old envelope during rollout.
// Discard its state. It cannot request a send, grant authority or trigger a repair.
function finalProse(text:string) {
  if(text.trim().startsWith("{")){
    try {
      const old=JSON.parse(text);
      text=typeof old?.mensaje==="string" && old.mensaje!=="OK"?old.mensaje:"";
    } catch {return "";}
  }
  return teamProse(text)??"";
}
