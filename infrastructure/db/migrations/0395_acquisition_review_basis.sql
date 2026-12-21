-- Preserve the old receipts verbatim: the previous fixed message could
-- also have been typed by a person, so it cannot be classified retroactively.
SET lock_timeout = '5s';

ALTER TABLE public.signal_acquisition_query_review_events
  ADD COLUMN decision_basis text NOT NULL DEFAULT 'legacy',
  DROP CONSTRAINT signal_acquisition_query_review_events_evidence_check,
  ADD CONSTRAINT acquisition_review_basis_check CHECK (
    (decision_basis IN ('legacy','provided') AND length(btrim(evidence)) BETWEEN 1 AND 500)
    OR (decision_basis='author' AND decision='approved' AND evidence='')
  );
ALTER TABLE public.signal_acquisition_query_review_events ALTER COLUMN decision_basis SET DEFAULT 'provided';

CREATE FUNCTION public.check_acquisition_review_author() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF NEW.decision_basis = 'legacy' OR (NEW.decision_basis = 'author' AND NOT EXISTS (
    SELECT FROM public.signal_acquisition_query_versions q
    WHERE q.workspace_id=NEW.workspace_id AND q.id=NEW.query_version_id
      AND q.origin_kind='operator' AND q.origin_reference_id IS NULL
      AND q.carried_from_query_version_id IS NULL AND q.created_by_user_id=NEW.decided_by_user_id
  )) THEN
    RAISE EXCEPTION 'Search review requires evidence' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.check_acquisition_review_author() FROM PUBLIC;

CREATE TRIGGER acquisition_review_author_guard
  BEFORE INSERT ON public.signal_acquisition_query_review_events
  FOR EACH ROW EXECUTE FUNCTION public.check_acquisition_review_author();

ALTER TABLE public.signal_acquisition_query_review_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.signal_acquisition_query_review_events FROM PUBLIC;
DO $$
DECLARE r text;
BEGIN
  FOR r IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated') LOOP
    EXECUTE format('REVOKE ALL ON TABLE public.signal_acquisition_query_review_events FROM %I',r);
    EXECUTE format('REVOKE ALL ON FUNCTION public.check_acquisition_review_author() FROM %I',r);
  END LOOP;
END $$;
RESET lock_timeout;
