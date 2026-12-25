import { loadMassLabelingStudyPolicyWithClientV1 } from "./signal-mass-labeling-study-policy";
import { samplingLanguage } from "./source-market";
import { sourceActor, bindSources } from "./source-authority";
import type { Pool, PoolClient } from "pg";
import { approvedSourceContext, recordSourcePreparation } from "./agent-sources";
import { businessFeature } from "./noisia-features";
import { defaultEnabled } from "./feature-keys";
import { ConnectorUnavailable, tikTokTerms, openConnectorGaps, queueSourceStep, releaseSourceProbe } from "./signal-connectors";
import {
  catalog,
  collection,
  sourceWindows,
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
type Target = { query: string; version: number; verified: boolean };
type Issue =
  | Exclude<Awaited<ReturnType<typeof import("./source-provision").provisionMonid>>, null | "activeSlotCreated">
  | "invalidCollection"
  | "pending"
  | "edited";
type State = Plan & {
  issue?: Issue | null;
  planVersion?: number;
  slotNotice?: boolean;
  replaced?: boolean;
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

async function propose(db: PoolClient, row: Context, bind = true, recovering = false) {
  const brief = (
    await db.query(
      `SELECT rev.answers,e.approved_at FROM brand_engagement_brief_revisions rev
    JOIN brand_engagements e ON e.id=rev.engagement_id WHERE rev.id=$1`,
      [row.revision_id],
    )
  ).rows[0];
  let config;
  try {
    config = collection(brief.answers, row.name, row.locale);
  } catch (error) {
    if (bind || !invalidCollection(error)) throw error;
    // Older approvals may predate validation. Show the reason without inventing a collection.
    return {
      channels: [],
      windows: [],
      language: row.locale,
      targets: {},
      suggestions: {},
      issue: "invalidCollection",
    } as State;
  }
  for (const channel of config.channels) channel.versions[0]!.changedAt = brief.approved_at.toISOString();
  const windows = sourceWindows(brief.approved_at, config.months);
  const state: State = { ...config, windows, targets: {}, suggestions: {} };
  if (bind) {
    const { provisionMonid } = await import("./source-provision");
    const result = await provisionMonid(db, row.workspace, row.revision_id, state, recovering);
    state.slotNotice = result === "activeSlotCreated";
    state.issue = result === "activeSlotCreated" ? null : result;
    if (!state.issue)
      await bindSources(
        db,
        row.workspace,
        row.revision_id,
        config.channels.map((c) => c.network),
      );
    state.targets = await currentTargets(db, row, state);
    state.planVersion = Object.values(state.targets)[0]?.version;
    if (!Object.values(state.targets).some((t) => t.verified)) state.issue ??= "unavailable";
    if (state.issue) {
      await db.query(
        `UPDATE onboarding_agent_sessions SET journal=jsonb_set(journal,'{sourceWait}',
        jsonb_build_object('revision',$2::text,'reason',$3::text,'attempted',clock_timestamp()))
        WHERE conversation_id=$1`,
        [row.conversation, row.revision_id, state.issue],
      );
      state.targets = {};
    }
  }
  return state;
}
async function currentTargets(db: PoolClient, row: Context, config: Plan) {
  const { windows } = config;
  const targets: State["targets"] = {};
  const rows = (
    await db.query<Target & { network: Network }>(
      `SELECT c.query_id query,c.project_ref network,p.plan_version version,c.coverage_verified verified
 FROM signal_connector_connections c JOIN signal_acquisition_query_versions q ON q.id=c.query_id AND q.workspace_id=c.workspace_id
 JOIN signal_acquisition_plans p ON p.id=q.plan_id AND p.workspace_id=c.workspace_id
 WHERE c.workspace_id=$1 AND c.source_revision_id=$2 AND c.active AND c.expires_at>now()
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
  return targets;
}

async function save(db: PoolClient, row: Context, state: State) {
  await db.query(
    `UPDATE signal_source_plans SET state=$3,next_check=now()+interval '10 seconds'
  WHERE workspace_id=$1 AND revision_id=$2`,
    [row.workspace, row.revision_id, state],
  );
}

// An uncertain purchase can only resume its original checkpoint. A confirmed
// zero-cost rejection can start again under the normal reservation limits.
const retryable = `NOT EXISTS (
  SELECT FROM signal_connector_attempts a LEFT JOIN signal_connector_receipts rc ON rc.attempt_id=a.id
  WHERE a.run_id=r.id AND a.page=r.page AND (rc.micro_usd>0 OR
    (rc.attempt_id IS NULL AND (r.recovery_cursor IS NULL OR r.lease IS DISTINCT FROM a.id))))`;

async function history(db: PoolClient, row: Context) {
  return (
    await db.query<Capture & {retryable:boolean}>(
      `SELECT id,status,reason,source_step step, (status='reconciliation_required' AND ${retryable}) retryable,
   CASE WHEN source_expiry>now() THEN source_summary END summary FROM signal_connector_runs r
   WHERE workspace_id=$1 AND source_revision_id=$2 ORDER BY created_at,coalesce((source_step->>'retry')::integer,0),id`,
      [row.workspace, row.revision_id],
    )
  ).rows;
}
async function dispatch(db: PoolClient, row: Context, actor: string, state: State, runs: Capture[]) {
  const connected = state.channels.filter((c) => state.targets[c.network]?.verified);
  const plan = { ...state, channels: connected };
  let steps = nextSteps(plan, runs);
  const tikTok = connected.find(c=>c.network==="tiktok");
  if(tikTok && steps.some(s=>s.network==="tiktok" && !s.probe && !s.retry)){
    const order=await tikTokTerms(db,row.workspace,row.revision_id,state.language,latest(tikTok).terms);
    steps=nextSteps(plan,runs,order);
  }
  const maps = connected.find(c => c.network === "maps");
  const past = runs.filter(r => r.step.network === "maps");
  // A scope rejection normally stays closed. Repair only missing-location
  // probes with no purchase, still in the current query, once per term/window.
  if (maps && past.every(r => r.reason !== "closed" && ["accepted","empty","partial","failed"].includes(r.status))) {
    const retry = past.find(({ step, status, reason }) =>
      status === "failed" && reason === "scope" && !step.retry && !step.dailyGrant && step.probe !== "candidate" &&
      step.version === maps.versions.length && latest(maps).terms.includes(step.term) &&
      !past.some(r => r.step.retry && r.step.term === step.term && r.step.from === step.from));
    if (retry && (await db.query(`SELECT 1 FROM signal_connector_runs r
      JOIN signal_connector_connections c ON c.id=r.connection_id AND c.workspace_id=r.workspace_id
      JOIN brand_engagement_brief_revisions v ON v.id=c.source_revision_id
      WHERE r.id=$1 AND r.workspace_id=$2 AND c.source_revision_id=$3 AND c.query_id=$4
        AND r.page=0 AND NOT (c.filters?'location') AND jsonb_typeof(v.answers->'markets')='string'
        AND length(btrim(v.answers->>'markets')) BETWEEN 1 AND 200 AND v.answers->>'markets' !~ '[[:cntrl:]]'
        AND NOT EXISTS (SELECT FROM signal_connector_attempts a WHERE a.run_id=r.id)`,
      [retry.id,row.workspace,row.revision_id,state.targets.maps!.query])).rowCount) {
      const index = steps.findIndex(s => s.network === "maps");
      steps.splice(index < 0 ? steps.length : index, index < 0 ? 0 : 1, {...retry.step, language:state.language, retry:1});
    }
  }
  for (const step of steps) {
    const target = state.targets[step.network];
    if (!target) continue;
    try {
      await queueSourceStep(db, { workspace: row.workspace, actor }, row.revision_id, target.query, step);
    } catch (error) {
      if (!(error instanceof ConnectorUnavailable)) throw error;
      target.verified = false;
    }
  }
}

// Closing a run must not free the unconfirmed amount for another purchase.
async function closeRuns(
  db: PoolClient,
  workspace: string,
  revision: string,
  reason: "superseded" | "closed",
  id?: string,
) {
  const closed = await db.query(
    `UPDATE signal_connector_runs SET status='failed',reason=$3,lease=NULL,lease_until=NULL,generation=generation+1
    WHERE workspace_id=$1 AND source_revision_id=$2 AND
    (($4::uuid IS NULL AND status IN ('queued','waiting','paused_budget','reconciliation_required'))
       OR (id=$4 AND status='reconciliation_required')) RETURNING id`,
    [workspace, revision, reason, id],
  );
  if (id && !closed.rowCount) throw new ConnectorUnavailable();
  if (closed.rowCount)
    await db.query(
      `INSERT INTO signal_connector_receipts(attempt_id,outcome,requests,deliveries,bytes,micro_usd)
   SELECT a.id,'reserved_maximum',a.requests,a.deliveries,a.bytes,a.micro_usd FROM signal_connector_attempts a
   WHERE a.workspace_id=$1 AND a.run_id=ANY($2::uuid[]) AND NOT EXISTS(SELECT FROM signal_connector_receipts WHERE attempt_id=a.id)
   ON CONFLICT DO NOTHING`,
      [workspace, closed.rows.map((r) => r.id)],
    );
}
export async function resolveSourceRun(pool: Database, s: Scope, revision: string, id: string, action: "close" | "retry" = "close") {
  return tx(pool, async (db) => {
    const row = await checked(db, s);
    if (row.revision_id !== revision || !(await load(db, row))) throw new ConnectorUnavailable();
    if (action === "retry") {
      const resumed = await db.query(
        `UPDATE signal_connector_runs r SET status='queued',reason=NULL,failures=0,
           lease_until=NULL,generation=generation+1,due_at=now()
         WHERE workspace_id=$1 AND source_revision_id=$2 AND id=$3
           AND status='reconciliation_required' AND ${retryable}`,
        [s.workspace, revision, id],
      );
      if (!resumed.rowCount) throw new ConnectorUnavailable();
      return;
    }
    await closeRuns(db, s.workspace, revision, "closed", id);
  });
}
async function launch(db: PoolClient, row: Context, state: State) {
  const actor = sourceActor;
  if (!traffic()) return false;
  const old = await db.query(
    `UPDATE signal_source_plans SET next_check='infinity',
      state=state||jsonb_build_object('cancelled','superseded')
    WHERE workspace_id=$1 AND revision_id<>$2 AND NOT state?'cancelled' RETURNING revision_id`,
    [row.workspace, row.revision_id],
  );
  for (const r of old.rows) await closeRuns(db, row.workspace, r.revision_id, "superseded");
  state.replaced = !!old.rowCount;
  if (!Object.keys(state.targets).length) return false;
  // Leave missing connections visible without spending on them or blocking other networks.
  const inserted = await db.query(
    `INSERT INTO signal_source_plans(workspace_id,revision_id,actor_id,state)
  VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING`,
    [row.workspace, row.revision_id, actor, state],
  );
  if (inserted.rowCount) await dispatch(db, row, actor, state, []);
  return true;
}

export async function startBriefSources(db: PoolClient, scope: Omit<Approval, "actor">, recovering = false) {
  if (!traffic() || process.env.NOISIA_AGENT_SOURCES_ENABLED !== "true") return false;
  const service = { ...scope, actor: sourceActor };
  const row = await approvedSourceContext(db, service, "recover");
  if (!row || !(await businessFeature(db, "connectors", row.organization))) return false;
  return prepareMonidSources(db, row, service, recovering);
}

export async function prepareMonidSources(db: PoolClient, row: Context, scope: Approval, recovering = false) {
  if (!traffic()) return false;
  if (
    (
      await db.query(
        `SELECT FROM signal_source_plans p JOIN brand_engagement_brief_revisions v ON v.id=p.revision_id
    JOIN brand_engagements e ON e.id=v.engagement_id JOIN brand_engagement_brief_revisions target ON target.id=$2
    JOIN brand_engagements t ON t.id=target.engagement_id
    WHERE p.workspace_id=$1 AND ((p.revision_id=$2 AND p.state?'cancelled') OR
      (e.id<>t.id AND e.status='approved' AND e.approved_at>t.approved_at))`,
        [row.workspace, row.revision_id],
      )
    ).rowCount
  )
    return false;
  const existing = await load(db, row);
  const state = existing?.state ?? (await propose(db, row, true, recovering));
  if (!existing && !(await launch(db, row, state))) return false;
  const version = Object.values(state.targets)[0]?.version;
  if (!version) return false;
  await recordSourcePreparation(db, row.conversation, scope.revision, version, [], false);
  return true;
}

async function load(db: PoolClient, row: Context, readOnly = false) {
  const saved = (await db.query<{ state: State; actor_id: string; resume_version: number; markets: unknown }>(
    `SELECT p.state,p.actor_id,p.resume_version,v.answers->'markets' markets FROM signal_source_plans p
     JOIN brand_engagement_brief_revisions v ON v.id=p.revision_id
     WHERE p.workspace_id=$1 AND p.revision_id=$2 AND NOT p.state?'cancelled' ${readOnly ? "" : "FOR NO KEY UPDATE OF p"}`,
    [row.workspace, row.revision_id],
  )).rows[0];
  // Update future steps on old plans without rewriting sealed runs.
  if (saved) saved.state.language = samplingLanguage(saved.markets, saved.state.language);
  return saved;
}

// Chat and the automatic review call the same tool handlers. Review uses
// the existing transaction so it cannot observe a different plan version.
function fuentes__vocabulario(state: State, sample?: {
  network: Network; evidence: {text:string; relevance:string|null; recent:boolean;focus:string|null;language:string|null}[]; terms:string[];lexicon:string[];
}) {
  if (sample) {
    const {network,evidence,terms}=sample;
    state.suggestions[network] = vocabulary(
      evidence.filter(v=>v.recent), evidence.filter(v=>!v.recent), terms, {language:state.language,lexicon:sample.lexicon},
    );
  }
  return state.suggestions;
}

function fuentes__probar(state:State, red:Network, term:string, reason:string, dailyGrant?:string) {
  const c=state.channels.find(item=>item.network===red);
  if (!c || !state.targets[red] || !term) throw Error("missing_query");
  return candidate(c,term,reason,dailyGrant);
}

async function learn(db: PoolClient, row: Context, state: State) {
  // Accepted, unreviewed imports are the durable queue. Commit the pending
  // probe and source_reviewed_at together, including after a worker restart.
  const batches = await db.query<{ run: string; batch: string; network: Network; grant_id:string|null }>(
    `SELECT r.id run,b.id batch,coalesce(r.source_step->>'network',c.project_ref) network,r.daily_grant grant_id
  FROM signal_connector_runs r JOIN import_batches b ON b.workspace_id=r.workspace_id AND b.connector_run_id=r.id
  JOIN signal_connector_connections c ON c.id=r.connection_id AND c.workspace_id=r.workspace_id
  JOIN signal_source_plans p ON p.revision_id=c.source_revision_id AND p.workspace_id=r.workspace_id
  WHERE r.workspace_id=$1 AND c.source_revision_id=$2 AND r.status='accepted' AND r.source_reviewed_at IS NULL
   AND (r.source_revision_id=$2 OR (r.source_revision_id IS NULL AND r.mode='incremental' AND r.created_at>=p.created_at
     AND r.automatic AND r.daily_grant=c.daily_grant AND r.daily_plan->>'revision'=$2::text
     AND r.daily_grant=(SELECT id FROM signal_ingestion_changes i WHERE i.workspace_id=r.workspace_id ORDER BY id DESC LIMIT 1)
     AND EXISTS(SELECT FROM signal_ingestion_changes i WHERE i.id=r.daily_grant AND i.enabled)))
   -- Pending projections must not occupy all ten slots ahead of ready batches.
   AND NOT EXISTS (
     SELECT FROM (SELECT id FROM mentions WHERE workspace_id=r.workspace_id AND source_file_id=b.id
       AND canonical_mention_id=id AND inclusion_status='included' ORDER BY id LIMIT 1500) sample
     HAVING count(*)>0 AND NOT bool_or(EXISTS(SELECT FROM signal_studio_roots facts
       WHERE facts.workspace_id=r.workspace_id AND facts.root_id=sample.id
         AND facts.metrics AND facts.evidence AND facts.text_valid AND facts.category_focus<>'undetermined')))
  ORDER BY r.created_at LIMIT 10 FOR UPDATE OF r SKIP LOCKED`,
    [row.workspace, row.revision_id],
  );
  let lexicon:string[]|undefined;
  for (const b of batches.rows) {
    const c = state.channels.find((ch) => ch.network === b.network);
    if (!c || !state.targets[b.network]?.verified) {
      await db.query("UPDATE signal_connector_runs SET source_reviewed_at=now() WHERE workspace_id=$1 AND id=$2", [
        row.workspace,
        b.run,
      ]);
      continue;
    }
    const evidence = (
      await db.query<{ text: string; relevance: string | null; recent: boolean; focus:string|null;language:string|null }>(
        `WITH sample AS (
   (SELECT id,text_clean,language,true recent FROM mentions WHERE workspace_id=$1 AND canonical_mention_id=id
     AND source_file_id=$2 AND inclusion_status='included' ORDER BY id LIMIT 1500)
    UNION ALL
   (SELECT id,text_clean,language,false FROM mentions WHERE workspace_id=$1 AND canonical_mention_id=id
     AND source_file_id<>$2 AND inclusion_status='included' ORDER BY published_at DESC,id LIMIT 1500))
   SELECT left(s.text_clean,2000) AS text,s.recent,s.language,f.relevance,
     CASE WHEN facts.metrics AND facts.evidence AND facts.text_valid THEN facts.category_focus END focus
   FROM sample s
   LEFT JOIN signal_studio_roots facts ON facts.workspace_id=$1 AND facts.root_id=s.id
   LEFT JOIN signal_mention_facets_current_v1 f ON f.workspace_id=$1 AND f.root_id=s.id AND NOT f.requires_context_review`,
        [row.workspace, b.batch],
      )
    ).rows;
    // The import often finishes before classification. Leave it in the
    // durable queue until the current projection contains usable labels.
    const recent=evidence.filter(item=>item.recent);
    if(recent.length && !recent.some(item=>item.focus && item.focus!=="undetermined")) continue;
    lexicon ??= (await loadMassLabelingStudyPolicyWithClientV1(db,row.workspace)).lexicon_terms;
    const suggestions=fuentes__vocabulario(state,{network:c.network,evidence,terms:latest(c).terms,lexicon});
    for (const item of suggestions[c.network]!.include) {
      if (fuentes__probar(state,c.network,item.term,"cooccurrence " + item.hits + "/" + item.background+" focus-v1",b.grant_id ?? undefined)) break;
    }
    await db.query(`UPDATE signal_connector_runs SET source_reviewed_at=now() WHERE id=$1 AND workspace_id=$2`, [
      b.run,
      row.workspace,
    ]);
  }
}

async function checked(db: PoolClient, s: Scope, mode: "read" | "panel" = "read") {
  const row = await approvedSourceContext(db, s, mode);
  if (
    !row ||
    row.workspace !== s.workspace ||
    row.organization !== s.organization ||
    !(await businessFeature(db, "connectors", s.organization))
  )
    throw new ConnectorUnavailable();
  return row;
}

function invalidCollection(error: unknown) {
  return error instanceof Error && ["invalid_collection", "invalid_term", "invalid_hashtag"].includes(error.message);
}

// Revisit even approvals made before a wait reason was recorded or where
// SentiOne was prepared in the meantime. Never revive a cancelled plan.
async function recoverApprovals(pool: Database) {
  const pending = await pool.query<Omit<Approval, "actor">>(`
    SELECT e.id engagement,e.brand_id brand,e.approved_revision revision
    FROM brand_engagements e JOIN brand_engagement_brief_revisions r ON r.engagement_id=e.id AND r.revision=e.approved_revision
    JOIN brand_onboarding_conversations c ON c.engagement_id=e.id AND c.brand_id=e.brand_id AND c.status<>'discarded'
    JOIN onboarding_agent_sessions j ON j.conversation_id=c.id
    JOIN brands b ON b.id=e.brand_id AND b.status='active'
    WHERE e.status='approved'
      AND coalesce((SELECT enabled FROM noisia_features WHERE feature='connectors'
        AND (organization_id=b.organization_id OR organization_id IS NULL)
        ORDER BY organization_id NULLS LAST LIMIT 1),$1)
      AND NOT EXISTS(SELECT FROM brand_engagement_brief_revisions later
      WHERE later.engagement_id=e.id AND later.revision>r.revision)
      AND NOT EXISTS(SELECT FROM signal_source_plans p WHERE p.revision_id=r.id)
      AND NOT EXISTS(SELECT FROM brand_engagements newer WHERE newer.brand_id=e.brand_id AND newer.status='approved'
        AND (newer.approved_at,newer.id)>(e.approved_at,e.id))
      AND EXISTS(SELECT FROM signal_workspaces w WHERE w.brand_id=b.id AND w.organization_id=b.organization_id AND w.status='active')
    ORDER BY j.journal#>>'{sourceWait,attempted}' NULLS FIRST,e.approved_at LIMIT 8`, [defaultEnabled("connectors")]);
  for (const scope of pending.rows) {
    let reason = "pending";
    try {
      const ready = await tx(pool, async (db) => {
        await db.query("SET LOCAL lock_timeout='250ms'");
        const locked = await db.query(
          `SELECT FROM brand_engagements e WHERE id=$1 AND brand_id=$2
          AND status='approved' AND approved_revision=$3 FOR UPDATE SKIP LOCKED`,
          [scope.engagement, scope.brand, scope.revision],
        );
        if (!locked.rowCount) return true; // An editor owns this approval.
        return startBriefSources(db, scope, true);
      });
      if (ready) continue;
    } catch (error) {
      if (invalidCollection(error)) reason = "invalidCollection";
      console.warn("approved_source_preparation_pending");
    }
    // Rotate even a false result after commit or rollback. Preserve the specific
    // reason already recorded for this revision by the preparation step.
    await pool.query(
        `WITH retry AS (
        SELECT j.conversation_id,r.id FROM onboarding_agent_sessions j
        JOIN brand_onboarding_conversations c ON c.id=j.conversation_id AND c.status<>'discarded'
        JOIN brand_engagements e ON e.id=c.engagement_id AND e.brand_id=c.brand_id
        JOIN brand_engagement_brief_revisions r ON r.engagement_id=e.id AND r.revision=e.approved_revision
        WHERE e.id=$1 AND e.brand_id=$2 AND e.approved_revision=$3 AND e.status='approved'
          AND NOT EXISTS(SELECT FROM signal_source_plans WHERE revision_id=r.id)
        FOR UPDATE OF j SKIP LOCKED)
        UPDATE onboarding_agent_sessions j SET journal=jsonb_set(journal,'{sourceWait}',
          jsonb_build_object('revision',retry.id::text,'reason',
            CASE WHEN $4::text='pending' AND j.journal#>>'{sourceWait,revision}'=retry.id::text
              THEN coalesce(j.journal#>>'{sourceWait,reason}',$4) ELSE $4 END,'attempted',clock_timestamp()))
        FROM retry WHERE j.conversation_id=retry.conversation_id`,
      [scope.engagement, scope.brand, scope.revision, reason],
    );
  }
}

export async function advanceSourcePlans(
  pool: Database,
  admit?: typeof import("./signal-workspace-numeric-producer").admitSignalWorkspaceNumericUpdateV1,
) {
  if (!traffic() || process.env.NOISIA_AGENT_SOURCES_ENABLED !== "true") return;
  await recoverApprovals(pool);
  const due = await pool.query<Scope>(`WITH due AS (SELECT workspace_id,revision_id FROM signal_source_plans
   WHERE NOT state?'cancelled' AND next_check<=now() AND EXISTS (
     SELECT 1 FROM brand_engagement_brief_revisions current_brief JOIN brand_engagements active ON active.id=current_brief.engagement_id
     WHERE current_brief.id=signal_source_plans.revision_id AND active.status='approved' AND active.approved_revision=current_brief.revision)
   ORDER BY next_check LIMIT 8 FOR NO KEY UPDATE SKIP LOCKED)
 UPDATE signal_source_plans p SET next_check=now()+interval '1 minute'
 FROM due JOIN brand_engagement_brief_revisions rev ON rev.id=due.revision_id
 JOIN brand_engagements e ON e.id=rev.engagement_id JOIN signal_workspaces w ON w.id=due.workspace_id AND w.brand_id=e.brand_id
 WHERE p.workspace_id=due.workspace_id AND p.revision_id=due.revision_id AND e.status='approved' AND e.approved_revision=rev.revision
 RETURNING p.actor_id actor,w.id workspace,w.organization_id organization,e.id engagement,e.brand_id brand,rev.revision`);
  for (const s of due.rows) {
    try {
      if (process.env.NOISIA_WORKSPACE_NUMERIC_PRODUCER_ENABLED === "true") {
        const revision = await tx(pool, async (db) => {
          const row = await checked(db, s);
          const locked = await load(db, row);
          if (!locked || locked.actor_id !== s.actor) return null;
          const { ensureSourceCategory } = await import("./source-provision");
          await ensureSourceCategory(db, row.workspace, s.brand, row.organization);
          return row.revision_id;
        });
        if (!revision) continue;
        const { advanceSourceProcessing } = await import("./source-processing");
        await advanceSourceProcessing(pool, s.workspace, s.actor, revision, admit);
      }
      await tx(pool, async (db) => {
        const row = await checked(db, s);
        const { lockSourceWork, lockSourceAccounts } = await import("./source-provision");
        await lockSourceWork(db, s.workspace);
        const saved = await load(db, row);
        if (!saved || saved.actor_id !== s.actor) return;
        const { state } = saved;
        // A later manual publication wins until another brief is approved.
        const previous = state.planVersion ?? Object.values(state.targets)[0]?.version;
        state.planVersion = previous;
        const current = (
          await db.query(
            "SELECT plan_version,created_by_user_id FROM signal_acquisition_plans WHERE workspace_id=$1 AND status='current'",
            [s.workspace],
          )
        ).rows[0];
        if (current && previous && current.plan_version !== previous && current.created_by_user_id !== sourceActor) {
          state.issue = "edited";
          state.targets = {};
          await save(db, row, state);
          return;
        }
        if (state.issue === "edited") return;
        state.targets = await currentTargets(db, row, state);
        const missing = state.channels.filter((c) => !state.targets[c.network]).map((c) => c.network);
        if (current && current.plan_version === previous && missing.length) {
          await lockSourceAccounts(db, s.workspace);
          await bindSources(db, row.workspace, row.revision_id, missing);
          state.targets = await currentTargets(db, row, state);
        }
        const runs = await history(db, row);
        for(const channel of state.channels) channel.pending=channel.pending.filter(item=>
          !item.reason.startsWith("cooccurrence ") || item.reason.endsWith(" focus-v1"));
        if (state.channels.some(c=>c.pending.some(item=>item.dailyGrant))) {
          const grant=(await db.query("SELECT id,enabled FROM signal_ingestion_changes WHERE workspace_id=$1 ORDER BY id DESC LIMIT 1",[row.workspace])).rows[0];
          for (const c of state.channels) c.pending=c.pending.filter(item=>!item.dailyGrant || (grant?.enabled && item.dailyGrant===grant.id));
        }
        const sampling = runs.some(
          (r) => r.step.probe === "initial" && ["queued", "sending", "waiting"].includes(r.status) && !r.summary,
        );
        for (const run of runs) {
          // Maps can exhaust its review route after a successful place lookup,
          // before there is a sample to decide. Release that pending term too.
          const exhausted = (run.status === "partial" && run.reason === "incomplete") ||
            (run.status === "failed" && (run.reason === "provider_exhausted" || (run.step.retry ?? 0) >= 3));
          if (exhausted && run.step.probe === "candidate") {
            const channel = state.channels.find((ch) => ch.network === run.step.network)!;
            if (channel?.pending.some((p) => p.term === run.step.term))
              decide(channel, { fresh: 0, relevant: 0, texts: [] }, run.step.term);
          }
          if (run.reason !== "sample_review" || !run.summary || sampling) continue;
          const c = state.channels.find((ch) => ch.network === run.step.network)!;
          if (!c) continue;
          const trial = run.step.probe === "candidate";
          const stale = trial && !c.pending.some((p) => p.term === run.step.term);
          const action = stale ? "reject" : decide(c, run.summary, trial ? run.step.term : undefined, run.step.reason,run.step.version);
          await releaseSourceProbe(db, s, row.revision_id, run.id, action !== "continue");
        }
        await learn(db, row, state);
        await dispatch(db, row, s.actor, state, await history(db, row));
        await save(db, row, state);
      });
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
  else if (input.consulta) {
    c.pending=c.pending.filter(item=>!item.reason.startsWith("cooccurrence "));
    candidate(c, input.consulta, input.motivo);
  }
  else throw Error("invalid_adjustment");
}
function projection(state: State) {
  return state.channels.map((c) => ({
    network: c.network,
    versions: c.versions,
    recipe: latest(c).backup ? (catalog[c.network] as { fallback?: string }).fallback : catalog[c.network].primary,
    comments: catalog[c.network].comments ? state.comments : undefined,
    connected: !!state.targets[c.network]?.verified,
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
    const state = saved?.state ?? (await propose(db, row, name === "fuentes__lanzar" || name === "fuentes__probar"));
    if (name === "fuentes__catalogo") return { catalog, plan: projection(state), windows: state.windows };
    if (name === "fuentes__vocabulario") return fuentes__vocabulario(state);
    if (name === "fuentes__ajustar") {
      if (!saved || !input || !("version" in input)) throw Error("missing_plan");
      adjust(state, input);
      await save(db, row, state);
    } else if (name === "fuentes__probar" || name === "fuentes__lanzar") {
      if (!saved && !(await launch(db, row, state))) return { estado: "sin_conexion", plan: projection(state) };
      if (input) {
        if (fuentes__probar(state,input.red,input.consulta ?? "","sample")) await save(db,row,state);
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

type Activity = {
  network:Network; status:string; reason:string|null; retry:boolean; duplicates:boolean;
  from_at:Date; until_at:Date;
};
function networkProgress(connected:boolean, count:number, current?:Activity) {
  if(!connected) return "unavailable";
  if(!current) return "collecting";
  const {status,reason,retry,duplicates}=current;
  if(status==="reconciliation_required") return "review";
  if(reason==="format_fault") return "formatFault";
  if(reason==="recover") return "recover";
  if(status==="paused_budget") return "paused";
  if(status==="partial" || reason==="incomplete") return "partial";
  if(status==="failed") return count?"partial":"failed";
  if(status==="accepted" || status==="empty") return duplicates?"duplicates":count?"received":"empty";
  if(reason==="backup") return "backup";
  if(reason==="service") return "service";
  if(retry || ["server","rate","resume_segment","next_segment"].includes(reason??"")) return "retry";
  return "collecting";
}

export async function sourcePanel(pool: Database, workspace: string, actor: string) {
  return tx(pool, async (db) => {
    const s = (
      await db.query<Scope>(
        `SELECT w.id workspace,w.organization_id organization,e.brand_id brand,
   rev.engagement_id engagement,rev.revision,$2::uuid actor FROM signal_workspaces w
   JOIN brand_engagements e ON w.brand_id=e.brand_id AND e.status='approved'
   JOIN brand_engagement_brief_revisions rev ON rev.engagement_id=e.id AND e.approved_revision=rev.revision
   WHERE w.id=$1 ORDER BY e.approved_at DESC,e.id DESC LIMIT 1`,
        [workspace, actor],
      )
    ).rows[0];
    if (!s) return null;
    const row = await checked(db, s, "panel");
    const saved = await load(db, row, true);
    const state = saved?.state ?? (await propose(db, row, false));
    const resume_version = saved?.resume_version ?? 0;
    // Re-read the draft, since publishing or discarding it does not update the
    // preparation journal. A newer service plan may already be running.
    const draft = (await db.query<{plan_version:number}>(
      "SELECT plan_version FROM signal_acquisition_plans WHERE workspace_id=$1 AND status='draft'",
      [workspace],
    )).rows[0];
    if (!saved) {
      const wait = await db.query(
        `SELECT journal#>>'{sourceWait,reason}' reason,
          EXISTS (SELECT FROM signal_source_plans WHERE workspace_id=$3 AND state->>'cancelled'='superseded') replaced
         FROM onboarding_agent_sessions
         WHERE conversation_id=$1 AND journal#>>'{sourceWait,revision}'=$2`,
        [row.conversation, row.revision_id, workspace],
      );
      state.replaced = !!wait.rows[0]?.replaced;
      const reason = wait.rows[0]?.reason;
      state.issue ??= reason === "draft" || reason === "draftBlocked"
        ? (draft ? "draftBlocked" : "pending")
        : reason ?? "pending";
    }
    const daily = (
      await db.query<{ network: Network; day: string; count: number }>(
        `SELECT coalesce(r.source_step->>'network',c.project_ref) network,
    to_char(m.published_at AT TIME ZONE $3,'YYYY-MM-DD') AS "day",count(*)::int AS count
    FROM signal_connector_runs r JOIN import_batches b ON b.workspace_id=r.workspace_id AND b.connector_run_id=r.id
    JOIN signal_connector_connections c ON c.workspace_id=r.workspace_id AND c.id=r.connection_id
    JOIN mentions m ON m.workspace_id=b.workspace_id AND m.source_file_id=b.id AND m.canonical_mention_id=m.id
    WHERE r.workspace_id=$1 AND (r.source_revision_id=$2 OR (c.source_revision_id=$2 AND r.daily_plan IS NOT NULL))
      AND b.status='completed' AND b.source_system='monid'
    GROUP BY 1,2 ORDER BY 2 DESC`,
        [workspace, row.revision_id, row.zone],
      )
    ).rows;
    // Do not let a failed search for an older term override the latest
    // capture. Keep historical incomplete windows in the detail below.
    const current = (await db.query<Activity>(`
      SELECT DISTINCT ON (c.project_ref) c.project_ref network,r.status,r.reason,r.from_at,r.until_at,
        coalesce((r.source_step->>'retry')::int,0)>0 retry,
        coalesce((b.record_count>0 AND b.record_count=b.duplicate_count),
          (r.source_summary->>'raw')::int>0 AND (r.source_summary->>'fresh')::int=0,false) duplicates
      FROM signal_connector_runs r JOIN signal_connector_connections c
        ON c.workspace_id=r.workspace_id AND c.id=r.connection_id
      LEFT JOIN import_batches b ON b.workspace_id=r.workspace_id AND b.connector_run_id=r.id AND b.status='completed'
      WHERE r.workspace_id=$1 AND (r.source_revision_id=$2 OR (c.source_revision_id=$2 AND r.daily_plan IS NOT NULL))
        AND r.reason IS DISTINCT FROM 'sample_rejected'
      ORDER BY c.project_ref,(r.status NOT IN ('accepted','empty','partial','failed')) DESC,
        r.created_at DESC,coalesce((r.source_step->>'retry')::int,0) DESC,r.id DESC`,[workspace,row.revision_id])).rows;
    // Project only team-facing counts. A pending import has no final split yet.
    const captures=(await db.query<{
      network:string;term:string;from:Date;until:Date;language:string|null;requested:number;received:number;
      matches:number|null;fresh:number|null;duplicates:number|null;
    }>(`SELECT c.project_ref network,coalesce(r.source_step->>'term',r.daily_plan->'terms'->>(e.key::int)) term,
      r.from_at "from",r.until_at until,coalesce(e.value->>'language',r.source_step->>'language') language,
      CASE WHEN r.source_step IS NOT NULL THEN
        (SELECT coalesce(sum(a.requests),0)::int FROM signal_connector_attempts a WHERE a.run_id=r.id AND a.workspace_id=r.workspace_id)
        ELSE (e.value->>'requested')::int END requested,
      CASE WHEN r.source_step IS NOT NULL AND b.id IS NOT NULL THEN b.record_count ELSE (e.value->>'received')::int END received,
      CASE WHEN r.daily_plan IS NOT NULL OR b.id IS NULL OR b.record_count=(e.value->>'received')::int
        THEN (e.value->>'matches')::int END matches,
      CASE WHEN r.status='empty' THEN 0 WHEN r.daily_plan IS NULL THEN b.included_count ELSE (e.value->>'fresh')::int END fresh,
      CASE WHEN r.status='empty' THEN 0 WHEN r.daily_plan IS NULL THEN b.duplicate_count ELSE (e.value->>'duplicates')::int END duplicates
      FROM signal_connector_runs r JOIN signal_connector_connections c ON c.workspace_id=r.workspace_id AND c.id=r.connection_id
      LEFT JOIN import_batches b ON b.workspace_id=r.workspace_id AND b.connector_run_id=r.id AND b.status='completed'
      -- Before term counters, a historical batch still identifies its one term.
      -- Do not infer a split for a multi-term daily import.
      CROSS JOIN LATERAL jsonb_each(CASE WHEN r.source_step IS NOT NULL AND b.id IS NOT NULL AND r.term_counts='{}'
        THEN '{"0":{}}'::jsonb ELSE r.term_counts END) e
      WHERE r.workspace_id=$1 AND (r.source_revision_id=$2 OR r.daily_plan->>'revision'=$2::uuid::text)
        AND (r.source_expiry IS NULL OR r.source_expiry>now())
      ORDER BY r.created_at DESC,r.id,e.key::int`,[workspace,row.revision_id])).rows;
    const all = await history(db, row);
    const paused = all.some(
      (r) =>
        r.status === "paused_budget" &&
        (r.reason === "source_limit" || r.reason === "ceiling" || r.reason === "over_reservation"),
    );
    const latestRuns = new Map<string, Capture>();
    for (const r of all) {
      if (r.reason === "sample_rejected") continue;
      const activity=current.find(item=>item.network===r.step.network);
      if(r.status==="failed" && r.reason==="scope" && activity && activity.status!=="failed") continue;
      const { network, term, from, backup } = r.step;
      latestRuns.set(JSON.stringify([network, term, from, backup]), r);
    }
    const runs = [...latestRuns.values()].map((r) => ({
      until: r.step.until,
      network: r.step.network,
      term: r.step.term,
      from: r.step.from,
      status: r.reason === "sample_review" ? "sample" : r.status,
    }));
    return {
      scope: s,
      view: {
        captures,
        issue: state.issue ?? null,
        mapsScope: current.some(r=>r.network==="maps" && r.status==="failed" && r.reason==="scope"),
        draftPreserved: !!draft && !!saved && draft.plan_version < (state.planVersion ?? 0),
        slotNotice: !!state.slotNotice,
        replaced: !!state.replaced,
        review: all
          .filter((r) => r.status === "reconciliation_required")
          .map((r) => ({ id: r.id, network: r.step.network, retryable: r.retryable })),
        continueGrant: paused ? resume_version : null,
        revision: row.revision_id,
        channels: projection(state).map(({network,connected,versions,comments,pending})=>{
          const count=daily.reduce((n,d)=>n+(d.network===network?d.count:0),0);
          const activity=current.find(r=>r.network===network);
          const progress=networkProgress(connected,count,activity);
          const incomplete=activity && progress==="partial" ?
            {from:activity.from_at.toISOString(),until:activity.until_at.toISOString()}:null;
          return {network,connected,versions,comments,pending,progress,incomplete};
        }),
        windows: state.windows,
        gaps: await openConnectorGaps(db,workspace,row.revision_id),
        daily,
        runs,
      },
    };
  });
}

export async function continueSourcePlan(pool: Database, s: Scope, revision: string, version: number) {
  return tx(pool, async (db) => {
    const row = await checked(db, s);
    const plan = await load(db, row);
    if (!traffic() || row.revision_id !== revision || plan?.resume_version !== version)
      throw new ConnectorUnavailable();
    const resumed = await db.query<{ reason: string }>(
      `WITH paused AS (
      SELECT r.id,r.reason,a.tranche_micro_usd FROM signal_connector_runs r
      JOIN signal_connector_connections c ON c.workspace_id=r.workspace_id AND c.id=r.connection_id
      JOIN signal_connector_accounts a ON a.id=c.account_id
      WHERE r.workspace_id=$1 AND r.source_revision_id=$2 AND r.status='paused_budget'
        AND r.reason IN ('source_limit','ceiling','over_reservation') AND r.actor_id=$3 AND c.source_revision_id=$2
      FOR UPDATE OF r)
      UPDATE signal_connector_runs r SET status='queued',due_at=now(),generation=generation+1,reason=NULL,
        tranche=tranche+CASE WHEN p.reason IN ('ceiling','over_reservation') THEN 1 ELSE 0 END,
        ceiling=ceiling+CASE WHEN p.reason IN ('ceiling','over_reservation') THEN p.tranche_micro_usd ELSE 0 END
      FROM paused p WHERE r.id=p.id RETURNING p.reason`,
      [s.workspace, revision, sourceActor],
    );
    if (!resumed.rowCount) throw new ConnectorUnavailable();
    await db.query(
      `UPDATE signal_source_plans SET resume_version=resume_version+1,grants=grants+$3::int
      WHERE workspace_id=$1 AND revision_id=$2`,
      [s.workspace, revision, resumed.rows.some((r) => r.reason === "source_limit") ? 1 : 0],
    );
  });
}
