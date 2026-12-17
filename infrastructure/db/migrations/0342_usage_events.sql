-- A receipt projection and durable analytics outbox. No conversation, email,
-- file name, prompt, provider session id or access token is copied here.
SET lock_timeout='5s';
CREATE TABLE noisia_usage_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 source_digest bytea UNIQUE NOT NULL CHECK(octet_length(source_digest)=32),
 session_digest bytea NOT NULL CHECK(octet_length(session_digest)=32),
 observed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 feature text NOT NULL CHECK(feature IN ('alta','brief','fuentes','preguntas','estudios','redaccion','clasificacion','motor')),
 profile text CHECK(profile IN ('alta','fuentes','analista','estudio','redactor','cliente')),
 profile_version integer CHECK(profile_version>0),
 model text,
 actor_id uuid, organization_id uuid, brand_id uuid, workspace_id uuid,
 estimated_cents numeric CHECK(estimated_cents>=0),
 actual_cents numeric CHECK(actual_cents>=0),
 paused boolean NOT NULL,
 sent_at timestamptz, retry_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX noisia_usage_pending ON noisia_usage_events(retry_at,id) WHERE sent_at IS NULL;
CREATE INDEX noisia_usage_session ON noisia_usage_events(session_digest);
CREATE INDEX noisia_usage_month ON noisia_usage_events(observed_at,organization_id,brand_id);
ALTER TABLE noisia_usage_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE noisia_usage_events FROM PUBLIC;
DO $$ DECLARE r text; BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
  IF EXISTS (SELECT FROM pg_roles WHERE rolname=r) THEN
   EXECUTE format('REVOKE ALL ON TABLE noisia_usage_events FROM %I',r);
  END IF;
 END LOOP;
END $$;

CREATE FUNCTION record_noisia_usage() RETURNS trigger
LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE
 f text; p text; v int; m text; a uuid; o uuid; b uuid; w uuid;
 estimate numeric; actual numeric; stopped boolean:=false;
 session_key text; charge_key text; charge jsonb;
