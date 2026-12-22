import type { Pool, PoolClient } from "pg";
import { approvedSourceContext, recordSourcePreparation } from "./agent-sources";
import { businessFeature } from "./noisia-features";
import { ConnectorUnavailable, queueSourceStep, releaseSourceProbe } from "./signal-connectors";
import {
  catalog,
  collection,
  latest,
  decide,
  candidate,
  nextSteps,
  revert,
  changeRecipe,
  vocabulary,
  type Capture,
  type Plan,
  type Network,
} from "./source-discovery";

type Approval = Parameters<typeof approvedSourceContext>[1];
type Context = NonNullable<Awaited<ReturnType<typeof approvedSourceContext>>>;
type Scope = Approval & { workspace: string; organization: string };
type Database = Pick<Pool, "connect" | "query">;
type Target = { query: string; version: number };
type State = Plan & {
  targets: Partial<Record<Network, Target>>;
  suggestions: Partial<Record<Network, ReturnType<typeof vocabulary>>>;
};
const traffic = () =>
  process.env.NOISIA_CONNECTORS_ENABLED === "true" && process.env.NOISIA_CONNECTOR_TRAFFIC_ENABLED === "true";
async function tx<T>(pool: Database, fn: (db: PoolClient) => Promise<T>) {
  const db = await pool.connect();
  try {
    await db.query("BEGIN");
    const result = await fn(db);
    await db.query("COMMIT");
    return result;
  } catch (e) {
    await db.query("ROLLBACK");
    throw e;
  } finally {
    db.release();
  }
}

async function propose(db: PoolClient, row: Context) {
  const brief = (
    await db.query(
      `SELECT CASE WHEN j.journal#>>'{approvedBrief,revision}'=rev.revision::text
   THEN coalesce(j.journal#>'{approvedBrief,collection}',rev.answers) ELSE rev.answers END answers,
   e.approved_at FROM brand_engagement_brief_revisions rev JOIN brand_engagements e ON e.id=rev.engagement_id
   JOIN onboarding_agent_sessions j ON j.conversation_id=$2 WHERE rev.id=$1`,
      [row.revision_id, row.conversation],
    )
  ).rows[0];
  const config = collection(brief.answers, row.name, row.locale);
  // Current local calendar month first, then complete months. All bounds are
  // anchored once, even if the worker crosses midnight or a DST boundary.
  const windows = (
    await db.query<{ start: Date; stop: Date }>(
      `WITH cutoff AS (SELECT least(now(),$1::timestamptz)-interval '10 minutes' AS t),
 start AS (SELECT t,date_trunc('month',t AT TIME ZONE $2) AS d FROM cutoff)
 SELECT (d-n*interval '1 month') AT TIME ZONE $2 AS start,
 least(t,(d+(1-n)*interval '1 month') AT TIME ZONE $2) AS stop
 FROM start,generate_series(0,$3::integer-1) n ORDER BY n`,
      [brief.approved_at, row.zone, config.months],
    )
  ).rows
    .filter((w) => +w.start < +w.stop)
    .map((w) => ({ from: w.start.toISOString(), until: w.stop.toISOString() }));
  const targets: State["targets"] = {};
  const rows = (
    await db.query<Target & { network: Network }>(
      `SELECT c.query_id query,c.project_ref network,p.plan_version version
 FROM signal_connector_connections c JOIN signal_acquisition_query_versions q ON q.id=c.query_id AND q.workspace_id=c.workspace_id
 JOIN signal_acquisition_plans p ON p.id=q.plan_id AND p.workspace_id=c.workspace_id
 WHERE c.workspace_id=$1 AND c.source_revision_id=$2 AND c.active AND c.coverage_verified AND c.expires_at>now()
 AND q.status='current' AND p.status='current' AND q.provider_schema_version='monid-v1'
 AND (q.default_period_start::timestamp AT TIME ZONE q.timezone)<=$3::timestamptz
 AND ((q.default_period_end+1)::timestamp AT TIME ZONE q.timezone)>=$4::timestamptz`,
      [row.workspace, row.revision_id, windows.at(-1)?.from, windows[0]?.until],
    )
  ).rows;
  for (const { network } of config.channels) {
    const matches = rows.filter((t) => t.network === network);
    if (matches.length === 1) targets[network] = matches[0];
  }
  return { ...config, windows, targets, suggestions: {} } as State;
}

