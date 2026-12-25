-- One frozen measurement per source revision. The existing publication still
-- owns the link, downloads and resolved stories until an explicit publication.
SET lock_timeout='5s';
CREATE TABLE study_edition_updates (
  workspace_id uuid NOT NULL,
  study_id uuid NOT NULL,
  base_revision integer NOT NULL,
  measurement_id uuid PRIMARY KEY REFERENCES signal_studies(id),
  actor_id uuid NOT NULL REFERENCES users(id),
  through_day date NOT NULL,
  until_day date NOT NULL CHECK (until_day>=through_day),
  state text NOT NULL DEFAULT 'measuring' CHECK (state IN ('measuring','editing','ready','failed','obsolete')),
  lease uuid, lease_until timestamptz,
  changes jsonb CHECK (jsonb_typeof(changes)='array'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(workspace_id,study_id,base_revision),
  FOREIGN KEY(workspace_id,study_id,base_revision) REFERENCES study_spec_revisions(workspace_id,study_id,revision),
  CHECK ((state='editing')=(lease IS NOT NULL AND lease_until IS NOT NULL)),
  CHECK ((state='ready')=(changes IS NOT NULL))
);
CREATE UNIQUE INDEX study_edition_active ON study_edition_updates(study_id) WHERE state IN ('measuring','editing');
CREATE INDEX study_edition_pending ON study_edition_updates(created_at) WHERE state IN ('measuring','editing');
ALTER TABLE study_edition_updates ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE study_edition_updates FROM PUBLIC;
DO $$ DECLARE r text; BEGIN
  FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS(SELECT FROM pg_roles WHERE rolname=r) THEN
      EXECUTE format('REVOKE ALL ON TABLE public.study_edition_updates FROM %I',r);
    END IF;
  END LOOP;
END $$;
RESET lock_timeout;
