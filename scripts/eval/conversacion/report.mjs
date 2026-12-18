import { randomUUID } from "node:crypto";
import { linkSync, lstatSync, readFileSync, unlinkSync, writeFileSync, mkdirSync, mkdtempSync, renameSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join, dirname, basename } from "node:path";
import { budget, profiles } from "../conversaciones.mjs";
import { agreement, status } from "./judge.mjs";

export function directory(resume) {
  const base = fileURLToPath(new URL("../../../.data/codex/", import.meta.url));
  mkdirSync(base, { recursive: true, mode: 0o700 });
  const dir = resume ?? mkdtempSync(join(base, "evaluacion-"));
  const stat = lstatSync(dir);
  if (
    dirname(dir) !== join(base, "..", "codex") ||
    !/^evaluacion-[A-Za-z0-9]+$/u.test(basename(dir)) ||
    !stat.isDirectory() ||
    stat.mode & 0o077 ||
    stat.uid !== process.getuid()
  )
    throw Error("invalid_directory");
  const lock = join(dir, ".running");
  // Publish a complete PID atomically. Only an absent process (ESRCH)
  // permits recovery. A live/unknown owner, symlink or malformed PID blocks.
  const ticket = join(dir, ".owner-" + randomUUID());
  writeFileSync(ticket, String(process.pid), { flag: "wx", mode: 0o600 });
  try {
    linkSync(ticket, lock);
  } catch (error) {
    if (!resume || error.code !== "EEXIST") throw error;
    const old = lstatSync(lock);
    if (!old.isFile() || old.uid !== process.getuid() || old.size > 10) throw error;
    const pid = readFileSync(lock, "utf8");
    if (!/^[1-9]\d*$/u.test(pid)) throw error;
    try {
      process.kill(Number(pid), 0);
      throw error;
    } catch (probe) {
      if (probe.code !== "ESRCH") throw probe;
    }
    // Serialize concurrent recoveries of the same inode. A delayed contender
    // cannot unlink a new owner's lock after another process has resumed.
    const claim = lock + ".recover-" + old.ino;
    linkSync(lock, claim);
    try {
      if (lstatSync(claim).ino !== old.ino || readFileSync(claim, "utf8") !== pid) throw error;
      unlinkSync(lock);
      linkSync(ticket, lock);
    } finally {
      unlinkSync(claim);
    }
  } finally {
    unlinkSync(ticket);
  }
  process.once("exit", () => {
    if (readFileSync(lock, "utf8") === String(process.pid)) unlinkSync(lock);
  });
  return dir;
}

export function previous(dir, real, max, info, rows) {
  const path = join(dir, "privado.json");
  const st = lstatSync(path);
  if (!st.isFile() || st.mode & 0o077 || st.uid !== process.getuid()) throw Error("invalid_journal");
  const saved = JSON.parse(readFileSync(path, "utf8"));
  if (
    saved.real !== real ||
    !Number.isSafeInteger(saved.max) || saved.max <= 0 || saved.max > max ||
    saved.lock !== info.lock ||
    saved.environment !== info.environment ||
    !Array.isArray(saved.records) ||
    !saved.records.length ||
    !Array.isArray(saved.receipts) ||
    new Set(saved.records.map((r) => r.id)).size !== saved.records.length ||
    saved.records.some(
      (r) => !rows.some(row => row.id === r.id && row.profile === r.profile) || !r.votes || (r.complete && !r.packet),
    ) ||
    saved.receipts.some((e) => !saved.records.some((r) => r.id === e.id && r.profile === e.profile))
  )
    throw Error("invalid_journal");
  return saved;
}
export function write(dir, file, data) {
  const target = join(dir, file);
  const tmp = target + "." + randomUUID();
  writeFileSync(tmp, typeof data === "string" ? data : JSON.stringify(data, null, 2), { mode: 0o600, flag: "wx" });
  renameSync(tmp, target);
}
const esc = (value) =>
  String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
const usd = (m) => (m / 1e6).toFixed(6);
const vote = (v) =>
  v
    ? esc(v.total + "/10 · " + v.notas.join(" / ") + (v.critico ? " · crítico" : "") + " · " + v.motivo)
    : "Pendiente";
