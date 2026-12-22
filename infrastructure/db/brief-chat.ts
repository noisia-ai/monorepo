import {receivedImports} from "./signal-workspace-topics-serving";
import type { Pool, PoolClient } from "pg";
import { briefAccess, missingBrief, type BriefScope } from "./brief-access";
import { BrandEngagementError } from "./brand-engagements";

// Keep the row as a revision fence. A delayed provider response must never
// recreate an expired journal, even after a new chat has begun.
export async function expireBriefSessions(db: Pick<Pool, "query">, scope?: Required<BriefScope>) {
  await db.query(
    `WITH expired AS (
       SELECT engagement_id,actor_id,remote_id FROM brief_chat_sessions
       WHERE updated_at < now()-interval '30 days'
         AND (remote_id IS NOT NULL OR journal <> '{}' OR messages <> '[]')
         AND ($1::uuid IS NULL OR (engagement_id=$1 AND actor_id=$2 AND brand_id=$3))
       ORDER BY updated_at LIMIT 64 FOR UPDATE SKIP LOCKED
     ), cleared AS (
       UPDATE brief_chat_sessions j SET revision=j.revision+1, journal='{}', messages='[]', remote_id=NULL, updated_at=now()
       FROM expired e WHERE j.engagement_id=e.engagement_id AND j.actor_id=e.actor_id
       RETURNING e.remote_id
     )
     INSERT INTO onboarding_agent_deletions(remote_id)
     SELECT remote_id FROM cleared WHERE remote_id IS NOT NULL ON CONFLICT DO NOTHING`,
    [scope?.engagement_id, scope?.actor_user_id, scope?.brand_id],
  );
}

// Serialize writes with approval/archive. A newer human revision can reopen a brief.
const writable = `FROM brand_engagements e WHERE e.id=$1 AND e.brand_id=$3 AND e.status<>'archived'
  AND (e.approved_revision IS NULL OR EXISTS (
    SELECT FROM brand_engagement_brief_revisions r WHERE r.engagement_id=e.id AND r.revision>e.approved_revision
  )) FOR SHARE OF e`;

export type BriefMessage = { key: string; text: string; author: "agent" | "person"; paused?: boolean };
// The transcript limit counts JSONB text, including JSON escapes. Work in
// Unicode code points so the prefix cannot end in half a surrogate pair.
function fitReply(text: string, bytes: number, locale: string) {
  const size = (value: string) => Buffer.byteLength(JSON.stringify(value)) - 2;
  if (size(text) <= bytes) return text;
  const notice = locale === "es-MX" ? "\n\n[Respuesta recortada]" : "\n\n[Response truncated]";
  let remaining = bytes - size(notice);
  let end = 0;
  for (const point of text) {
    remaining -= point === '"' || point === "\\" || point < " " ? size(point) : Buffer.byteLength(point);
    if (remaining < 0) break;
    end += point.length;
  }
  return text.slice(0, end) + notice;
}

