-- A group the model cannot name no longer stops a brand's map.
--
-- When the answer for a group and its one repair both fail validation, the group was put apart and the whole run
-- stopped until an administrator declared the group insufficient by hand. That is a human gate in the middle of the
-- engine, and one group in 178 left a brand without a map. The engine now takes that decision itself, in the name of
-- who asked for the analysis: the group is insufficient, its mentions are left without a topic, and the map goes on.
--
-- `provenance` says who decided: `operator`, a person, as every row until now; `system`, the engine. A person's
-- decision is exactly what it was: an administrator, on a stopped run, for a group that came back without general
-- citations. The engine's needs no administrator and may also be for a repair that is not valid for any other reason
-- (`repair_invalid`), but it can only be written while a worker holds the run: running, with a live lease. A session
-- of a person never does. Everything else the guard checks, the two receipts and what binds them, stays for both,
-- except that the engine decides with the answers for other batches still on their way.
SET lock_timeout = '5s';

ALTER TABLE public.signal_workspace_interpretation_insufficiency_decisions
  ADD COLUMN IF NOT EXISTS provenance text NOT NULL DEFAULT 'operator';

DO $constraints$
DECLARE found record;
BEGIN
  -- The check of the reason was made without a name: it is found by what it says.
  FOR found IN SELECT conname FROM pg_constraint
    WHERE conrelid = 'public.signal_workspace_interpretation_insufficiency_decisions'::regclass AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%reason%' AND conname <> 'workspace_insufficiency_decision_reason'
  LOOP
    EXECUTE format('ALTER TABLE public.signal_workspace_interpretation_insufficiency_decisions DROP CONSTRAINT %I', found.conname);
  END LOOP;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'workspace_insufficiency_decision_reason') THEN
    ALTER TABLE public.signal_workspace_interpretation_insufficiency_decisions
      ADD CONSTRAINT workspace_insufficiency_decision_reason CHECK (
        provenance IN ('operator', 'system')
        AND reason IN ('missing_general_citations', 'repair_invalid')
        AND (reason = 'missing_general_citations' OR provenance = 'system'));
  END IF;
END
$constraints$;

CREATE OR REPLACE FUNCTION guard_workspace_insufficiency_decision_v1() RETURNS trigger LANGUAGE plpgsql
 SET search_path=public,extensions,pg_temp AS $$
DECLARE run signal_topic_catalog_executions%ROWTYPE; exception signal_workspace_interpretation_exceptions%ROWTYPE;
 original engine_cost_events%ROWTYPE; repair engine_cost_events%ROWTYPE;
