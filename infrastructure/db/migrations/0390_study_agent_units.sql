SET lock_timeout='5s';
CREATE TABLE study_agent_units (
  workspace_id uuid NOT NULL REFERENCES signal_workspaces(id),
  study_id uuid NOT NULL REFERENCES signal_studies(id),
  actor_id uuid NOT NULL REFERENCES users(id),
  name text NOT NULL,
  attempt integer NOT NULL CHECK(attempt>0),
  key text PRIMARY KEY CHECK(key='estudio:'||study_id::text||':unidad:'||name||':'||attempt::text),
  status text NOT NULL CHECK(status IN ('running','paused','approval','done','failed')),
  revision integer NOT NULL CHECK(revision>=0),
  eta_seconds integer NOT NULL CHECK(eta_seconds>=0),
  lease uuid NOT NULL DEFAULT gen_random_uuid(),
  started_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  finished_at timestamptz, heartbeat_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  reserved bigint NOT NULL CHECK(reserved>=0), actual bigint CHECK(actual>=0),
  allowance bigint NOT NULL CHECK(allowance>0),
  thread text NOT NULL, instruction text NOT NULL, pause_key text,
  language text NOT NULL CHECK(language IN ('en-US','es-MX')),
  UNIQUE(study_id,name,attempt)
);
CREATE UNIQUE INDEX study_unit_active ON study_agent_units(study_id) WHERE status IN ('running','paused','approval');
CREATE TABLE study_explorations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES signal_workspaces(id),
  brand_id uuid NOT NULL REFERENCES brands(id),
  study_id uuid NOT NULL REFERENCES signal_studies(id),
  actor_id uuid NOT NULL REFERENCES users(id),
  turn_key text UNIQUE NOT NULL,
  name text NOT NULL CHECK(length(name) BETWEEN 1 AND 160),
  spec jsonb NOT NULL CHECK(jsonb_typeof(spec)='object' AND octet_length(spec::text)<=65536),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE study_corrections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES signal_workspaces(id),
  study_id uuid NOT NULL REFERENCES signal_studies(id),
  actor_id uuid NOT NULL REFERENCES users(id),
  turn_key text UNIQUE NOT NULL,
  revision integer NOT NULL,
  slide text NOT NULL, reason text NOT NULL CHECK(length(reason) BETWEEN 1 AND 300),
  scope text NOT NULL CHECK(scope IN ('este_estudio','desde_ahora')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY(workspace_id,study_id,revision) REFERENCES study_spec_revisions(workspace_id,study_id,revision)
);
CREATE TABLE study_agent_reviews (
  workspace_id uuid NOT NULL,
  study_id uuid NOT NULL,
  revision integer NOT NULL,
  actor_id uuid NOT NULL REFERENCES users(id),
  batch integer NOT NULL CHECK(batch>=0),
  signature text NOT NULL,
  reserved bigint NOT NULL CHECK(reserved>0),
  actual bigint CHECK(actual>=0),
  findings jsonb,
  dismissed_by uuid REFERENCES users(id), dismissal text,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(workspace_id,study_id,revision,signature,batch),
  FOREIGN KEY(workspace_id,study_id,revision) REFERENCES study_spec_revisions(workspace_id,study_id,revision)
);
ALTER TABLE study_agent_units ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE study_agent_units FROM PUBLIC;
ALTER TABLE study_explorations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE study_explorations FROM PUBLIC;
ALTER TABLE study_corrections ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE study_corrections FROM PUBLIC;
ALTER TABLE study_agent_reviews ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE study_agent_reviews FROM PUBLIC;
DO $$ DECLARE r text; BEGIN
  FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS(SELECT FROM pg_roles WHERE rolname=r) THEN
      EXECUTE format('REVOKE ALL ON TABLE study_agent_units FROM %I',r);
      EXECUTE format('REVOKE ALL ON TABLE study_explorations FROM %I',r);
      EXECUTE format('REVOKE ALL ON TABLE study_corrections FROM %I',r);
      EXECUTE format('REVOKE ALL ON TABLE study_agent_reviews FROM %I',r);
    END IF;
  END LOOP;
END $$;

-- The existing receipt trigger records the legacy model. Correct only the tagged
-- Opus event after usage_study_chat, in the same transaction, without a second debit.
CREATE FUNCTION public.study_composer_model() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE charge jsonb := NEW.journal->'usageReceipt';
BEGIN
  IF charge->>'profile'='estudio' AND charge->>'model'='claude-opus-5-5'
    AND (TG_OP='INSERT' OR OLD.journal->'usageReceipt' IS DISTINCT FROM charge) THEN
    UPDATE public.noisia_usage_events SET model='claude-opus-5-5'
      WHERE source_digest=sha256(convert_to('study_agent_sessions:'||NEW.remote_id||':'||(charge->>'turn'),'UTF8'))
        AND profile='estudio' AND actor_id=NEW.actor_id AND workspace_id=NEW.workspace_id;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.study_composer_model() FROM PUBLIC;
DO $$ DECLARE r text; BEGIN
  FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS(SELECT FROM pg_roles WHERE rolname=r) THEN
      EXECUTE format('REVOKE ALL ON FUNCTION public.study_composer_model() FROM %I',r);
    END IF;
  END LOOP;
END $$;
CREATE TRIGGER usage_study_chat_model AFTER INSERT OR UPDATE OF journal ON study_agent_sessions
  FOR EACH ROW EXECUTE FUNCTION public.study_composer_model();
RESET lock_timeout;
