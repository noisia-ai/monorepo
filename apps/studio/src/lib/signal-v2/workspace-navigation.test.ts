import assert from "node:assert/strict";
import test from "node:test";

import type { ResolvedSignalWorkspace } from "@/lib/data-os/signal-workspace";
import type { SignalStrategicReleaseSummary } from "@/lib/data-os/signal-strategic-releases";
import {
  buildSignalStrategicStudyNavigation,
  findSignalStrategicStudy
} from "./workspace-navigation";

const workspace: ResolvedSignalWorkspace = {
  contractVersion: "signal-backend-v1",
  id: "10000000-0000-4000-8000-000000000001",
  organizationId: "20000000-0000-4000-8000-000000000001",
  slug: "laika",
  name: "Laika Mascotas",
  subject: { type: "brand", id: "30000000-0000-4000-8000-000000000001" },
  timezone: "America/Mexico_City",
  status: "active",
  corpora: [
    {
      id: "40000000-0000-4000-8000-000000000001",
      name: "Monitoreo vivo",
      role: "operational",
      status: "corpus_approved",
      validFrom: "2026-07-01T00:00:00.000Z",
      methodologySlug: "signal-pulse",
      outputId: null
    },
    {
      id: "40000000-0000-4000-8000-000000000002",
      name: "Decisión de compra · Jul 2026",
      role: "strategic",
      status: "corpus_approved",
      validFrom: "2026-07-02T00:00:00.000Z",
      methodologySlug: "triggers-barriers",
      outputId: "50000000-0000-4000-8000-000000000001"
    },
    {
      id: "40000000-0000-4000-8000-000000000003",
      name: "Otra corrida T&B",
      role: "strategic",
      status: "corpus_approved",
      validFrom: "2026-07-20T00:00:00.000Z",
      methodologySlug: "triggers-barriers",
      outputId: null
    }
  ]
};

const release: SignalStrategicReleaseSummary = {
  release_id: "60000000-0000-4000-8000-000000000001",
  study_corpus_id: "40000000-0000-4000-8000-000000000002",
  report_key: "triggers-barriers",
  report_revision: 1,
  release_key: "strategic:2026-07-25",
  title: "Decisión de compra · Jul 2026",
  status: "published",
  visibility: "client",
  period_start: "2026-07-01",
  period_end: "2026-07-25",
  corpus_revision: 2,
  snapshot_id: "70000000-0000-4000-8000-000000000001",
  comparison_base_analysis_id: null,
  approved_at: "2026-07-26T00:00:00.000Z",
  published_at: "2026-07-26T00:00:00.000Z",
  is_current: true,
  artifact_count: 5,
  temporal_metric_count: 8,
  movement_counts: {},
  artifacts: []
};

test("builds one stable T&B report navigation item across analysis corpora", () => {
  const studies = buildSignalStrategicStudyNavigation({ workspace, releases: [release] });
  assert.equal(studies.length, 1);
  assert.equal(studies[0]?.title, "Triggers & Barriers");
  assert.equal(studies[0]?.reportKey, "triggers-barriers");
  assert.equal(studies[0]?.id, "triggers-barriers");
  assert.equal(studies[0]?.href, "/signal/laika/reports/triggers-barriers");
  assert.equal(studies[0]?.currentRelease?.release_id, release.release_id);
  assert.equal(findSignalStrategicStudy(studies, studies[0]?.id)?.id, studies[0]?.id);
  assert.equal(
    findSignalStrategicStudy(studies, release.study_corpus_id)?.id,
    "triggers-barriers"
  );
});

test("release history and current expose only the published client deliverable", async t => {
  process.env.DATABASE_URL = "postgresql://localhost/unused";
  const { pool } = await import("../db");
  const { loadSignalStrategicReleasesV1 } = await import("../data-os/signal-strategic-releases");
  const row = { ...release, snapshot_id: "private", release_key: "private", extra: "private",
    artifacts: [{ artifact_id: "visible", artifact_revision: 1, title: "Insight", summary: "Result",
      artifact_type: "finding", review_status: "private", artifact_key: "private" }] };
  t.mock.method(pool, "query", async (sql: string) => ({
    rows: sql.includes("to_regclass") ? [{ available: true }] : [row]
  }));
  const client = await loadSignalStrategicReleasesV1(workspace, false);
  assert.equal(client.current?.artifacts[0]?.title, "Insight");
  assert.deepEqual(client.current, client.history[0]);
  const [visible] = buildSignalStrategicStudyNavigation({ workspace, releases: client.history });
  assert.equal(visible?.legacyOutputId, workspace.corpora[1]?.outputId);
  const foreign = { ...workspace, corpora: workspace.corpora.slice(2) };
  const [unrelated] = buildSignalStrategicStudyNavigation({ workspace: foreign, releases: client.history });
  assert.equal(unrelated?.legacyOutputId, null);
  assert.doesNotMatch(JSON.stringify(client), /private|snapshot_id|movement_counts|metric_count|corpus_revision|study_corpus_id|analysis_id|approved_at/);
  assert.equal((await loadSignalStrategicReleasesV1(workspace, true)).current?.snapshot_id, "private");
});

test("a withheld comparison stays distinct from a published empty comparison", async () => {
  const { releaseMovements } = await import("./workspace-navigation");
  assert.equal(releaseMovements(undefined), null);
  assert.deepEqual(releaseMovements({ unchanged: 0 }), []);
  assert.deepEqual(releaseMovements({ moved: 2, added: 3 }), [["added", 3], ["moved", 2]]);
});
