import { publishedTopicFacts } from "./signal-topic-delta";
import type { Pool, PoolClient } from "pg";
import { compileSignalListeningConfigurationV1, SIGNAL_LISTENING_CONSUMER_CUT_V1 } from "@noisia/query-engine";
import { signalListeningInternalsV1 as shared } from "./signal-listening-configuration";
import { signalListeningEditsInternalsV1 as edits } from "./signal-listening-edits";
import { SIGNAL_LISTENING_VALID_JOIN_SETTING_V1 } from "./signal-listening-cycle";
import { listeningWords } from "./signal-listening-public";
import { topicFactStamp } from "./signal-topic-facts";
import { readTopicsDashboard } from "./signal-topics-dashboard";
import { readMentionCut, exportDirections, type ExportSelection } from "./signal-workspace-topics-serving";
import { exportAccess, type ExportJob } from "./conversation-exports";

export type ExportRecord =
  | {
      kind: "mention";
      published: string;
      body: string;
      platform: string;
      country: string;
      focus: string;
      direction: string;
      topics: string[];
    }
  | {
      kind: "label";
      dimension: "topic" | "direction" | "platform" | "country" | "focus";
      label: string;
      mentions: number;
    }
  | { kind: "question"; question: string; option: string; roots: number };
type Emit = (r: ExportRecord) => void;

// Only active, explicitly configured questions. Do not emit a classifier prompt,
// any model input, or counts across a wider population than the selected roots.
async function options(db: PoolClient, workspace: string, map: string, roots: string[], emit: Emit) {
  if (!roots.length) return;
  const { configuration, policy_revision } = await shared.compose(db, workspace);
  const active = configuration.questions.filter((q) => q.active);
  if (!active.length) return;
  const compiled = compileSignalListeningConfigurationV1(configuration);
  const ids = await shared.questionIds(
    db,
    workspace,
    [compiled.base.voice, compiled.base.promotion, ...compiled.choices].map((q) => q.question_digest),
  );
  const asked = active.map((q) => {
    const c = compiled.choices.find((x) => x.label === "question:" + q.key);
    return { q, id: c ? ids.get(c.question_digest) : undefined };
  });
  const { voice, promotion_max } = SIGNAL_LISTENING_CONSUMER_CUT_V1;
  const found = await db.query<{ id: string; option: string; roots: number }>(
    `WITH eligible AS MATERIALIZED (${shared.consumerRootsSql(5)})
   SELECT a.question_id::text AS id,a.choice AS option,count(DISTINCT a.root_id)::int roots
   FROM signal_listening_answers a JOIN signal_mass_labeling_items i ON i.map_id=$2 AND i.workspace_id=$1 AND i.root_id=a.root_id
     AND a.input_sha=decode(substr(i.input_digest,8),'hex')
   WHERE a.workspace_id=$1 AND a.root_id=ANY($3::uuid[]) AND a.question_id=ANY($4::bigint[])
     AND (a.question_id=ANY($10::bigint[]) OR a.root_id IN (SELECT root_id FROM eligible))
     AND a.choice IS NOT NULL GROUP BY a.question_id,a.choice`,
    [
      workspace,
      map,
      roots,
      asked.flatMap((x) => x.id ?? []),
      ids.get(compiled.base.voice.question_digest) ?? -1,
      ids.get(compiled.base.promotion.question_digest) ?? -1,
      voice,
      promotion_max,
      policy_revision,
      asked.filter((x) => x.q.scope === "all").flatMap((x) => x.id ?? []),
    ],
  );
  for (const { q, id } of asked) {
    if (id === undefined) continue;
    for (const o of q.options) {
      const row = found.rows.find((x) => x.id === String(id) && x.option === o.key);
      emit({ kind: "question", question: q.text, option: o.key, roots: row?.roots ?? 0 });
    }
  }
}