async function save(db: PoolClient, row: Context, state: State) {
  await db.query(
    `UPDATE signal_source_plans SET state=$3,next_check=now()+interval '10 seconds'
  WHERE workspace_id=$1 AND revision_id=$2`,
    [row.workspace, row.revision_id, state],
  );
}

async function history(db: PoolClient, row: Context) {
  return (
    await db.query<Capture>(
      `SELECT id,status,reason,source_step step,
   CASE WHEN source_expiry>now() THEN source_summary END summary FROM signal_connector_runs
   WHERE workspace_id=$1 AND source_revision_id=$2 ORDER BY created_at,id`,
      [row.workspace, row.revision_id],
    )
  ).rows;
}
async function dispatch(db: PoolClient, row: Context, actor: string, state: State, runs: Capture[]) {
  const connected = state.channels.filter((c) => state.targets[c.network]);
  for (const step of nextSteps({ ...state, channels: connected }, runs)) {
    const target = state.targets[step.network];
    if (target) await queueSourceStep(db, { workspace: row.workspace, actor }, row.revision_id, target.query, step);
  }
}

async function launch(db: PoolClient, row: Context, actor: string, state: State) {
  if (!traffic() || !Object.keys(state.targets).length) return false;
  // Leave missing connections visible without spending on them or blocking other networks.
  const inserted = await db.query(
    `INSERT INTO signal_source_plans(workspace_id,revision_id,actor_id,state)
  VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING`,
    [row.workspace, row.revision_id, actor, state],
  );
  if (inserted.rowCount) await dispatch(db, row, actor, state, []);
  return true;
}

export async function prepareMonidSources(db: PoolClient, row: Context, scope: Approval) {
  if (!traffic()) return false;
  const existing = await load(db, row);
  const state = existing?.state ?? (await propose(db, row));
  if (!existing && !(await launch(db, row, scope.actor, state))) return false;
  const version = Object.values(state.targets)[0]!.version;
  await recordSourcePreparation(db, row.conversation, scope.revision, version, [], false);
  return true;
}

async function load(db: PoolClient, row: Context) {
  return (
    await db.query<{ state: State; actor_id: string }>(
      `SELECT state,actor_id FROM signal_source_plans
 WHERE workspace_id=$1 AND revision_id=$2 FOR UPDATE`,
      [row.workspace, row.revision_id],
    )
  ).rows[0];
}

async function learn(db: PoolClient, row: Context, state: State) {
  // The same authorized connection may receive a new batch via the existing
  // cadence. Consume it once without modifying that schedule or its switch.
  const batches = await db.query<{ run: string; batch: string; network: Network }>(
    `SELECT r.id run,b.id batch,c.project_ref network
  FROM signal_connector_runs r JOIN import_batches b ON b.workspace_id=r.workspace_id AND b.connector_run_id=r.id
  JOIN signal_connector_connections c ON c.id=r.connection_id AND c.workspace_id=r.workspace_id
  JOIN signal_source_plans p ON p.revision_id=c.source_revision_id AND p.workspace_id=r.workspace_id
  WHERE r.workspace_id=$1 AND c.source_revision_id=$2 AND r.status='accepted' AND r.source_reviewed_at IS NULL
   AND (r.source_revision_id=$2 OR (r.source_revision_id IS NULL AND r.mode='incremental' AND r.created_at>=p.created_at))
  ORDER BY r.created_at LIMIT 10 FOR UPDATE OF r SKIP LOCKED`,
    [row.workspace, row.revision_id],
  );
  for (const b of batches.rows) {
    const c = state.channels.find((ch) => ch.network === b.network);
    if (!c) continue;
    const evidence = (
      await db.query<{ text: string; relevance: string | null; recent: boolean }>(
        `WITH sample AS (
   (SELECT id,text_clean,true recent FROM mentions WHERE workspace_id=$1 AND canonical_mention_id=id
     AND source_file_id=$2 AND inclusion_status='included' ORDER BY id LIMIT 1500)
    UNION ALL
   (SELECT id,text_clean,false FROM mentions WHERE workspace_id=$1 AND canonical_mention_id=id
     AND source_file_id<>$2 AND inclusion_status='included' ORDER BY published_at DESC,id LIMIT 1500))
   SELECT left(s.text_clean,2000) AS text,s.recent,f.relevance FROM sample s
   LEFT JOIN signal_mention_facets_current_v1 f ON f.workspace_id=$1 AND f.root_id=s.id AND NOT f.requires_context_review`,
        [row.workspace, b.batch],
      )
    ).rows;
    const suggestions = vocabulary(
      evidence.filter((v) => v.recent),
      evidence.filter((v) => !v.recent),
      c.versions[0]!.terms,
    );
    state.suggestions[c.network] = suggestions;
    for (const item of suggestions.include) {
      if (candidate(c, item.term, "cooccurrence " + item.hits + "/" + item.background)) break;
    }
    await db.query(
      `UPDATE signal_connector_runs SET source_reviewed_at=now(),source_input_revision=(
     SELECT input_revision FROM signal_corpus_preparation_input_state WHERE workspace_id=$2) WHERE id=$1 AND workspace_id=$2`,
      [b.run, row.workspace],
    );
  }
}

