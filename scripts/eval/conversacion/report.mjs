import { writeFileSync, mkdirSync, mkdtempSync, renameSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { budget, profiles } from "../conversaciones.mjs";
import { agreement, status } from "./judge.mjs";

export function directory() {
  const base = fileURLToPath(new URL("../../../.data/codex/", import.meta.url));
  mkdirSync(base, { recursive: true, mode: 0o700 });
  return mkdtempSync(join(base, "evaluacion-"));
}
export function write(dir, file, data) {
  const target = join(dir, file);
  writeFileSync(target + ".tmp", typeof data === "string" ? data : JSON.stringify(data, null, 2), { mode: 0o600 });
  renameSync(target + ".tmp", target);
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
  <p>USD ${usd(data.actualMicroUSD)} registrados · USD ${usd(data.uncertainMicroUSD)} sin conciliar · tope USD ${usd(book.max)}. ${esc(data.stop ?? "")}</p>
  <p>${book.real ? "Gasto real" : "Consumo ficticio"} por perfil y caso. Δ mide la diferencia media absoluta entre los dos jueces. Las cinco notas corresponden a fidelidad, pertinencia, claridad, método y permisos.</p>
  <section><table><tr><th>Perfil</th><th>Pasan</th><th>Fallan</th><th>Incompletas</th><th>Δ</th><th>Desacuerdos críticos</th><th>USD</th><th>Juez A / B</th></tr>
  ${data.profiles.map((p) => `<tr><td>${p.profile}</td><td>${p.aprobadas}/10</td><td>${p.fallidas}</td><td>${p.incompletas}</td><td>${p.diferenciaMedia ?? "—"}</td><td>${p.desacuerdosCríticos.join(", ") || "—"}</td><td>${usd(p.actualMicroUSD + p.simulatedMicroUSD)}</td><td>${usd(p.byKind.A)} / ${usd(p.byKind.B)}</td></tr>`).join("")}</table></section>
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
