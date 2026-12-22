-- The previous partial index allows at most one live row per workspace.
-- Install the new index and the backfill under the same short, exclusive lock.
-- Historical examples without a revision keep their own single NULL slot.
SET lock_timeout = '5s';
ALTER TABLE study_example_publications ADD COLUMN study_id uuid REFERENCES signal_studies(id);

-- 0389 blocks every update of withdrawn snapshots. Keep the exemption local
-- to this statement, including when an operator runs the file in autocommit.
DO $$
BEGIN
  ALTER TABLE study_example_publications DISABLE TRIGGER freeze_spec_publication;
  UPDATE study_example_publications p SET study_id = r.study_id
    FROM study_spec_revisions r WHERE p.workspace_id=r.workspace_id AND p.spec_revision_id=r.id;
  ALTER TABLE study_example_publications ENABLE TRIGGER freeze_spec_publication;
END $$;
UPDATE study_example_publications p SET study_id = r.study_id
  FROM study_revisions r WHERE p.workspace_id=r.workspace_id AND p.revision_id=r.id;

ALTER TABLE study_example_publications ADD CONSTRAINT study_publication_owner
  CHECK ((study_id IS NULL) = (revision_id IS NULL AND spec_revision_id IS NULL));

-- Also bind older writers during rollout. A publication and all of its links
-- stay pinned to the same study even after withdrawal.
CREATE FUNCTION public.bind_publication_study() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE owner_id uuid;
BEGIN
  IF TG_OP='UPDATE' THEN
    IF (NEW.workspace_id,NEW.brand_id,NEW.organization_id,NEW.study_id,NEW.revision_id,NEW.spec_revision_id)
      IS DISTINCT FROM (OLD.workspace_id,OLD.brand_id,OLD.organization_id,OLD.study_id,OLD.revision_id,OLD.spec_revision_id)
      THEN RAISE EXCEPTION 'study_publication_immutable'; END IF;
    RETURN NEW;
  END IF;
  IF NEW.spec_revision_id IS NOT NULL THEN
    SELECT study_id INTO STRICT owner_id FROM public.study_spec_revisions
      WHERE workspace_id=NEW.workspace_id AND id=NEW.spec_revision_id;
  ELSIF NEW.revision_id IS NOT NULL THEN
    SELECT study_id INTO STRICT owner_id FROM public.study_revisions
      WHERE workspace_id=NEW.workspace_id AND id=NEW.revision_id;
  END IF;
  IF (NEW.study_id IS NOT NULL AND NEW.study_id IS DISTINCT FROM owner_id) OR
     (owner_id IS NOT NULL AND NOT EXISTS (SELECT FROM public.signal_studies
       WHERE workspace_id=NEW.workspace_id AND id=owner_id))
    THEN RAISE EXCEPTION 'study_publication_scope'; END IF;
  NEW.study_id := owner_id;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.bind_publication_study() FROM PUBLIC;
CREATE TRIGGER bind_publication_study BEFORE INSERT OR UPDATE ON study_example_publications
  FOR EACH ROW EXECUTE FUNCTION public.bind_publication_study();

CREATE UNIQUE INDEX study_current_by_study ON study_example_publications(workspace_id,study_id)
  NULLS NOT DISTINCT WHERE withdrawn_at IS NULL;
DROP INDEX study_example_current;
ALTER TABLE study_example_publications ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE study_example_publications FROM PUBLIC;
DO $$ DECLARE r text; BEGIN
  FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS(SELECT FROM pg_roles WHERE rolname=r) THEN
      EXECUTE format('REVOKE ALL ON TABLE study_example_publications FROM %I',r);
      EXECUTE format('REVOKE ALL ON FUNCTION public.bind_publication_study() FROM %I',r);
    END IF;
  END LOOP;
END $$;
RESET lock_timeout;
