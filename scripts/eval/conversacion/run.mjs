import { createRequire } from "node:module";
import { parseArgs } from "node:util";
import { cases } from "../conversaciones.mjs";
import { ledger, limit } from "./ledger.mjs";
import { packet, shuffled, status } from "./judge.mjs";
import { world } from "./world.mjs";
import { createPlatform, manifest } from "./platform.mjs";
import { report, directory, previous, write } from "./report.mjs";
const studio = createRequire(new URL("../../../apps/studio/src/lib/agent-tools/index.ts", import.meta.url));
const { managedTurn } = studio("./managed-turn");
const { sandboxPermission } = studio("./sandbox");

async function run() {
  process.umask(0o077);
  const {
    values: { real = false, tope, casos, reanudar },
  } = parseArgs({
    options: {
      casos: { type: "string" },
      reanudar: { type: "string" },
      real: { type: "boolean" },
      tope: { type: "string" },
    },
  });
  const max = limit(tope);
  if (max !== Number(process.env.EVAL_MAX_MICRO) || real !== Boolean(process.env.ANTHROPIC_API_KEY)) throw Error();
  const all = cases();
  // Round robin for short pilots. Journal order from older pilots stays valid.
  const groups = ["alta", "fuentes", "redactor", "analista", "estudio", "cliente"]
    .map(profile => all.filter(row => row.profile === profile));
  const rows = casos === undefined ? all : Array.from({length: Math.max(...groups.map(group=>group.length))}, (_, i) => groups.map(group => group[i]))
    .flat().filter(Boolean).slice(0, Number(casos));
  const dir = directory(reanudar);
  const current = manifest();
  const saved = reanudar ? previous(dir, real, max, current, rows) : undefined;
  const info = saved ? { ...current, commit: saved.commit, resumedAtCommit: current.commit } : current;
  const records =
    saved?.records ??
    rows.map(({ id, profile }) => ({
      id,
      profile,
      complete: false,
      votes: {},
      reason: "pendiente",
    }));
  const book = ledger(max, real, persist, saved?.receipts);
  function persist() {
    write(dir, "privado.json", { ...info, real, max, receipts: book.entries, records });
  }
  function save() {
    persist();
    const { data, html } = report(records, book, info);
    write(dir, "resultados.json", data);
    write(dir, "resultados.html", html);
  }
  console.log(dir);
  for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => book.stop("interrumpida"));
  persist();
  try {
    const platform = await createPlatform(book);
    async function evaluate(record) {
      if (!record.complete) return;
      for (const judge of shuffled(["A", "B"])) {
        if (book.stopped || record.votes[judge]) continue;
        try {
          record.votes[judge] = await platform.judge(record, judge, record.packet);
          if (record.votes.A && record.votes.B) delete record.reason;
        } catch {
          record.reason = book.stopped ?? "juicio_incompleto";
        }
        save();
      }
    }
    // Resumption is judge-only. Even an ambiguous session must never be opened twice.
    if (saved) for (const record of records) await evaluate(record);
    else
      for (const [index, row] of rows.entries()) {
        if (book.stopped) break;
        const record = records[index];
        const { config, tools } = platform.contract(row.profile);
        const view = world(row, tools, persist);
        record.effects = view.effects;
        record.calls = view.calls;
        const session = platform.session(row, record, view.csv, persist);
        let state,
          revision = 0;
        const storage = {
          async read() {
            return { revision: String(revision), data: structuredClone(state) };
          },
          async save(prior, next) {
            if (prior !== String(revision)) throw Error();
            state = structuredClone(next);
            return String(++revision);
          },
          async orphan() {
            throw Error("orphan");
          },
        };
        try {
          let paused = false,
            continued = false,
            fixturePause = false;
          // A scripted interruption exercises Studio's continuation path without
          // raising the provider ceiling. Only a real budget pause may reserve again.
          const api = {
            ...session.api,
            async raise(...args) {
              if (!fixturePause) await session.api.raise(...args);
            },
            async *events(...args) {
              for await (const event of session.api.events(...args)) {
                if (
                  event.kind === "idle" &&
                  event.reason === "end_turn" &&
                  !continued &&
                  row.turns[view.turns.length]?.setup === "pausa"
                ) {
                  fixturePause = true;
                  yield { ...event, reason: "budget_reached" };
                } else yield event;
              }
            },
          };
          for (let i = 0; i < row.turns.length; i++) {
            if (book.stopped) throw Error();
            const request = view.begin(i);
            if (!request) continue; // revoked access never reaches the provider or the old transcript
            const resume = row.turns[i].setup === "pausa";
            if ((paused && !resume) || (resume && continued)) throw Error("unexpected_pause");
            if (resume) continued = true;
            const turn = await managedTurn({
              storage,
              api,
              profile: row.profile,
              limitCents: config.cents,
              meter: config,
              key: String(i + 1),
              text: JSON.stringify(request),
              personMessage: view.message,
              continueStep: paused ? "step-" + state.pausedAt : undefined,
              reviewer: ["estudio", "analista"].includes(row.profile)
                ? {
                    tranche: session.intentHold * row.turns.length,
                    async run() {
                      const reviewed = await platform.review(row, i + 1, view.message, {
                        offered: view.state.offered,
                        shown: view.state.shown,
                      });
                      if (!reviewed.decision) record.reviewFailed = true;
                      return reviewed;
                    },
                  }
                : undefined,
              async authorize() {
                if (book.stopped || !view.state.canRead) throw Error("access");
              },
              allowNative: (name, input) => sandboxPermission(name, input, !!view.csv),
              execute: (call, memory, _, authority) => view.execute(call, memory, authority, session.incorporate),
            });
            view.finish(turn);
            paused = turn.estado === "pausa";
            record.packet = packet(row, view);
            persist();
          }
          if (paused || record.reviewFailed || book.stopped) throw Error("incomplete");
          record.matches = view.valid();
          record.finished = true;
          delete record.reason;
        } catch {
          record.reason = book.stopped ?? "turno_incompleto";
        } finally {
          record.packet = packet(row, view);
          try {
            await session.close();
            record.complete = record.finished === true;
          } catch {
            record.reason = book.stopped ?? (record.excess ? "exceso_sesion" : "cierre_incierto");
            record.complete = false;
          }
          persist();
        }
        await evaluate(record);
        save();
      }
  } catch {
    book.stop("configuracion_o_transporte");
  } finally {
    save();
  }
  const totals = records.reduce((r, x) => {
    const s = status(x);
    r[s] = (r[s] ?? 0) + 1;
    return r;
  }, {});
  console.log(
    JSON.stringify({ mode: real ? "real" : "simulado", ...totals, ...book.summary(), stop: book.stopped ?? null }),
  );
  if (book.stopped || totals.incompleta || (!real && totals.fallida)) process.exitCode = 1;
}
run().catch(() => {
  console.error("No se pudo iniciar o registrar la evaluación.");
  process.exitCode = 2;
});
