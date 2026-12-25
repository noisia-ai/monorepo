-- The last transaction that changed each dependency, not a second copy of
-- the corpus. An in-flight transaction is dirty even when its xid is older
-- than the snapshot's upper bound. Never compare timestamps for this.
SET lock_timeout='5s';
CREATE TABLE IF NOT EXISTS public.signal_root_changes (
  workspace_id uuid NOT NULL REFERENCES public.signal_workspaces(id) ON DELETE CASCADE,
  root_id uuid NOT NULL,
  kind text NOT NULL CHECK(kind IN ('input','answer','mention','membership','fact')),
  writing_xid xid8 NOT NULL,
  PRIMARY KEY(workspace_id,kind,root_id)
);
CREATE INDEX IF NOT EXISTS signal_root_changes_since ON public.signal_root_changes(workspace_id,kind,writing_xid,root_id);
ALTER TABLE public.signal_root_changes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.signal_root_changes FROM PUBLIC;
ALTER TABLE public.signal_corpus_preparation_runs ADD COLUMN IF NOT EXISTS manifest_snapshot pg_snapshot,
  ADD COLUMN IF NOT EXISTS manifest_chunk_limit integer;
-- Set defaults separately. Old coverage receipts must have no proof.
ALTER TABLE public.signal_listening_runs ADD COLUMN IF NOT EXISTS input_snapshot pg_snapshot;
ALTER TABLE public.signal_listening_runs ALTER COLUMN input_snapshot SET DEFAULT pg_current_snapshot();
ALTER TABLE public.signal_mass_labeling_attribute_states ADD COLUMN IF NOT EXISTS attribute_snapshot pg_snapshot;
ALTER TABLE public.signal_topic_fact_states ADD COLUMN IF NOT EXISTS fact_snapshot pg_snapshot,
  ADD COLUMN IF NOT EXISTS dependencies jsonb;

