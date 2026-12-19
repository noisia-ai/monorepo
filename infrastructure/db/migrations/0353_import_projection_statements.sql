SET lock_timeout='5s';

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
CREATE TRIGGER mass_labeling_serving_text AFTER UPDATE ON mentions
 REFERENCING OLD TABLE AS prior_mentions NEW TABLE AS updated_mentions
 FOR EACH STATEMENT EXECUTE FUNCTION refresh_import_mention_projections_v1();

-- Preserve 0061's transaction key and eligibility semantics. Each statement
-- contributes the full counts/date range, with one representative transition.
CREATE OR REPLACE FUNCTION invalidate_signal_population_membership_change()
RETURNS trigger LANGUAGE plpgsql SET search_path=public,extensions,pg_temp AS $$
DECLARE
  changes text;
  transition_key text;
  scope_row record;
  target_watermark_id uuid;
  prior_eligible boolean;
  next_eligible boolean;
BEGIN
  -- Only the transition relations declared for the current operation exist.
  -- All three fragments are constant, independent of imported values.
  changes := CASE TG_OP
    WHEN 'INSERT' THEN $q$
      SELECT workspace_id,population_id,mention_id,true AS added
      FROM next_members WHERE membership_status='included' AND removed_at IS NULL
    $q$
    WHEN 'DELETE' THEN $q$
      SELECT workspace_id,population_id,mention_id,false AS added
      FROM prior_members WHERE membership_status='included' AND removed_at IS NULL
    $q$
    WHEN 'UPDATE' THEN $q$
      SELECT n.workspace_id,n.population_id,n.mention_id,
        (n.membership_status='included' AND n.removed_at IS NULL) AS added
      FROM next_members n JOIN prior_members o USING(id)
      WHERE n.membership_reason IS DISTINCT FROM 'population_pointer_replaced'
        AND (n.membership_status='included' AND n.removed_at IS NULL)
         <> (o.membership_status='included' AND o.removed_at IS NULL)
    $q$
  END;
  FOR scope_row IN EXECUTE $q$
    WITH changed AS ($q$ || changes || $q$)
    SELECT c.workspace_id,c.population_id,d.version,d.definition_hash,
      min(c.mention_id::text) FILTER(WHERE c.added) AS first_added,
      min(c.mention_id::text) FILTER(WHERE NOT c.added) AS first_removed,
      min((m.published_at AT TIME ZONE w.timezone)::date) AS first_day,
      max((m.published_at AT TIME ZONE w.timezone)::date) AS last_day,
      count(*) FILTER(WHERE c.added) AS added,
      count(*) FILTER(WHERE NOT c.added) AS removed
    FROM changed c
    JOIN signal_population_definitions d ON d.workspace_id=c.workspace_id AND d.id=c.population_id
    JOIN signal_workspaces w ON w.id=c.workspace_id
    LEFT JOIN mentions m ON m.id=c.mention_id AND m.workspace_id=c.workspace_id
    GROUP BY c.workspace_id,c.population_id,d.version,d.definition_hash
    ORDER BY c.workspace_id,c.population_id
  $q$ LOOP
    next_eligible := scope_row.added > 0;
    prior_eligible := NOT next_eligible;
    UPDATE metric_materializations materialization
    SET materialization_state = CASE
          WHEN materialization.materialization_state = 'not_available'
            THEN materialization.materialization_state
          ELSE 'stale'
        END,
        stale_after = LEAST(COALESCE(materialization.stale_after, now()), now())
    WHERE materialization.workspace_id = scope_row.workspace_id
      AND materialization.study_corpus_id IS NULL
      AND materialization.population_id = scope_row.population_id;

    UPDATE signal_interpretation_freshness freshness
    SET state = CASE WHEN freshness.state = 'not_available' THEN freshness.state ELSE 'stale' END,
        reason = CASE
          WHEN freshness.state = 'not_available' THEN freshness.reason
          ELSE 'population_membership_changed'
        END,
        updated_at = now()
    WHERE freshness.workspace_id = scope_row.workspace_id
      AND freshness.data_scope->>'population_id' = scope_row.population_id::text;

    SELECT watermark.id
    INTO target_watermark_id
    FROM signal_data_watermarks watermark
    WHERE watermark.workspace_id = scope_row.workspace_id
      AND watermark.study_corpus_id IS NULL
      AND watermark.population_id = scope_row.population_id
    ORDER BY watermark.accepted_at DESC, watermark.id DESC
    LIMIT 1;

    -- A population that has never accepted data has no materialized state to
    -- refresh. Once a watermark exists, every eligibility transition becomes a
    -- durable invalidation for the existing refresh worker.
    IF target_watermark_id IS NOT NULL THEN
      transition_key := 'sha256:' || encode(sha256(convert_to(concat_ws(':',
        'population-membership-v1',
        scope_row.workspace_id::text,
        scope_row.population_id::text,
        scope_row.version::text,
        scope_row.definition_hash,
        txid_current()::text
      ), 'UTF8')), 'hex');

      INSERT INTO signal_data_invalidations (
        workspace_id, study_corpus_id, population_id, data_watermark_id,
        source_key, idempotency_key, reason, affected_from, affected_through,
        scope
      ) VALUES (
        scope_row.workspace_id, NULL, scope_row.population_id, target_watermark_id,
        'operational-population-membership', transition_key,
        'operational_population_membership_changed', scope_row.first_day, scope_row.last_day,
        jsonb_build_object(
          'kind', 'governed_population',
          'population_id', scope_row.population_id,
          'population_version', scope_row.version,
          'population_definition_hash', scope_row.definition_hash,
          'mention_id', coalesce(scope_row.first_added,scope_row.first_removed),
          'eligible_before', prior_eligible,
          'eligible_after', next_eligible,
          'eligible_removed_count', scope_row.removed,
          'eligible_added_count', scope_row.added,
          'deleted_count', CASE WHEN TG_OP='DELETE' THEN scope_row.removed ELSE 0 END,
          'transition', CASE
            WHEN TG_OP = 'DELETE' THEN 'deleted'
            WHEN next_eligible THEN 'included'
            ELSE 'excluded'
          END
        )
      ) ON CONFLICT (idempotency_key) DO UPDATE SET
        affected_from = CASE
          WHEN signal_data_invalidations.affected_from IS NULL THEN EXCLUDED.affected_from
          WHEN EXCLUDED.affected_from IS NULL THEN signal_data_invalidations.affected_from
          ELSE LEAST(signal_data_invalidations.affected_from, EXCLUDED.affected_from)
        END,
        affected_through = CASE
          WHEN signal_data_invalidations.affected_through IS NULL THEN EXCLUDED.affected_through
          WHEN EXCLUDED.affected_through IS NULL THEN signal_data_invalidations.affected_through
          ELSE GREATEST(signal_data_invalidations.affected_through, EXCLUDED.affected_through)
        END,
        scope = signal_data_invalidations.scope || jsonb_build_object(
          'eligible_removed_count',
            COALESCE((signal_data_invalidations.scope->>'eligible_removed_count')::int, 0)
            + COALESCE((EXCLUDED.scope->>'eligible_removed_count')::int, 0),
          'eligible_added_count',
            COALESCE((signal_data_invalidations.scope->>'eligible_added_count')::int, 0)
            + COALESCE((EXCLUDED.scope->>'eligible_added_count')::int, 0),
          'deleted_count',
            COALESCE((signal_data_invalidations.scope->>'deleted_count')::int, 0)
            + COALESCE((EXCLUDED.scope->>'deleted_count')::int, 0)
        );
    END IF;

  END LOOP;
  RETURN NULL;
END $$;

DROP TRIGGER trg_signal_population_membership_invalidation ON signal_population_memberships;
CREATE TRIGGER trg_signal_population_membership_invalidation AFTER INSERT ON signal_population_memberships
 REFERENCING NEW TABLE AS next_members FOR EACH STATEMENT
 EXECUTE FUNCTION invalidate_signal_population_membership_change();
CREATE TRIGGER trg_population_membership_removed AFTER DELETE ON signal_population_memberships
 REFERENCING OLD TABLE AS prior_members FOR EACH STATEMENT
 EXECUTE FUNCTION invalidate_signal_population_membership_change();
CREATE TRIGGER trg_population_membership_updated AFTER UPDATE ON signal_population_memberships
 REFERENCING OLD TABLE AS prior_members NEW TABLE AS next_members FOR EACH STATEMENT
 EXECUTE FUNCTION invalidate_signal_population_membership_change();

RESET lock_timeout;
