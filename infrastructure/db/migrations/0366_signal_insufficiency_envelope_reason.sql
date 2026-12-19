-- A decision that loses no group says so.
--
-- When an answer and its repair were both refused but every group in them could still be read, the engine's decision
-- keeps them all: only what wrapped them was wrong. That decision was recorded as `repair_invalid` under the first
-- group of the batch, which reads as if that group had been lost. It now has its own reason, `envelope_invalid`.
-- Like `repair_invalid`, only the engine may use it. Rows already written are left as they are and are still read.
SET lock_timeout = '5s';

ALTER TABLE public.signal_workspace_interpretation_insufficiency_decisions
  DROP CONSTRAINT IF EXISTS workspace_insufficiency_decision_reason;
ALTER TABLE public.signal_workspace_interpretation_insufficiency_decisions
  ADD CONSTRAINT workspace_insufficiency_decision_reason CHECK (
    provenance IN ('operator', 'system')
    AND reason IN ('missing_general_citations', 'repair_invalid', 'envelope_invalid')
    AND (reason = 'missing_general_citations' OR provenance = 'system'));

RESET lock_timeout;