BEGIN
 IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'Operator insufficiency decisions are append-only.' USING ERRCODE='55000'; END IF;
 SELECT * INTO run FROM signal_topic_catalog_executions WHERE id=NEW.execution_id AND workspace_id=NEW.workspace_id FOR UPDATE;
 SELECT * INTO exception FROM signal_workspace_interpretation_exceptions WHERE id=NEW.exception_id;
 SELECT * INTO original FROM engine_cost_events WHERE id=NEW.original_call_id;
 SELECT * INTO repair FROM engine_cost_events WHERE id=NEW.repair_call_id;
 IF NOT COALESCE(run.id IS NOT NULL AND run.input_contract='workspace-topic-engine-v1'
  -- A person decides on a run that has stopped. The engine decides while it holds the run: running, under a lease
  -- that has not run out. Nothing but a worker holds one.
  AND CASE NEW.provenance
    WHEN 'operator' THEN run.status='failed' AND NEW.reason='missing_general_citations'
    WHEN 'system' THEN run.status='running' AND run.execution_token IS NOT NULL AND run.execution_expires_at>clock_timestamp()
    ELSE false END
  AND run.input_snapshot#>>'{engine_config,profile_version}' IN('workspace-bertopic-mass-labeling-v1','workspace-bertopic-mass-labeling-v2','workspace-bertopic-mass-labeling-v3')
  AND run.input_snapshot ? 'interpretation_config' AND run.result_summary ? 'fit_checkpoint'
  AND run.actor_user_id=NEW.created_by_user_id AND run.input_digest=NEW.input_digest
  AND run.result_summary#>>'{fit_checkpoint,checkpoint_digest}'=NEW.fit_checkpoint_digest
  AND run.input_revision=(SELECT input_revision FROM signal_corpus_preparation_input_state WHERE workspace_id=run.workspace_id)
  AND (run.policy_valid_until IS NULL OR run.policy_valid_until>clock_timestamp())
  AND signal_workspace_classification_actor_v1(NEW.workspace_id,NEW.created_by_user_id)
  -- A person's decision is an administrator's. The engine's is taken in the name of who asked for the analysis, who
  -- is the run's own actor (checked above) and still may classify (checked above too).
  AND (NEW.provenance='system' OR EXISTS(SELECT 1 FROM users actor WHERE actor.id=NEW.created_by_user_id AND actor.status='active'
    AND actor.user_type='noisia_internal' AND actor.primary_role IN('noisia_admin','admin','founder')))
  AND EXISTS(SELECT 1 FROM signal_workspace_features feature WHERE feature.workspace_id=NEW.workspace_id AND feature.feature='mass_labeling')
  AND exception.id IS NOT NULL AND exception.workspace_id=NEW.workspace_id AND exception.execution_id=NEW.execution_id
  AND exception.input_digest=NEW.input_digest AND exception.fit_checkpoint_digest=NEW.fit_checkpoint_digest
  AND exception.unit_manifest ? NEW.unit_key AND exception.original_call_id=original.id AND exception.repair_call_id=repair.id
  AND original.id IS NOT NULL AND repair.id IS NOT NULL AND original.call_state='settled' AND repair.call_state='settled'
  AND original.workspace_id=NEW.workspace_id AND repair.workspace_id=NEW.workspace_id
  AND original.catalog_execution_id=NEW.execution_id AND repair.catalog_execution_id=NEW.execution_id
  AND original.actor_user_id=NEW.created_by_user_id AND repair.actor_user_id=NEW.created_by_user_id
  AND original.workspace_contract='workspace-engine-interpretation-v1' AND repair.workspace_contract='workspace-engine-interpretation-v1'
  AND original.response_http_status=200 AND repair.response_http_status=200
  AND original.response_storage_key IS NOT NULL AND repair.response_storage_key IS NOT NULL
  AND COALESCE((original.metadata->>'response_complete')::boolean,true) AND COALESCE((repair.metadata->>'response_complete')::boolean,true)
  AND original.response_sha256=NEW.original_response_sha256 AND repair.response_sha256=NEW.repair_response_sha256
  AND exception.original_response_sha256=NEW.original_response_sha256 AND exception.repair_response_sha256=NEW.repair_response_sha256
  AND exception.original_request_digest=original.request_digest AND exception.repair_request_digest=repair.request_digest
  AND NOT original.metadata ? 'editorial_repair'
  AND repair.metadata#>>'{editorial_repair,source_call_id}'=original.id::text
  AND repair.metadata#>>'{editorial_repair,source_request_digest}'=original.request_digest
  AND repair.metadata#>>'{editorial_repair,source_response_sha256}'=original.response_sha256
  AND original.call_configuration=repair.call_configuration
  AND repair.call_configuration=workspace_engine_interpretation_configuration_v1(run.id,repair.metadata->>'interpretation_revision_digest')
  AND NOT EXISTS(SELECT 1 FROM signal_workspace_interpretation_exception_resolutions resolution WHERE resolution.exception_id=exception.id)
  AND NOT EXISTS(SELECT 1 FROM analysis_artifacts artifact WHERE artifact.engine_execution_id=run.id
    AND artifact.metadata->>'contract_version'='workspace-engine-interpretation-checkpoint-v1' AND artifact.metadata->'unit_keys' ? NEW.unit_key)
  -- A person decides when nothing of the run is in the air. The engine decides in the middle of it, with the answers
  -- for other batches still on their way: only a call for this same batch may hold its decision back.
  AND NOT EXISTS(SELECT 1 FROM engine_cost_events pending WHERE pending.catalog_execution_id=run.id
    AND pending.workspace_contract='workspace-engine-interpretation-v1' AND pending.call_state IN('reserved','in_flight','response_persisted','outcome_unknown')
    AND (NEW.provenance='operator' OR pending.request_digest IN(exception.original_request_digest,exception.repair_request_digest))),false) THEN
  RAISE EXCEPTION 'workspace_engine_insufficiency_decision_invalid' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;

RESET lock_timeout;
