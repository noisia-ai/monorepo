-- Existing server-only table retains its RLS and grants. Cover page lookups
-- without copying the full probability distribution or raw question payload.
CREATE INDEX IF NOT EXISTS signal_listening_page_answers_v1
  ON signal_listening_answers (workspace_id, root_id, question_id)
  INCLUDE (input_sha, probability, choice);

-- Only unresolved dispatches live here. A lost worker cannot infer that a
-- request was free merely because the answer page is absent.
CREATE TABLE IF NOT EXISTS signal_listening_dispatches (
  run_id uuid NOT NULL REFERENCES signal_listening_runs(id),
  root_id uuid NOT NULL,
  lease_token uuid NOT NULL,
  dispatched_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (run_id, root_id)
);
ALTER TABLE signal_listening_dispatches ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE signal_listening_dispatches FROM PUBLIC;
DO $$ DECLARE role_name text; BEGIN
  FOREACH role_name IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
      EXECUTE format('REVOKE ALL ON TABLE signal_listening_dispatches FROM %I', role_name);
    END IF;
  END LOOP;
END $$;
