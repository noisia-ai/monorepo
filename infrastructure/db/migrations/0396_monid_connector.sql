-- Extend only the three version checks from 0322. No change to RLS, grants,
-- the immutable receipt triggers or the upload / recovery branches.
SET lock_timeout = '5s';
-- Private in-flight cursor, separate from pagination. Never sent through Redis.
-- Keep the same lease and attempt across free recovery requests.
ALTER TABLE public.signal_connector_runs ADD COLUMN recovery_cursor text;
ALTER TABLE public.signal_connector_receipts ADD COLUMN skipped_rows integer NOT NULL DEFAULT 0 CHECK(skipped_rows>=0);
DO $$
DECLARE rel regclass; prior name;
BEGIN
  FOREACH rel IN ARRAY ARRAY['public.signal_acquisition_query_versions'::regclass,
                              'public.signal_provider_mention_observations'::regclass] LOOP
    -- 0322 used an unnamed composite check. Never drop unrelated checks.
    SELECT c.conname INTO STRICT prior FROM pg_constraint c
      WHERE c.conrelid=rel AND c.contype='c' AND cardinality(c.conkey)=2
        AND (SELECT count(*) FROM pg_attribute a WHERE a.attrelid=rel AND a.attnum=ANY(c.conkey)
             AND a.attname IN ('provider_key','provider_schema_version'))=2
        AND pg_get_constraintdef(c.oid) LIKE '%sentione-listen-v2%'
        AND pg_get_constraintdef(c.oid) LIKE '%instagram-user-media-v2%';
    EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I, ADD CONSTRAINT %I CHECK
      ((provider_key,provider_schema_version) IN
        ((''sentione'',''sentione-csv-47-v1''),(''sentione'',''sentione-listen-v2''),
         (''rapidapi'',''instagram-user-media-v2''),(''monid'',''monid-v1'')))',rel,prior,prior);
  END LOOP;
END $$;

