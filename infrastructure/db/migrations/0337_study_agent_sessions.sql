-- Apply after 0336. An assistant session belongs to one actor and one audience.
CREATE TABLE study_agent_sessions (
  workspace_id uuid NOT NULL REFERENCES signal_workspaces(id),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  brand_id uuid NOT NULL REFERENCES brands(id),
  actor_id uuid NOT NULL REFERENCES users(id),
  thread text NOT NULL CHECK(thread ~ '^[0-9a-f]{64}$'),
  revision bigint NOT NULL CHECK(revision>0),
  remote_id text UNIQUE,
  journal jsonb NOT NULL CHECK(jsonb_typeof(journal)='object'),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id,organization_id,brand_id,actor_id,thread)
);
CREATE INDEX study_agent_expiry ON study_agent_sessions(updated_at);

-- Only approved kit assets. The edition freezes the resolved values.
CREATE TABLE study_theme_layers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  brand_id uuid REFERENCES brands(id),
  revision integer NOT NULL CHECK(revision>0),
  settings jsonb NOT NULL CHECK(jsonb_typeof(settings)='object'),
  UNIQUE NULLS NOT DISTINCT(organization_id,brand_id)
);
ALTER TABLE study_agent_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE study_theme_layers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE study_agent_sessions FROM PUBLIC;
REVOKE ALL ON TABLE study_theme_layers FROM PUBLIC;
DO $$ DECLARE r text; BEGIN
  FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS (SELECT FROM pg_roles WHERE rolname=r) THEN
      EXECUTE format('REVOKE ALL ON TABLE study_agent_sessions FROM %I',r);
      EXECUTE format('REVOKE ALL ON TABLE study_theme_layers FROM %I',r);
    END IF;
  END LOOP;
END $$;
