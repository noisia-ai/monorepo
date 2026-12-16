-- Only the backend can provision a connection. There is no default account or project.
CREATE TABLE signal_connector_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider text NOT NULL, account_key text NOT NULL UNIQUE, credential_fingerprint text NOT NULL UNIQUE,
  active boolean NOT NULL DEFAULT false, enterprise boolean NOT NULL DEFAULT false,
  cycle_start timestamptz NOT NULL, cycle_end timestamptz NOT NULL CHECK (cycle_end > cycle_start),
  request_limit bigint NOT NULL CHECK(request_limit>0),
  delivery_limit bigint NOT NULL CHECK(delivery_limit>0),
  byte_limit bigint NOT NULL CHECK(byte_limit>0),
  window_limit int NOT NULL CHECK(window_limit>0), parallelism int NOT NULL CHECK(parallelism BETWEEN 1 AND 2),
  page_micro_usd bigint NOT NULL CHECK(page_micro_usd>=0),
  tranche_micro_usd bigint NOT NULL CHECK(tranche_micro_usd>=page_micro_usd),
  tariff_revision int NOT NULL CHECK(tariff_revision>0),
  CHECK (credential_fingerprint ~ '^[0-9a-f]{64}$')
);
CREATE TABLE signal_connector_connections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL REFERENCES signal_workspaces(id),
  organization_id uuid NOT NULL REFERENCES organizations(id), brand_id uuid NOT NULL REFERENCES brands(id),
  account_id uuid NOT NULL REFERENCES signal_connector_accounts(id), data_source_id uuid NOT NULL,
  query_id uuid NOT NULL, binding_id uuid NOT NULL REFERENCES signal_provenance_policy_bindings(id),
  rights_hash text NOT NULL, filters jsonb NOT NULL DEFAULT '{}', project_ref text NOT NULL,
  coverage_verified boolean NOT NULL DEFAULT false, active boolean NOT NULL DEFAULT false,
  expires_at timestamptz NOT NULL, revision int NOT NULL CHECK(revision>0),
  -- Standing authority is for the exact reviewed query only.
  auto_actor uuid REFERENCES users(id), auto_until timestamptz,
  UNIQUE(workspace_id,id), UNIQUE(workspace_id,id,query_id),
  FOREIGN KEY(workspace_id,data_source_id) REFERENCES data_sources(workspace_id,id),
  FOREIGN KEY(workspace_id,query_id) REFERENCES signal_acquisition_query_versions(workspace_id,id)
);
CREATE UNIQUE INDEX signal_connector_current ON signal_connector_connections(workspace_id,query_id) WHERE active;
CREATE TABLE signal_connector_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL, connection_id uuid NOT NULL,
  query_id uuid NOT NULL, actor_id uuid NOT NULL REFERENCES users(id),
  business_key text NOT NULL UNIQUE, authority_hash text NOT NULL, mode text NOT NULL CHECK(mode IN ('incremental','backfill')),
  from_at timestamptz NOT NULL, until_at timestamptz NOT NULL CHECK(until_at>from_at),
  automatic boolean NOT NULL DEFAULT false, partial boolean NOT NULL, status text NOT NULL DEFAULT 'queued' CHECK(status IN
   ('queued','sending','waiting','paused_budget','reconciliation_required','failed','partial','importing','accepted','empty')),
  page int NOT NULL DEFAULT 0, failures int NOT NULL DEFAULT 0, generation bigint NOT NULL DEFAULT 0,
  tranche int NOT NULL DEFAULT 1, ceiling bigint NOT NULL CHECK(ceiling>=0),
  cursor_private text, due_at timestamptz NOT NULL DEFAULT now(), reason text,
  quoted_at timestamptz NOT NULL DEFAULT now(), commanded_at timestamptz NOT NULL DEFAULT now(),
  lease uuid, lease_until timestamptz, created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(workspace_id,id), FOREIGN KEY(workspace_id,connection_id,query_id)
    REFERENCES signal_connector_connections(workspace_id,id,query_id)
);
CREATE INDEX signal_connector_pending ON signal_connector_runs(due_at) WHERE status IN ('queued','waiting','sending');
CREATE UNIQUE INDEX signal_connector_busy ON signal_connector_runs(workspace_id,query_id,mode)
  WHERE status NOT IN ('failed','accepted','empty','partial');
