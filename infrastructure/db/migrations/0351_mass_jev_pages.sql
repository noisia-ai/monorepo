-- Transient response journal on the existing private, RLS-protected ledger.
-- Clear bytes in the same statement that installs the verified object reference.
SET lock_timeout = '5s';
ALTER TABLE signal_labeling_calls
 ADD COLUMN jev_checkpoint text,
 ADD COLUMN jev_attempts integer,
 ADD COLUMN jev_throttled integer,
 ADD CONSTRAINT jev_journal_bounds CHECK (
   octet_length(jev_checkpoint) <= 8388608 AND jev_attempts >= 0 AND jev_throttled >= 0
 ) NOT VALID;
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
-- Validate in a different transaction after releasing the DDL lock (0359).
RESET lock_timeout;
