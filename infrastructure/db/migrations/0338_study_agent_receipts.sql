-- Retain only the settled cumulative charge, not the conversation.
CREATE TABLE study_agent_receipts (
  session_digest bytea PRIMARY KEY,
  organization_id uuid NOT NULL,
  cents numeric NOT NULL CHECK (cents >= 0),
  settled_at timestamptz NOT NULL
);
ALTER TABLE study_agent_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE study_agent_receipts FROM PUBLIC;
DO $$ DECLARE r text; BEGIN
  FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS (SELECT FROM pg_roles WHERE rolname=r) THEN
      EXECUTE format('REVOKE ALL ON TABLE study_agent_receipts FROM %I',r);
    END IF;
  END LOOP;
END $$;

ALTER TABLE study_agent_sessions ADD CONSTRAINT study_journal_limit
  CHECK (octet_length(journal::text)<=8388608);
ALTER TABLE study_theme_layers ADD CONSTRAINT study_theme_catalog CHECK (
  settings <> '{}'::jsonb AND settings - ARRAY['logo','accent','icons'] = '{}'::jsonb
  AND (NOT settings ? 'logo' OR coalesce(settings->>'logo' IN ('noisia','faro'),false))
  AND (NOT settings ? 'accent' OR coalesce(settings->>'accent' IN ('ink','teal'),false))
  AND (NOT settings ? 'icons' OR coalesce(settings->>'icons' IN ('delivery','research'),false))
);
