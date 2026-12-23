-- Change only the current-plan predicate in 0088. Preserve the daily window
-- guard from 0399 and fail if the predicate has drifted.
SET lock_timeout='5s';
DO $$
DECLARE
  original text := pg_get_functiondef('public.enforce_signal_acquisition_import_seal_v1()'::regprocedure);
  guard text := 'plan.status<>''current''';
  -- A person or the service can publish between dispatch and settlement.
  -- Only allow the receipted final page of the original run.
  replacement text := $guard$(plan.status<>'current' AND NOT EXISTS (
      SELECT FROM public.signal_connector_runs r
      JOIN public.signal_source_plans sp ON sp.workspace_id=r.workspace_id
        AND sp.revision_id=r.source_revision_id AND sp.actor_id=r.actor_id
      JOIN public.signal_connector_connections c ON c.workspace_id=r.workspace_id
        AND c.id=r.connection_id AND c.query_id=r.query_id AND c.data_source_id=NEW.data_source_id
      JOIN public.signal_connector_pages pg ON pg.run_id=r.id AND pg.workspace_id=r.workspace_id AND pg.page=r.page-1
      JOIN public.signal_connector_attempts a ON a.id=pg.attempt_id AND a.run_id=r.id
        AND a.workspace_id=r.workspace_id AND a.account_id=c.account_id AND a.page=pg.page
      JOIN public.signal_connector_receipts rc ON rc.attempt_id=a.id
      WHERE plan.status='retired' AND a.sent_at<=plan.retired_at
        AND r.id=NEW.connector_run_id AND r.workspace_id=NEW.workspace_id AND r.query_id=query.id
        AND r.actor_id=NEW.imported_by_user_id AND r.actor_id='00000000-0000-4000-8000-000000000844'
        AND r.status='importing' AND c.active AND c.coverage_verified
        AND c.expires_at>now() AND pg.expires_at>now() AND pg.body IS NOT NULL
        AND NEW.acquisition_contract_version='signal-acquisition-import-v2'
        AND NEW.acquisition_query_evidence_class='provider_verified' AND query.provider_key='monid'
    ))$guard$;
BEGIN
  IF cardinality(string_to_array(original,guard))<>2 OR position('public.signal_daily_capture_allowed(NEW)' IN original)=0 THEN
    RAISE EXCEPTION 'Unexpected acquisition import seal';
  END IF;
  EXECUTE replace(original,guard,replacement);
END $$;

ALTER TABLE public.signal_monid_outputs
  ADD COLUMN failures integer NOT NULL DEFAULT 0 CHECK (failures>=0);
RESET lock_timeout;