async function topics(db: PoolClient, job: ExportJob, mapId: string) {
  const w = job.workspace_id;
  const map = await edits.finalMap(db, w);
  const labels = new Map<string, string[]>();
  if (!map || map.base_map_id !== mapId) return labels;
  const names = new Map(
    map.catalog
      .filter((t) => !map.merged.has(t.topic_key))
      .map((t) => [
        t.topic_key,
        listeningWords({ en: t.localization.en.name, es: t.localization.es.name })[job.spec.locale],
      ]),
  );
  const cached = (await topicFactStamp(db, w, map))?.current;
  if (!cached) await db.query(SIGNAL_LISTENING_VALID_JOIN_SETTING_V1);
  const result = await db.query<{ root_id: string; topics: string[] }>(
    cached
      ? `SELECT root_id,topic_keys AS topics FROM ${publishedTopicFacts} AS published WHERE workspace_id=$1 AND map_id=$2 AND evidence AND metrics`
      : `WITH ${edits.EFFECTIVE} SELECT root_id,array_agg(DISTINCT topic_key ORDER BY topic_key) AS topics FROM effective GROUP BY root_id`,
    cached ? [w, mapId] : [w, mapId, map.round_id, map.policy.approval, ...edits.pairs(map.merged)],
  );
  for (const row of result.rows)
    labels.set(row.root_id, [...new Set(row.topics.flatMap((key) => names.get(key) ?? []))]);
  return labels;
}

type Evidence = {
  root_id: string;
  published_at: Date | null;
  body: string;
  platform: string | null;
  country: string | null;
  focus: string | null;
};
export async function visitExport(database: Pool, job: ExportJob, emit: Emit) {
  const { spec, workspace_id, actor_id: actor_user_id } = job;
  const identity = { database, workspace_id, actor_user_id };
  let read = false;
  const sink: ExportSelection = async (db, map, sql, values) => {
    await db.query("SET LOCAL TIME ZONE 'UTC';SET LOCAL statement_timeout='120s'");
    const a = await exportAccess(db, job);
    if (!a || a.audience !== job.audience || a.authority !== job.authority) throw Error("export_access_changed");
    const names = map ? await topics(db, job, map) : new Map<string, string[]>();
    // See readsConsumerSignalV1. The per-mention direction remains team-only.
    const directions =
      map && job.audience === "team" ? await exportDirections(db, identity, map) : new Map<string, string>();
    const counts = new Map<string, Map<string, number>>();
    const roots: string[] = [];
    await db.query("DECLARE file_rows NO SCROLL CURSOR FOR " + sql, values);
    try {
      for (;;) {
        const batch = await db.query<Evidence>("FETCH FORWARD 1000 FROM file_rows");
        if (!batch.rows.length) break;
        for (const row of batch.rows) {
          const { root_id, body } = row;
          if (roots.length >= 500000 || typeof body !== "string") throw Error("export_range");
          roots.push(root_id);
          const item = {
            kind: "mention" as const,
            published: row.published_at?.toISOString() ?? "",
            // Match the excerpt limit enforced by each screen for a client.
            body: job.audience === "team" ? body : Array.from(body).slice(0, spec.source === "topics" ? 600 : 2000).join(""),
            platform: row.platform ?? "",
            country: row.country ?? "",
            focus: row.focus ?? "undetermined",
            direction: directions.get(root_id) ?? "",
            topics: names.get(root_id) ?? [],
          };
          emit(item);
          for (const key of ["topic", "direction", "platform", "country", "focus"] as const) {
            const labels = counts.get(key) ?? new Map<string, number>();
            for (const value of key === "topic" ? item.topics : [item[key]])
              if (value) labels.set(value, (labels.get(value) ?? 0) + 1);
            counts.set(key, labels);
          }
        }
      }
    } finally {
      await db.query("CLOSE file_rows");
    }
    for (const dimension of ["topic", "direction", "platform", "country", "focus"] as const)
      for (const [label, mentions] of counts.get(dimension) ?? [])
        emit({ kind: "label", dimension, label, mentions });
    if (map) await options(db, workspace_id, map, roots, emit);
    read = true;
  };
  if (spec.source === "mentions") await readMentionCut({ ...spec.filters, ...identity }, sink, spec.order);
  else
    await readTopicsDashboard(
      { ...spec.filters, ...identity, readOnly: true, compare: null },
      { group: spec.group, sink },
    );
  if (!read) throw Error("export_unavailable");
}