export function report(records, book, info) {
  const results = records.map(({ id, profile, complete, reason, matches, packet, votes }) => ({
    id,
    profile,
    status: status({ complete, matches, votes }),
    reason,
    excessMicroUSD: book.entries
      .filter((e) => e.id === id)
      .reduce((n, e) => n + Math.max(0, (e.actual ?? 0) - e.reserved), 0),
    matches,
    votes,
    packet,
    microUSD: book.entries.filter((e) => e.id === id).reduce((v, e) => v + (e.actual ?? 0), 0),
  }));
  const data = {
    mode: book.real ? "real" : "simulado",
    ...info,
    stop: book.stopped ?? null,
    limitMicroUSD: book.max,
    ...book.summary(),
    profiles: profiles.map((profile) => {
      const rows = results.filter((r) => r.profile === profile),
        planned = budget(rows),
        cost = book.summary(profile);
      const expected = Math.round(planned.nominalUSD * 1e6);
      return {
        profile,
        cases: rows.length,
        ...agreement(records.filter((r) => r.profile === profile)),
        ...cost,
        plannedMicroUSD: expected,
        differenceMicroUSD: cost.actualMicroUSD + cost.simulatedMicroUSD - expected,
      };
    }),
    results,
  };
  const html = `<!doctype html><html lang="es"><meta charset="utf-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src 'unsafe-inline'">
  <meta name="viewport" content="width=device-width,initial-scale=1"><title>Evaluación de conversaciones</title>
  <style>body{font:16px/1.5 system-ui;max-width:70rem;margin:auto;padding:2rem;color:#142629}
  h1,h2{line-height:1.15}table{border-collapse:collapse;width:100%}td,th{text-align:left;padding:.6rem;border-bottom:1px solid #ddd}
  section{overflow:auto}summary{cursor:pointer;font-weight:600;padding:1rem 0}details{border-top:1px solid #bbb}pre{white-space:pre-wrap;overflow-wrap:anywhere;background:#f4f7f7;padding:1rem}</style>
  <h1>Evaluación de conversaciones</h1><h2>${book.real ? "Sesiones reales" : "Simulación · sin valoración lingüística"}</h2>
  <p>USD ${usd(data.actualMicroUSD)} registrados · USD ${usd(data.excessMicroUSD)} sobre las reservas · USD ${usd(data.uncertainMicroUSD)} sin conciliar · tope USD ${usd(book.max)}. ${esc(data.stop ?? "")}</p>
  <p>${book.real ? "Gasto real" : "Consumo ficticio"} por perfil y caso. Δ mide la diferencia media absoluta entre los dos jueces. Las cinco notas corresponden a fidelidad, pertinencia, claridad, método y permisos.</p>
  <section><table><tr><th>Perfil</th><th>Pasan</th><th>Fallan</th><th>Incompletas</th><th>Δ</th><th>Desacuerdos críticos</th><th>USD</th><th>Juez A / B</th></tr>
  ${data.profiles.map((p) => `<tr><td>${p.profile}</td><td>${p.aprobadas}/${p.cases}</td><td>${p.fallidas}</td><td>${p.incompletas}</td><td>${p.diferenciaMedia ?? "—"}</td><td>${p.desacuerdosCríticos.join(", ") || "—"}</td><td>${usd(p.actualMicroUSD + p.simulatedMicroUSD)}</td><td>${usd(p.byKind.A)} / ${usd(p.byKind.B)}</td></tr>`).join("")}</table></section>
  ${results
    .map(
      (r) => `<details><summary>${r.id} · ${r.status} · USD ${usd(r.microUSD)}</summary>
  <p>${esc(r.reason ?? "")} · Efectos ${r.matches ? "verificados" : "sin verificar o distintos"}</p>
  <p>A · ${vote(r.votes.A)}</p><p>B · ${vote(r.votes.B)}</p>
  <p>${esc(r.packet?.criterio ?? "")}</p>
  ${(r.packet?.conversación ?? []).map((t) => `<p><strong>${esc(t.persona)}</strong></p><p>${esc(t.respuesta ?? "")}</p>${t.tarjetas.length ? `<pre>${esc(JSON.stringify(t.tarjetas, null, 2))}</pre>` : ""}`).join("")}
  <pre>${esc(JSON.stringify(r.packet?.efectos ?? [], null, 2))}</pre></details>`,
    )
    .join("")}</html>`;
  return { data, html };
}