CREATE OR REPLACE FUNCTION public.signal_record_root_changes_v1() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE projected text; source_rows text; changes text;
BEGIN
  projected := CASE TG_TABLE_NAME
    WHEN 'mentions' THEN 'workspace_id,unnest(ARRAY[id,canonical_mention_id]) root_id'
    WHEN 'signal_mention_import_memberships' THEN 'workspace_id,mention_id root_id'
    ELSE 'workspace_id,root_id' END;
  source_rows := 'SELECT '||projected||' FROM affected';
  IF TG_TABLE_NAME='signal_mass_labeling_root_attributes' AND TG_OP='INSERT' THEN
    -- A new map inherits the parent's physical attributes (0307).
    -- Enqueue new or different values only. Updates and withdrawals of
    -- either map still invalidate that root, including concurrent edits.
    source_rows := $sql$
      SELECT a.workspace_id,a.root_id FROM affected a
      LEFT JOIN public.signal_mass_labeling_maps m ON m.workspace_id=a.workspace_id AND m.id=a.map_id
      LEFT JOIN public.signal_mass_labeling_root_attributes p ON p.workspace_id=a.workspace_id
        AND p.map_id=m.extends_map_id AND p.root_id=a.root_id
      WHERE p.root_id IS NULL OR (a.country,a.country_source,a.category_focus,a.category_focus_probability)
        IS DISTINCT FROM (p.country,p.country_source,p.category_focus,p.category_focus_probability)$sql$;
  END IF;
  IF TG_OP='UPDATE' THEN
    source_rows := source_rows||' UNION ALL SELECT '||projected||' FROM previous';
  END IF;
  changes := 'SELECT workspace_id,root_id,$1::text kind FROM ('||source_rows||') roots';
  IF TG_TABLE_NAME='mentions' AND TG_OP='UPDATE' THEN
    -- Display-only changes update the derivative but do not reopen focus.
    changes := changes||$sql$ UNION ALL
      SELECT unnest(ARRAY[a.workspace_id,p.workspace_id]),coalesce(a.id,p.id),'input'
      FROM affected a FULL JOIN previous p USING(id)
      WHERE (a.workspace_id,a.text_clean,a.text_raw,a.content_type,a.raw_metadata)
        IS DISTINCT FROM (p.workspace_id,p.text_clean,p.text_raw,p.content_type,p.raw_metadata)$sql$;
  END IF;
  EXECUTE 'INSERT INTO public.signal_root_changes(workspace_id,root_id,kind,writing_xid)
    SELECT DISTINCT workspace_id,root_id,kind,pg_current_xact_id() FROM ('||changes||') dirty
    WHERE workspace_id IS NOT NULL AND root_id IS NOT NULL
    ORDER BY workspace_id,kind,root_id
    ON CONFLICT (workspace_id,kind,root_id) DO UPDATE SET writing_xid=excluded.writing_xid'
    USING TG_ARGV[0];
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.signal_record_root_changes_v1() FROM PUBLIC;
DO $install$
DECLARE r text; t text; k text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS (SELECT FROM pg_roles WHERE rolname=r) THEN
      EXECUTE format('REVOKE ALL ON TABLE public.signal_root_changes FROM %I',r);
      EXECUTE format('REVOKE ALL ON FUNCTION public.signal_record_root_changes_v1() FROM %I',r);
    END IF;
  END LOOP;
  FOR t,k IN SELECT * FROM (VALUES
    ('mentions','mention'),('signal_mention_import_memberships','membership'),
    ('signal_mass_labeling_category_matches','input'),('signal_listening_answers','input'),
    ('signal_listening_answer_overrides','fact'),('signal_mass_labeling_root_attributes','fact')
  ) AS sources(tab,kind) LOOP
    EXECUTE format('CREATE OR REPLACE TRIGGER root_change_insert AFTER INSERT ON public.%I
      REFERENCING NEW TABLE AS affected FOR EACH STATEMENT EXECUTE FUNCTION public.signal_record_root_changes_v1(%L)',
      t,CASE WHEN t='signal_listening_answers' THEN 'answer' ELSE k END);
    EXECUTE format('CREATE OR REPLACE TRIGGER root_change_update AFTER UPDATE ON public.%I
      REFERENCING OLD TABLE AS previous NEW TABLE AS affected FOR EACH STATEMENT EXECUTE FUNCTION public.signal_record_root_changes_v1(%L)',t,k);
    EXECUTE format('CREATE OR REPLACE TRIGGER root_change_delete AFTER DELETE ON public.%I
      REFERENCING OLD TABLE AS affected FOR EACH STATEMENT EXECUTE FUNCTION public.signal_record_root_changes_v1(%L)',t,k);
  END LOOP;
END $install$;

-- Keep the shared policy lock of 0286. An extension re-inserts the items
-- of its parent, but their matches are owned by the workspace and policy,
-- not by the map. 0353 refreshes changes to text and 0286 maintains each
-- policy revision (including changes to the default lexicon). Rewriting
-- even an identical boolean would reopen every inherited listening input.
CREATE OR REPLACE FUNCTION public.materialize_signal_mass_labeling_category_item_v1() RETURNS trigger
 LANGUAGE plpgsql SET search_path=public,extensions,pg_temp AS $$
DECLARE target_workspace uuid;
BEGIN
 FOR target_workspace IN SELECT DISTINCT workspace_id FROM admitted_items ORDER BY workspace_id LOOP
  PERFORM pg_advisory_xact_lock(hashtextextended('mass-study-policy:'||target_workspace::text,0));
  PERFORM refresh_signal_mass_labeling_default_lexicon_v1(target_workspace);
 END LOOP;
 WITH patterns AS MATERIALIZED (
  SELECT DISTINCT ON(policy.workspace_id) policy.workspace_id,policy.revision,
    signal_mass_labeling_category_pattern_v1(policy.lexicon_terms) pattern
  FROM (
   SELECT workspace_id,revision,lexicon_terms FROM signal_mass_labeling_study_policies
    WHERE workspace_id IN(SELECT workspace_id FROM admitted_items)
   UNION ALL SELECT workspace_id,0,signal_mass_labeling_default_lexicon_v1(workspace_id) FROM(SELECT DISTINCT workspace_id FROM admitted_items) workspaces
    WHERE NOT EXISTS(SELECT 1 FROM signal_mass_labeling_study_policies current_policy WHERE current_policy.workspace_id=workspaces.workspace_id)
  ) policy ORDER BY policy.workspace_id,policy.revision DESC
 ), missing AS MATERIALIZED (
   SELECT item.workspace_id,item.root_id,policy.revision,policy.pattern
   FROM (SELECT DISTINCT workspace_id,root_id FROM admitted_items) item
   JOIN patterns policy ON policy.workspace_id=item.workspace_id
   WHERE NOT EXISTS (
     SELECT FROM signal_mass_labeling_category_matches known
     WHERE known.workspace_id=item.workspace_id AND known.policy_revision=policy.revision AND known.root_id=item.root_id
   )
 )
 INSERT INTO signal_mass_labeling_category_matches(workspace_id,policy_revision,root_id,matched)
 SELECT m.workspace_id,m.revision,m.root_id,
   signal_mass_labeling_category_pattern_matches_v1(mention.text_clean,m.pattern)
 FROM missing m JOIN mentions mention ON mention.workspace_id=m.workspace_id AND mention.id=m.root_id
 ON CONFLICT(workspace_id,policy_revision,root_id) DO NOTHING;
 RETURN NULL;
END $$;
RESET lock_timeout;
