type Options = { locale: string; timeZone: string; style?: "date" | "datetime" };
type Instant = string | number | Date;

function validZone(value: unknown): value is string {
  if (typeof value !== "string" || !value) return false;
  try {
    new Intl.DateTimeFormat("en-US", {timeZone: value});
    return true;
  } catch {
    return false;
  }
}

export function studioTimeZone(preferences: unknown, organization?: string | null) {
  if (preferences && typeof preferences === "object") {
    const profile = preferences as Record<string, unknown>;
    for (const zone of [profile.timezone, profile.timeZone]) if (validZone(zone)) return zone;
  }
  return validZone(organization) ? organization : "America/Mexico_City";
}

// A calendar day has no offset. Only convert instants to the requested zone.
// Numeric parts avoid differences in month punctuation between server and browser ICU.
const months = {
  es: "ene feb mar abr may jun jul ago sep oct nov dic".split(" "),
  en: "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" "),
};
export function formatStudioDate(value: Instant, {locale, timeZone, style = "date"}: Options) {
  const dayOnly = typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return String(value);
  const zone = dayOnly || !validZone(timeZone) ? "UTC" : timeZone;
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: zone, year: "numeric", month: "numeric", day: "numeric",
    hourCycle: "h23", hour: "2-digit", minute: "2-digit",
  }).formatToParts(date);
  const {year, month, day, hour, minute} = Object.fromEntries(parts.map(p => [p.type, p.value]));
  const i = Number(month) - 1;
  const label = locale.toLowerCase().startsWith("es")
    ? `${day} ${months.es[i]} ${year}` : `${months.en[i]} ${day}, ${year}`;
  return style === "datetime" && !dayOnly ? label + ", " + hour + ":" + minute : label;
}

export function formatStudioRange(start: Instant, end: Instant, options: Options) {
  const from = formatStudioDate(start, options);
  const to = formatStudioDate(end, options);
  return from === to ? from : from + " – " + to;
}
