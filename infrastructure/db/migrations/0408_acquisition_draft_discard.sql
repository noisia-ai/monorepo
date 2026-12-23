-- A discarded draft occupies its version forever and was never effective.
-- Keep its slots, queries, evidence and author. Only record who closed it and when.
ALTER TABLE signal_acquisition_plans
  DROP CONSTRAINT signal_acquisition_plans_status_check,
  DROP CONSTRAINT signal_acquisition_plans_check,
  ADD CONSTRAINT signal_acquisition_plans_status_check CHECK(status IN ('draft','current','retired','discarded')),
  ADD CONSTRAINT signal_acquisition_plans_check CHECK(
    (status IN ('draft','discarded') AND definition_hash IS NULL AND effective_from IS NULL
      AND promoted_by_user_id IS NULL AND promoted_at IS NULL AND effective_to IS NULL
      AND (retired_by_user_id IS NOT NULL)=(status='discarded')
      AND (retired_at IS NOT NULL)=(status='discarded'))
    OR (status='current' AND definition_hash=draft_digest AND effective_from IS NOT NULL
      AND promoted_by_user_id IS NOT NULL AND promoted_at IS NOT NULL
      AND retired_by_user_id IS NULL AND retired_at IS NULL AND effective_to IS NULL)
    OR (status='retired' AND definition_hash=draft_digest AND effective_from IS NOT NULL
      AND promoted_by_user_id IS NOT NULL AND promoted_at IS NOT NULL
      AND retired_by_user_id IS NOT NULL AND retired_at IS NOT NULL
      AND effective_to IS NOT NULL AND effective_to>=effective_from)
  );

-- Recovery can race an edit created after approval. Let the service build
-- and seal its own plan in one transaction while keeping the human draft.
-- The same one-open-draft invariant holds at commit, including concurrent writers.
ALTER TABLE signal_acquisition_plans ADD CONSTRAINT signal_one_open_draft
  EXCLUDE USING btree (workspace_id WITH =) WHERE (status='draft') DEFERRABLE INITIALLY IMMEDIATE;
DROP INDEX uq_signal_acquisition_plan_open_draft;

CREATE FUNCTION guard_signal_acquisition_discard_v1() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE closing_fields text[] := ARRAY['status','retired_by_user_id','retired_at'];
BEGIN
  IF TG_OP='INSERT' OR OLD.status<>'draft'
     OR (to_jsonb(NEW)-closing_fields) IS DISTINCT FROM (to_jsonb(OLD)-closing_fields)
     OR signal_data_governance_actor_is_valid(NEW.workspace_id,NEW.retired_by_user_id) IS NOT TRUE THEN
    RAISE EXCEPTION 'Only an authorized actor can close an unchanged draft.' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END; $$;
CREATE TRIGGER guard_signal_acquisition_discard_v1 BEFORE INSERT OR UPDATE ON signal_acquisition_plans
  FOR EACH ROW WHEN (NEW.status='discarded') EXECUTE FUNCTION guard_signal_acquisition_discard_v1();

-- Preserve the installed promotion, retirement, query and authority guards.
-- A successor may skip only discarded versions. When recovering a brief,
-- the service may also skip the still open edit (never a published version).
DO $migration$
DECLARE
  transition text := pg_get_functiondef('enforce_signal_acquisition_plan_transition_v1()'::regprocedure);
  authority text := pg_get_functiondef('validate_signal_acquisition_authority_v1()'::regprocedure);
  edit text := $sql$IF OLD.status='draft' AND NEW.status='draft' THEN$sql$;
  adjacent text := 'prior.plan_version=NEW.plan_version-1';
BEGIN
  IF strpos(transition,edit)=0 OR strpos(authority,adjacent)=0 THEN
    RAISE EXCEPTION 'Unexpected acquisition guards';
  END IF;
  EXECUTE replace(transition,edit,$sql$IF OLD.status='draft' AND NEW.status='discarded' THEN
    RETURN NEW; -- guard_signal_acquisition_discard_v1 validates the complete row
  END IF;
  IF OLD.status='draft' AND NEW.status='current' AND EXISTS(
    SELECT FROM signal_acquisition_plans p WHERE p.workspace_id=NEW.workspace_id
      AND p.plan_version>NEW.plan_version AND p.status IN ('current','retired')
  ) THEN
    RAISE EXCEPTION 'A newer plan was already published.' USING ERRCODE='40001';
  END IF;
  $sql$ || edit);
  EXECUTE replace(authority,adjacent,$sql$prior.plan_version < NEW.plan_version
          AND NEW.plan_version-prior.plan_version-1 = (
            SELECT count(*) FROM signal_acquisition_plans skipped
            WHERE skipped.workspace_id=NEW.workspace_id
              AND (skipped.status='discarded' OR (skipped.status='draft'
                AND NEW.created_by_user_id='00000000-0000-4000-8000-000000000844'::uuid))
              AND skipped.plan_version>prior.plan_version AND skipped.plan_version<NEW.plan_version
          )$sql$);
END; $migration$;

-- Add the internal, idempotent operation without replacing the other action names.
DO $migration$
DECLARE allowed text;
BEGIN
  SELECT pg_get_expr(conbin,conrelid) INTO STRICT allowed FROM pg_constraint
    WHERE conrelid='signal_governance_control_operations'::regclass AND conname='signal_governance_control_action';
  ALTER TABLE signal_governance_control_operations DROP CONSTRAINT signal_governance_control_action;
  EXECUTE format('ALTER TABLE signal_governance_control_operations ADD CONSTRAINT signal_governance_control_action
    CHECK ((%s) OR action = %L)', allowed, 'discard-acquisition-plan');
END; $migration$;
