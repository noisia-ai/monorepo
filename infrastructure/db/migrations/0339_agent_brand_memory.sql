-- A detached store is kept as a retirement receipt until the provider has
-- archived it. No customer content or contact information belongs here.
CREATE TABLE agent_brand_memory (
  slot uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  brand_id uuid NOT NULL,
  remote_id text UNIQUE,
  claimed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  retired_at timestamptz,
  archived_at timestamptz
);
CREATE UNIQUE INDEX agent_brand_memory_active ON agent_brand_memory(brand_id) WHERE retired_at IS NULL;
CREATE INDEX agent_brand_memory_outbox ON agent_brand_memory(retired_at)
  WHERE retired_at IS NOT NULL AND archived_at IS NULL;

CREATE FUNCTION retire_agent_brand_memory() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog,public AS $$
BEGIN
  IF TG_OP='DELETE' OR NEW.status <> 'active' OR OLD.organization_id IS DISTINCT FROM NEW.organization_id THEN
    UPDATE public.agent_brand_memory SET retired_at=clock_timestamp()
      WHERE brand_id=OLD.id AND retired_at IS NULL;
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER retire_agent_brand_memory AFTER UPDATE OF status,organization_id OR DELETE ON brands
  FOR EACH ROW EXECUTE FUNCTION retire_agent_brand_memory();

CREATE TABLE agent_session_events (
  event_id text PRIMARY KEY,
  remote_id text NOT NULL,
  kind text NOT NULL CHECK(kind IN ('session.status_idled','session.status_terminated')),
  occurred_at timestamptz NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX agent_session_events_remote ON agent_session_events(remote_id,occurred_at DESC);
ALTER TABLE agent_brand_memory ENABLE ROW LEVEL SECURITY;
ALTER TABLE agent_session_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE agent_brand_memory FROM PUBLIC;
REVOKE ALL ON TABLE agent_session_events FROM PUBLIC;
REVOKE ALL ON FUNCTION retire_agent_brand_memory() FROM PUBLIC;
DO $$ DECLARE r text; BEGIN
  FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS (SELECT FROM pg_roles WHERE rolname=r) THEN
      EXECUTE format('REVOKE ALL ON TABLE agent_brand_memory FROM %I',r);
      EXECUTE format('REVOKE ALL ON TABLE agent_session_events FROM %I',r);
      EXECUTE format('REVOKE ALL ON FUNCTION retire_agent_brand_memory() FROM %I',r);
    END IF;
  END LOOP;
END $$;

-- A file may be uploaded before its provider session gets an ID. Keep a
-- cleanup handle even if the session never opens.
CREATE TABLE agent_upload_retention (
  file_id text PRIMARY KEY,
  remote_id text,
  uploaded_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE agent_upload_retention ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE agent_upload_retention FROM PUBLIC;
DO $$ DECLARE r text; BEGIN
  FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS (SELECT FROM pg_roles WHERE rolname=r) THEN
      EXECUTE format('REVOKE ALL ON TABLE agent_upload_retention FROM %I',r);
    END IF;
  END LOOP;
END $$;