async function checked(db: PoolClient, s: Scope) {
  const row = await approvedSourceContext(db, s, "read");
  if (
    !row ||
    row.workspace !== s.workspace ||
    row.organization !== s.organization ||
    !(await businessFeature(db, "connectors", s.organization))
  )
    throw new ConnectorUnavailable();
  return row;
}

export async function advanceSourcePlans(pool: Database) {
  if (!traffic() || process.env.NOISIA_AGENT_SOURCES_ENABLED !== "true") return;
  const due = await pool.query<Scope>(`WITH due AS (SELECT workspace_id,revision_id FROM signal_source_plans
   WHERE next_check<=now() AND EXISTS (
     SELECT 1 FROM brand_engagement_brief_revisions current_brief JOIN brand_engagements active ON active.id=current_brief.engagement_id
     WHERE current_brief.id=signal_source_plans.revision_id AND active.status='approved' AND active.approved_revision=current_brief.revision)
   ORDER BY next_check LIMIT 8 FOR UPDATE SKIP LOCKED)
 UPDATE signal_source_plans p SET next_check=now()+interval '1 minute'
 FROM due JOIN brand_engagement_brief_revisions rev ON rev.id=due.revision_id
 JOIN brand_engagements e ON e.id=rev.engagement_id JOIN signal_workspaces w ON w.id=due.workspace_id AND w.brand_id=e.brand_id
 WHERE p.workspace_id=due.workspace_id AND p.revision_id=due.revision_id AND e.status='approved' AND e.approved_revision=rev.revision
 RETURNING p.actor_id actor,w.id workspace,w.organization_id organization,e.id engagement,e.brand_id brand,rev.revision`);
  for (const s of due.rows) {
    try {
      const revision = await tx(pool, async (db) => {
        const row = await checked(db, s);
        const saved = await load(db, row);
        if (!saved || saved.actor_id !== s.actor) return;
        const { state } = saved;
        const runs = await history(db, row);
        const sampling = runs.some(
          (r) => r.step.probe === "initial" && ["queued", "sending", "waiting"].includes(r.status) && !r.summary,
        );
        for (const run of runs) {
          if (run.status === "failed" && run.step.probe === "candidate") {
            const channel = state.channels.find((ch) => ch.network === run.step.network)!;
            if (channel.pending.some((p) => p.term === run.step.term))
              decide(channel, { fresh: 0, relevant: 0, texts: [] }, run.step.term);
          }
          if (run.reason !== "sample_review" || !run.summary || sampling) continue;
          const c = state.channels.find((ch) => ch.network === run.step.network)!;
          const trial = run.step.probe === "candidate";
          const stale = trial && !c.pending.some((p) => p.term === run.step.term);
          const action = stale ? "reject" : decide(c, run.summary, trial ? run.step.term : undefined, run.step.reason);
          await releaseSourceProbe(db, s, row.revision_id, run.id, action !== "continue");
        }
        await learn(db, row, state);
        await dispatch(db, row, s.actor, state, await history(db, row));
        await save(db, row, state);
        return row.revision_id;
      });
      if (revision && process.env.NOISIA_WORKSPACE_NUMERIC_PRODUCER_ENABLED === "true") {
        const { advanceSourceProcessing } = await import("./source-processing");
        await advanceSourceProcessing(pool, s.workspace, s.actor, revision);
      }
    } catch (error) {
      if (!(error instanceof ConnectorUnavailable)) console.warn("[sources] advance unavailable");
    }
  }
}

