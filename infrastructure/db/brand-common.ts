import { sql, type SQL } from "drizzle-orm";

/**
 * What the brand modules of R18 share: who is on the team, how a moment in
 * time is written, and how a function written for a plain connection runs
 * inside a transaction opened by Drizzle.
 */

/**
 * Every name a role of the Noisia team has or has had. One list, so the
 * person who may pay for an agent's reading is never refused, a step later,
 * the engagement that reading was for.
 */
export const NOISIA_TEAM_ROLES_V1 = ["noisia_admin", "analyst", "founder", "admin", "kam", "insights_manager", "ux_data_specialist"] as const;
/** The same list as it is written inside an `IN (...)`. The names are fixed here; none comes from a request. */
export const NOISIA_TEAM_ROLES_SQL_V1 = NOISIA_TEAM_ROLES_V1.map(role => `'${role}'`).join(",");

/**
 * A moment as text. A plain connection gives a `Date`; a transaction opened by
 * Drizzle gives the text the database wrote. Both are the same moment.
 */
export function isoTimestampV1(value: Date | string): string {
  const moment = value instanceof Date ? value : new Date(databaseMoment(value));
  if (Number.isNaN(moment.getTime())) throw new Error("timestamp_invalid");
  return moment.toISOString();
}

/** `2026-12-04 19:00:00.123456+00`, as the database writes it, in the one form every engine reads the same way. */
function databaseMoment(text: string) {
  const parts = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})(?:\.(\d+))?(Z|[+-]\d{2}(?::?\d{2})?)$/u.exec(text.trim());
  if (!parts) return text;
  const [, day, time, fraction = "", zone] = parts;
  const offset = zone === "Z" ? "Z" : `${zone!.slice(0, 3)}:${zone!.slice(3).replace(":", "") || "00"}`;
  return `${day}T${time}.${fraction.slice(0, 3).padEnd(3, "0")}${offset}`;
}

type DrizzleExecutor = { execute(query: SQL): Promise<unknown> };

/**
 * A transaction opened by Drizzle, as the plain client the brand functions
 * take. `$1`-style placeholders become bound parameters of that transaction;
 * no value is ever written into the text.
 */
export function pgClientOnDrizzleV1(tx: DrizzleExecutor) {
  return {
    query: async (text: string, values: unknown[] = []) => {
      const parts = text.split(/\$(\d+)/u);
      const chunks = parts.map((part, index) => (index % 2 === 0 ? sql.raw(part) : sql.param(values[Number(part) - 1])));
      return tx.execute(sql.join(chunks, sql.raw("")));
    }
  };
}