CREATE TABLE signal_connector_commands (
  workspace_id uuid NOT NULL, actor_id uuid NOT NULL REFERENCES users(id), command_key uuid NOT NULL,
  request_hash text NOT NULL, run_id uuid NOT NULL, PRIMARY KEY(workspace_id,actor_id,command_key),
  FOREIGN KEY(workspace_id,run_id) REFERENCES signal_connector_runs(workspace_id,id)
);
-- A committed attempt holds all worst-case units until its one definitive receipt.
CREATE TABLE signal_connector_attempts (
  id uuid PRIMARY KEY, workspace_id uuid NOT NULL, run_id uuid NOT NULL, account_id uuid NOT NULL REFERENCES signal_connector_accounts(id),
  page int NOT NULL, generation bigint NOT NULL, cycle_start timestamptz NOT NULL, tariff_revision int NOT NULL,
  requests int NOT NULL CHECK(requests>=0), deliveries bigint NOT NULL CHECK(deliveries>=0),
  bytes bigint NOT NULL CHECK(bytes>=0), micro_usd bigint NOT NULL CHECK(micro_usd>=0),
  sent_at timestamptz NOT NULL DEFAULT clock_timestamp(), UNIQUE(run_id,generation),
  FOREIGN KEY(workspace_id,run_id) REFERENCES signal_connector_runs(workspace_id,id)
);
CREATE INDEX signal_connector_cycle ON signal_connector_attempts(account_id,cycle_start,sent_at);
CREATE TABLE signal_connector_receipts (
  attempt_id uuid PRIMARY KEY REFERENCES signal_connector_attempts(id),
  outcome text NOT NULL, requests int NOT NULL CHECK(requests>=0), deliveries bigint NOT NULL CHECK(deliveries>=0),
  bytes bigint NOT NULL CHECK(bytes>=0), micro_usd bigint NOT NULL CHECK(micro_usd>=0),
  received_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE signal_connector_reconciliations (
  account_id uuid NOT NULL REFERENCES signal_connector_accounts(id), cycle_start timestamptz NOT NULL,
  evidence_hash text NOT NULL, actor_id uuid NOT NULL REFERENCES users(id), recorded_at timestamptz NOT NULL DEFAULT now(),
  extra_requests bigint NOT NULL, extra_deliveries bigint NOT NULL, extra_bytes bigint NOT NULL,
  PRIMARY KEY(account_id,cycle_start,evidence_hash)
);
CREATE TABLE signal_connector_pages (
  workspace_id uuid NOT NULL, run_id uuid NOT NULL, page int NOT NULL, attempt_id uuid NOT NULL UNIQUE REFERENCES signal_connector_receipts(attempt_id),
  row_count int NOT NULL CHECK(row_count>=0), cursor_hash text NOT NULL, digest text NOT NULL, body bytea, expires_at timestamptz NOT NULL,
  PRIMARY KEY(workspace_id,run_id,page), UNIQUE(run_id,cursor_hash),
  FOREIGN KEY(workspace_id,run_id) REFERENCES signal_connector_runs(workspace_id,id)
);
CREATE TABLE signal_connector_counts (
  workspace_id uuid NOT NULL REFERENCES signal_workspaces(id), data_source_id uuid NOT NULL, definition_hash text NOT NULL,
  observed_at timestamptz NOT NULL, total bigint NOT NULL CHECK(total>=0), valid_until timestamptz NOT NULL,
  from_at timestamptz NOT NULL, until_at timestamptz NOT NULL CHECK(until_at>from_at), receipt_hash text NOT NULL,
  PRIMARY KEY(workspace_id,data_source_id,definition_hash,observed_at),
  FOREIGN KEY(workspace_id,data_source_id) REFERENCES data_sources(workspace_id,id)
);
ALTER TABLE import_batches ADD COLUMN connector_run_id uuid UNIQUE,
  ADD FOREIGN KEY(workspace_id,connector_run_id) REFERENCES signal_connector_runs(workspace_id,id);

-- Extend only the two versioned tuples. Leave every v1/v2 CSV condition in place.
DO $$
DECLARE rel regclass; item record;
BEGIN
  FOREACH rel IN ARRAY ARRAY['signal_acquisition_query_versions'::regclass,'signal_provider_mention_observations'::regclass] LOOP
    FOR item IN SELECT conname FROM pg_constraint WHERE conrelid=rel AND contype='c'
      AND cardinality(conkey)=1 AND (SELECT attname FROM pg_attribute WHERE attrelid=rel AND attnum=conkey[1])
      IN ('provider_key','provider_schema_version')
    LOOP
      EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I',rel,item.conname);
    END LOOP;
    EXECUTE format('ALTER TABLE %s ADD CHECK ((provider_key,provider_schema_version) IN
      ((''sentione'',''sentione-csv-47-v1''),(''sentione'',''sentione-listen-v2''),(''rapidapi'',''instagram-user-media-v2'')))',rel);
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
          (('sentione-listen-v2','listen-search-v2'),('instagram-user-media-v2','instagram-user-media-v2'))
        AND provider_execution_verified_at IS NOT NULL)
    )) IS TRUE
);

