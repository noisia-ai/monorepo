SET lock_timeout='5s';
CREATE TABLE study_spec_revisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES signal_workspaces(id),
  study_id uuid NOT NULL REFERENCES signal_studies(id),
  revision integer NOT NULL CHECK(revision>0),
  parent integer,
  editor uuid NOT NULL REFERENCES users(id),
  origin text NOT NULL CHECK(origin IN ('persona','turno')),
  turn_key text UNIQUE NOT NULL CHECK(length(turn_key) BETWEEN 1 AND 256),
  request_digest text NOT NULL CHECK(request_digest ~ '^[0-9a-f]{64}$'),
  reason text NOT NULL CHECK(length(reason) BETWEEN 1 AND 300),
  document jsonb NOT NULL CHECK(jsonb_typeof(document)='object' AND document ? 'version'
    AND document->>'version'='study-agent-v1' AND octet_length(document::text)<=4194304),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(workspace_id,study_id,revision),
  UNIQUE(workspace_id,id),
  CHECK ((revision=1 AND parent IS NULL) OR (revision>1 AND parent IS NOT NULL AND parent=revision-1)),
  FOREIGN KEY(workspace_id,study_id,parent) REFERENCES study_spec_revisions(workspace_id,study_id,revision)
);
CREATE FUNCTION public.guard_study_spec() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN RAISE EXCEPTION 'study_spec_immutable'; END IF;
  IF NOT EXISTS(SELECT FROM public.signal_studies WHERE workspace_id=NEW.workspace_id AND id=NEW.study_id)
    THEN RAISE EXCEPTION 'study_spec_scope'; END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_study_spec() FROM PUBLIC;
CREATE TRIGGER study_spec_owner BEFORE INSERT ON study_spec_revisions
  FOR EACH ROW EXECUTE FUNCTION public.guard_study_spec();
CREATE TRIGGER study_spec_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON study_spec_revisions
  FOR EACH STATEMENT EXECUTE FUNCTION public.guard_study_spec();

-- Keep the integrity constraints and file format of old editions intact.
ALTER TABLE study_example_publications
  ADD COLUMN spec_revision_id uuid,
  ADD COLUMN resolved jsonb,
  ADD COLUMN spec_pdf bytea,
  ADD COLUMN spec_pptx bytea,
  ADD COLUMN spec_pdf_sha bytea,
  ADD COLUMN spec_pptx_sha bytea,
  ADD FOREIGN KEY(workspace_id,spec_revision_id) REFERENCES study_spec_revisions(workspace_id,id),
  ADD CONSTRAINT study_spec_publication CHECK (
    (spec_revision_id IS NULL AND num_nonnulls(resolved,spec_pdf,spec_pptx,spec_pdf_sha,spec_pptx_sha)=0)
    OR (spec_revision_id IS NOT NULL AND revision_id IS NULL AND resolved IS NOT NULL AND resolved ? 'page'
      AND spec_pdf_sha IS NOT NULL AND spec_pptx_sha IS NOT NULL AND
      ((withdrawn_at IS NOT NULL AND spec_pdf IS NULL AND spec_pptx IS NULL)
       OR (withdrawn_at IS NULL AND spec_pdf IS NOT NULL AND spec_pptx IS NOT NULL
        AND sha256(spec_pdf)=spec_pdf_sha AND sha256(spec_pptx)=spec_pptx_sha))));
CREATE FUNCTION public.freeze_spec_publication() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
  IF NEW.spec_revision_id IS DISTINCT FROM OLD.spec_revision_id OR NEW.resolved IS DISTINCT FROM OLD.resolved
    OR (OLD.spec_revision_id IS NOT NULL AND (OLD.withdrawn_at IS NOT NULL OR
       (NEW.workspace_id,NEW.brand_id,NEW.organization_id,NEW.spec_pdf_sha,NEW.spec_pptx_sha)
         IS DISTINCT FROM (OLD.workspace_id,OLD.brand_id,OLD.organization_id,OLD.spec_pdf_sha,OLD.spec_pptx_sha)))
    THEN RAISE EXCEPTION 'study_publication_immutable'; END IF;
  IF NEW.withdrawn_at IS NOT NULL THEN NEW.spec_pdf=NULL; NEW.spec_pptx=NULL; END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.freeze_spec_publication() FROM PUBLIC;
CREATE TRIGGER freeze_spec_publication BEFORE UPDATE ON study_example_publications
  FOR EACH ROW EXECUTE FUNCTION public.freeze_spec_publication();
ALTER TABLE study_spec_revisions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE study_spec_revisions FROM PUBLIC;
DO $$ DECLARE r text; BEGIN
  FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS(SELECT FROM pg_roles WHERE rolname=r) THEN
      EXECUTE format('REVOKE ALL ON TABLE study_spec_revisions FROM %I',r);
      EXECUTE format('REVOKE ALL ON FUNCTION public.guard_study_spec() FROM %I',r);
      EXECUTE format('REVOKE ALL ON FUNCTION public.freeze_spec_publication() FROM %I',r);
    END IF;
  END LOOP;
END $$;
RESET lock_timeout;
