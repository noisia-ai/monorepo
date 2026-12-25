-- The last transaction that changed each dependency, not a second copy of
-- the corpus. An in-flight transaction is dirty even when its xid is older
-- than the snapshot's upper bound. Never compare timestamps for this.
SET lock_timeout='5s';
CREATE TABLE IF NOT EXISTS public.signal_root_changes (
  workspace_id uuid NOT NULL REFERENCES public.signal_workspaces(id) ON DELETE CASCADE,
  root_id uuid NOT NULL,
  kind text NOT NULL CHECK(kind IN ('input','answer','mention','membership','fact','observation')),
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

-- Attribute refresh is the only writer (0307). Each new layer points at
-- older maps of this workspace, nearest first. Its own values always win.
CREATE TABLE IF NOT EXISTS public.signal_attribute_layers (
 workspace_id uuid NOT NULL,
 map_id uuid PRIMARY KEY,
 sources uuid[] NOT NULL CHECK(cardinality(sources)>0 AND NOT map_id=ANY(sources)),
 FOREIGN KEY(workspace_id,map_id) REFERENCES public.signal_mass_labeling_maps(workspace_id,id)
);
CREATE INDEX IF NOT EXISTS signal_attribute_children ON public.signal_attribute_layers(workspace_id,(sources[1]));
ALTER TABLE public.signal_attribute_layers ENABLE ROW LEVEL SECURITY;
CREATE OR REPLACE FUNCTION public.guard_signal_attribute_layers_v1() RETURNS trigger
 LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF TG_OP<>'INSERT' OR NOT EXISTS(
   SELECT FROM public.signal_mass_labeling_maps m
   JOIN public.signal_mass_labeling_maps p ON p.workspace_id=m.workspace_id AND p.id=m.extends_map_id
   JOIN public.signal_mass_labeling_attribute_states s ON s.workspace_id=p.workspace_id AND s.map_id=p.id
   LEFT JOIN public.signal_attribute_layers prior ON prior.workspace_id=p.workspace_id AND prior.map_id=p.id
   WHERE m.workspace_id=NEW.workspace_id AND m.id=NEW.map_id AND s.mentions=p.root_count
     AND s.attribute_snapshot IS NOT NULL AND (m.extension->>'retired')::int=0 AND (m.extension->>'changed')::int=0
     AND (m.extension->>'copied')::int=p.root_count AND (m.extension->>'new')::int=m.root_count-p.root_count
     AND NEW.sources=array_prepend(p.id,coalesce(prior.sources,'{}'::uuid[]))
 ) THEN RAISE EXCEPTION 'signal_attribute_lineage_invalid'; END IF;
 RETURN NEW;
END $$;
CREATE OR REPLACE TRIGGER signal_attribute_parent BEFORE INSERT OR UPDATE OR DELETE ON public.signal_attribute_layers
 FOR EACH ROW EXECUTE FUNCTION public.guard_signal_attribute_layers_v1();

CREATE OR REPLACE VIEW public.signal_map_attributes_v1 WITH (security_invoker=true) AS
 SELECT a.* FROM public.signal_mass_labeling_root_attributes a
 UNION ALL
 SELECT l.workspace_id,l.map_id,a.root_id,a.country,a.country_source,a.category_focus,a.category_focus_probability
 FROM public.signal_attribute_layers l
 JOIN public.signal_mass_labeling_root_attributes a ON a.workspace_id=l.workspace_id AND a.map_id=ANY(l.sources)
 WHERE NOT EXISTS(SELECT FROM public.signal_mass_labeling_root_attributes newer
   WHERE newer.map_id=ANY(array_prepend(l.map_id,l.sources[1:array_position(l.sources,a.map_id)-1])) AND newer.root_id=a.root_id);
REVOKE ALL ON TABLE public.signal_attribute_layers FROM PUBLIC;
REVOKE ALL ON TABLE public.signal_map_attributes_v1 FROM PUBLIC;
REVOKE ALL ON FUNCTION public.guard_signal_attribute_layers_v1() FROM PUBLIC;
DO $$ DECLARE r text; BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
  IF EXISTS(SELECT FROM pg_roles WHERE rolname=r) THEN
   EXECUTE format('REVOKE ALL ON TABLE public.signal_attribute_layers FROM %I',r);
   EXECUTE format('REVOKE ALL ON TABLE public.signal_map_attributes_v1 FROM %I',r);
   EXECUTE format('REVOKE ALL ON FUNCTION public.guard_signal_attribute_layers_v1() FROM %I',r);
  END IF;
 END LOOP;
END $$;

CREATE OR REPLACE FUNCTION public.signal_record_root_changes_v1() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE projected text; source_rows text; changes text;
BEGIN
  projected := CASE TG_TABLE_NAME
    WHEN 'signal_provider_mention_observations' THEN 'workspace_id,import_batch_id root_id'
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
      LEFT JOIN public.signal_map_attributes_v1 p ON p.workspace_id=a.workspace_id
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
    ('signal_provider_mention_observations','observation'),('mentions','mention'),('signal_mention_import_memberships','membership'),
    ('signal_mass_labeling_category_matches','input'),('signal_listening_answers','input'),
    ('signal_mass_labeling_root_segments','fact'),('signal_listening_answer_overrides','fact'),('signal_mass_labeling_root_attributes','fact')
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

-- A sealed manifest owns only new text. The array contains the previous
-- physical runs, nearest first. It is derived once, under the same lock as
-- the input revision, so one read can expand any generation without recursion.
ALTER TABLE public.signal_corpus_preparation_runs
  ADD COLUMN IF NOT EXISTS manifest_sources uuid[] NOT NULL DEFAULT '{}';
CREATE TABLE IF NOT EXISTS public.signal_manifest_display (
  workspace_id uuid NOT NULL,
  run_id uuid NOT NULL,
  root_id uuid NOT NULL,
  language text,
  country text,
  PRIMARY KEY(workspace_id,root_id,run_id),
  FOREIGN KEY(workspace_id,run_id) REFERENCES public.signal_corpus_preparation_runs(workspace_id,id)
);
ALTER TABLE public.signal_manifest_display ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.signal_manifest_display FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.guard_manifest_inheritance_v1() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF TG_TABLE_NAME='signal_manifest_display' THEN
   IF TG_OP='INSERT' AND EXISTS (
     SELECT FROM public.signal_corpus_preparation_runs p
     WHERE p.id=NEW.run_id AND p.workspace_id=NEW.workspace_id
       AND p.phase='snapshotting' AND p.status='running'
   ) THEN RETURN NEW; END IF;
   RAISE EXCEPTION 'manifest_display_sealed';
 END IF;
 IF TG_OP='INSERT' THEN
   IF cardinality(NEW.manifest_sources)>0 THEN RAISE EXCEPTION 'manifest_parent_invalid'; END IF;
   RETURN NEW;
 END IF;
 IF OLD.manifest_sources=NEW.manifest_sources AND
    (cardinality(OLD.manifest_sources)=0 OR OLD.previous_run_id IS NOT DISTINCT FROM NEW.previous_run_id)
 THEN RETURN NEW; END IF;
 IF cardinality(OLD.manifest_sources)>0 OR OLD.phase<>'snapshotting' OR OLD.status<>'running'
   OR NEW.phase<>'chunking' OR NEW.status<>'running' OR NEW.manifest_snapshot IS NULL
   OR NOT EXISTS (
    SELECT FROM public.signal_corpus_preparation_runs parent
    WHERE parent.workspace_id=NEW.workspace_id AND parent.id=NEW.previous_run_id
      AND parent.status='completed' AND parent.input_revision<NEW.input_revision
      AND NEW.manifest_sources=array_prepend(parent.id,parent.manifest_sources)
      AND (NEW.counts->>'reused_roots')::int=(parent.counts->>'total_roots')::int
      AND (NEW.counts->>'changed_roots')::int=0 AND (NEW.counts->>'removed_roots')::int=0
   ) OR EXISTS (
     SELECT FROM public.signal_corpus_preparation_items fresh
     WHERE fresh.workspace_id=NEW.workspace_id AND fresh.run_id=NEW.id
       AND EXISTS (SELECT FROM public.signal_corpus_preparation_items previous
          WHERE previous.workspace_id=fresh.workspace_id AND previous.root_id=fresh.root_id
            AND previous.run_id=ANY(NEW.manifest_sources))
   ) THEN RAISE EXCEPTION 'manifest_parent_invalid'; END IF;
 RETURN NEW;
END $$;
CREATE OR REPLACE TRIGGER guard_manifest_inheritance BEFORE INSERT OR UPDATE OF previous_run_id,manifest_sources
 ON public.signal_corpus_preparation_runs FOR EACH ROW EXECUTE FUNCTION public.guard_manifest_inheritance_v1();
CREATE OR REPLACE TRIGGER guard_manifest_display BEFORE INSERT OR UPDATE OR DELETE
 ON public.signal_manifest_display FOR EACH ROW EXECUTE FUNCTION public.guard_manifest_inheritance_v1();
REVOKE ALL ON FUNCTION public.guard_manifest_inheritance_v1() FROM PUBLIC;

CREATE OR REPLACE VIEW public.signal_corpus_manifest_v1 WITH(security_invoker=true) AS
 SELECT i.* FROM public.signal_corpus_preparation_items i
 UNION ALL
 SELECT i.workspace_id,p.id AS run_id,i.root_id,i.asset_sha256,i.chunk_policy_version,i.disposition,
   i.root_metadata||coalesce((
     SELECT jsonb_build_object('language',d.language,'country',d.country)
     FROM public.signal_manifest_display d
     WHERE d.workspace_id=i.workspace_id AND d.root_id=i.root_id
       AND d.run_id=ANY(array_prepend(p.id,p.manifest_sources))
     ORDER BY array_position(array_prepend(p.id,p.manifest_sources),d.run_id) LIMIT 1
   ),'{}'::jsonb) AS root_metadata,i.provenance,i.semantic_eligible,i.fingerprint
 FROM public.signal_corpus_preparation_runs p
 CROSS JOIN LATERAL unnest(p.manifest_sources) src(id)
 JOIN public.signal_corpus_preparation_items i ON i.workspace_id=p.workspace_id AND i.run_id=src.id
 WHERE cardinality(p.manifest_sources)>0;
REVOKE ALL ON TABLE public.signal_corpus_manifest_v1 FROM PUBLIC;
DO $acl$
DECLARE r text;
BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
  IF EXISTS (SELECT FROM pg_roles WHERE rolname=r) THEN
   EXECUTE format('REVOKE ALL ON TABLE public.signal_manifest_display FROM %I',r);
   EXECUTE format('REVOKE ALL ON TABLE public.signal_corpus_manifest_v1 FROM %I',r);
   EXECUTE format('REVOKE ALL ON FUNCTION public.guard_manifest_inheritance_v1() FROM %I',r);
  END IF;
 END LOOP;
END $acl$;

-- Rebind only the named read sites of the installed lineage guards and
-- projections. Preserve their actual versions, ownership, ACLs, signatures
-- and every predicate. Never redirect writes or change the physical row type.
DO $readers$
DECLARE reader record; relation text; definition text;
BEGIN
 PERFORM set_config('search_path','pg_catalog,public,extensions,pg_temp',true);
 FOR reader IN SELECT p.oid,p.proname FROM pg_proc p
  WHERE p.pronamespace='public'::regnamespace AND p.prokind='f' AND p.proowner=(SELECT oid FROM pg_roles WHERE rolname=current_user)
  AND p.proname IN (
    'guard_workspace_topic_search_evidence_v1','guard_workspace_classification_correction_v1',
    'guard_workspace_classification_item_v1','signal_workspace_computed_membership_current_v1',
    'signal_workspace_incremental_membership_current_v1','signal_workspace_fit_membership_current_v1',
    'prepare_signal_topic_consolidation_snapshot_v1','signal_interest_decision_request_valid_v1',
    'signal_interest_decision_request_valid_v2','guard_signal_workspace_engine_v1',
    'signal_workspace_fit_membership_row_current_v1','signal_workspace_incremental_membership_row_current_v1',
    'signal_workspace_mention_facets_read_v1','guard_signal_family_page_v1')
  AND p.prosrc ~* '(FROM|JOIN) +signal_corpus_preparation_items\M'
 LOOP
   definition:=pg_get_functiondef(reader.oid);
   EXECUTE regexp_replace(definition,'(FROM|JOIN) +signal_corpus_preparation_items\M',
     '\1 public.signal_corpus_manifest_v1','ig');
 END LOOP;
 IF EXISTS (SELECT FROM pg_proc p WHERE p.pronamespace='public'::regnamespace
   AND p.prokind='f' AND p.prosrc ~* '(FROM|JOIN) +signal_corpus_preparation_items\M')
 THEN RAISE EXCEPTION 'manifest_reader_not_migrated'; END IF;
 FOREACH relation IN ARRAY ARRAY['signal_topic_consolidation_snapshot_roots_v1','signal_mention_facets_current_v1'] LOOP
   definition:=pg_get_viewdef(format('public.%I',relation)::regclass,false);
   IF definition LIKE '%signal_corpus_preparation_items%' THEN
     EXECUTE format('CREATE OR REPLACE VIEW public.%I WITH(security_invoker=true) AS %s',relation,
       replace(definition,'signal_corpus_preparation_items','signal_corpus_manifest_v1'));
   END IF;
 END LOOP;
END $readers$;
-- A sealed prefix owns the new ordinals. The rest are immutable, fully
-- answered prefixes of its direct ancestors. No list of historical roots.
CREATE TABLE IF NOT EXISTS public.signal_map_layers(
 workspace_id uuid NOT NULL,
 map_id uuid PRIMARY KEY,
 head int NOT NULL CHECK(head BETWEEN 1 AND 4096),
 sources uuid[] NOT NULL CHECK(cardinality(sources)>0 AND NOT map_id=ANY(sources)),
 FOREIGN KEY(workspace_id,map_id) REFERENCES public.signal_mass_labeling_maps(workspace_id,id)
);
ALTER TABLE public.signal_map_layers ENABLE ROW LEVEL SECURITY;
-- Relate a target to its self-owned prefix and to each original
-- prefix once. Never join a million outcomes through a million inputs
-- to discover that they all have the same owner.
CREATE OR REPLACE VIEW public.signal_map_sources_v1 WITH(security_invoker=true) AS
 SELECT workspace_id,id map_id,id source_id,0 displacement FROM public.signal_mass_labeling_maps
 UNION ALL
 SELECT l.workspace_id,l.map_id,p.id source_id,(m.root_count-p.root_count)::int displacement
 FROM public.signal_map_layers l
 JOIN public.signal_mass_labeling_maps m ON m.workspace_id=l.workspace_id AND m.id=l.map_id
 JOIN public.signal_mass_labeling_maps p ON p.workspace_id=l.workspace_id AND p.id=ANY(l.sources);
CREATE OR REPLACE VIEW public.signal_map_pins_v1 WITH(security_invoker=true) AS
 SELECT i.map_id,i.root_id FROM public.signal_map_layers l
 JOIN public.signal_mass_labeling_items i ON i.workspace_id=l.workspace_id AND i.map_id=l.map_id AND i.ordinal>l.head;
CREATE OR REPLACE VIEW public.signal_map_items_v1 WITH(security_invoker=true) AS
 SELECT s.workspace_id,s.map_id,i.root_id,(s.displacement+i.ordinal)::int ordinal,i.input_digest,i.root_fingerprint,
    i.chunk_index,i.chunk_sha256,i.text,i.candidates
 FROM public.signal_map_sources_v1 s
 JOIN public.signal_mass_labeling_items i ON i.workspace_id=s.workspace_id AND i.map_id=s.source_id
 WHERE NOT EXISTS(SELECT FROM public.signal_map_layers l WHERE l.map_id=i.map_id AND i.ordinal>l.head);
CREATE OR REPLACE VIEW public.signal_map_results_v1 WITH(security_invoker=true) AS
 SELECT s.workspace_id,s.map_id,r.root_id,r.run_id,r.call_id,r.status,r.probabilities,r.error_code,r.created_at,
   (r.inherited OR s.map_id<>s.source_id) inherited
 FROM public.signal_map_sources_v1 s JOIN public.signal_mass_labeling_results r
 ON r.workspace_id=s.workspace_id AND r.map_id=s.source_id
 WHERE NOT EXISTS(SELECT FROM public.signal_map_pins_v1 pin WHERE pin.map_id=r.map_id AND pin.root_id=r.root_id);
CREATE OR REPLACE VIEW public.signal_map_segments_v1 WITH(security_invoker=true) AS
 SELECT s.workspace_id,s.map_id,r.root_id,r.hashtag_only,r.promotion_probability,r.conversation_segment,r.candidate_count
 FROM public.signal_map_sources_v1 s JOIN public.signal_mass_labeling_root_segments r
 ON r.workspace_id=s.workspace_id AND r.map_id=s.source_id
 WHERE NOT EXISTS(SELECT FROM public.signal_map_pins_v1 pin WHERE pin.map_id=r.map_id AND pin.root_id=r.root_id);
CREATE OR REPLACE VIEW public.signal_map_probabilities_v1 WITH(security_invoker=true) AS
 SELECT s.workspace_id,s.map_id,r.root_id,r.concept_key,r.candidate_ordinal,r.probability
 FROM public.signal_map_sources_v1 s JOIN public.signal_mass_labeling_topic_probabilities r
 ON r.workspace_id=s.workspace_id AND r.map_id=s.source_id
 WHERE NOT EXISTS(SELECT FROM public.signal_map_pins_v1 pin WHERE pin.map_id=r.map_id AND pin.root_id=r.root_id);

-- Selection checks the physical prefix once. A successful result cannot
-- transition back to an error (0293), and the input and receipt are sealed.
-- Pre-upgrade or unfinished maps still need a direct count on first use.
CREATE TABLE IF NOT EXISTS public.signal_map_receipt_seals(
 workspace_id uuid NOT NULL, map_id uuid PRIMARY KEY,
 FOREIGN KEY(workspace_id,map_id) REFERENCES public.signal_mass_labeling_maps(workspace_id,id)
);
ALTER TABLE public.signal_map_receipt_seals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.signal_map_receipt_seals FROM PUBLIC;
CREATE OR REPLACE FUNCTION public.seal_map_receipts_v1() RETURNS trigger
 LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE expected int;
BEGIN
 IF TG_OP<>'INSERT' AND TG_TABLE_NAME='signal_map_receipt_seals' THEN RAISE EXCEPTION 'signal_map_seal_immutable'; END IF;
 IF TG_TABLE_NAME='signal_mass_labeling_selections' THEN
   IF NOT EXISTS(SELECT FROM public.signal_map_receipt_seals WHERE map_id=NEW.map_id) THEN
     INSERT INTO public.signal_map_receipt_seals VALUES(NEW.workspace_id,NEW.map_id) ON CONFLICT DO NOTHING;
   END IF;
   RETURN NEW;
 END IF;
 SELECT coalesce(l.head,m.root_count) INTO expected FROM public.signal_mass_labeling_maps m
 LEFT JOIN public.signal_map_layers l ON l.map_id=m.id
 WHERE m.workspace_id=NEW.workspace_id AND m.id=NEW.map_id;
 IF expected IS NULL OR expected<>(SELECT count(*) FROM public.signal_mass_labeling_items i
   JOIN public.signal_mass_labeling_results r ON r.map_id=i.map_id AND r.root_id=i.root_id AND r.workspace_id=i.workspace_id
   WHERE i.workspace_id=NEW.workspace_id AND i.map_id=NEW.map_id AND i.ordinal<=expected AND r.status<>'error')
 THEN RETURN NULL; END IF;
 RETURN NEW;
END $$;
CREATE OR REPLACE TRIGGER validate_map_seal BEFORE INSERT OR UPDATE OR DELETE ON public.signal_map_receipt_seals
 FOR EACH ROW EXECUTE FUNCTION public.seal_map_receipts_v1();
CREATE OR REPLACE TRIGGER selection_map_seal AFTER INSERT OR UPDATE OF map_id ON public.signal_mass_labeling_selections
 FOR EACH ROW EXECUTE FUNCTION public.seal_map_receipts_v1();
REVOKE ALL ON FUNCTION public.seal_map_receipts_v1() FROM PUBLIC;
DO $$ DECLARE r text; BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
   IF EXISTS(SELECT FROM pg_roles WHERE rolname=r) THEN
     EXECUTE format('REVOKE ALL ON TABLE public.signal_map_receipt_seals FROM %I',r);
     EXECUTE format('REVOKE ALL ON FUNCTION public.seal_map_receipts_v1() FROM %I',r);
   END IF;
 END LOOP;
END $$;

-- This proof is checked again in the database, independently of the
-- extension writer. Unsettled or changed parents require reconciliation.
CREATE OR REPLACE FUNCTION public.guard_signal_map_layer_v1() RETURNS trigger
 LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE parent uuid; expected int;
BEGIN
 IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'signal_map_layer_sealed'; END IF;
 SELECT p.id,coalesce(prior.head,p.root_count) INTO parent,expected
 FROM public.signal_mass_labeling_maps m
 JOIN public.signal_mass_labeling_maps p ON p.workspace_id=m.workspace_id AND p.id=m.extends_map_id
 LEFT JOIN public.signal_map_layers prior ON prior.workspace_id=p.workspace_id AND prior.map_id=p.id
 JOIN public.signal_corpus_preparation_runs prep ON prep.workspace_id=m.workspace_id AND prep.id=m.preparation_run_id
   AND prep.status='completed' AND prep.previous_run_id=p.preparation_run_id AND prep.input_revision=m.input_revision
 WHERE m.workspace_id=NEW.workspace_id AND m.id=NEW.map_id AND m.input_revision>p.input_revision
   AND prep.manifest_sources[1]=p.preparation_run_id AND (prep.counts->>'eligible_roots')::int=m.root_count
   AND m.family_map_id=coalesce(p.family_map_id,p.id) AND m.catalog=p.catalog
   AND m.source_engine_execution_id=p.source_engine_execution_id AND m.entity_context_digest=p.entity_context_digest
   AND m.embedding_config_digest=p.embedding_config_digest AND (m.extension->>'changed')::int=0
   AND (m.extension->>'retired')::int=0 AND (m.extension->>'copied')::int=p.root_count
   AND (m.extension->>'new')::int=NEW.head AND m.root_count-p.root_count=NEW.head
   AND NEW.sources=array_prepend(p.id,coalesce(prior.sources,'{}'::uuid[]));
 IF parent IS NULL OR EXISTS(SELECT FROM public.signal_mass_labeling_family_pages WHERE workspace_id=NEW.workspace_id AND target_id IN(parent,NEW.map_id))
    OR EXISTS(SELECT FROM public.signal_mass_labeling_study_interest_results WHERE workspace_id=NEW.workspace_id AND map_id=parent)
    OR NOT (SELECT count(*)=NEW.head AND max(i.ordinal)=NEW.head
       AND bool_and(a.root_id IS NOT NULL AND a.disposition='eligible' AND a.fingerprint=i.root_fingerprint)
     FROM public.signal_mass_labeling_items i JOIN public.signal_mass_labeling_maps m ON m.id=i.map_id
     LEFT JOIN public.signal_corpus_preparation_items a ON a.workspace_id=m.workspace_id AND a.run_id=m.preparation_run_id AND a.root_id=i.root_id
     WHERE i.workspace_id=NEW.workspace_id AND i.map_id=NEW.map_id)
    OR (NOT EXISTS(SELECT FROM public.signal_map_receipt_seals WHERE workspace_id=NEW.workspace_id AND map_id=parent)
      AND (SELECT count(*) FROM public.signal_mass_labeling_items i JOIN public.signal_mass_labeling_results r
      ON r.map_id=i.map_id AND r.workspace_id=i.workspace_id AND r.root_id=i.root_id AND r.status<>'error'
      WHERE i.workspace_id=NEW.workspace_id AND i.map_id=parent AND i.ordinal<=expected)<>expected)
    OR EXISTS(SELECT FROM public.signal_mass_labeling_items n JOIN public.signal_map_items_v1 prior_item
      ON prior_item.workspace_id=n.workspace_id AND prior_item.map_id=parent AND prior_item.root_id=n.root_id
      WHERE n.workspace_id=NEW.workspace_id AND n.map_id=NEW.map_id)
 THEN RAISE EXCEPTION 'signal_map_layer_invalid'; END IF;
 RETURN NEW;
END $$;
CREATE OR REPLACE TRIGGER signal_map_layer_guard BEFORE INSERT OR UPDATE OR DELETE ON public.signal_map_layers
 FOR EACH ROW EXECUTE FUNCTION public.guard_signal_map_layer_v1();

-- Physical keys are still required by 0271/0280/0282 when a person
-- edits one inherited mention. Pin just that key with its exact receipt.
-- The logical views exclude pinned duplicates from every generation.
CREATE OR REPLACE FUNCTION public.pin_signal_map_key_v1() RETURNS trigger
 LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF EXISTS(SELECT FROM public.signal_map_layers WHERE workspace_id=NEW.workspace_id AND map_id=NEW.map_id)
   AND NOT EXISTS(SELECT FROM public.signal_mass_labeling_items WHERE map_id=NEW.map_id AND root_id=NEW.root_id)
 THEN
   INSERT INTO public.signal_mass_labeling_items
     SELECT * FROM public.signal_map_items_v1 WHERE workspace_id=NEW.workspace_id AND map_id=NEW.map_id AND root_id=NEW.root_id
     ON CONFLICT(map_id,root_id) DO NOTHING;
 END IF;
 RETURN NEW;
END $$;
-- No extra physical row may create a new pending call on a sealed map.
-- Check the entire pinned key (including the text and its original ordinal)
-- and attach its inherited receipt in the very same statement.
CREATE OR REPLACE FUNCTION public.verify_signal_map_pins_v1() RETURNS trigger
 LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE total bigint; written bigint;
BEGIN
 SELECT count(*) INTO total FROM inserted_keys k JOIN public.signal_map_layers l USING(workspace_id,map_id);
 IF total=0 THEN RETURN NULL; END IF;
 INSERT INTO public.signal_mass_labeling_results(workspace_id,map_id,root_id,run_id,call_id,status,probabilities,error_code,created_at,inherited)
 SELECT r.workspace_id,r.map_id,r.root_id,r.run_id,r.call_id,r.status,r.probabilities,r.error_code,r.created_at,true
 FROM inserted_keys k JOIN public.signal_map_layers l USING(workspace_id,map_id)
 JOIN public.signal_map_items_v1 i ON i.workspace_id=k.workspace_id AND i.map_id=k.map_id AND i.root_id=k.root_id
 JOIN public.signal_map_results_v1 r ON r.workspace_id=k.workspace_id AND r.map_id=k.map_id AND r.root_id=k.root_id
 WHERE k.ordinal>l.head AND r.status<>'error'
   AND (i.ordinal,i.input_digest,i.root_fingerprint,i.chunk_index,i.chunk_sha256,i.text,i.candidates)=
       (k.ordinal,k.input_digest,k.root_fingerprint,k.chunk_index,k.chunk_sha256,k.text,k.candidates);
 GET DIAGNOSTICS written=ROW_COUNT;
 IF written<>total THEN RAISE EXCEPTION 'signal_map_pin_invalid'; END IF;
 RETURN NULL;
END $$;
CREATE OR REPLACE TRIGGER verify_signal_map_pins AFTER INSERT ON public.signal_mass_labeling_items
 REFERENCING NEW TABLE AS inserted_keys FOR EACH STATEMENT EXECUTE FUNCTION public.verify_signal_map_pins_v1();
DO $map$
DECLARE relation text; r text; definition text;
BEGIN
 FOREACH relation IN ARRAY ARRAY['signal_mass_labeling_overrides','signal_mass_labeling_r13_results',
     'signal_mass_labeling_r13_interest_results','signal_mass_labeling_study_interest_results'] LOOP
   EXECUTE format('CREATE OR REPLACE TRIGGER a_pin_map_key BEFORE INSERT ON public.%I
     FOR EACH ROW EXECUTE FUNCTION public.pin_signal_map_key_v1()',relation);
 END LOOP;
 -- Keep all original validations. Only the predecessor can be virtual.
 definition:=pg_get_functiondef('public.validate_signal_inherited_results_v1()'::regprocedure);
 definition:=replace(definition,'FROM signal_mass_labeling_results r','FROM public.signal_map_results_v1 r');
 definition:=replace(definition,'FROM signal_mass_labeling_items i','FROM public.signal_map_items_v1 i');
 EXECUTE definition;
 definition:=pg_get_viewdef('public.signal_mass_labeling_memberships_v1'::regclass,false);
 EXECUTE 'CREATE OR REPLACE VIEW public.signal_mass_labeling_memberships_v1 WITH(security_invoker=true) AS '||
   replace(definition,'signal_mass_labeling_topic_probabilities','signal_map_probabilities_v1');
 REVOKE ALL ON TABLE public.signal_map_layers FROM PUBLIC;
 FOREACH relation IN ARRAY ARRAY['signal_map_sources_v1','signal_map_pins_v1','signal_map_items_v1',
   'signal_map_segments_v1','signal_map_results_v1','signal_map_probabilities_v1'] LOOP
   EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC',relation);
   FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
     IF EXISTS(SELECT FROM pg_roles WHERE rolname=r) THEN
       EXECUTE format('REVOKE ALL ON public.%I FROM %I',relation,r);
     END IF;
   END LOOP;
 END LOOP;
 REVOKE ALL ON FUNCTION public.pin_signal_map_key_v1(),public.verify_signal_map_pins_v1(),public.guard_signal_map_layer_v1() FROM PUBLIC;
 FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
  IF EXISTS(SELECT FROM pg_roles WHERE rolname=r) THEN
   EXECUTE format('REVOKE ALL ON TABLE public.signal_map_layers FROM %I',r);
   EXECUTE format('REVOKE ALL ON FUNCTION public.pin_signal_map_key_v1(),public.verify_signal_map_pins_v1(),public.guard_signal_map_layer_v1() FROM %I',r);
  END IF;
 END LOOP;
END $map$;
-- The overview groups authorized metrics by local day. Excerpts and
-- author filters continue to read the evidence-checked root facts.
ALTER TABLE public.signal_topic_facts ADD COLUMN IF NOT EXISTS conversation boolean;
CREATE TABLE IF NOT EXISTS public.signal_topic_day_bins (
 workspace_id uuid NOT NULL, map_id uuid NOT NULL, cell jsonb NOT NULL,
 mentions bigint NOT NULL CHECK(mentions>=0), amount numeric NOT NULL CHECK(amount>=0),
 FOREIGN KEY(workspace_id,map_id) REFERENCES public.signal_topic_fact_states(workspace_id,map_id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS topic_day_bin_key
 ON public.signal_topic_day_bins(workspace_id,map_id,(md5(cell::text)));
ALTER TABLE public.signal_topic_day_bins ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.signal_topic_day_bins FROM PUBLIC;
DO $$ DECLARE r text; BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
   IF EXISTS(SELECT FROM pg_roles WHERE rolname=r) THEN
     EXECUTE format('REVOKE ALL ON TABLE public.signal_topic_day_bins FROM %I',r);
   END IF;
 END LOOP;
END $$;
-- A recovered classification can change the live segment even when the
-- question and the map stay the same. Invalidate the aggregate in that
-- same transaction, and capture the affected identities for the rebuild.
CREATE OR REPLACE TRIGGER segment_topic_facts_insert AFTER INSERT ON public.signal_mass_labeling_root_segments
 REFERENCING NEW TABLE AS changed FOR EACH STATEMENT EXECUTE FUNCTION public.signal_dirty_topic_facts_v1();
CREATE OR REPLACE TRIGGER segment_topic_facts_update AFTER UPDATE ON public.signal_mass_labeling_root_segments
 REFERENCING OLD TABLE AS prior NEW TABLE AS changed FOR EACH STATEMENT EXECUTE FUNCTION public.signal_dirty_topic_facts_v1();
CREATE OR REPLACE TRIGGER segment_topic_facts_delete AFTER DELETE ON public.signal_mass_labeling_root_segments
 REFERENCING OLD TABLE AS changed FOR EACH STATEMENT EXECUTE FUNCTION public.signal_dirty_topic_facts_v1();
RESET lock_timeout;
