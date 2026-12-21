-- 0385 gave each snapshot an identity. Enforce append-only semantics even
-- for writes outside the application and reject inconsistent parent keys.
SET lock_timeout = '5s';
CREATE FUNCTION public.guard_study_refs() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'study_refs_immutable';
  END IF;
  IF NOT EXISTS (SELECT FROM public.signal_workspaces w
                 WHERE w.id = NEW.workspace_id AND w.brand_id = NEW.brand_id)
     OR (NEW.study_id IS NOT NULL AND NOT EXISTS (
         SELECT FROM public.signal_studies s
         WHERE s.id = NEW.study_id AND s.workspace_id = NEW.workspace_id)) THEN
    RAISE EXCEPTION 'study_refs_scope_mismatch';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_study_refs() FROM PUBLIC;
DO $$
DECLARE role_name text;
BEGIN
  FOREACH role_name IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=role_name) THEN
      EXECUTE format('REVOKE ALL ON FUNCTION public.guard_study_refs() FROM %I',role_name);
    END IF;
  END LOOP;
END $$;
CREATE TRIGGER study_refs_check_scope BEFORE INSERT ON public.study_refs
  FOR EACH ROW EXECUTE FUNCTION public.guard_study_refs();
CREATE TRIGGER study_refs_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON public.study_refs
  FOR EACH STATEMENT EXECUTE FUNCTION public.guard_study_refs();
RESET lock_timeout;
