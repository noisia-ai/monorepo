-- A switch controls the schedule of each approved connection. Query versions
-- and their original (historical) acquisition periods stay immutable.
SET lock_timeout='5s';
CREATE TABLE public.signal_ingestion_changes (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES public.signal_workspaces(id),
  organization_id uuid NOT NULL REFERENCES public.organizations(id),
  brand_id uuid NOT NULL REFERENCES public.brands(id),
  actor_id uuid NOT NULL REFERENCES public.users(id),
  enabled boolean NOT NULL,
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(workspace_id,id)
);
ALTER TABLE public.signal_ingestion_changes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.signal_ingestion_changes FROM PUBLIC;
DO $$
DECLARE r text;
BEGIN
  FOR r IN SELECT rolname FROM pg_roles WHERE rolname=ANY(ARRAY['anon','authenticated']) LOOP
    EXECUTE format('REVOKE ALL ON TABLE public.signal_ingestion_changes FROM %I',r);
  END LOOP;
END $$;
CREATE TRIGGER signal_ingestion_history BEFORE UPDATE OR DELETE ON public.signal_ingestion_changes
  FOR EACH ROW EXECUTE FUNCTION public.signal_connector_guard();

-- A pre-existing schedule (including Fuentes) owns its auto_actor and
-- auto_until. Give the switch its own expiry on those connections.
ALTER TABLE public.signal_connector_connections ADD COLUMN daily_grant bigint, ADD COLUMN daily_until timestamptz,
  ADD FOREIGN KEY(workspace_id,daily_grant) REFERENCES public.signal_ingestion_changes(workspace_id,id);
ALTER TABLE public.signal_connector_runs ADD COLUMN daily_grant bigint, ADD COLUMN daily_plan jsonb,
  ADD COLUMN daily_term integer NOT NULL DEFAULT 0 CHECK (daily_term>=0),
  ADD CHECK (daily_plan IS NULL OR (daily_grant IS NOT NULL AND automatic AND mode='incremental'
    AND jsonb_typeof(daily_plan->'terms')='array' AND daily_term<jsonb_array_length(daily_plan->'terms'))),
  ADD FOREIGN KEY(workspace_id,daily_grant) REFERENCES public.signal_ingestion_changes(workspace_id,id);
CREATE INDEX signal_daily_runs ON public.signal_connector_runs(workspace_id,query_id,commanded_at DESC)
  WHERE daily_grant IS NOT NULL;

-- A paid pause outlives the transaction that created it. Retire just the
-- invalid daily cursor, preserving its pages, imports and billing history.
CREATE FUNCTION public.signal_close_daily_pause() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
  UPDATE public.signal_connector_runs r
    SET status='failed',reason='authority_changed',lease=NULL,lease_until=NULL
    WHERE r.workspace_id=OLD.workspace_id AND r.connection_id=OLD.id
      AND r.automatic AND r.daily_grant IS NOT NULL AND r.status='paused_budget'
      AND (r.daily_grant IS DISTINCT FROM NEW.daily_grant
        OR r.daily_plan->>'revision' IS DISTINCT FROM NEW.source_revision_id::text);
  RETURN NEW;
END $$;
CREATE TRIGGER signal_daily_grant_changed AFTER UPDATE OF daily_grant,source_revision_id
  ON public.signal_connector_connections FOR EACH ROW
  WHEN (OLD.daily_grant IS DISTINCT FROM NEW.daily_grant OR OLD.source_revision_id IS DISTINCT FROM NEW.source_revision_id)
  EXECUTE FUNCTION public.signal_close_daily_pause();

