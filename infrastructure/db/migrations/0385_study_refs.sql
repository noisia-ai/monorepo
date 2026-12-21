-- Immutable server snapshots. No access via the public API.
SET lock_timeout = '5s';
CREATE TABLE public.study_refs (
  workspace_id uuid NOT NULL REFERENCES public.signal_workspaces(id),
  brand_id uuid NOT NULL REFERENCES public.brands(id),
  study_id uuid REFERENCES public.signal_studies(id),
  scope text NOT NULL CHECK (scope IN ('study','brand')),
  ref_id text NOT NULL CHECK (ref_id ~ '^[qc]_[a-f0-9]{12}$'),
  kind text NOT NULL CHECK (kind IN ('dato','cita')),
  tool text NOT NULL CHECK (tool <> ''),
  tool_version integer NOT NULL CHECK (tool_version > 0),
  params jsonb NOT NULL CHECK (jsonb_typeof(params) = 'object'),
  snapshot jsonb NOT NULL CHECK (jsonb_typeof(snapshot) = 'object' AND octet_length(snapshot::text) <= 262144),
  internal jsonb NOT NULL CHECK (jsonb_typeof(internal) = 'object'),
  base jsonb NOT NULL CHECK (jsonb_typeof(base) = 'object'),
  digest text NOT NULL CHECK (digest ~ '^[a-f0-9]{64}$'),
  created_by_user uuid REFERENCES public.users(id),
  created_by_turn text CHECK (length(created_by_turn) BETWEEN 1 AND 200),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK (num_nonnulls(created_by_user,created_by_turn) = 1),
  CHECK ((scope = 'study') = (study_id IS NOT NULL)),
  CHECK ((kind = 'dato') = (left(ref_id,1) = 'q'))
);
CREATE UNIQUE INDEX study_refs_identity ON public.study_refs
  (workspace_id,scope,coalesce(study_id,brand_id),ref_id);
ALTER TABLE public.study_refs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.study_refs FROM PUBLIC;
DO $$
DECLARE role_name text;
BEGIN
  FOREACH role_name IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=role_name) THEN
      EXECUTE format('REVOKE ALL ON TABLE public.study_refs FROM %I',role_name);
    END IF;
  END LOOP;
END $$;
RESET lock_timeout;