export type Adjustment = {
  red: Network;
  version: number;
  motivo: string;
  restaurar?: number;
  consulta?: string;
  respaldo?: boolean;
};
function adjust(state: State, input: Adjustment) {
  const c = state.channels.find((item) => item.network === input.red);
  if (!c || !state.targets[c.network] || c.versions.length !== input.version) throw Error("stale_version");
  if (input.restaurar !== undefined) revert(c, input.restaurar, input.version);
  else if (input.respaldo !== undefined) changeRecipe(c, input.respaldo, input.motivo);
  else if (input.consulta) candidate(c, input.consulta, input.motivo);
  else throw Error("invalid_adjustment");
}
function projection(state: State) {
  return state.channels.map((c) => ({
    network: c.network,
    versions: c.versions,
    recipe: latest(c).backup ? (catalog[c.network] as { fallback?: string }).fallback : catalog[c.network].primary,
    comments: catalog[c.network].comments ? state.comments : undefined,
    connected: !!state.targets[c.network],
    pending: c.pending.map((item) => item.term),
  }));
}
export async function sourceTool(
  pool: Database,
  s: Scope,
  name: string,
  input?: Adjustment | { red: Network; consulta: string },
) {
  return tx(pool, async (db) => {
    const row = await checked(db, s);
    const saved = await load(db, row);
    const state = saved?.state ?? (await propose(db, row));
    if (name === "fuentes__catalogo") return { catalog, plan: projection(state), windows: state.windows };
    if (name === "fuentes__vocabulario") return state.suggestions;
    if (name === "fuentes__ajustar") {
      if (!saved || !input || !("version" in input)) throw Error("missing_plan");
      adjust(state, input);
      await save(db, row, state);
    } else if (name === "fuentes__probar" || name === "fuentes__lanzar") {
      if (!saved && !(await launch(db, row, s.actor, state)))
        return { estado: "sin_conexion", plan: projection(state) };
      if (input) {
        const c = state.channels.find((item) => item.network === input.red);
        if (!c || !state.targets[c.network] || !input.consulta) throw Error("missing_query");
        if (candidate(c, input.consulta, "sample")) await save(db, row, state);
      }
    } else if (!["fuentes__estado", "fuentes__proponer_plan"].includes(name)) throw Error("unknown_tool");
    const runs = await history(db, row);
    return {
      estado: saved || runs.length ? "en_seguimiento" : "propuesto",
      plan: projection(state),
      windows: state.windows,
      runs: runs
        .filter((r) => !input || (r.step.network === input.red && r.step.term === input.consulta))
        .slice(-15)
        .map((r) => ({ step: r.step, status: r.status, summary: r.summary })),
    };
  });
}

export async function sourcePanel(pool: Database, workspace: string, actor: string) {
  return tx(pool, async (db) => {
    const s = (
      await db.query<Scope>(
        `SELECT p.workspace_id workspace,w.organization_id organization,e.brand_id brand,
   rev.engagement_id engagement,rev.revision,$2::uuid actor FROM signal_source_plans p
   JOIN brand_engagement_brief_revisions rev ON rev.id=p.revision_id
   JOIN brand_engagements e ON e.id=rev.engagement_id AND e.status='approved' AND e.approved_revision=rev.revision
   JOIN signal_workspaces w ON w.id=p.workspace_id AND w.brand_id=e.brand_id
   WHERE p.workspace_id=$1 ORDER BY e.approved_at DESC LIMIT 1`,
        [workspace, actor],
      )
    ).rows[0];
    if (!s) return null;
    const row = await checked(db, s);
    const { state } = (await load(db, row))!;
    const daily = (
      await db.query<{ network: Network; day: string; count: number }>(
        `SELECT r.source_step->>'network' network,
    to_char(m.published_at AT TIME ZONE $3,'YYYY-MM-DD') AS "day",count(*)::int AS count
    FROM signal_connector_runs r JOIN import_batches b ON b.workspace_id=r.workspace_id AND b.connector_run_id=r.id
    JOIN mentions m ON m.workspace_id=b.workspace_id AND m.source_file_id=b.id AND m.canonical_mention_id=m.id
    WHERE r.workspace_id=$1 AND r.source_revision_id=$2 AND b.status='completed'
    GROUP BY 1,2 ORDER BY 2 DESC`,
        [workspace, row.revision_id, row.zone],
      )
    ).rows;
    const runs = (await history(db, row)).map((r) => ({
      network: r.step.network,
      term: r.step.term,
      from: r.step.from,
      status: r.reason === "sample_review" ? "sample" : r.status,
    }));
    return {
      scope: s,
      view: { revision: row.revision_id, channels: projection(state), windows: state.windows, daily, runs },
    };
  });
}
