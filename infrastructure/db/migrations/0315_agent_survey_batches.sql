-- A survey never enters listening, its counters or its processing queues.
SET lock_timeout = '5s';
CREATE TABLE IF NOT EXISTS public.agent_survey_batches (
  organization_id uuid NOT NULL REFERENCES public.organizations(id),
  brand_id uuid NOT NULL REFERENCES public.brands(id),
  -- 0047 provides PK(id) and a partial unique index on (organization_id, brand_id).
  -- Neither can serve as a composite FK to (id, brand_id). The store validates
  -- all three keys while holding the workspace, brand and organization locks.
  workspace_id uuid NOT NULL REFERENCES public.signal_workspaces(id),
  batch_key text NOT NULL CHECK (batch_key ~ '^[a-f0-9]{64}$'),
  payload jsonb NOT NULL CHECK (jsonb_typeof(payload) = 'object'),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, brand_id, workspace_id, batch_key)
);
ALTER TABLE public.agent_survey_batches ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.agent_survey_batches FROM PUBLIC;
DO $acl$
DECLARE api_role text;
BEGIN
  FOREACH api_role IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = api_role) THEN
      EXECUTE format('REVOKE ALL ON TABLE public.agent_survey_batches FROM %I', api_role);
    END IF;
  END LOOP;
END
$acl$;
RESET lock_timeout;
