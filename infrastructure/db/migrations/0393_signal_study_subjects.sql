-- The target choices travel with the capped axes run in signal_listening_questions.
-- Protect the private output and check its brand roster against the frozen brief.
-- NOT VALID avoids scanning historical studies. Old outputs need no backfill.
SET lock_timeout='5s';
ALTER TABLE public.signal_studies ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.signal_studies FROM PUBLIC;
DO $$ DECLARE r text; BEGIN
  FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS (SELECT FROM pg_roles WHERE rolname=r) THEN
      EXECUTE format('REVOKE ALL ON TABLE public.signal_studies FROM %I',r);
    END IF;
  END LOOP;
END $$;

ALTER TABLE public.signal_studies ADD CONSTRAINT signal_study_subject_roster_v1 CHECK (
  NOT COALESCE(output->'features' ? 'subjects',false) OR (
    jsonb_typeof(output->'subjects')='array'
    AND jsonb_array_length(output->'subjects')=1+jsonb_array_length(subject->'competitors')
    AND output#>>'{subjects,0,key}'='s01'
    AND output#>>'{subjects,0,kind}'='own'
    AND output#>>'{subjects,0,name}'=subject->>'own_brand'
  ) IS TRUE
) NOT VALID;
RESET lock_timeout;
