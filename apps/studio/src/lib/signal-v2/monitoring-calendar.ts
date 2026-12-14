type Observation = { day: string; value: number | null };
type Period = { start: string; end: string };
const dayMs = 86_400_000;

// These are workspace calendar dates, not instants. UTC arithmetic avoids DST gaps.
export function monitoringCalendar(rows: Observation[], period?: Period) {
  const gaps: Period[] = [];
  const start = Date.parse(period?.start ?? "");
  const end = Date.parse(period?.end ?? "");
  const count = (end - start) / dayMs + 1;
  // Never expand invalid or unbounded input from a URL.
  if (!Number.isInteger(count) || count < 1 || count > 36600) {
    return { days: rows.map(row => row.day), values: rows.map(row => row.value), gaps };
  }
  const byDay = new Map(rows.map(row => [row.day.slice(0, 10), row.value]));
  const days = Array.from({ length: count }, (_, i) => new Date(start + i * dayMs).toISOString().slice(0, 10));
  const values = days.map(day => byDay.get(day) ?? null);
  values.forEach((value, i) => {
    if (value !== null) return;
    const day = days[i]!;
    if (values[i - 1] === null) gaps[gaps.length - 1]!.end = day;
    else gaps.push({ start: day, end: day });
  });
  return { days, values, gaps };
}
