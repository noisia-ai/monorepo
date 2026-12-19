-- Independent opt-in for automatic listening. Keep the complete 0294 allowlist.
-- No change to existing policies. The nullable cap exception in 0283 does not cover listening.
SET lock_timeout='5s';
ALTER TABLE signal_processing_policy_actions DROP CONSTRAINT signal_processing_action_name;
ALTER TABLE signal_processing_policy_actions ADD CONSTRAINT signal_processing_action_name CHECK(action IN(
 'brand_context_proposal','topic_prototype_embeddings','corpus_preparation','corpus_embeddings','topic_fit',
 'topic_interpretation','topic_fit_incremental','topic_interpretation_incremental','topic_consolidation',
 'topic_consolidation_numeric','interest_decision','mention_facets','concept_membership',
 'concept_membership_jev','concept_membership_claude','mass_labeling_jev','listening_jev','monitoring_insights'));
ALTER TABLE signal_processing_policy_actions DROP CONSTRAINT signal_processing_action_provider;
ALTER TABLE signal_processing_policy_actions ADD CONSTRAINT signal_processing_action_provider CHECK(
 (kind='free' AND action IN('corpus_preparation','topic_fit','topic_fit_incremental','topic_consolidation_numeric')
  AND provider IS NULL AND model IS NULL AND max_execution_micro_usd=0)
 OR (kind='provider' AND provider IS NOT NULL AND model IS NOT NULL AND (
  action IN('brand_context_proposal','topic_interpretation','topic_interpretation_incremental','topic_consolidation','interest_decision','monitoring_insights')
    AND provider='anthropic' AND model='claude-sonnet-4-6'
  OR action IN('topic_prototype_embeddings','corpus_embeddings') AND provider='voyage' AND model='voyage-4-large'
  OR action IN('mention_facets','concept_membership') AND
    (provider='anthropic' AND model='claude-sonnet-5-5' OR provider='typesafe' AND model IN('jev-latest','jev-1.13.0'))
  OR action IN('concept_membership_jev','mass_labeling_jev','listening_jev') AND provider='typesafe' AND model='jev-1.13.0'
  OR action='concept_membership_claude' AND provider='anthropic' AND model='claude-sonnet-5-5')));
-- 0283 refused every automatic classification. Only the leased first build
-- may use the explicit v2 automatic permission. Keep the owner and policy guards.
CREATE OR REPLACE FUNCTION guard_signal_mass_labeling_admission_v1() RETURNS trigger
 LANGUAGE plpgsql SET search_path=public,extensions,pg_temp AS $$
BEGIN
 IF NEW.provider IS DISTINCT FROM 'typesafe' OR NEW.model IS DISTINCT FROM 'jev-1.13.0'
   OR NEW.execution_cap_micro_usd IS NULL OR NEW.execution_cap_micro_usd<=0
   OR (NEW.automatic AND NOT EXISTS(
     SELECT 1 FROM public.signal_first_builds b
       JOIN public.signal_processing_policy_actions a ON a.policy_version_id=NEW.policy_version_id
         AND a.action='mass_labeling_jev' AND a.automatic_allowed
     WHERE b.workspace_id=NEW.workspace_id AND b.actor_user_id=NEW.actor_user_id
       AND b.stage='map' AND b.stopped IS NULL AND b.lease_until>clock_timestamp()
       AND b.dispatch_key=NEW.idempotency_key AND NEW.configuration->>'contract_version'='mass-labeling-jev-v2'
       AND (a.max_execution_micro_usd IS NULL OR NEW.execution_cap_micro_usd<=a.max_execution_micro_usd)))
   OR NOT EXISTS(SELECT 1 FROM signal_workspace_features WHERE workspace_id=NEW.workspace_id AND feature='mass_labeling')
   OR NOT COALESCE((
     NEW.configuration->>'contract_version'='mass-labeling-jev-v1'
       AND NEW.configuration->>'workspace_id'=NEW.workspace_id::text
     OR NEW.configuration=jsonb_build_object('contract_version','mass-labeling-jev-v2','provider','typesafe','model','jev-1.13.0')
   ),false) THEN
  RAISE EXCEPTION 'mass_labeling_admission_invalid' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_signal_mass_labeling_admission_v1() FROM PUBLIC;
DO $permissions$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname=r) THEN
      EXECUTE format('REVOKE ALL ON FUNCTION public.guard_signal_mass_labeling_admission_v1() FROM %I',r);
    END IF;
  END LOOP;
END $permissions$;
RESET lock_timeout;
