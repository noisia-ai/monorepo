-- New mentions are processed without anyone asking for it. The engine repeats, for what a load brought, the steps a
-- person already asked for once for that brand: vectors, the load added to the map and classified, and the listening
-- questions asked of what is new.
--
-- One switch per brand. It is on unless a row says otherwise: a brand nobody touched has no row.
-- One row per step the engine started by itself, so a step is started once for a load and a refusal is not tried
-- again every minute. A person can always ask for the step by hand. The row is written before the step is asked for:
-- a worker that dies in between finds it and asks again, with the same key.
SET lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS public.signal_automatic_processing_switches (
  workspace_id uuid PRIMARY KEY REFERENCES public.signal_workspaces(id),
  enabled boolean NOT NULL,
  changed_by_user_id uuid NOT NULL REFERENCES public.users(id),
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE public.signal_automatic_processing_switches ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.signal_automatic_processing_switches FROM PUBLIC;

-- `target` is what the step was started for: the preparation of the corpus (vectors), the revision of the corpus
-- (extension), the map the brand is served from (listening).
CREATE TABLE IF NOT EXISTS public.signal_automatic_processing_steps (
  workspace_id uuid NOT NULL REFERENCES public.signal_workspaces(id),
  step text NOT NULL CHECK (step IN ('vectors', 'extension', 'listening')),
  target text NOT NULL CHECK (target <> ''),
  outcome text NOT NULL CHECK (outcome IN ('requested', 'refused')),
  reference_id uuid,
  error_code text,
  actor_user_id uuid REFERENCES public.users(id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (workspace_id, step, target),
  CHECK ((outcome = 'refused') = (error_code IS NOT NULL))
);
ALTER TABLE public.signal_automatic_processing_steps ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.signal_automatic_processing_steps FROM PUBLIC;

-- When the engine last looked at a brand, and what it was waiting for then. The brand looked at longest ago goes first,
-- so brands that wait (a provider that is off, a pass in flight) do not keep the rest from being looked at.
CREATE TABLE IF NOT EXISTS public.signal_automatic_processing_turns (
  workspace_id uuid PRIMARY KEY REFERENCES public.signal_workspaces(id),
  looked_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  waiting_step text CHECK (waiting_step IN ('vectors', 'extension', 'listening')),
  waiting_code text,
  CHECK ((waiting_step IS NULL) = (waiting_code IS NULL))
);
ALTER TABLE public.signal_automatic_processing_turns ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.signal_automatic_processing_turns FROM PUBLIC;

DO $acl$
DECLARE api_role text;
BEGIN
  FOREACH api_role IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = api_role) THEN
      EXECUTE format('REVOKE ALL ON TABLE public.signal_automatic_processing_switches FROM %I', api_role);
      EXECUTE format('REVOKE ALL ON TABLE public.signal_automatic_processing_steps FROM %I', api_role);
      EXECUTE format('REVOKE ALL ON TABLE public.signal_automatic_processing_turns FROM %I', api_role);
    END IF;
  END LOOP;
END
$acl$;

-- A load that was already waiting when the engine learned to do this is left as it was: nobody asked for it, and
-- starting every one of them the moment this is deployed would be a spend nobody decided. The next load of the brand
-- is processed by the engine, with whatever waited before it. Turning the brand's switch off and on forgets this row.
INSERT INTO public.signal_automatic_processing_steps (workspace_id, step, target, outcome, error_code)
SELECT selection.workspace_id, 'extension', state.input_revision::text, 'refused', 'automatic_processing_load_before_the_switch'
FROM public.signal_mass_labeling_selections selection
JOIN public.signal_mass_labeling_maps chosen ON chosen.workspace_id = selection.workspace_id AND chosen.id = selection.map_id
JOIN public.signal_corpus_preparation_input_state state ON state.workspace_id = selection.workspace_id
WHERE state.input_revision > (
  SELECT max(family.input_revision) FROM public.signal_mass_labeling_maps family
  WHERE family.workspace_id = chosen.workspace_id
    AND COALESCE(family.family_map_id, family.id) = COALESCE(chosen.family_map_id, chosen.id))
ON CONFLICT (workspace_id, step, target) DO NOTHING;

RESET lock_timeout;
