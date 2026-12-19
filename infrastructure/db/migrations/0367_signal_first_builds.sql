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
  attempts int NOT NULL DEFAULT 0,
  next_batch_id uuid,
  dispatch_key text,
  last_items bigint,
  stopped text CHECK(stopped IN ('policy','quote','ceiling','expired','failed')),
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
    -- A manual continuation of the same receipt can reopen a paused run.
    UPDATE public.signal_first_builds SET due_at=clock_timestamp(),since=clock_timestamp(),
      stopped=NULL,stopped_stage=NULL,attempts=0
      WHERE workspace_id=NEW.workspace_id AND stage=NEW.stage AND run_id=NEW.run_id
        AND draft IS NULL AND (stopped IS NULL OR (stopped_stage=stage AND NEW.status IN ('queued','running','ready','completed')))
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
RESET lock_timeout;
