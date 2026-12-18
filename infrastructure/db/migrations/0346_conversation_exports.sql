SET lock_timeout = '5s';
-- Short lived work spool. The random ticket locates a request, never authorizes a download.
CREATE TABLE signal_conversation_exports (
  ticket text PRIMARY KEY CHECK (ticket ~ '^[a-f0-9]{48}$'),
  workspace_id uuid NOT NULL REFERENCES signal_workspaces(id),
  actor_id uuid NOT NULL REFERENCES users(id),
  audience text NOT NULL CHECK (audience IN ('team','client_admin')),
  authority text NOT NULL,
  spec jsonb NOT NULL,
  secret bytea NOT NULL CHECK (octet_length(secret)=32),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz NOT NULL DEFAULT clock_timestamp()+interval '20 minutes',
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','working','ready','failed')),
  lease uuid,
  claimed_at timestamptz,
  attempts int NOT NULL DEFAULT 0,
  bytes bytea,
  CHECK ((status='ready' AND bytes IS NOT NULL AND octet_length(bytes) BETWEEN 1 AND 67108864)
      OR (status<>'ready' AND bytes IS NULL))
);
CREATE INDEX signal_conversation_exports_actor ON signal_conversation_exports(actor_id,workspace_id,created_at);
CREATE INDEX signal_conversation_exports_expiry ON signal_conversation_exports(expires_at);
ALTER TABLE signal_conversation_exports ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE signal_conversation_exports FROM PUBLIC;
DO $$ DECLARE r text; BEGIN
  FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS(SELECT FROM pg_roles WHERE rolname=r) THEN
      EXECUTE format('REVOKE ALL ON TABLE signal_conversation_exports FROM %I',r);
    END IF;
  END LOOP;
END $$;
RESET lock_timeout;
