-- One active fictional edition per workspace. Links never follow a later edition.
CREATE TABLE study_example_publications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES signal_workspaces(id),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  brand_id uuid NOT NULL REFERENCES brands(id),
  published_by uuid NOT NULL REFERENCES users(id),
  published_at timestamptz NOT NULL DEFAULT now(),
  withdrawn_at timestamptz,
  manifest jsonb NOT NULL CHECK (manifest ?& ARRAY['kit','theme','recipe','html','document','language']),
  snapshot bytea NOT NULL,
  fingerprint text NOT NULL CHECK(fingerprint ~ '^[0-9a-f]{64}$')
);
CREATE UNIQUE INDEX study_example_current ON study_example_publications(workspace_id) WHERE withdrawn_at IS NULL;

CREATE TABLE study_example_links (
  digest text PRIMARY KEY CHECK(digest ~ '^[0-9a-f]{64}$'),
  publication_id uuid NOT NULL REFERENCES study_example_publications(id),
  recipient_id uuid NOT NULL REFERENCES users(id),
  access_id uuid NOT NULL,
  granted_at timestamptz NOT NULL,
  shared_by uuid NOT NULL REFERENCES users(id),
  issued_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL CHECK (expires_at > issued_at AND expires_at <= issued_at + interval '7 days'),
  revoked_at timestamptz
);
CREATE UNIQUE INDEX study_example_recipient ON study_example_links(publication_id, recipient_id) WHERE revoked_at IS NULL;
ALTER TABLE study_example_publications ENABLE ROW LEVEL SECURITY;
ALTER TABLE study_example_links ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE study_example_publications FROM PUBLIC;
REVOKE ALL ON TABLE study_example_links FROM PUBLIC;
DO $$ DECLARE r text; BEGIN
  FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS (SELECT FROM pg_roles WHERE rolname=r) THEN
      EXECUTE format('REVOKE ALL ON TABLE study_example_publications FROM %I',r);
      EXECUTE format('REVOKE ALL ON TABLE study_example_links FROM %I',r);
    END IF;
  END LOOP;
END $$;
