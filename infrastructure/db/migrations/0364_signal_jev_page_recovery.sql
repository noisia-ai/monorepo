SET lock_timeout='5s';
CREATE OR REPLACE FUNCTION guard_signal_mass_labeling_jev_recovery_v1() RETURNS trigger
 LANGUAGE plpgsql SET search_path=public,extensions,pg_temp AS $$
DECLARE receipt signal_labeling_calls%ROWTYPE; outcome signal_mass_labeling_results%ROWTYPE;
BEGIN
 SELECT * INTO receipt FROM signal_labeling_calls WHERE workspace_id=NEW.workspace_id AND id=NEW.call_id FOR UPDATE;
 SELECT * INTO outcome FROM signal_mass_labeling_results WHERE workspace_id=NEW.workspace_id AND map_id=NEW.map_id AND root_id=NEW.root_id FOR UPDATE;
 IF receipt.id IS NULL OR outcome.call_id IS DISTINCT FROM receipt.id OR receipt.run_id IS DISTINCT FROM NEW.run_id
  OR receipt.provider<>'typesafe' OR receipt.transport<>'sync' OR receipt.status<>'unknown'
  OR receipt.settled_micro_usd IS NOT NULL OR receipt.usage IS NOT NULL OR receipt.terminal_exposure_micro_usd<>0
  OR NOT receipt.results_applied OR outcome.status<>'error' OR receipt.request_digest IS DISTINCT FROM NEW.request_digest
  OR NEW.original_call IS DISTINCT FROM to_jsonb(receipt) OR NEW.original_result IS DISTINCT FROM to_jsonb(outcome)
  OR NOT COALESCE((NEW.raw_storage_key = 'workspace-engine/'||NEW.workspace_id||'/'||NEW.run_id||'/response-'||NEW.call_id||'.json.'||substr(NEW.raw_sha256,8)||'.parts.json'
    OR (NEW.raw_storage_key ~ ('^signal-jev/'||NEW.workspace_id||'/'||NEW.run_id||'/[0-9a-f]{64}[.]json[.]gz$')
      AND NEW.raw_storage_key=receipt.raw_storage_key AND NEW.raw_sha256=receipt.raw_sha256
      AND NEW.raw_size_bytes=receipt.raw_size_bytes)),false)
  OR NEW.recovered_result->>'root_id' IS DISTINCT FROM NEW.root_id::text
  OR NEW.recovered_result->>'input_digest' IS DISTINCT FROM receipt.inputs->0->>'input_digest'
  OR NOT COALESCE(NEW.recovered_result->>'status' IN('labeled','abstained'),false)
  OR receipt.raw_sha256 IS NOT NULL AND receipt.raw_sha256 IS DISTINCT FROM NEW.raw_sha256
  OR receipt.raw_storage_key IS NOT NULL AND receipt.raw_storage_key IS DISTINCT FROM NEW.raw_storage_key
  OR NOT EXISTS(SELECT 1 FROM signal_labeling_runs run JOIN signal_labeler_versions labeler ON labeler.id=run.labeler_version_id
    JOIN signal_processing_admissions admission ON admission.id=run.processing_admission_id AND admission.target_id=run.id AND admission.workspace_id=run.workspace_id
    WHERE run.id=NEW.run_id AND run.workspace_id=NEW.workspace_id AND run.kind='mass_labeling'
     AND run.actor_user_id=NEW.recovered_by_user_id AND run.status='failed' AND run.error_code='labeling_outcome_unknown'
     AND (run.lease_until IS NULL OR run.lease_until<now())
     AND labeler.identity#>>'{params,request_version}'='mass-labeling-jev-v2') THEN
  RAISE EXCEPTION 'mass_labeling_jev_recovery_invalid' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION guard_signal_mass_labeling_jev_recovery_v1() FROM PUBLIC;
DO $$ DECLARE role_name text; BEGIN
  FOREACH role_name IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS (SELECT FROM pg_roles WHERE rolname=role_name) THEN
      EXECUTE format('REVOKE ALL ON FUNCTION guard_signal_mass_labeling_jev_recovery_v1() FROM %I', role_name);
    END IF;
  END LOOP;
END $$;
RESET lock_timeout;
