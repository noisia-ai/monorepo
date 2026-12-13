-- Private derivative of the last completed map. A replacement deletes only derived rows.
SET lock_timeout = '5s';
CREATE TABLE IF NOT EXISTS public.signal_topic_fact_states (
  workspace_id uuid NOT NULL REFERENCES public.signal_workspaces(id),
  map_id uuid NOT NULL,
  source_digest text NOT NULL,
  edits_digest text NOT NULL,
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  served_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (workspace_id, map_id),
  UNIQUE (workspace_id)
);
CREATE TABLE IF NOT EXISTS public.signal_topic_facts (
  workspace_id uuid NOT NULL,
  map_id uuid NOT NULL,
  root_id uuid NOT NULL,
  topic_keys text[] NOT NULL,
  metrics boolean NOT NULL,
  evidence boolean NOT NULL,
  published_at timestamptz,
  platform text NOT NULL,
  country text,
  lang text,
  author text,
  amount bigint NOT NULL,
  category_focus text NOT NULL,
  names_category boolean NOT NULL,
  PRIMARY KEY (workspace_id,map_id,root_id),
  FOREIGN KEY (workspace_id,map_id) REFERENCES public.signal_topic_fact_states(workspace_id,map_id) ON DELETE CASCADE,
  CHECK (NOT evidence OR metrics),
  CHECK (evidence OR author IS NULL)
);
ALTER TABLE public.signal_topic_fact_states ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.signal_topic_facts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.signal_topic_fact_states FROM PUBLIC;
REVOKE ALL ON TABLE public.signal_topic_facts FROM PUBLIC;

-- A source revision is independent of worker acknowledgement. Transition tables invalidate
-- once per workspace per statement even when a whole batch of answers is replaced.
CREATE OR REPLACE FUNCTION public.signal_dirty_topic_facts_v1() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public,pg_temp AS $body$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    INSERT INTO public.signal_map_refresh_queue AS q(workspace_id,reason)
      SELECT workspace_id,'membership' FROM (
        SELECT workspace_id FROM prior EXCEPT SELECT workspace_id FROM changed
      ) moved WHERE EXISTS (SELECT FROM public.signal_topic_fact_states s WHERE s.workspace_id=moved.workspace_id)
      ORDER BY workspace_id
    ON CONFLICT (workspace_id,reason) DO UPDATE SET revision=q.revision+1,changed_at=clock_timestamp();
  END IF;
  INSERT INTO public.signal_map_refresh_queue AS q(workspace_id,reason)
    SELECT DISTINCT e.workspace_id,'membership' FROM changed e
    WHERE e.workspace_id IS NOT NULL AND EXISTS (
      SELECT FROM public.signal_listening_cycles c WHERE c.workspace_id=e.workspace_id AND c.status='completed'
    ) ORDER BY e.workspace_id
  ON CONFLICT (workspace_id,reason) DO UPDATE SET revision=q.revision+1,changed_at=clock_timestamp();
  RETURN NULL;
END
$body$;
REVOKE ALL ON FUNCTION public.signal_dirty_topic_facts_v1() FROM PUBLIC;
DO $acl$
DECLARE api_role text; source_table text;
BEGIN
  FOREACH api_role IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS (SELECT FROM pg_roles WHERE rolname=api_role) THEN
      EXECUTE format('REVOKE ALL ON TABLE public.signal_topic_fact_states FROM %I',api_role);
      EXECUTE format('REVOKE ALL ON TABLE public.signal_topic_facts FROM %I',api_role);
      EXECUTE format('REVOKE ALL ON FUNCTION public.signal_dirty_topic_facts_v1() FROM %I',api_role);
    END IF;
  END LOOP;
  FOREACH source_table IN ARRAY ARRAY[
    'signal_listening_cycles','signal_listening_rounds','signal_mass_labeling_selections',
    'signal_listening_answers','signal_listening_answer_overrides','signal_mass_labeling_items',
    'signal_mass_labeling_root_attributes','signal_mass_labeling_category_matches',
    'signal_mention_import_memberships','mentions'
  ] LOOP
    EXECUTE format('CREATE OR REPLACE TRIGGER topic_facts_insert AFTER INSERT ON public.%I
      REFERENCING NEW TABLE AS changed FOR EACH STATEMENT EXECUTE FUNCTION public.signal_dirty_topic_facts_v1()', source_table);
    EXECUTE format('CREATE OR REPLACE TRIGGER topic_facts_update AFTER UPDATE ON public.%I
      REFERENCING OLD TABLE AS prior NEW TABLE AS changed FOR EACH STATEMENT EXECUTE FUNCTION public.signal_dirty_topic_facts_v1()', source_table);
    EXECUTE format('CREATE OR REPLACE TRIGGER topic_facts_delete AFTER DELETE ON public.%I
      REFERENCING OLD TABLE AS changed FOR EACH STATEMENT EXECUTE FUNCTION public.signal_dirty_topic_facts_v1()', source_table);
  END LOOP;
END
$acl$;
RESET lock_timeout;
