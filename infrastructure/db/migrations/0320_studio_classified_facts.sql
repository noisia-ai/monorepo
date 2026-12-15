-- Studio projections. Install before rolling out readers and the queue consumer.
SET lock_timeout = '5s';
ALTER TABLE public.signal_registry_facets ADD COLUMN IF NOT EXISTS governed jsonb;

CREATE TABLE IF NOT EXISTS public.signal_studio_maps (
  workspace_id uuid PRIMARY KEY REFERENCES public.signal_registry_facets(workspace_id) ON DELETE CASCADE,
  map_id uuid NOT NULL,
  registry_revision bigint NOT NULL,
  context_hash text NOT NULL,
  rights_hash text NOT NULL,
  expires_at timestamptz,
  position_status jsonb,
  projection jsonb NOT NULL,
  interests jsonb NOT NULL,
  FOREIGN KEY(workspace_id,map_id) REFERENCES public.signal_mass_labeling_maps(workspace_id,id)
);

-- No mention bodies, authors, prompts or user identifiers. Evidence still comes
-- from the bounded join to mentions, with its text integrity check.
CREATE TABLE IF NOT EXISTS public.signal_studio_roots (
  workspace_id uuid NOT NULL REFERENCES public.signal_studio_maps(workspace_id) ON DELETE CASCADE,
  root_id uuid NOT NULL,
  published_at timestamptz,
  metrics boolean NOT NULL,
  evidence boolean NOT NULL,
  resolution_state text NOT NULL,
  conversation_segment text NOT NULL,
  attribute_country text,
  category_focus text NOT NULL,
  names_category boolean NOT NULL,
  relevance text NOT NULL,
  has_concept boolean NOT NULL,
  terms text[] NOT NULL,
  matched boolean,
  answer jsonb,
  lang text,
  raw_platform text,
  population_hash bigint NOT NULL,
  platform text,
  sentiment_score numeric,
  text_valid boolean NOT NULL,
  llm boolean,
  thread_number bigint,
  thread_known boolean,
  provider_observation boolean,
  conversation_role text,
  interactions numeric,
  views numeric,
  emotion text,
  metadata text,
  PRIMARY KEY(workspace_id,root_id)
);
CREATE INDEX IF NOT EXISTS studio_roots_period ON public.signal_studio_roots(workspace_id,published_at);

-- Append per statement. No UPDATE of a hot workspace row during labeling.
-- The consumer only removes markers visible to its repeatable-read snapshot.
CREATE TABLE IF NOT EXISTS public.signal_studio_pending (
  workspace_id uuid NOT NULL,
  coverage boolean NOT NULL DEFAULT false,
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS studio_pending_workspace ON public.signal_studio_pending(workspace_id,coverage);
CREATE OR REPLACE FUNCTION public.dirty_studio_projection_v1() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public,pg_temp AS $body$
BEGIN
  IF TG_TABLE_NAME='record_feature_values' THEN
    INSERT INTO public.signal_studio_pending(workspace_id)
      SELECT DISTINCT m.workspace_id FROM changed c JOIN public.mentions m ON m.id=c.subject_id
      WHERE c.subject_type='mention' AND c.feature_key='emotion' AND m.workspace_id IS NOT NULL;
    IF TG_OP='UPDATE' THEN
      INSERT INTO public.signal_studio_pending(workspace_id)
        SELECT DISTINCT m.workspace_id FROM old_rows c JOIN public.mentions m ON m.id=c.subject_id
        WHERE c.subject_type='mention' AND c.feature_key='emotion' AND m.workspace_id IS NOT NULL;
    END IF;
  ELSE
    INSERT INTO public.signal_studio_pending(workspace_id,coverage)
      SELECT DISTINCT workspace_id,TG_TABLE_NAME='signal_population_memberships'
      FROM changed WHERE workspace_id IS NOT NULL;
    IF TG_OP='UPDATE' THEN
      INSERT INTO public.signal_studio_pending(workspace_id,coverage)
        SELECT workspace_id,TG_TABLE_NAME='signal_population_memberships' FROM old_rows WHERE workspace_id IS NOT NULL
        EXCEPT SELECT workspace_id,TG_TABLE_NAME='signal_population_memberships' FROM changed;
    END IF;
  END IF;
  RETURN NULL;
END
$body$;

DO $install$
DECLARE r text; src text;
BEGIN
  ALTER TABLE public.signal_studio_maps ENABLE ROW LEVEL SECURITY;
  REVOKE ALL ON TABLE public.signal_studio_maps FROM PUBLIC;
  ALTER TABLE public.signal_studio_roots ENABLE ROW LEVEL SECURITY;
  REVOKE ALL ON TABLE public.signal_studio_roots FROM PUBLIC;
  ALTER TABLE public.signal_studio_pending ENABLE ROW LEVEL SECURITY;
  REVOKE ALL ON TABLE public.signal_studio_pending FROM PUBLIC;
  REVOKE ALL ON FUNCTION public.dirty_studio_projection_v1() FROM PUBLIC;
  FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS (SELECT FROM pg_roles WHERE rolname=r) THEN
      EXECUTE format('REVOKE ALL ON TABLE public.signal_studio_maps FROM %I',r);
      EXECUTE format('REVOKE ALL ON TABLE public.signal_studio_roots FROM %I',r);
      EXECUTE format('REVOKE ALL ON TABLE public.signal_studio_pending FROM %I',r);
      EXECUTE format('REVOKE ALL ON FUNCTION public.dirty_studio_projection_v1() FROM %I',r);
    END IF;
  END LOOP;
  FOREACH src IN ARRAY ARRAY['signal_population_memberships','signal_mass_labeling_selections',
    'signal_labeling_runs','signal_study_stances','signal_listening_questions',
    'signal_mass_labeling_items','signal_mass_labeling_topics','signal_mass_labeling_results',
    'signal_mass_labeling_root_segments','signal_mass_labeling_root_attributes','signal_mass_labeling_overrides',
    'signal_mass_labeling_study_interest_results','signal_mass_labeling_topic_probabilities',
    'signal_mass_labeling_category_matches','signal_mass_labeling_study_policies','signal_mass_labeling_r13_results',
    'signal_mass_labeling_r13_interest_results','signal_listening_answers','signal_corpus_preparation_items',
    'signal_provider_mention_observations','record_feature_values','signal_provenance_policy_bindings',
    'signal_licensing_policy_usages','signal_licensing_policies','signal_retention_policies'] LOOP
    EXECUTE format('CREATE OR REPLACE TRIGGER studio_projection_insert AFTER INSERT ON public.%I
      REFERENCING NEW TABLE AS changed FOR EACH STATEMENT EXECUTE FUNCTION public.dirty_studio_projection_v1()',src);
    EXECUTE format('CREATE OR REPLACE TRIGGER studio_projection_update AFTER UPDATE ON public.%I
      REFERENCING OLD TABLE AS old_rows NEW TABLE AS changed FOR EACH STATEMENT EXECUTE FUNCTION public.dirty_studio_projection_v1()',src);
    EXECUTE format('CREATE OR REPLACE TRIGGER studio_projection_delete AFTER DELETE ON public.%I
      REFERENCING OLD TABLE AS changed FOR EACH STATEMENT EXECUTE FUNCTION public.dirty_studio_projection_v1()',src);
  END LOOP;
END
$install$;

-- Backfill through the existing queue. Also rebuild 0319's global import
-- projection for classified brands that did not have it before this release.
UPDATE public.signal_registry_facets SET revision=revision+1,changed_at=clock_timestamp()
WHERE governed IS NULL AND revision=built_revision;
RESET lock_timeout;
