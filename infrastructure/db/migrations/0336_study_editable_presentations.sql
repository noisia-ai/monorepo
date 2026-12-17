-- After 0335. Historical publications remain readable without a presentation.
SET lock_timeout = '5s';
ALTER TABLE study_example_publications
  ADD COLUMN pptx bytea,
  ADD COLUMN pptx_sha256 text,
  ADD COLUMN pptx_source text,
  ADD CONSTRAINT study_edition_pptx CHECK (
    (pptx IS NULL AND pptx_sha256 IS NULL AND pptx_source IS NULL) OR
    (revision_id IS NOT NULL AND pptx_source IS NOT NULL AND pptx_source=fingerprint
      AND pptx_sha256 IS NOT NULL AND pptx_sha256 ~ '^[0-9a-f]{64}$'
      AND ((withdrawn_at IS NULL AND pptx IS NOT NULL AND pptx_sha256=encode(sha256(pptx),'hex'))
        OR (withdrawn_at IS NOT NULL AND pptx IS NULL)))
  );

-- An older Studio instance can still withdraw a publication during a rollout.
CREATE FUNCTION clear_withdrawn_study_files() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF NEW.withdrawn_at IS NOT NULL THEN
    NEW.pdf := NULL;
    NEW.pptx := NULL;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER study_publication_clear_files BEFORE UPDATE OF withdrawn_at
  ON study_example_publications FOR EACH ROW EXECUTE FUNCTION clear_withdrawn_study_files();

ALTER TABLE study_example_publications ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE study_example_publications FROM PUBLIC;
REVOKE ALL ON FUNCTION clear_withdrawn_study_files() FROM PUBLIC;
DO $$ DECLARE r text; BEGIN
  FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS(SELECT FROM pg_roles WHERE rolname=r) THEN
      EXECUTE format('REVOKE ALL ON TABLE study_example_publications FROM %I',r);
      EXECUTE format('REVOKE ALL ON FUNCTION clear_withdrawn_study_files() FROM %I',r);
    END IF;
  END LOOP;
END $$;
RESET lock_timeout;
