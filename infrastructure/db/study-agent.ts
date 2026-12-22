import { layerRows, legacyLayers, legacyRevision, saveRevision } from "./study-book/style-layers";
import {createHash} from "node:crypto";
import type { Pool, PoolClient } from "pg";
import {
  SIGNAL_STUDY_AGENT_TEMPLATE_V1 as recipe,
  signalStudyCutRulesV1,
  signalStudyCutMarketOfRequestV1,
  validateSignalStudyCountriesV1,
} from "@noisia/query-engine";
import { readSignalStudyStanceV1 } from "./signal-study-stance";
import type { PublicationScope } from "./study-publication";
import { authorized } from "./study-revisions";
import { businessFeature } from "./noisia-features";
import { signalListeningInternalsV1 as listening } from "./signal-listening-configuration";
import { approvedSourceContext } from "./agent-sources";
import { surveyComparison } from "./agent-survey-batches";

type Database = Pick<Pool, "connect" | "query">;
type Scope = PublicationScope & { linkDigest?: string;skill?:"questions"|"connectors"; source?: {engagement:string;revision:number;chat?:boolean} };

async function scoped<T>(pool: Database, s: Scope, run: (db: PoolClient) => Promise<T>, lock=true) {
  const db = await pool.connect();
  try {
    await db.query("BEGIN");
    if (!(await authorized(db, s, false, lock)) || !(await businessFeature(db, s.skill??"studies", s.organization)))
      throw Error("study_forbidden");
    if (s.skill === "connectors" && (!s.team || !s.source || !(await authorized(db,s,true))))
      throw Error("source_access_denied");
    if (!s.team && s.skill!=="questions") {
      const allowed = await db.query(
        `SELECT FROM study_example_links l
        JOIN study_example_publications p ON p.id=l.publication_id
        JOIN user_brand_access a ON a.id=l.access_id AND a.user_id=l.recipient_id
          AND a.revoked_at IS NULL AND a.granted_at=l.granted_at AND a.brand_id=p.brand_id
        WHERE p.workspace_id=$1 AND p.organization_id=$2 AND p.brand_id=$3
          AND l.recipient_id=$4 AND l.digest=$5 AND p.withdrawn_at IS NULL AND l.revoked_at IS NULL
          AND l.expires_at>clock_timestamp() FOR SHARE OF p,l,a`,
        [s.workspace, s.organization, s.brand, s.actor, s.linkDigest],
      );
      if (!allowed.rowCount) throw Error("study_forbidden");
    }
    const result = await run(db);
    await db.query("COMMIT");
    return result;
  } catch (error) {
    await db.query("ROLLBACK");
    throw error;
  } finally {
    db.release();
  }
}

