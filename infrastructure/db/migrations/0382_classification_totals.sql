-- New clocks count accepted answers as each page commits. Keep the original
-- clock for runs already in progress instead of blocking writes for a backfill.
SET lock_timeout='5s';
ALTER TABLE public.signal_pipeline_stage_timings ADD COLUMN classified_count bigint;
CREATE FUNCTION public.signal_classification_counter_v1() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
  IF TG_TABLE_NAME='signal_pipeline_stage_timings' THEN
    NEW.classified_count:=0;
    RETURN NEW;
  END IF;
  IF TG_OP='INSERT' THEN
    UPDATE public.signal_pipeline_stage_timings t SET classified_count=t.classified_count+p.n
    FROM (SELECT d.workspace_id,d.run_id,count(*) n
      FROM received d JOIN public.signal_mass_labeling_runs m
        ON m.run_id=d.run_id AND m.map_id=d.map_id AND m.workspace_id=d.workspace_id
      WHERE d.status IN ('labeled','abstained') GROUP BY d.workspace_id,d.run_id) p
    WHERE t.workspace_id=p.workspace_id AND t.run_id=p.run_id AND t.stage='classification'
      AND t.classified_count IS NOT NULL;
  ELSE
    -- Recovery may replace a failed result. Replaying a success is neutral.
    UPDATE public.signal_pipeline_stage_timings t SET classified_count=t.classified_count+1
    WHERE t.workspace_id=NEW.workspace_id AND t.stage='classification' AND t.run_id=NEW.run_id
      AND t.classified_count IS NOT NULL AND EXISTS(
        SELECT FROM public.signal_mass_labeling_runs WHERE run_id=NEW.run_id AND map_id=NEW.map_id AND workspace_id=NEW.workspace_id);
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.signal_classification_counter_v1() FROM PUBLIC;
DO $$ DECLARE r text; BEGIN
  FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS(SELECT FROM pg_roles WHERE rolname=r) THEN
      EXECUTE format('REVOKE ALL ON FUNCTION public.signal_classification_counter_v1() FROM %I',r);
    END IF;
  END LOOP;
END $$;
CREATE TRIGGER classification_count_start BEFORE INSERT ON public.signal_pipeline_stage_timings
  FOR EACH ROW WHEN (NEW.stage='classification') EXECUTE FUNCTION public.signal_classification_counter_v1();
CREATE TRIGGER classification_count_page AFTER INSERT ON public.signal_mass_labeling_results
  REFERENCING NEW TABLE AS received FOR EACH STATEMENT EXECUTE FUNCTION public.signal_classification_counter_v1();
CREATE TRIGGER classification_count_recovery AFTER UPDATE OF status ON public.signal_mass_labeling_results
  FOR EACH ROW WHEN (OLD.status NOT IN ('labeled','abstained') AND NEW.status IN ('labeled','abstained'))
  EXECUTE FUNCTION public.signal_classification_counter_v1();
RESET lock_timeout;
