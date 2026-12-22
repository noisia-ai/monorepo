SET lock_timeout = '5s';
-- Standing connector authority covers exactly one reviewed query. A separate
-- server-only opt-in binds discovery to a particular approved brief.
ALTER TABLE public.signal_connector_connections ADD COLUMN source_revision_id uuid
  REFERENCES public.brand_engagement_brief_revisions(id);
CREATE TABLE public.signal_source_plans (
 workspace_id uuid NOT NULL REFERENCES public.signal_workspaces(id),
 revision_id uuid NOT NULL REFERENCES public.brand_engagement_brief_revisions(id),
 actor_id uuid NOT NULL REFERENCES public.users(id),
 state jsonb NOT NULL CHECK(jsonb_typeof(state)='object'),
 next_check timestamptz NOT NULL DEFAULT now(),
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(workspace_id,revision_id)
);
ALTER TABLE public.signal_source_plans ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.signal_source_plans FROM PUBLIC;
DO $$
DECLARE r text;
BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname=r) THEN CONTINUE; END IF;
  EXECUTE format('REVOKE ALL ON TABLE public.signal_source_plans FROM %I',r);
 END LOOP;
END $$;
ALTER TABLE public.signal_connector_runs
 ADD COLUMN source_revision_id uuid,
 ADD COLUMN source_step jsonb,
 ADD COLUMN source_summary jsonb,
 ADD COLUMN source_input_revision bigint,
 ADD COLUMN source_reviewed_at timestamptz,
 ADD COLUMN source_expiry timestamptz,
 ADD FOREIGN KEY(workspace_id,source_revision_id) REFERENCES public.signal_source_plans(workspace_id,revision_id),
 ADD CHECK ((source_revision_id IS NULL)=(source_step IS NULL) AND (source_step IS NULL)=(source_expiry IS NULL));
CREATE INDEX signal_source_history ON public.signal_connector_runs(workspace_id,source_revision_id,created_at)
 WHERE source_revision_id IS NOT NULL;
-- A relative or local-only recipe can ask for exactly the same page in
-- consecutive months. Keep normalized rows under the original page expiry.
ALTER TABLE public.signal_connector_pages
 ADD COLUMN source_request text,
 ADD COLUMN source_archive jsonb;
CREATE INDEX signal_source_request ON public.signal_connector_pages(workspace_id,source_request)
 WHERE source_request IS NOT NULL;
RESET lock_timeout;
