-- Durable handoff for the first import only. No backfill of historical workspaces.
SET lock_timeout = '5s';
CREATE TABLE public.signal_first_builds (
  workspace_id uuid PRIMARY KEY REFERENCES public.signal_workspaces(id) ON DELETE CASCADE,
  batch_id uuid NOT NULL,
  actor_user_id uuid NOT NULL,
  stage text NOT NULL CHECK (stage IN ('import','preparation','vectors','map','classification','listening','study')),
  run_id uuid NOT NULL,
  map_id uuid,
  due_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  lease uuid,
  lease_until timestamptz,
  since timestamptz NOT NULL DEFAULT clock_timestamp(),
  dispatch_failures int NOT NULL DEFAULT 0,
  superseded boolean NOT NULL DEFAULT false,
  attempts int NOT NULL DEFAULT 0,
  next_batch_id uuid,
  dispatch_key text,
  last_items bigint,
  stopped text CHECK(stopped IN ('policy','quote','ceiling','expired','failed','clock_missing','changed','attempts_exhausted','provider_balance','provider_access')),
  stopped_stage text CHECK(stopped_stage IN ('import','preparation','vectors','map','classification','listening','study')),
  CHECK ((stopped IS NULL)=(stopped_stage IS NULL)),
  draft jsonb,
  CHECK ((lease IS NULL) = (lease_until IS NULL)),
  CHECK (draft IS NULL OR (stage='study' AND stopped IS NULL))
);
CREATE INDEX signal_first_build_due ON public.signal_first_builds(due_at)
  WHERE stopped IS NULL AND draft IS NULL;
ALTER TABLE public.signal_first_builds ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.signal_first_builds FROM PUBLIC;
DO $$
DECLARE role_name text;
BEGIN
  FOREACH role_name IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=role_name) THEN
      EXECUTE format('REVOKE ALL ON TABLE public.signal_first_builds FROM %I',role_name);
    END IF;
  END LOOP;
END $$;

CREATE FUNCTION public.signal_first_build_wake() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
  IF NEW.stage<>'import' THEN
    -- An independent admission took over the paused step. Retire the
    -- automatic chain rather than attaching unrelated evidence to its draft.
    UPDATE public.signal_first_builds SET stopped=NULL,stopped_stage=NULL,superseded=true
      WHERE workspace_id=NEW.workspace_id AND stopped_stage=NEW.stage AND stage<>NEW.stage
        AND stopped IN ('policy','quote','ceiling','attempts_exhausted')
        AND NEW.status IN ('queued','running','ready','completed') AND NEW.queued_at>=since;
    -- A manual continuation of the same receipt can reopen a paused run.
    UPDATE public.signal_first_builds SET due_at=clock_timestamp(),since=clock_timestamp(),
      stopped=NULL,stopped_stage=NULL,attempts=0,dispatch_failures=0
      WHERE workspace_id=NEW.workspace_id AND stage=NEW.stage AND run_id=NEW.run_id
        AND NOT superseded AND draft IS NULL AND (stopped IS NULL OR (stopped_stage=stage AND NEW.status IN ('queued','running','ready','completed')))
        AND (TG_OP='INSERT' OR OLD.finished_at IS DISTINCT FROM NEW.finished_at OR OLD.status IS DISTINCT FROM NEW.status);
    RETURN NEW;
  END IF;
  IF NEW.finished_at IS NULL OR (TG_OP='UPDATE' AND OLD.finished_at IS NOT NULL) THEN RETURN NEW; END IF;
  IF NEW.stage='import' AND NEW.status='completed' THEN
    INSERT INTO public.signal_first_builds AS b(workspace_id,batch_id,actor_user_id,stage,run_id)
      SELECT i.workspace_id,i.id,i.imported_by_user_id,'import',i.id FROM public.import_batches i
      WHERE i.id=NEW.run_id AND i.workspace_id=NEW.workspace_id AND i.imported_by_user_id IS NOT NULL
        AND NOT EXISTS (SELECT FROM public.import_batches prior WHERE prior.workspace_id=NEW.workspace_id
          AND prior.id<>NEW.run_id AND prior.status='completed')
        AND EXISTS (SELECT 1 FROM public.signal_workspace_features f WHERE f.workspace_id=i.workspace_id AND f.feature='mass_labeling')
        AND NOT EXISTS (SELECT 1 FROM public.signal_mass_labeling_maps m WHERE m.workspace_id=i.workspace_id)
        AND NOT EXISTS (SELECT 1 FROM public.signal_automatic_processing_switches s WHERE s.workspace_id=i.workspace_id AND NOT s.enabled)
    ON CONFLICT (workspace_id) DO NOTHING;
    -- The normal incremental scheduler sees the new input revision after publication.
    -- Remember the newest batch without changing the first receipt or its actor.
    UPDATE public.signal_first_builds SET next_batch_id=NEW.run_id
      WHERE workspace_id=NEW.workspace_id AND batch_id<>NEW.run_id AND draft IS NULL;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.signal_first_build_wake() FROM PUBLIC;