export function studyJournal(pool: Database, s: Scope, thread: string) {
  // Sources contain only a typed proposal. This is the sole shared skill.
  // A caller-selected thread cannot grant access to another operator's chat.
  const shared=s.skill==="connectors" && !!s.source && thread===createHash("sha256")
    .update(JSON.stringify(["approved-sources",s.brand,s.source.engagement,s.source.revision])).digest("hex");
  const args = [s.workspace, s.organization, s.brand, s.actor, thread,s.skill??"studies"];
  return {
    async clock() {
      const { rows } = await pool.query("SELECT floor(extract(epoch FROM clock_timestamp())*1000)::bigint AS now_ms");
      const value = Number(rows[0]?.now_ms);
      if (!Number.isSafeInteger(value)) throw Error("clock_unavailable");
      return value;
    },
    authorizeMutation: () => scoped(pool,s,async db=>{
      if(!s.team || !await authorized(db,s,true))throw Error("study_forbidden");
    }),
    authorize: () => scoped(pool, s, async () => {}),
    read: () =>
      scoped(pool, s, async (db) => {
        if((shared || s.source?.chat) && s.source){
          const approval=await approvedSourceContext(db,{...s.source,brand:s.brand,actor:s.actor},"read");
          if(!approval || approval.workspace!==s.workspace || approval.organization!==s.organization)
            throw Error("source_approval_changed");
        }
        const row = (
          await db.query(
            `SELECT revision::text,journal FROM study_agent_sessions
        WHERE workspace_id=$1 AND organization_id=$2 AND brand_id=$3 AND (actor_id=$4 OR $7::boolean) AND thread=$5 AND feature=$6`,
            [...args,shared],
          )
        ).rows[0];
        return { revision: String(row?.revision ?? 0), data: row?.journal as unknown };
      }),
    save: (revision: string, data: unknown, remote: string | null) =>
      scoped(pool, s, async (db) => {
        if (s.skill === "connectors" && s.source) {
          // The approval row serializes contenders, including two different
          // operators. Keep this claim beyond the seven-day session lifetime.
          const approval = await approvedSourceContext(db, { ...s.source, brand:s.brand, actor:s.actor },s.source.chat?"read":"prepare");
          if (!approval || approval.workspace !== s.workspace || approval.organization !== s.organization)
            throw Error("source_approval_changed");
          if(shared && revision!=="0"){
            // Keep the remote session and its original ceiling. Hand off the
            // actor only if the exact previously observed revision still wins.
            const updated=await db.query(`UPDATE study_agent_sessions SET actor_id=$4,
              revision=revision+1,journal=$8::jsonb,remote_id=$9,updated_at=clock_timestamp()
              WHERE workspace_id=$1 AND organization_id=$2 AND brand_id=$3 AND thread=$5 AND feature=$6
              AND revision=$7 AND (remote_id IS NULL OR remote_id=$9) RETURNING revision::text`,
              [...args,revision,JSON.stringify(data),remote]);
            if(updated.rowCount!==1)throw Error("study_session_changed");
            return String(updated.rows[0].revision);
          }
          if (!s.source.chat && revision === "0") {
            const claim = await db.query(`UPDATE onboarding_agent_sessions
              SET journal=jsonb_set(journal,'{sourceClaim}',to_jsonb($2::int)), revision=revision+1
              WHERE conversation_id=$1 AND (journal->>'sourceClaim')::int IS DISTINCT FROM $2::int`,
              [approval.conversation,s.source.revision]);
            if (!claim.rowCount) throw Error("source_already_claimed");
          }
        }
        const row = (
          await db.query(
            `INSERT INTO study_agent_sessions AS j
        (workspace_id,organization_id,brand_id,actor_id,thread,feature,revision,journal,remote_id)
        SELECT $1,$2,$3,$4,$5,$6,1,$8::jsonb,$9 WHERE $7::bigint=0 OR EXISTS(
          SELECT FROM study_agent_sessions WHERE workspace_id=$1 AND organization_id=$2 AND brand_id=$3
          AND actor_id=$4 AND thread=$5 AND feature=$6 AND revision=$7)
        ON CONFLICT(workspace_id,organization_id,brand_id,actor_id,thread)
        DO UPDATE SET revision=j.revision+1,journal=excluded.journal,remote_id=excluded.remote_id,updated_at=clock_timestamp()
        WHERE j.feature=$6 AND j.revision=$7 AND (j.remote_id IS NULL OR j.remote_id=excluded.remote_id)
        RETURNING revision::text`,
            [...args, revision, JSON.stringify(data), remote],
          )
        ).rows[0];
        if (!row) throw Error("study_session_changed");
        return String(row.revision);
      }),
    async orphan(remote: string) {
      await pool.query(
        "INSERT INTO onboarding_agent_deletions(remote_id) VALUES($1) ON CONFLICT DO NOTHING",
        [remote],
      );
    },
  };
}

// Bounded cleanup. Reuse the existing durable provider deletion queue.
export async function expireStudySessions(pool: Database) {
  await pool.query(`WITH expired AS (
    DELETE FROM study_agent_sessions WHERE ctid IN (SELECT ctid FROM study_agent_sessions
      WHERE updated_at<now()-interval '7 days' ORDER BY updated_at LIMIT 32 FOR UPDATE SKIP LOCKED)
    RETURNING remote_id,organization_id,updated_at,journal,feature),
    settled AS (
      INSERT INTO study_agent_receipts(session_digest,organization_id,cents,settled_at,feature)
      SELECT sha256(convert_to(remote_id,'UTF8')),organization_id,
        coalesce(charge.cents,0)+coalesce((journal->>'reviewSpent')::numeric,0)/10000,updated_at,feature
      FROM expired CROSS JOIN LATERAL (
        SELECT max(v::numeric) cents FROM jsonb_each_text(journal->'receipts') x(k,v)
        WHERE v ~ '^[0-9]+$'
      ) charge WHERE remote_id IS NOT NULL AND (charge.cents IS NOT NULL OR (journal->>'reviewSpent')::numeric>0)
      ON CONFLICT DO NOTHING)
    INSERT INTO onboarding_agent_deletions(remote_id) SELECT remote_id FROM expired
      WHERE remote_id IS NOT NULL ON CONFLICT DO NOTHING`);
}

