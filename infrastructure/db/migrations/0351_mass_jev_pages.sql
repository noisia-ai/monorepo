-- Transient response journal on the existing private, RLS-protected ledger.
-- Clear bytes in the same statement that installs the verified object reference.
ALTER TABLE signal_labeling_calls
 ADD COLUMN jev_checkpoint text CHECK (octet_length(jev_checkpoint) <= 8388608),
 ADD COLUMN jev_attempts integer CHECK (jev_attempts >= 0),
 ADD COLUMN jev_throttled integer CHECK (jev_throttled >= 0);
ALTER TABLE signal_labeling_calls ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON signal_labeling_calls FROM PUBLIC;
DO $$
DECLARE role_name text;
BEGIN
 FOREACH role_name IN ARRAY ARRAY['anon','authenticated'] LOOP
  IF EXISTS(SELECT FROM pg_roles WHERE rolname=role_name) THEN
   EXECUTE format('REVOKE ALL ON signal_labeling_calls FROM %I', role_name);
  END IF;
 END LOOP;
END $$;
CREATE INDEX signal_labeling_pending_page_v1 ON signal_labeling_calls(run_id,created_at,id)
 WHERE NOT results_applied;