DO $permissions$
DECLARE role_name text;
BEGIN
  FOREACH role_name IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname=role_name) THEN
      EXECUTE format('REVOKE EXECUTE ON FUNCTION public.signal_first_build_wake() FROM %I',role_name);
    END IF;
  END LOOP;
END $permissions$;
CREATE TRIGGER signal_first_build_transition AFTER INSERT OR UPDATE OF finished_at,status ON public.signal_pipeline_stage_timings
FOR EACH ROW EXECUTE FUNCTION public.signal_first_build_wake();
-- A map review is a separate run. Report closed provider codes through
-- the durable outbox without serializing any response, keys or balances.
ALTER TABLE public.signal_pipeline_stage_timings DROP CONSTRAINT signal_pipeline_stage_timings_stage_check,
  ADD CONSTRAINT signal_pipeline_stage_timings_stage_check CHECK(stage IN
    ('import','preparation','vectors','map','extension','classification','listening','map_review','study')),
  ADD COLUMN provider_stop text CHECK(provider_stop IN ('provider_balance','provider_access'));
ALTER TABLE public.signal_pipeline_stage_events DROP CONSTRAINT signal_pipeline_stage_events_event_check,
  DROP CONSTRAINT signal_pipeline_stage_events_cause_check,
  ADD CONSTRAINT signal_pipeline_stage_events_event_check CHECK(event IN ('pipeline_stage_started','pipeline_stage_progress',
    'pipeline_stage_completed','pipeline_stage_behind_budget','pipeline_stage_idle','pipeline_run_completed','pipeline_provider_blocked')),
  ADD CONSTRAINT signal_pipeline_stage_events_cause_check CHECK(cause IN ('provider','database','storage','waiting',
    'jev_http_401','jev_http_402','jev_http_403','jev_configuration_invalid','listening_review_http_401',
    'listening_review_http_402','listening_review_http_403'));

CREATE FUNCTION public.signal_provider_stop_v1() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
DECLARE step text:=TG_ARGV[0]; reason text;
BEGIN
  IF step='map_review' THEN
    INSERT INTO signal_pipeline_stage_timings(workspace_id,run_id,stage,status,queued_at,started_at,finished_at)
      VALUES(NEW.workspace_id,NEW.id,step,NEW.status,NEW.created_at,NEW.started_at,
        CASE WHEN NEW.status IN ('completed','failed','canceled') THEN coalesce(NEW.completed_at,now()) END)
      ON CONFLICT(workspace_id,stage,run_id) DO UPDATE SET status=excluded.status,
        started_at=excluded.started_at,finished_at=excluded.finished_at;
  END IF;
  IF NEW.status='failed' THEN
    reason:=CASE WHEN NEW.error_code IN ('jev_http_402','listening_review_http_402') THEN 'provider_balance'
      WHEN NEW.error_code IN ('jev_http_401','jev_http_403','jev_configuration_invalid',
        'listening_review_http_401','listening_review_http_403') THEN 'provider_access' END;
  END IF;
  UPDATE signal_pipeline_stage_timings SET provider_stop=reason
    WHERE workspace_id=NEW.workspace_id AND run_id=NEW.id AND stage=step AND provider_stop IS DISTINCT FROM reason;
  IF FOUND AND reason IS NOT NULL THEN
    INSERT INTO signal_pipeline_stage_events(workspace_id,stage,run_id,event,items,total,elapsed_ms,waiting_ms,cause)
      SELECT workspace_id,stage,run_id,'pipeline_provider_blocked',items,total,
        greatest(0,extract(epoch FROM clock_timestamp()-queued_at)*1000)::bigint,waiting_ms,NEW.error_code
      FROM signal_pipeline_stage_timings WHERE workspace_id=NEW.workspace_id AND run_id=NEW.id AND stage=step;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.signal_provider_stop_v1() FROM PUBLIC;
DO $$ DECLARE r text; BEGIN
  FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS(SELECT FROM pg_roles WHERE rolname=r) THEN
      EXECUTE format('REVOKE ALL ON FUNCTION public.signal_provider_stop_v1() FROM %I',r);
    END IF;
  END LOOP;
END $$;
-- Ordered after signal_pipeline_clock by PostgreSQL trigger name.
CREATE TRIGGER signal_provider_stop AFTER INSERT OR UPDATE OF status,error_code ON public.signal_listening_cycles
  FOR EACH ROW EXECUTE FUNCTION public.signal_provider_stop_v1('map_review');
CREATE TRIGGER signal_provider_stop AFTER INSERT OR UPDATE OF status,error_code ON public.signal_labeling_runs
  FOR EACH ROW EXECUTE FUNCTION public.signal_provider_stop_v1('classification');
CREATE TRIGGER signal_provider_stop AFTER INSERT OR UPDATE OF status,error_code ON public.signal_listening_runs
  FOR EACH ROW EXECUTE FUNCTION public.signal_provider_stop_v1('listening');
RESET lock_timeout;
