import { readClientSettings } from "@noisia/db/studio-brand-access";
import type { ResolvedSignalWorkspace } from "@/lib/data-os/signal-workspace";
import { pool } from "@/lib/db";

export type SignalClientSettingsV1 = {
  workspace: {
    name: string;
    status: string;
    timezone: string;
  };
  data: {
    active_sources: number;
    visible_sources: Array<{
      name: string;
      provider: string;
      cadence: string;
      freshness: string;
    }>;
    overall_freshness: string;
  };
  profiles: Array<{
    kind: string;
    version: number;
  }>;
  access: {
    level: "workspace";
    state: "allowed";
  };
  report: {
    key: "triggers-barriers";
    state: string;
    revision: number | null;
  };
};

export async function loadSignalClientSettingsV1(
  workspace: ResolvedSignalWorkspace
): Promise<SignalClientSettingsV1> {
  const [sources, profiles, report] = await readClientSettings(pool, workspace);
  const active = sources.rows.filter((source) => source.status === "active");
  const visible = active.filter((source) => source.visibility === "client");
  return {
    workspace: {
      name: workspace.name,
      status: workspace.status,
      timezone: workspace.timezone
    },
    data: {
      active_sources: active.length,
      visible_sources: visible.map((source) => ({
        name: source.name,
        provider: source.provider,
        cadence: source.cadence ?? "manual",
        freshness: source.freshness ?? "not_available"
      })),
      overall_freshness: worstFreshness(active.map((source) => source.freshness))
    },
    profiles: profiles.rows.map((profile) => ({
      kind: profile.kind,
      version: Number(profile.version)
    })),
    access: { level: "workspace", state: "allowed" },
    report: {
      key: "triggers-barriers",
      state: report.rows[0]?.state ?? "not_available",
      revision: report.rows[0]?.revision == null ? null : Number(report.rows[0].revision)
    }
  };
}

function worstFreshness(states: Array<string | null>) {
  if (states.some((state) => state === "failed")) return "failed";
  if (states.some((state) => state === "stale")) return "stale";
  if (states.some((state) => state === "partial")) return "partial";
  if (states.some((state) => state === "fresh")) return "fresh";
  return "not_available";
}
