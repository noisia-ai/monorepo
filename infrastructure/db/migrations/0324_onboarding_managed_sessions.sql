-- One private, revisioned journal per pre-brand conversation. Never join it to the public event log.
CREATE TABLE IF NOT EXISTS onboarding_agent_sessions (
 conversation_id uuid PRIMARY KEY REFERENCES brand_onboarding_conversations(id),
 revision bigint NOT NULL DEFAULT 0,
 remote_id text UNIQUE,
 journal jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(journal)='object' AND octet_length(journal::text)<=8388608),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS onboarding_agent_deletions (
 remote_id text PRIMARY KEY,
 attempts int NOT NULL DEFAULT 0,
 due_at timestamptz NOT NULL DEFAULT now(),
 deleted_at timestamptz
);
CREATE INDEX IF NOT EXISTS onboarding_agent_due ON onboarding_agent_deletions(due_at) WHERE deleted_at IS NULL;
CREATE OR REPLACE FUNCTION queue_onboarding_agent_deletion() RETURNS trigger LANGUAGE plpgsql
 SET search_path=public,pg_temp AS $$
BEGIN
 INSERT INTO onboarding_agent_deletions(remote_id)
 SELECT remote_id FROM onboarding_agent_sessions WHERE conversation_id=NEW.id AND remote_id IS NOT NULL
 ON CONFLICT DO NOTHING;
 RETURN NEW;
END $$;
CREATE OR REPLACE TRIGGER onboarding_agent_closed AFTER UPDATE OF status ON brand_onboarding_conversations
 FOR EACH ROW WHEN (NEW.status <> 'open') EXECUTE FUNCTION queue_onboarding_agent_deletion();

ALTER TABLE onboarding_agent_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE onboarding_agent_deletions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE onboarding_agent_sessions FROM PUBLIC;
REVOKE ALL ON TABLE onboarding_agent_deletions FROM PUBLIC;
REVOKE ALL ON FUNCTION queue_onboarding_agent_deletion() FROM PUBLIC;
DO $$ DECLARE r text; BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
  IF EXISTS (SELECT FROM pg_roles WHERE rolname=r) THEN
   EXECUTE format('REVOKE ALL ON TABLE onboarding_agent_sessions FROM %I',r);
   EXECUTE format('REVOKE ALL ON TABLE onboarding_agent_deletions FROM %I',r);
   EXECUTE format('REVOKE ALL ON FUNCTION queue_onboarding_agent_deletion() FROM %I',r);
  END IF;
 END LOOP;
END $$;
