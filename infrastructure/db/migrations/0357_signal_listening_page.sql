SET lock_timeout = '5s';

-- Only unresolved dispatches live here. A lost worker cannot infer that a
-- request was free merely because the answer page is absent.
CREATE TABLE IF NOT EXISTS signal_listening_dispatches (
  run_id uuid NOT NULL REFERENCES signal_listening_runs(id) ON DELETE RESTRICT,
  root_id uuid NOT NULL,
  lease_token uuid NOT NULL,
  reserve_micro_usd bigint NOT NULL CHECK (reserve_micro_usd>0),
  dispatched_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (run_id, root_id)
);
-- Preserve an ambiguous send as an auditable reserve, never as an invoice.
CREATE TABLE IF NOT EXISTS signal_listening_unknown_deliveries (
  run_id uuid NOT NULL REFERENCES signal_listening_runs(id) ON DELETE RESTRICT,
  root_id uuid NOT NULL,
  lease_token uuid NOT NULL,
  reserve_micro_usd bigint NOT NULL CHECK (reserve_micro_usd>0),
  dispatched_at timestamptz NOT NULL,
  delivery_id uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  settled_at timestamptz,
  verified_by uuid,
  provider_receipt text UNIQUE,
  charge_micro_usd bigint CHECK (charge_micro_usd BETWEEN 0 AND reserve_micro_usd),
  CHECK (num_nonnulls(settled_at,verified_by,provider_receipt,charge_micro_usd) IN (0,4)),
  PRIMARY KEY (run_id, root_id, lease_token)
);
ALTER TABLE signal_listening_unknown_deliveries ENABLE ROW LEVEL SECURITY;
ALTER TABLE signal_listening_dispatches ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE signal_listening_dispatches FROM PUBLIC;
REVOKE ALL ON TABLE signal_listening_unknown_deliveries FROM PUBLIC;
DO $$ DECLARE role_name text; BEGIN
  FOREACH role_name IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
      EXECUTE format('REVOKE ALL ON TABLE signal_listening_dispatches FROM %I', role_name);
      EXECUTE format('REVOKE ALL ON TABLE signal_listening_unknown_deliveries FROM %I', role_name);
    END IF;
  END LOOP;
END $$;
RESET lock_timeout;
