-- Keep the authorization of the original request and the one-time successor
-- separately. Term counters never contain text, provider payloads or amounts.
SET lock_timeout='5s';
ALTER TABLE public.signal_connector_runs
  ADD COLUMN renewed_authority_hash text CHECK (renewed_authority_hash ~ '^[a-f0-9]{64}$'),
  ADD COLUMN term_counts jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(term_counts)='object');
CREATE INDEX signal_connector_scope_recovery ON public.signal_connector_runs(due_at)
  WHERE status='failed' AND reason='scope' AND source_revision_id IS NOT NULL AND renewed_authority_hash IS NULL;
CREATE INDEX signal_connector_lost_receipts ON public.signal_connector_runs(due_at)
  WHERE status='reconciliation_required' AND reason='lost_receipt';
RESET lock_timeout;
