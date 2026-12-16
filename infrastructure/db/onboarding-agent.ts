import type { Pool } from "pg";
import { NOISIA_TEAM_ROLES_SQL_V1 } from "./brand-common";

type Scope = { conversation: string; owner: string };
const scope = `SELECT c.id FROM brand_onboarding_conversations c JOIN users u ON u.id=c.opened_by_user_id
 WHERE c.id=$1 AND u.id=$2 AND u.status='active' AND u.user_type='noisia_internal'
 AND u.primary_role IN (${NOISIA_TEAM_ROLES_SQL_V1}) AND c.status='open'`;

// Every CAS takes the conversation lock in the same statement. A concurrent close either
// sees the linked remote id, or wins and leaves the caller to enqueue an orphan.
export function onboardingJournal(db: Pick<Pool, "query">, { conversation, owner }: Scope) {
  const args = [conversation, owner];
  return {
    async read() {
      const row = (await db.query(`WITH allowed AS (${scope})
        SELECT coalesce(s.revision,0)::text AS revision,s.journal FROM allowed a
        LEFT JOIN onboarding_agent_sessions s ON s.conversation_id=a.id`, args)).rows[0];
      if (!row) throw Error("onboarding_forbidden");
      return { revision: String(row.revision), data: row.journal as unknown };
    },
    async save(revision: string, data: unknown, remote: string | null) {
      const row = (await db.query(`WITH allowed AS (${scope} FOR UPDATE OF c)
        INSERT INTO onboarding_agent_sessions AS s(conversation_id,revision,journal,remote_id)
        SELECT id,1,$4::jsonb,$5 FROM allowed
        ON CONFLICT(conversation_id) DO UPDATE SET revision=s.revision+1,journal=excluded.journal,
         remote_id=excluded.remote_id, updated_at=clock_timestamp()
        WHERE s.revision=$3 AND (s.remote_id IS NULL OR s.remote_id=excluded.remote_id)
        RETURNING revision::text`, [...args, revision, JSON.stringify(data), remote])).rows[0];
      if (!row) throw Error("onboarding_stale");
      return String(row.revision);
    },
    async orphan(remote: string) {
      await db.query("INSERT INTO onboarding_agent_deletions(remote_id) VALUES($1) ON CONFLICT DO NOTHING", [remote]);
    }
  };
}

export async function drainOnboardingDeletions(db: Pick<Pool, "query">, remove: (id: string) => Promise<void>) {
  const batch = await db.query(`UPDATE onboarding_agent_deletions d SET attempts=attempts+1,
    due_at=now()+make_interval(secs=>least(3600,60*power(2,least(attempts,6)))::int)
    WHERE remote_id IN (SELECT remote_id FROM onboarding_agent_deletions WHERE deleted_at IS NULL AND due_at<=now()
      ORDER BY due_at FOR UPDATE SKIP LOCKED LIMIT 5) RETURNING remote_id`);
  for (const row of batch.rows) {
    try {
      await remove(row.remote_id);
      await db.query("UPDATE onboarding_agent_deletions SET deleted_at=now() WHERE remote_id=$1", [row.remote_id]);
    } catch { /* lease expiry schedules the next attempt, never log provider errors */ }
  }
}
