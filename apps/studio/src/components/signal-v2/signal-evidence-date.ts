import { formatStudioDate } from "../../lib/studio-date";

/** Format an evidence instant in the workspace's display zone without changing its UTC identity. */
export function formatSignalEvidenceDateV1(value: string | null, locale: string, timeZone = "UTC") {
  if (!value?.trim()) return "—";
  return formatStudioDate(value, { locale, timeZone });
}