BEGIN
 IF TG_TABLE_NAME IN ('study_agent_sessions','onboarding_agent_sessions') THEN
  charge:=NEW.journal->'usageReceipt';
  IF charge IS NULL OR NEW.remote_id IS NULL THEN RETURN NEW; END IF;
  IF TG_OP='UPDATE' AND OLD.journal->'usageReceipt'=charge THEN RETURN NEW; END IF;
  session_key:=NEW.remote_id;
  charge_key:=charge->>'turn';
  p:=charge->>'profile'; v:=(charge->>'version')::int;
  m:='claude-sonnet-5-5';
  estimate:=(charge->>'estimate')::numeric;
  actual:=(charge->>'actual')::numeric;
  stopped:=(charge->>'paused')::boolean;
  IF TG_TABLE_NAME='onboarding_agent_sessions' THEN
   SELECT c.opened_by_user_id,c.brand_id,coalesce(br.organization_id,u.organization_id)
    INTO a,b,o FROM brand_onboarding_conversations c JOIN users u ON u.id=c.opened_by_user_id
    LEFT JOIN brands br ON br.id=c.brand_id WHERE c.id=NEW.conversation_id;
   f:='alta';
  ELSE
   a:=NEW.actor_id; b:=NEW.brand_id; o:=NEW.organization_id; w:=NEW.workspace_id;
   f:=CASE NEW.feature WHEN 'questions' THEN 'preguntas' WHEN 'connectors' THEN 'fuentes' ELSE 'estudios' END;
  END IF;
 ELSIF TG_TABLE_NAME='mention_query_receipts' THEN
  IF NEW.state<>'done' OR NEW.micro_usd IS NULL THEN RETURN NEW; END IF;
  session_key:=NEW.id::text; f:='preguntas'; m:=NEW.model; w:=NEW.workspace_id; a:=NEW.actor_id;
  actual:=NEW.micro_usd/10000.0;
  IF TG_OP='UPDATE' THEN estimate:=OLD.micro_usd/10000.0; END IF;
 ELSIF TG_TABLE_NAME='brand_question_receipts' THEN
  IF NEW.state NOT IN ('done','invalid','paused') THEN RETURN NEW; END IF;
  SELECT actor_id,workspace_id INTO a,w FROM brand_question_accounts WHERE scope_hash=NEW.scope_hash;
  session_key:=NEW.scope_hash; charge_key:=NEW.request_key::text||':'||NEW.state; f:='preguntas'; m:=NEW.model;
  stopped:=NEW.state='paused'; actual:=CASE WHEN stopped THEN 0 ELSE NEW.amount_micro_usd/10000.0 END;
  IF TG_OP='UPDATE' THEN estimate:=OLD.amount_micro_usd/10000.0; END IF;
 ELSIF TG_TABLE_NAME='study_writing_jobs' THEN
  IF NEW.spent_micro_usd IS NULL THEN RETURN NEW; END IF;
  session_key:=NEW.study_id::text; charge_key:=NEW.id::text;
  f:='redaccion'; a:=NEW.actor_id; w:=NEW.workspace_id; m:=NEW.model;
  estimate:=NEW.reserved_micro_usd/10000.0; actual:=NEW.spent_micro_usd/10000.0;
  stopped:=NEW.spent_micro_usd>=NEW.cap_micro_usd;
 ELSIF TG_TABLE_NAME='brand_intake_agent_runs' THEN
  IF NEW.cost_micro_usd IS NULL THEN RETURN NEW; END IF;
  session_key:=NEW.id::text;
  f:=CASE NEW.kind WHEN 'brand_research' THEN 'alta' ELSE 'brief' END;
  a:=NEW.actor_user_id; b:=NEW.brand_id; m:=NEW.model;
  estimate:=NEW.cap_micro_usd/10000.0; actual:=NEW.cost_micro_usd/10000.0;
  stopped:=NEW.exceeded_cap;
 ELSIF TG_TABLE_NAME='signal_connector_receipts' THEN
  SELECT run.workspace_id,run.actor_id,run.id::text,attempt.micro_usd/10000.0,run.status='paused_budget'
   INTO w,a,session_key,estimate,stopped
   FROM signal_connector_attempts attempt JOIN signal_connector_runs run ON run.id=attempt.run_id
   WHERE attempt.id=NEW.attempt_id;
  charge_key:=NEW.attempt_id::text; actual:=NEW.micro_usd/10000.0; f:='fuentes';
 ELSIF TG_TABLE_NAME='signal_labeling_calls' THEN
  IF NEW.settled_micro_usd IS NULL THEN RETURN NEW; END IF;
  SELECT actor_user_id INTO a FROM signal_labeling_runs WHERE id=NEW.run_id;
  session_key:=NEW.run_id::text; charge_key:=NEW.id::text;
  f:='clasificacion'; w:=NEW.workspace_id; m:=NEW.model;
  estimate:=NEW.reserved_micro_usd/10000.0; actual:=NEW.settled_micro_usd/10000.0;
 ELSIF TG_TABLE_NAME='signal_monitoring_insight_calls' THEN
  IF NEW.settled_micro_usd IS NULL THEN RETURN NEW; END IF;
  SELECT actor_user_id,configuration->>'model' INTO a,m FROM signal_monitoring_insight_runs WHERE id=NEW.run_id;
  session_key:=NEW.run_id::text; charge_key:=NEW.id::text;
  f:='motor'; w:=NEW.workspace_id;
  estimate:=NEW.reserved_micro_usd/10000.0; actual:=NEW.settled_micro_usd/10000.0;
 ELSIF TG_TABLE_NAME IN ('signal_studies','signal_listening_runs') THEN
  -- Study totals include their own listening passes. Never count both.
  IF TG_TABLE_NAME='signal_listening_runs' THEN
   IF NEW.kind='study' OR NEW.status IN ('queued','running') THEN RETURN NEW; END IF;
   f:='motor'; m:='jev';
  ELSE
   -- settleWriting updates both the study balance and the job receipt.
   -- Only the latter is a charge. Other study deltas remain independent.
   IF EXISTS (SELECT 1 FROM jsonb_object_keys(NEW.state->'answers') AS added(k)
     WHERE k ~ '^edition_xl:(billed|unused|unknown|settled):[0-9]+$'
       AND NOT coalesce(OLD.state->'answers','{}'::jsonb) ? k) THEN RETURN NEW; END IF;
   f:='estudios';
  END IF;
  stopped:=NEW.status='cap_reached' OR coalesce(NEW.error_code='study_cap_reached',false);
  session_key:=NEW.id::text;
  w:=NEW.workspace_id; a:=NEW.requested_by_user_id;
  IF TG_TABLE_NAME='signal_listening_runs' THEN
   IF NEW.kind='topics_round' AND a IS NULL THEN
    SELECT c.requested_by_user_id INTO a
     FROM signal_listening_rounds r JOIN signal_listening_cycles c ON c.id=r.cycle_id
     WHERE r.id::text=NEW.plan->>'round_id' AND r.workspace_id=w AND c.workspace_id=w;
   END IF;
   -- A run can resume after a cap. Debit only the part not already settled.
   SELECT NEW.spent_micro_usd/10000.0-coalesce(sum(e.actual_cents),0) INTO actual
    FROM noisia_usage_events e
    WHERE e.session_digest=sha256(convert_to(TG_TABLE_NAME||':'||session_key,'UTF8'));
  ELSE
   actual:=(NEW.spent_micro_usd-OLD.spent_micro_usd)/10000.0;
   -- The first debit of each step carries its server-side estimate once.
   IF (NEW.receipt->>'step_baseline')::numeric=OLD.spent_micro_usd THEN
    estimate:=(NEW.receipt->>'step_estimate')::numeric/10000.0;
   END IF;
  END IF;
  IF actual<0 OR (actual=0 AND NOT stopped) THEN RETURN NEW; END IF;
  charge_key:=NEW.spent_micro_usd::text||':'||stopped::text;
 END IF;
 IF w IS NOT NULL THEN
  SELECT organization_id,brand_id INTO o,b FROM signal_workspaces WHERE id=w;
 ELSIF b IS NOT NULL THEN
  SELECT organization_id INTO o FROM brands WHERE id=b;
 ELSE
  o:=coalesce(o,(SELECT organization_id FROM users WHERE id=a));
 END IF;
 session_key:=TG_TABLE_NAME||':'||session_key;
 INSERT INTO noisia_usage_events(source_digest,session_digest,feature,profile,profile_version,model,actor_id,
  organization_id,brand_id,workspace_id,estimated_cents,actual_cents,paused)
 VALUES(sha256(convert_to(session_key||':'||coalesce(charge_key,''),'UTF8')),sha256(convert_to(session_key,'UTF8')),
  f,p,v,m,a,o,b,w,estimate,actual,stopped) ON CONFLICT(source_digest) DO NOTHING;
 RETURN NEW;
