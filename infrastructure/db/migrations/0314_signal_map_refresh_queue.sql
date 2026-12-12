-- A dirty revision is work for the team. It is never an admission to a paid queue.
SET lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS public.signal_map_refresh_queue (
  workspace_id uuid NOT NULL REFERENCES public.signal_workspaces(id),
  reason text NOT NULL CHECK (reason IN ('category_lexicon', 'membership', 'selection')),
  revision bigint NOT NULL DEFAULT 1 CHECK (revision > 0),
  completed_revision bigint NOT NULL DEFAULT 0 CHECK (completed_revision BETWEEN 0 AND revision),
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (workspace_id, reason)
);
ALTER TABLE public.signal_map_refresh_queue ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.signal_map_refresh_queue FROM PUBLIC;
DO $acl$
DECLARE api_role text;
BEGIN
  FOREACH api_role IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = api_role) THEN
      EXECUTE format('REVOKE ALL ON TABLE public.signal_map_refresh_queue FROM %I', api_role);
    END IF;
  END LOOP;
END
$acl$;

-- One marker per workspace and statement, including a batch of 500 overrides.
-- Replaying a selection returns the original operation without inserting again.
CREATE OR REPLACE FUNCTION public.signal_mark_map_refresh_v1() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public, pg_temp AS $body$
BEGIN
  INSERT INTO public.signal_map_refresh_queue AS q (workspace_id, reason)
    SELECT DISTINCT e.workspace_id, TG_ARGV[0]
    FROM edits e JOIN public.users u ON u.id = (to_jsonb(e)->>TG_ARGV[1])::uuid
    WHERE u.user_type = 'client' AND u.primary_role = 'client_admin'
    ORDER BY e.workspace_id
  ON CONFLICT (workspace_id, reason) DO UPDATE
    SET revision = q.revision + 1, changed_at = clock_timestamp();
  RETURN NULL;
END
$body$;
REVOKE ALL ON FUNCTION public.signal_mark_map_refresh_v1() FROM PUBLIC;

CREATE OR REPLACE TRIGGER signal_policy_refresh
  AFTER INSERT ON public.signal_mass_labeling_study_policies
  REFERENCING NEW TABLE AS edits FOR EACH STATEMENT
  EXECUTE FUNCTION public.signal_mark_map_refresh_v1('category_lexicon', 'created_by_user_id');
CREATE OR REPLACE TRIGGER signal_membership_refresh
  AFTER INSERT ON public.signal_concept_membership_overrides
  REFERENCING NEW TABLE AS edits FOR EACH STATEMENT
  EXECUTE FUNCTION public.signal_mark_map_refresh_v1('membership', 'actor_user_id');
CREATE OR REPLACE TRIGGER signal_selection_refresh
  AFTER INSERT ON public.signal_defined_interest_selection_operations
  REFERENCING NEW TABLE AS edits FOR EACH STATEMENT
  EXECUTE FUNCTION public.signal_mark_map_refresh_v1('selection', 'actor_user_id');

RESET lock_timeout;
