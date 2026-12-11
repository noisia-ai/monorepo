-- «Add the load to the map» is asked for here and done by a worker. Extending the map of a real brand takes from
-- minutes to more than an hour, and a web request is cut long before that: the request only leaves this row, and the
-- worker extends the map and asks for the classification of what is new.
-- One row per brand and revision of its corpus: asking twice for the same load finds the first. A request that failed
-- is asked again on the same row.
-- Additive and re-runnable: one new table and its indexes. Nothing that exists is touched.
SET lock_timeout='5s';
CREATE TABLE IF NOT EXISTS signal_mass_labeling_extension_requests (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 workspace_id uuid NOT NULL REFERENCES signal_workspaces(id) ON DELETE CASCADE,
 -- The revision the corpus had when the load was asked to be added.
 input_revision bigint NOT NULL CHECK(input_revision>=0),
 actor_user_id uuid NOT NULL,
 -- The key of the classification that is asked for once the map is extended.
 idempotency_key uuid NOT NULL,
 -- A ceiling of the caller's. Without it the server sets its own from the estimate.
 cap_micro_usd bigint CHECK(cap_micro_usd IS NULL OR cap_micro_usd>0),
 status text NOT NULL DEFAULT 'queued' CHECK(status IN('queued','running','completed','failed')),
 error_code text,
 -- What it left: the map that extends the brand's, and what happened to the classification of what is new.
 map_id uuid,
 classification text CHECK(classification IS NULL OR classification IN('requested','already_requested','nothing_to_classify')),
 attempts integer NOT NULL DEFAULT 0 CHECK(attempts>=0),
 lease_token uuid,
 lease_until timestamptz,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 started_at timestamptz,
 completed_at timestamptz,
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK((status='running')=(lease_token IS NOT NULL)),
 CHECK((status='failed')=(error_code IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS signal_mass_labeling_extension_requests_once
 ON signal_mass_labeling_extension_requests (workspace_id, input_revision);
-- What the worker looks for: what waits, oldest first.
CREATE INDEX IF NOT EXISTS signal_mass_labeling_extension_requests_open
 ON signal_mass_labeling_extension_requests (created_at) WHERE status IN('queued','running');
ALTER TABLE signal_mass_labeling_extension_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE signal_mass_labeling_extension_requests FROM PUBLIC;
DO $$ DECLARE role_name text;BEGIN
 FOREACH role_name IN ARRAY ARRAY['anon','authenticated'] LOOP
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=role_name) THEN
   EXECUTE format('REVOKE ALL ON TABLE signal_mass_labeling_extension_requests FROM %I',role_name);
  END IF;
 END LOOP;
END $$;
RESET lock_timeout;
