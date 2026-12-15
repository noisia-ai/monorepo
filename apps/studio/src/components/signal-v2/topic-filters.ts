import { parseISO, isValid } from "date-fns";
import { civil, shortcut, referencePeriod } from "../ui/UiPeriod";

import type { Selection } from "../ui/UiAudienceFilters";
const range = (from: string | null, to: string | null) => {
  if (
    !from ||
    !to ||
    from > to ||
    !isValid(parseISO(from)) ||
    !isValid(parseISO(to)) ||
    civil(parseISO(from)) !== from ||
    civil(parseISO(to)) !== to
  )
    return null;
  return { from, to };
};
export function requestedPeriod(params: URLSearchParams) {
  return range(params.get("desde") ?? params.get("date_from") ?? params.get("start"), params.get("hasta") ?? params.get("date_to") ?? params.get("end"));
}
export function readSelection(params: URLSearchParams, today: string): Selection {
  const period = requestedPeriod(params) ?? shortcut("month", today, today);
  const custom = range(params.get("inicioRef"), params.get("finRef")) ?? referencePeriod(period, "previous")!;
  const comparison =
    (["year", "none", "custom"] as const).find((c) => c === params.get("comparar")) ?? "previous";
  return {
    period,
    comparison,
    custom,
    networks: params.getAll("red"),
    countries: params.getAll("pais"),
    language: params.get("idioma") ?? "",
    author: params.get("autor") ?? "",
    passing: params.get("paso") === "1",
  };
}
export function selectionParams(s: Selection) {
  const p = new URLSearchParams({ desde: s.period.from, hasta: s.period.to, comparar: s.comparison });
  if (s.comparison === "custom") {
    p.set("inicioRef", s.custom.from);
    p.set("finRef", s.custom.to);
  }
  s.networks.forEach((n) => p.append("red", n));
  s.countries.forEach((n) => p.append("pais", n));
  if (s.author) p.set("autor", s.author);
  if (s.language) p.set("idioma", s.language);
  if (s.passing) p.set("paso", "1");
  return p;
}
export function dashboardParams(s: Selection) {
  const q = selectionParams(s),
    ref = referencePeriod(s.period, s.comparison, s.custom);
  if (ref) {
    q.set("inicioRef", ref.from);
    q.set("finRef", ref.to);
  }
  q.set("dashboard", "1");
  return q;
}