CREATE FUNCTION signal_connector_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
  IF TG_TABLE_NAME='import_batches' THEN
    IF TG_OP='UPDATE' AND OLD.connector_run_id IS DISTINCT FROM NEW.connector_run_id THEN
      RAISE EXCEPTION 'immutable connector reference';
    END IF;
    IF NEW.connector_run_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM signal_connector_runs r
      JOIN signal_connector_connections c ON c.workspace_id=r.workspace_id AND c.id=r.connection_id
      WHERE r.workspace_id=NEW.workspace_id AND r.id=NEW.connector_run_id AND r.query_id=NEW.acquisition_query_version_id
        AND r.actor_id=NEW.imported_by_user_id AND c.data_source_id=NEW.data_source_id
        AND r.status='importing'
    ) THEN RAISE EXCEPTION 'invalid connector import'; END IF;
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'immutable connector receipt';
END $$;
CREATE TRIGGER signal_connector_seal BEFORE INSERT OR UPDATE OF connector_run_id ON import_batches
  FOR EACH ROW EXECUTE FUNCTION signal_connector_guard();
ALTER TABLE signal_connector_accounts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE signal_connector_accounts FROM PUBLIC;
ALTER TABLE signal_connector_connections ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE signal_connector_connections FROM PUBLIC;
ALTER TABLE signal_connector_runs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE signal_connector_runs FROM PUBLIC;
ALTER TABLE signal_connector_commands ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE signal_connector_commands FROM PUBLIC;
ALTER TABLE signal_connector_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE signal_connector_attempts FROM PUBLIC;
ALTER TABLE signal_connector_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE signal_connector_receipts FROM PUBLIC;
ALTER TABLE signal_connector_reconciliations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE signal_connector_reconciliations FROM PUBLIC;
ALTER TABLE signal_connector_pages ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE signal_connector_pages FROM PUBLIC;
ALTER TABLE signal_connector_counts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE signal_connector_counts FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION signal_connector_guard() FROM PUBLIC;
DO $$
DECLARE rel regclass; principal text;
BEGIN
  FOREACH principal IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=principal) THEN
      EXECUTE format('REVOKE EXECUTE ON FUNCTION signal_connector_guard() FROM %I',principal);
      EXECUTE format('REVOKE ALL ON TABLE signal_connector_accounts FROM %I',principal);
      EXECUTE format('REVOKE ALL ON TABLE signal_connector_connections FROM %I',principal);
      EXECUTE format('REVOKE ALL ON TABLE signal_connector_runs FROM %I',principal);
      EXECUTE format('REVOKE ALL ON TABLE signal_connector_commands FROM %I',principal);
      EXECUTE format('REVOKE ALL ON TABLE signal_connector_attempts FROM %I',principal);
      EXECUTE format('REVOKE ALL ON TABLE signal_connector_receipts FROM %I',principal);
      EXECUTE format('REVOKE ALL ON TABLE signal_connector_reconciliations FROM %I',principal);
      EXECUTE format('REVOKE ALL ON TABLE signal_connector_pages FROM %I',principal);
      EXECUTE format('REVOKE ALL ON TABLE signal_connector_counts FROM %I',principal);
    END IF;
  END LOOP;
  FOREACH rel IN ARRAY ARRAY['signal_connector_attempts'::regclass,'signal_connector_receipts'::regclass,
    'signal_connector_reconciliations'::regclass,'signal_connector_commands'::regclass] LOOP
    EXECUTE format('CREATE TRIGGER immutable_receipt BEFORE UPDATE OR DELETE ON %s FOR EACH ROW EXECUTE FUNCTION signal_connector_guard()',rel);
  END LOOP;
END $$;
