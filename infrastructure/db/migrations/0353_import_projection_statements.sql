-- Existing INSERT invalidations already use transition tables. On revisions,
-- lock once per workspace, retain every policy and refresh only changed roots.
CREATE FUNCTION refresh_import_mention_projections_v1() RETURNS trigger
LANGUAGE plpgsql SET search_path=public,extensions,pg_temp AS $$
DECLARE w uuid;
BEGIN
 FOR w IN SELECT DISTINCT n.workspace_id FROM updated_mentions n JOIN prior_mentions o USING(id)
   WHERE n.text_clean IS DISTINCT FROM o.text_clean ORDER BY 1 LOOP
   PERFORM pg_advisory_xact_lock(hashtextextended('mass-study-policy:'||w::text,0));
   WITH changed AS MATERIALIZED (
     SELECT n.id,n.text_clean FROM updated_mentions n JOIN prior_mentions o USING(id)
     WHERE n.workspace_id=w AND n.text_clean IS DISTINCT FROM o.text_clean
   ), policies AS MATERIALIZED (
     SELECT revision,lexicon_terms FROM signal_mass_labeling_study_policies WHERE workspace_id=w
     UNION ALL SELECT 0,signal_mass_labeling_default_lexicon_v1(w)
   )
   UPDATE signal_mass_labeling_category_matches c
   SET matched=signal_mass_labeling_category_matches_v1(m.text_clean,p.lexicon_terms)
   FROM changed m CROSS JOIN policies p
   WHERE c.workspace_id=w AND c.root_id=m.id AND c.policy_revision=p.revision;
 END LOOP;
 UPDATE signal_mass_labeling_root_segments s SET hashtag_only=signal_mass_labeling_r13_hashtags_v1(n.text_clean)
 FROM updated_mentions n JOIN prior_mentions o USING(id)
 WHERE n.text_clean IS DISTINCT FROM o.text_clean AND s.workspace_id=n.workspace_id AND s.root_id=n.id;
 FOR w IN SELECT DISTINCT n.workspace_id FROM updated_mentions n JOIN prior_mentions o USING(id)
   WHERE n.canonical_mention_id IS DISTINCT FROM o.canonical_mention_id ORDER BY 1 LOOP
   PERFORM queue_signal_semantic_review_projection_refresh_v1(w,NULL,'canonical_merge_changed',true);
 END LOOP;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION refresh_import_mention_projections_v1() FROM PUBLIC;
DO $$
DECLARE r text;
BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
  IF EXISTS(SELECT FROM pg_roles WHERE rolname=r) THEN
   EXECUTE format('REVOKE ALL ON FUNCTION refresh_import_mention_projections_v1() FROM %I',r);
  END IF;
 END LOOP;
END $$;
DROP TRIGGER mass_labeling_category_text ON mentions;
DROP TRIGGER mass_labeling_serving_text ON mentions;
DROP TRIGGER trg_semantic_review_projection_canonical_merge ON mentions;
CREATE TRIGGER import_mention_projections AFTER UPDATE ON mentions
 REFERENCING OLD TABLE AS prior_mentions NEW TABLE AS updated_mentions
 FOR EACH STATEMENT EXECUTE FUNCTION refresh_import_mention_projections_v1();