ALTER TABLE import_batches DROP CONSTRAINT import_batches_acquisition_shape;
ALTER TABLE import_batches ADD CONSTRAINT import_batches_acquisition_shape CHECK (
  (connector_run_id IS NULL AND (
  (acquisition_contract_version IS NULL
    AND acquisition_plan_id IS NULL AND acquisition_slot_id IS NULL
    AND acquisition_query_version_id IS NULL AND capture_period_start IS NULL
    AND capture_period_end IS NULL AND capture_timezone IS NULL
    AND acquisition_plan_digest IS NULL AND acquisition_slot_digest IS NULL
    AND acquisition_query_digest IS NULL AND acquisition_brand_os_digest IS NULL
    AND acquisition_identity_catalog_digest IS NULL AND provider_schema_version IS NULL
    AND provider_observation_projection_state IS NULL
    AND provider_observation_header_hash IS NULL AND provider_observation_count IS NULL
    AND acquisition_sealed_at IS NULL AND acquisition_query_evidence_class IS NULL
    AND acquisition_query_evidence_reason IS NULL
    AND acquisition_query_evidence_actor_user_id IS NULL
    AND acquisition_query_evidence_attested_at IS NULL
    AND provider_execution_reference_hash IS NULL
    AND provider_execution_adapter_key IS NULL
    AND provider_execution_verified_at IS NULL
    AND acquisition_import_seal_digest IS NULL)
  OR (acquisition_contract_version='signal-acquisition-import-v1'
    AND acquisition_plan_id IS NOT NULL AND acquisition_slot_id IS NOT NULL
    AND acquisition_query_version_id IS NOT NULL AND capture_period_start IS NOT NULL
    AND capture_period_end IS NOT NULL AND capture_period_end>=capture_period_start
    AND capture_timezone IS NOT NULL AND length(btrim(capture_timezone))>0
    AND acquisition_plan_digest ~ '^sha256:[0-9a-f]{64}$'
    AND acquisition_slot_digest ~ '^sha256:[0-9a-f]{64}$'
    AND acquisition_query_digest ~ '^sha256:[0-9a-f]{64}$'
    AND acquisition_brand_os_digest ~ '^sha256:[0-9a-f]{64}$'
    AND acquisition_identity_catalog_digest ~ '^sha256:[0-9a-f]{64}$'
    AND provider_schema_version='sentione-csv-47-v1'
    AND provider_observation_projection_state IN ('pending','ready','not_available')
    AND provider_observation_count IS NOT NULL AND provider_observation_count>=0
    AND acquisition_sealed_at IS NOT NULL AND acquisition_query_evidence_class IS NULL
    AND acquisition_query_evidence_reason IS NULL
    AND acquisition_query_evidence_actor_user_id IS NULL
    AND acquisition_query_evidence_attested_at IS NULL
    AND provider_execution_reference_hash IS NULL
    AND provider_execution_adapter_key IS NULL
    AND provider_execution_verified_at IS NULL
    AND acquisition_import_seal_digest IS NULL)
  OR (acquisition_contract_version='signal-acquisition-import-v2'
    AND acquisition_plan_id IS NOT NULL AND acquisition_slot_id IS NOT NULL
    AND capture_period_start IS NOT NULL AND capture_period_end IS NOT NULL
    AND capture_period_end>=capture_period_start
    AND capture_timezone IS NOT NULL AND length(btrim(capture_timezone))>0
    AND acquisition_plan_digest ~ '^sha256:[0-9a-f]{64}$'
    AND acquisition_slot_digest ~ '^sha256:[0-9a-f]{64}$'
    AND acquisition_brand_os_digest ~ '^sha256:[0-9a-f]{64}$'
    AND acquisition_identity_catalog_digest ~ '^sha256:[0-9a-f]{64}$'
    AND acquisition_import_seal_digest ~ '^sha256:[0-9a-f]{64}$'
    AND provider_schema_version='sentione-csv-47-v1'
    AND provider_observation_projection_state IN ('pending','ready','not_available')
    AND provider_observation_count IS NOT NULL AND provider_observation_count>=0
    AND acquisition_sealed_at IS NOT NULL
    AND acquisition_query_evidence_class IN ('provider_verified','operator_attested','unavailable')
    AND acquisition_query_evidence_actor_user_id IS NOT NULL
    AND acquisition_query_evidence_attested_at IS NOT NULL
    AND (
      (acquisition_query_evidence_class='provider_verified'
        AND acquisition_query_version_id IS NOT NULL
        AND acquisition_query_digest ~ '^sha256:[0-9a-f]{64}$'
        AND acquisition_query_evidence_reason IS NULL
        AND provider_execution_reference_hash ~ '^sha256:[0-9a-f]{64}$'
        AND provider_execution_adapter_key='sentione-server-api-v1'
        AND provider_execution_verified_at IS NOT NULL)
      OR (acquisition_query_evidence_class='operator_attested'
        AND acquisition_query_version_id IS NOT NULL
        AND acquisition_query_digest ~ '^sha256:[0-9a-f]{64}$'
        AND acquisition_query_evidence_reason IS NULL
        AND provider_execution_reference_hash IS NULL
        AND provider_execution_adapter_key IS NULL
        AND provider_execution_verified_at IS NULL)
      OR (acquisition_query_evidence_class='unavailable'
        AND acquisition_query_version_id IS NULL AND acquisition_query_digest IS NULL
        AND acquisition_query_evidence_reason IN (
          'historical_export','provider_did_not_embed_query','source_context_unavailable','other'
        )
        AND provider_execution_reference_hash IS NULL
        AND provider_execution_adapter_key IS NULL
        AND provider_execution_verified_at IS NULL)
    ))
  ))
  OR (acquisition_contract_version='signal-acquisition-import-v2'
    AND acquisition_plan_id IS NOT NULL AND acquisition_slot_id IS NOT NULL
    AND capture_period_start IS NOT NULL AND capture_period_end IS NOT NULL
    AND capture_period_end>=capture_period_start
    AND capture_timezone IS NOT NULL AND length(btrim(capture_timezone))>0
    AND acquisition_plan_digest ~ '^sha256:[0-9a-f]{64}$'
    AND acquisition_slot_digest ~ '^sha256:[0-9a-f]{64}$'
    AND acquisition_brand_os_digest ~ '^sha256:[0-9a-f]{64}$'
    AND acquisition_identity_catalog_digest ~ '^sha256:[0-9a-f]{64}$'
    AND acquisition_import_seal_digest ~ '^sha256:[0-9a-f]{64}$'
    AND connector_run_id IS NOT NULL AND upload_protocol='server-stream'
    AND study_corpus_id IS NULL AND content_revision_mode='append_only'
    AND provider_observation_projection_state IN ('pending','ready')
    AND provider_observation_count IS NOT NULL AND provider_observation_count>=0
    AND acquisition_sealed_at IS NOT NULL
    AND acquisition_query_evidence_class IN ('provider_verified','operator_attested','unavailable')
    AND acquisition_query_evidence_actor_user_id IS NOT NULL
    AND acquisition_query_evidence_attested_at IS NOT NULL
    AND (
      (acquisition_query_evidence_class='provider_verified'
        AND acquisition_query_version_id IS NOT NULL
        AND acquisition_query_digest ~ '^sha256:[0-9a-f]{64}$'
        AND acquisition_query_evidence_reason IS NULL
        AND provider_execution_reference_hash ~ '^sha256:[0-9a-f]{64}$'
        AND (provider_schema_version,provider_execution_adapter_key) IN
          (('sentione-listen-v2','listen-search-v2'),('instagram-user-media-v2','instagram-user-media-v2'),
           ('monid-v1','monid-run-v1'))
        AND provider_execution_verified_at IS NOT NULL)
    )) IS TRUE
);

RESET lock_timeout;
