-- When a load makes a new map, the answers the brand's mentions already had are handed over to it (see
-- signal-listening-carry). That was a command an operator ran. Now the worker does it by itself, once per map, and this
-- is where it keeps that it did: a map that extends another and has no row here still owes the hand-over, and a pass
-- asked on it would ask again, and pay again, for every mention that already had an answer.
SET lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS public.signal_listening_carries (
  workspace_id uuid NOT NULL REFERENCES public.signal_workspaces(id),
  map_id uuid NOT NULL,
  answers_carried integer NOT NULL CHECK (answers_carried >= 0),
  carried_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (workspace_id, map_id)
);
ALTER TABLE public.signal_listening_carries ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.signal_listening_carries FROM PUBLIC;
DO $acl$
DECLARE api_role text;
BEGIN
  FOREACH api_role IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = api_role) THEN
      EXECUTE format('REVOKE ALL ON TABLE public.signal_listening_carries FROM %I', api_role);
    END IF;
  END LOOP;
END
$acl$;

RESET lock_timeout;