END;
$$;
CREATE TRIGGER usage_study_chat AFTER INSERT OR UPDATE OF journal ON study_agent_sessions FOR EACH ROW EXECUTE FUNCTION record_noisia_usage();
CREATE TRIGGER usage_onboarding AFTER INSERT OR UPDATE OF journal ON onboarding_agent_sessions FOR EACH ROW EXECUTE FUNCTION record_noisia_usage();
CREATE TRIGGER usage_queries AFTER INSERT OR UPDATE OF state ON mention_query_receipts FOR EACH ROW EXECUTE FUNCTION record_noisia_usage();
CREATE TRIGGER usage_questions AFTER INSERT OR UPDATE OF state ON brand_question_receipts FOR EACH ROW EXECUTE FUNCTION record_noisia_usage();
CREATE TRIGGER usage_writing AFTER INSERT OR UPDATE OF spent_micro_usd ON study_writing_jobs FOR EACH ROW EXECUTE FUNCTION record_noisia_usage();
CREATE TRIGGER usage_brief AFTER INSERT OR UPDATE OF cost_micro_usd ON brand_intake_agent_runs FOR EACH ROW EXECUTE FUNCTION record_noisia_usage();
CREATE TRIGGER usage_connector AFTER INSERT ON signal_connector_receipts FOR EACH ROW EXECUTE FUNCTION record_noisia_usage();
CREATE TRIGGER usage_label AFTER INSERT OR UPDATE OF settled_micro_usd ON signal_labeling_calls FOR EACH ROW EXECUTE FUNCTION record_noisia_usage();
CREATE TRIGGER usage_insight AFTER INSERT OR UPDATE OF settled_micro_usd ON signal_monitoring_insight_calls FOR EACH ROW EXECUTE FUNCTION record_noisia_usage();
CREATE TRIGGER usage_study AFTER UPDATE OF spent_micro_usd,status,error_code ON signal_studies FOR EACH ROW EXECUTE FUNCTION record_noisia_usage();
CREATE TRIGGER usage_listening AFTER UPDATE OF spent_micro_usd,status,error_code ON signal_listening_runs FOR EACH ROW EXECUTE FUNCTION record_noisia_usage();
-- The first agent conversation predates the brand. Attribute only its own
-- projection when the creator links that brand, without changing any charge,
-- repeating delivery or inferring identity from an organization name.
CREATE INDEX noisia_usage_unassigned ON noisia_usage_events(session_digest)
 WHERE feature='alta' AND brand_id IS NULL;
CREATE FUNCTION link_onboarding_usage() RETURNS trigger LANGUAGE plpgsql
 SET search_path=public,pg_temp AS $$
BEGIN
 UPDATE noisia_usage_events e
    SET organization_id=b.organization_id,brand_id=b.id,workspace_id=w.id
   FROM onboarding_agent_sessions s
   JOIN brands b ON b.id=NEW.brand_id
   LEFT JOIN signal_workspaces w ON w.organization_id=b.organization_id AND w.brand_id=b.id
  WHERE s.conversation_id=NEW.id AND s.remote_id IS NOT NULL
    AND e.session_digest=sha256(convert_to('onboarding_agent_sessions:'||s.remote_id,'UTF8'))
    AND e.feature='alta' AND e.profile='alta' AND e.brand_id IS NULL
    AND e.actor_id=NEW.opened_by_user_id;
 RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION link_onboarding_usage() FROM PUBLIC;
REVOKE ALL ON FUNCTION record_noisia_usage() FROM PUBLIC;
CREATE TRIGGER usage_brand_link AFTER UPDATE OF brand_id ON brand_onboarding_conversations
 FOR EACH ROW WHEN (OLD.brand_id IS NULL AND NEW.brand_id IS NOT NULL)
 EXECUTE FUNCTION link_onboarding_usage();
DO $$ DECLARE r text; BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
  IF EXISTS (SELECT FROM pg_roles WHERE rolname=r) THEN
   EXECUTE format('REVOKE ALL ON FUNCTION link_onboarding_usage() FROM %I',r);
   EXECUTE format('REVOKE ALL ON FUNCTION record_noisia_usage() FROM %I',r);
  END IF;
 END LOOP;
END $$;
RESET lock_timeout;