export function briefChat(database: Pick<Pool, "connect">, s: Required<BriefScope>) {
  const { engagement_id: engagement, actor_user_id: actor, brand_id: brand } = s;
  async function transaction<T>(
    work: (db: PoolClient, access: Awaited<ReturnType<typeof briefAccess>>) => Promise<T>,
  ) {
    const db = await database.connect();
    try {
      await db.query("BEGIN");
      const access = await briefAccess(db, s);
      const result = await work(db, access);
      await db.query("COMMIT");
      return result;
    } catch (error) {
      await db.query("ROLLBACK").catch(() => {});
      throw error;
    } finally {
      db.release();
    }
  }
  async function read() {
    return transaction(async (db, access) => {
      const row = (
        await db.query(
          `SELECT e.kind,e.title,j.revision::text,NULLIF(j.journal,'{}') journal,j.messages,
              j.updated_at < now()-interval '30 days' AND
              (j.remote_id IS NOT NULL OR j.journal <> '{}' OR j.messages <> '[]') expired
       FROM brand_engagements e LEFT JOIN brief_chat_sessions j
       ON j.engagement_id=e.id AND j.actor_id=$2 AND j.brand_id=e.brand_id AND j.organization_id=$4
       WHERE e.id=$1 AND e.brand_id=$3 AND e.status<>'archived'`,
          [engagement, actor, brand, access.actor.organization],
        )
      ).rows[0];
      if (!row) missingBrief();
      if (row.expired) {
        await expireBriefSessions(db, s);
        // Recheck if a concurrent writer or the worker held the session lock.
        const current = (await db.query(
          `SELECT revision::text, journal='{}' AND messages='[]' AND remote_id IS NULL AS empty
           FROM brief_chat_sessions WHERE engagement_id=$1 AND actor_id=$2 AND brand_id=$3`,
          [engagement, actor, brand],
        )).rows[0];
        if (!current?.empty) throw new BrandEngagementError("engagement_revision_conflict");
        row.revision = current.revision;
        row.journal = null;
        row.messages = [];
      }
      return {
        ...access,
        kind: String(row.kind),
        title: String(row.title),
        revision: String(row.revision ?? 0),
        data: (row.journal ?? undefined) as unknown,
        messages: (row.messages ?? []) as BriefMessage[],
      };
    });
  }
  return {
    read,
    clock: () =>
      transaction(async (db) =>
        Number((await db.query("SELECT extract(epoch FROM clock_timestamp())*1000 AS ms")).rows[0].ms),
      ),
    async save(revision: string, data: unknown, remote: string | null) {
      return transaction(async (db, access) => {
        const row = (
          await db.query(
            `INSERT INTO brief_chat_sessions AS j(engagement_id,actor_id,brand_id,organization_id,revision,journal,remote_id)
         SELECT id,$2,$3,$4,1,$5::jsonb,$6 ${writable}
         ON CONFLICT(engagement_id,actor_id) DO UPDATE SET revision=j.revision+1,journal=excluded.journal,
           remote_id=excluded.remote_id,updated_at=now()
         WHERE j.revision=$7 AND j.brand_id=$3 AND j.organization_id=$4 AND (j.remote_id IS NULL OR j.remote_id=$6)
         RETURNING revision::text`,
            [engagement, actor, brand, access.actor.organization, JSON.stringify(data), remote, revision],
          )
        ).rows[0];
        if (!row) throw new BrandEngagementError("engagement_revision_conflict");
        const charge = (
          data as {
            usageReceipt?: {
              profile: string;
              version: number;
              turn: string;
              estimate: number;
              actual: number | null;
              paused: boolean;
            };
          }
        )?.usageReceipt;
        if (remote && charge?.profile === "brief") {
          await db.query(
            `INSERT INTO noisia_usage_events(source_digest,session_digest,feature,profile,profile_version,model,
           actor_id,organization_id,brand_id,estimated_cents,actual_cents,paused)
           VALUES(sha256(convert_to($1||':'||$2,'UTF8')),sha256(convert_to($1,'UTF8')),'brief','brief',$3,'claude-sonnet-5-5',
             $4,$5,$6,$7,$8,$9) ON CONFLICT(source_digest) DO NOTHING`,
            [
              "brief_chat_sessions:" + remote,
              charge.turn,
              charge.version,
              actor,
              access.actor.organization,
              brand,
              charge.estimate,
              charge.actual,
              charge.paused,
            ],
          );
        }
        return String(row.revision);
      });
    },
    async orphan(remote: string) {
      const db = await database.connect();
      try {
        await db.query(
          "INSERT INTO onboarding_agent_deletions(remote_id) VALUES($1) ON CONFLICT DO NOTHING",
          [remote],
        );
      } finally {
        db.release();
      }
    },
    async append(message: BriefMessage) {
      return transaction(async (db, access) => {
        const scope = [engagement, actor, brand, access.actor.organization];
        if (message.author === "agent") {
          // Use the same lock order as approval and reserve the exact envelope
          // before writing the reply and its journal marker atomically.
          const row = (await db.query(
            `WITH allowed AS MATERIALIZED (SELECT id ${writable})
             SELECT 2097152-octet_length((j.messages||jsonb_build_array($5::jsonb))::text) AS available
             FROM allowed JOIN brief_chat_sessions j ON j.engagement_id=allowed.id
             WHERE j.actor_id=$2 AND j.brand_id=$3 AND j.organization_id=$4
               AND jsonb_array_length(j.messages)<200 AND j.messages->-1->>'author'='person'
               AND j.messages->-1->>'key'=$6::text
               AND NOT j.messages @> jsonb_build_array(jsonb_build_object('key',$6::text,'author','agent'))
             FOR UPDATE OF j`,
            [...scope, JSON.stringify({...message,text:""}), message.key],
          )).rows[0];
          if (!row) throw new BrandEngagementError("engagement_revision_conflict");
          const text = fitReply(message.text, row.available, access.actor.locale);
          await db.query(
            `UPDATE brief_chat_sessions SET messages=messages||jsonb_build_array($5::jsonb),updated_at=now(),
               journal=CASE WHEN $6::text IS NULL THEN journal
                 ELSE jsonb_set(journal,'{truncatedReply}',to_jsonb($6::text)) END
             WHERE engagement_id=$1 AND actor_id=$2 AND brand_id=$3 AND organization_id=$4`,
            [...scope, JSON.stringify({...message,text}), text===message.text?null:message.key],
          );
          return;
        }
        const written=await db.query(
          `INSERT INTO brief_chat_sessions AS j(engagement_id,actor_id,brand_id,organization_id,messages)
         SELECT id,$2,$3,$4,jsonb_build_array($5::jsonb)
         FROM (SELECT id ${writable}) AS allowed
         WHERE octet_length(jsonb_build_array($5::jsonb)::text) <= 2097152-65536
         ON CONFLICT(engagement_id,actor_id) DO UPDATE SET messages=j.messages||excluded.messages,updated_at=now()
         WHERE j.brand_id=$3 AND j.organization_id=$4 AND jsonb_array_length(j.messages) <= 198
           AND octet_length((j.messages||excluded.messages)::text) <= 2097152-65536
           AND j.messages->-1->>'author' IS DISTINCT FROM 'person'
           AND NOT j.messages @> jsonb_build_array(jsonb_build_object('key',$6::text,'author','person'))`,
          [...scope, JSON.stringify(message), message.key],
        );
        if(!written.rowCount)throw new BrandEngagementError("engagement_revision_conflict");
      });
    },
    context: (withCorpus=true) =>
      transaction(async (db, access) => {
        const workspace = (
          await db.query(
            `SELECT w.id,w.slug,w.timezone,w.status,w.organization_id "organizationId",true "hasBrandAccess",
       json_build_object('id',w.brand_id,'type','brand') subject,'[]'::json corpora,b.name,b.countries,coalesce(b.industry,'') industry
       FROM signal_workspaces w JOIN brands b ON b.id=w.brand_id AND b.organization_id=w.organization_id
       WHERE w.brand_id=$1 AND w.organization_id=$2 AND w.status='active' ORDER BY w.created_at DESC,w.id LIMIT 1`,
            [brand, access.actor.organization],
          )
        ).rows[0];
        const previous = await db.query(
          `SELECT e.title,r.answers FROM brand_engagements e JOIN brand_engagement_brief_revisions r
       ON r.engagement_id=e.id AND r.revision=e.approved_revision
       WHERE e.brand_id=$1 AND e.id<>$2 AND e.status='approved' AND ($3::boolean OR e.created_by_user_id=$4)
       ORDER BY e.approved_at DESC LIMIT 5`,
          [brand, engagement, access.team, actor],
        );
        const competitors = await db.query(
          `SELECT competitor_name FROM brand_os_competitors WHERE brand_os_profile_id=(
       SELECT id FROM brand_os_profiles WHERE brand_id=$1 AND organization_id=$2 AND status='active' ORDER BY version DESC LIMIT 1)
       ORDER BY priority,competitor_name LIMIT 30`,
          [brand, access.actor.organization],
        );
        // Count canonical receipts even before classification. Recheck current
        // retention and licensing on both the count and any derived vocabulary.
        const allowed=(key:"m.id"|"r.root_id")=>`EXISTS (SELECT 1 FROM authorized_imports a
          JOIN signal_mention_import_memberships membership ON membership.import_batch_id=a.id
            AND membership.data_source_id=a.data_source_id AND membership.workspace_id=$1
          WHERE a.metrics AND a.llm AND membership.mention_id=${key})`;
        const corpus = workspace && withCorpus
          ? (await db.query(`WITH ${receivedImports(true)}
            SELECT count(*)::int total,
              to_char(min(m.published_at) AT TIME ZONE $2::text,'YYYY-MM-DD') desde,
              to_char(max(m.published_at) AT TIME ZONE $2::text,'YYYY-MM-DD') hasta,
              array_agg(DISTINCT coalesce(m.resolved_platform,m.platform) ORDER BY coalesce(m.resolved_platform,m.platform)) redes
            FROM mentions m WHERE m.workspace_id=$1 AND m.id=m.canonical_mention_id AND ${allowed("m.id")}`,
            [workspace.id,workspace.timezone])).rows[0]
          : null;
        const terms = corpus?.total
          ? (await db.query(`WITH ${receivedImports(true)}
            SELECT term FROM
              (SELECT r.terms FROM signal_studio_roots r WHERE r.workspace_id=$1 AND r.metrics AND r.llm
               AND r.conversation_segment='conversation' AND ${allowed("r.root_id")}
               ORDER BY r.published_at DESC NULLS LAST,r.root_id LIMIT 2000) roots
            CROSS JOIN LATERAL unnest(roots.terms) term
            WHERE length(term) BETWEEN 2 AND 60 AND term !~ '[@/]'
            GROUP BY term HAVING count(*)>=3 ORDER BY count(*) DESC,term LIMIT 30`,
            [workspace.id])).rows.map(t=>t.term)
          : [];
        return {
          workspace,
          terms,
          previous: previous.rows,
          competitors: competitors.rows.map((c) => String(c.competitor_name)),
          corpus: { ...corpus, total: corpus?.total ?? 0, redes: corpus?.redes ?? [] },
        };
      }),
  };
}
