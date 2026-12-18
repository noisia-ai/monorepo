-- The vectors of a brand's mentions leave a usage receipt too: one row per call to the provider when it settles, as a
-- call that classifies does. Until now they were only in their own ledger of reservations and nobody saw them in Usage.
-- The function is 0344's, with that one path added; every other path is as it was.
SET lock_timeout='5s';
CREATE OR REPLACE FUNCTION record_noisia_usage() RETURNS trigger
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
 ELSIF TG_TABLE_NAME='signal_workspace_embedding_calls' THEN
  -- Settled once per call; what was reserved for it is the estimate. The person and the model are the run's.
  IF NEW.settled_micro_usd IS NULL THEN RETURN NEW; END IF;
  SELECT actor_user_id,profile->>'model' INTO a,m FROM signal_workspace_embedding_runs WHERE id=NEW.run_id;
  session_key:=NEW.run_id::text; charge_key:=NEW.id::text;
  f:='motor'; w:=NEW.workspace_id;
  estimate:=NEW.reserved_micro_usd/10000.0; actual:=NEW.settled_micro_usd/10000.0;
 ELSIF TG_TABLE_NAME='metric_interpretation_runs' THEN
  -- Each run publishes its final USD total, not an incremental token debit.
  -- The existing source digest handles replays of the same settlement.
  IF NEW.actual_cost_usd<=0 THEN RETURN NEW; END IF;
  session_key:=NEW.id::text;
  f:='motor'; w:=NEW.workspace_id; m:=NEW.model_version;
  estimate:=NEW.estimated_cost_usd*100; actual:=NEW.actual_cost_usd*100;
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
   IF actual>0 AND (NEW.receipt->>'step_baseline')::numeric=OLD.spent_micro_usd THEN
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
REVOKE ALL ON FUNCTION record_noisia_usage() FROM PUBLIC;
DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname=r) THEN
      EXECUTE format('REVOKE ALL ON FUNCTION record_noisia_usage() FROM %I',r);
    END IF;
  END LOOP;
END;
$$;

CREATE OR REPLACE TRIGGER usage_vectors
 AFTER INSERT OR UPDATE OF settled_micro_usd ON public.signal_workspace_embedding_calls
 FOR EACH ROW EXECUTE FUNCTION public.record_noisia_usage();
RESET lock_timeout;