export function studyAgentContext(pool: Database, s: PublicationScope) {
  return scoped(pool, s, async (db) => {
    if (!s.team) throw Error("study_forbidden");
    const map = await listening.population(db, s.workspace);
    if (!map) throw Error("study_unavailable");
    const brand = (
      await db.query("SELECT name, countries FROM brands WHERE id=$1 AND organization_id=$2", [
        s.brand,
        s.organization,
      ])
    ).rows[0];
    const layers = legacyLayers(await layerRows(db, {
      organizationId: s.organization, brandId: s.brand, actorId: s.actor,
    }));
    // Reuse only a cut the guided study would actually freeze today.
    // A changed lexicon, country set or stance changes both the search and quote.
    const { configuration, configuration_digest, policy_revision } = await listening.compose(db, s.workspace);
    const position =
      recipe.position_direction &&
      (await readSignalStudyStanceV1(db, s.workspace)).stance_kind === "position";
    const rule = recipe.rules.cut.market;
    const cut = {
      ...signalStudyCutRulesV1(recipe.rules.cut, false),
      start_at: null,
      end_at: null,
      ...(position ? { stance: "position" } : {}),
      ...(rule
        ? {
            market: signalStudyCutMarketOfRequestV1(
              rule,
              null,
              validateSignalStudyCountriesV1(brand.countries ?? []),
            ),
          }
        : {}),
    };
    // An editorial choice does not change which mentions were measured.
    // Reuse the original record (and its language), including pre-language cuts.
    const studies = (
      await db.query<{
        id: string;
        subject: { name: string };
        brief: string;
        revision: number;
        status: string;
        discarded: boolean;
      }>(
        `
      SELECT s.id,s.subject,e.id brief,l.brief_revision revision,s.status,s.receipt ? 'discarded' AS discarded FROM signal_studies s
      JOIN signal_listening_configurations c ON c.id=s.configuration_id AND c.workspace_id=s.workspace_id
      JOIN brand_engagement_studies l ON l.study_id=s.id
      JOIN brand_engagements e ON e.id=l.engagement_id AND e.brand_id=$2 AND e.status<>'archived'
      WHERE s.workspace_id=$1 AND s.base_map_id=$3 AND s.methodology ? 'author'
        AND (s.cut - 'language')=$4::jsonb AND s.lexicon_revision=$5 AND c.configuration_digest=$6
        AND s.methodology->>'version'=$7 AND s.methodology->>'key'=$8
      ORDER BY s.created_at DESC,s.id`,
        [
          s.workspace,
          s.brand,
          map.map_id,
          JSON.stringify(cut),
          policy_revision,
          configuration_digest,
          recipe.version,
          recipe.key,
        ],
      )
    ).rows;
    return {
      map: map.map_id,
      brand: String(brand.name),
      layers,
      studies,
      category: configuration.category,
      identity: [map.map_id, cut, policy_revision, configuration_digest],
    };
  });
}

// Only the aggregate leaves this transaction. Never return the survey rows
// or their denominator to a model or include them in the client snapshot.
export async function studySurvey(pool: Database, s: PublicationScope, batch?: string) {
  return scoped(pool, s, async (db) => {
    if (!s.team) throw Error("study_forbidden");
    const rows = (
      await db.query<{ batch_key: string }>(
        `SELECT batch_key FROM agent_survey_batches
      WHERE organization_id=$1 AND brand_id=$2 AND workspace_id=$3 AND payload->>'state'='ready'
      AND ($4::text IS NULL OR batch_key=$4) LIMIT 2`,
        [s.organization, s.brand, s.workspace, batch ?? null],
      )
    ).rows;
    if (rows.length !== 1) throw Error("survey_ambiguous");
    const key = rows[0]!.batch_key;
    return surveyComparison(db, s, key);
  });
}

// The reader never extends a budget. A team member releases just the pause
// currently visible to them. The next ordinary question consumes that grant.
export function clientPause(pool: Database, s: PublicationScope & {skill?:"questions"}, release?: string) {
  return scoped(pool, s, async (db) => {
    if (!s.team || !(await authorized(db, s, true, release !== undefined))) return null;
    const row = (
      await db.query<{ actor_id: string; thread: string; pause: string }>(
        `SELECT j.actor_id,thread,journal->>'pausedAt' AS pause
      FROM study_agent_sessions j JOIN users u ON u.id=j.actor_id AND u.user_type='client'
      WHERE j.workspace_id=$1 AND j.brand_id=$2 AND j.organization_id=$3 AND j.feature=$4 AND journal->>'paused'='true'
        AND journal->>'approvedPause' IS DISTINCT FROM journal->>'pausedAt'
      ORDER BY j.updated_at,j.thread LIMIT 1 ${release ? "FOR UPDATE OF j" : ""}`,
        [s.workspace, s.brand, s.organization, s.skill??"studies"],
      )
    ).rows[0];
    if (!row) return null;
    const target = row.thread + ":" + row.pause;
    if (release === undefined) return target;
    if (target !== release) throw Error("pause_changed");
    await db.query(
      `UPDATE study_agent_sessions SET revision=revision+1,
      journal=jsonb_set(journal,'{approvedPause}',journal->'pausedAt')
      WHERE workspace_id=$1 AND brand_id=$2 AND organization_id=$3 AND thread=$4 AND journal->>'pausedAt'=$5 AND feature=$6 AND actor_id=$7`,
      [s.workspace, s.brand, s.organization, row.thread, row.pause,s.skill??'studies',row.actor_id],
    );
    return null;
  }, release !== undefined);
}

// Operator entry point. Only the organization's administrator can change a
// shared default. A stale layer cannot overwrite someone else's edit.
export function saveStudyTheme(
  pool: Database,
  s: PublicationScope,
  level: "organization" | "brand",
  expected: number,
  settings: unknown,
) {
  return scoped(pool, s, async (db) => {
    if (
      !s.team ||
      !(await db.query("SELECT FROM users WHERE id=$1 AND primary_role='noisia_admin'", [s.actor])).rowCount
    )
      throw Error("study_forbidden");
    if (level !== "organization" && level !== "brand") throw Error("study_forbidden");
    const scope = { actorId: s.actor, organizationId: s.organization, brandId: s.brand };
    return saveRevision(db, scope, level, expected, (rows) => legacyRevision(rows, level, settings));
  });
}