-- A later revision invalidates the source even before its replacement is
-- approved or bound to the connection. Scope the snapshot to the same brand.
CREATE FUNCTION public.signal_close_superseded_daily_pause() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
  UPDATE public.signal_connector_runs r
    SET status='failed',reason='authority_changed',lease=NULL,lease_until=NULL
    FROM public.brand_engagement_brief_revisions prior
    JOIN public.brand_engagements e ON e.id=prior.engagement_id
    JOIN public.signal_connector_connections c ON c.brand_id=e.brand_id AND c.source_revision_id=prior.id
    WHERE prior.engagement_id=NEW.engagement_id AND prior.revision<NEW.revision
      AND r.workspace_id=c.workspace_id AND r.connection_id=c.id AND r.daily_plan->>'revision'=prior.id::text
      AND r.automatic AND r.daily_grant IS NOT NULL AND r.status='paused_budget';
  RETURN NEW;
END $$;
CREATE TRIGGER signal_daily_brief_changed AFTER INSERT ON public.brand_engagement_brief_revisions
  FOR EACH ROW EXECUTE FUNCTION public.signal_close_superseded_daily_pause();

-- A historical end date cannot authorize a rolling capture on its own.
-- Extend only the upper bound for the matching 0322 receipt, never for a
-- manual upload, another workspace or a backfill. Preserve every other check
-- in 0088 and fail migration on drift instead of replacing newer guards.
CREATE FUNCTION public.signal_daily_capture_allowed(batch public.import_batches) RETURNS boolean
LANGUAGE sql STABLE SET search_path=pg_catalog,public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.signal_connector_runs r
    JOIN public.signal_connector_connections c ON c.id=r.connection_id AND c.workspace_id=r.workspace_id
    JOIN public.signal_ingestion_changes g ON g.id=c.daily_grant AND g.workspace_id=c.workspace_id
    JOIN public.signal_acquisition_query_versions q ON q.id=c.query_id AND q.workspace_id=c.workspace_id
    WHERE r.id=batch.connector_run_id AND r.workspace_id=batch.workspace_id
      AND r.query_id=batch.acquisition_query_version_id AND r.query_id=c.query_id AND r.status='importing'
      AND r.automatic AND r.mode='incremental' AND r.daily_grant=g.id AND g.enabled
      AND c.active AND c.coverage_verified AND c.expires_at>now() AND coalesce(c.daily_until,c.auto_until)>now()
      AND c.brand_id=g.brand_id AND c.organization_id=g.organization_id
      AND (c.daily_until IS NOT NULL OR r.actor_id=c.auto_actor) AND g.actor_id=r.actor_id AND r.actor_id=batch.imported_by_user_id
      AND batch.acquisition_query_evidence_class='provider_verified'
      AND batch.acquisition_contract_version='signal-acquisition-import-v2'
      AND r.until_at<=now() AND r.until_at-r.from_at<=interval '7 days'
      AND batch.capture_timezone=q.timezone
      AND batch.capture_period_start=(r.from_at AT TIME ZONE q.timezone)::date
      AND batch.capture_period_end=((r.until_at-interval '1 microsecond') AT TIME ZONE q.timezone)::date
  )
$$;
REVOKE ALL ON FUNCTION public.signal_daily_capture_allowed(public.import_batches) FROM PUBLIC;
DO $$
DECLARE r text;
BEGIN
  FOR r IN SELECT rolname FROM pg_roles WHERE rolname=ANY(ARRAY['anon','authenticated']) LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.signal_daily_capture_allowed(public.import_batches) FROM %I',r);
  END LOOP;
END $$;
DO $$
DECLARE
  original text := pg_get_functiondef('public.enforce_signal_acquisition_import_seal_v1()'::regprocedure);
  bound text := 'NEW.capture_period_end>COALESCE(query.default_period_end,NEW.capture_period_end)';
BEGIN
  IF cardinality(string_to_array(original,bound))<>2 THEN
    RAISE EXCEPTION 'Unexpected acquisition period guard';
  END IF;
  EXECUTE replace(original,bound,'('||bound||' AND NOT public.signal_daily_capture_allowed(NEW))');
END $$;
RESET lock_timeout;
